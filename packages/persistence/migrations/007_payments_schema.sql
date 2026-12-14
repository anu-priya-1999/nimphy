-- =============================================================================
-- Migration 007: Payments Schema (STEP-024)
-- Authoritative Architecture: docs/architecture/06-database-architecture-and-schema.md §4-6
--                             docs/architecture/08-event-schema-and-payment-lifecycle.md §11
--                             ADR-018 (Accepted 2026-12-13)
-- =============================================================================

-- -----------------------------------------------------------------------------
-- 1. Price Points
-- -----------------------------------------------------------------------------
CREATE TABLE price_points (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  code text NOT NULL UNIQUE,
  amount_minor bigint NOT NULL CHECK (amount_minor > 0),
  currency char(3) NOT NULL CHECK (currency ~ '^[A-Z]{3}$'),
  active boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now()
);

-- -----------------------------------------------------------------------------
-- 2. Orders
-- -----------------------------------------------------------------------------
CREATE TABLE orders (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES app_users(id) ON DELETE RESTRICT,
  case_id uuid REFERENCES business_cases(id) ON DELETE SET NULL,
  price_point_id uuid NOT NULL REFERENCES price_points(id) ON DELETE RESTRICT,
  amount_minor bigint NOT NULL CHECK (amount_minor > 0),
  currency char(3) NOT NULL CHECK (currency ~ '^[A-Z]{3}$'),
  status text NOT NULL DEFAULT 'CREATED' CHECK (status IN (
    'CREATED',
    'APPROVAL_PENDING',
    'APPROVED',
    'CAPTURE_REQUESTED',
    'COMPLETED',
    'FAILED',
    'EXPIRED',
    'REFUNDED',
    'REVERSED'
  )),
  paypal_order_id text UNIQUE,
  paypal_capture_id text UNIQUE,
  capture_status text,
  capture_requested_at timestamptz,
  expires_at timestamptz,
  review_flag text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX orders_user_created_idx ON orders (user_id, created_at DESC);

CREATE INDEX orders_status_updated_idx ON orders (status, updated_at)
  WHERE status IN ('CAPTURE_REQUESTED', 'APPROVAL_PENDING', 'APPROVED');

-- At most one open order per business case (null case_id rows are never "open").
CREATE UNIQUE INDEX orders_one_open_per_case ON orders (case_id)
  WHERE status IN ('CREATED', 'APPROVAL_PENDING', 'APPROVED', 'CAPTURE_REQUESTED');

-- -----------------------------------------------------------------------------
-- 3. Payment Events (Verified Webhook Inbox)
-- -----------------------------------------------------------------------------
CREATE TABLE payment_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  paypal_event_id text NOT NULL UNIQUE,
  event_type text NOT NULL,
  order_id uuid REFERENCES orders(id) ON DELETE RESTRICT,
  summary jsonb NOT NULL,
  raw_body jsonb,
  raw_body_redacted_at timestamptz,
  processing_status text NOT NULL DEFAULT 'RECEIVED' CHECK (processing_status IN (
    'RECEIVED',
    'FAILED_RETRYABLE',
    'PROCESSED',
    'IGNORED',
    'REJECTED',
    'FAILED_TERMINAL'
  )),
  outcome_reason text,
  attempt_count int NOT NULL DEFAULT 0 CHECK (attempt_count >= 0),
  next_retry_at timestamptz,
  last_error_code text,
  last_error_at timestamptz,
  received_at timestamptz NOT NULL DEFAULT now(),
  processed_at timestamptz,
  CHECK ((processing_status IN ('PROCESSED', 'IGNORED', 'REJECTED')) = (processed_at IS NOT NULL)),
  CHECK ((raw_body IS NULL) OR (raw_body_redacted_at IS NULL))
);

CREATE INDEX payment_events_due ON payment_events (next_retry_at, received_at)
  WHERE processing_status IN ('RECEIVED', 'FAILED_RETRYABLE');

CREATE INDEX payment_events_order_id_idx ON payment_events (order_id);

CREATE INDEX payment_events_terminal_rejected_idx ON payment_events (processing_status)
  WHERE processing_status IN ('FAILED_TERMINAL', 'REJECTED');

-- Enforce append-only identity/payload invariants on payment_events:
-- Only processing lifecycle columns, order_id (once resolved), and raw_body redaction
-- columns may change after insert; DELETE is forbidden.
CREATE OR REPLACE FUNCTION nimphy_enforce_payment_event_immutability()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'payment_events is append-only and cannot be deleted'
      USING ERRCODE = '42501';
  END IF;

  IF NEW.id IS DISTINCT FROM OLD.id
     OR NEW.paypal_event_id IS DISTINCT FROM OLD.paypal_event_id
     OR NEW.event_type IS DISTINCT FROM OLD.event_type
     OR NEW.summary IS DISTINCT FROM OLD.summary
     OR NEW.received_at IS DISTINCT FROM OLD.received_at THEN
    RAISE EXCEPTION 'payment_events immutable identity/summary columns cannot be modified'
      USING ERRCODE = '42501';
  END IF;

  IF OLD.order_id IS NOT NULL AND NEW.order_id IS DISTINCT FROM OLD.order_id THEN
    RAISE EXCEPTION 'payment_events.order_id cannot be reassigned once resolved'
      USING ERRCODE = '42501';
  END IF;

  -- Enforce one-way raw_body redaction lifecycle:
  -- 1. A NULL or already-redacted raw_body cannot be populated or restored.
  -- 2. An existing raw_body cannot be replaced with different non-null content.
  -- 3. Redacting raw_body to NULL must set raw_body_redacted_at.
  -- 4. raw_body_redacted_at cannot be modified or cleared once set, nor set without redacting an existing raw_body.
  IF OLD.raw_body IS NULL AND NEW.raw_body IS NOT NULL THEN
    RAISE EXCEPTION 'payment_events.raw_body cannot be populated or restored after redaction'
      USING ERRCODE = '42501';
  END IF;

  IF OLD.raw_body IS NOT NULL AND NEW.raw_body IS NOT NULL AND NEW.raw_body IS DISTINCT FROM OLD.raw_body THEN
    RAISE EXCEPTION 'payment_events.raw_body cannot be replaced with different content'
      USING ERRCODE = '42501';
  END IF;

  IF OLD.raw_body IS NOT NULL AND NEW.raw_body IS NULL AND NEW.raw_body_redacted_at IS NULL THEN
    RAISE EXCEPTION 'payment_events.raw_body_redacted_at must be set when redacting raw_body'
      USING ERRCODE = '42501';
  END IF;

  IF OLD.raw_body_redacted_at IS NOT NULL AND NEW.raw_body_redacted_at IS DISTINCT FROM OLD.raw_body_redacted_at THEN
    RAISE EXCEPTION 'payment_events.raw_body_redacted_at cannot be modified or cleared once set'
      USING ERRCODE = '42501';
  END IF;

  IF (OLD.raw_body IS NULL OR NEW.raw_body IS NOT NULL)
     AND NEW.raw_body_redacted_at IS DISTINCT FROM OLD.raw_body_redacted_at THEN
    RAISE EXCEPTION 'payment_events.raw_body_redacted_at cannot be set without redacting an existing raw_body'
      USING ERRCODE = '42501';
  END IF;

  RETURN NEW;
END;
$$;

CREATE TRIGGER trg_payment_events_immutability
  BEFORE UPDATE OR DELETE ON payment_events
  FOR EACH ROW
  EXECUTE FUNCTION nimphy_enforce_payment_event_immutability();

-- -----------------------------------------------------------------------------
-- 4. Entitlements
-- -----------------------------------------------------------------------------
CREATE TABLE entitlements (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES app_users(id) ON DELETE RESTRICT,
  case_id uuid REFERENCES business_cases(id) ON DELETE SET NULL,
  order_id uuid NOT NULL UNIQUE REFERENCES orders(id) ON DELETE RESTRICT,
  scope text NOT NULL CHECK (scope IN ('dossier_export')),
  status text NOT NULL CHECK (status IN ('active', 'revoked')),
  revoke_reason text CHECK (revoke_reason IN ('refund', 'reversal', 'case_deleted', 'account_deleted', 'operator')),
  granted_at timestamptz NOT NULL DEFAULT now(),
  revoked_at timestamptz,
  CHECK ((status = 'revoked') = (revoked_at IS NOT NULL)),
  CHECK ((status = 'revoked') = (revoke_reason IS NOT NULL)),
  CHECK (status = 'revoked' OR case_id IS NOT NULL)
);

CREATE INDEX entitlements_user_case_active_idx ON entitlements (user_id, case_id)
  WHERE status = 'active';

-- -----------------------------------------------------------------------------
-- 5. Least-Privilege Role Grants & Revocations
-- -----------------------------------------------------------------------------
GRANT SELECT ON price_points TO nimphy_app;
REVOKE INSERT, UPDATE, DELETE ON price_points FROM nimphy_app;

GRANT SELECT, INSERT, UPDATE ON orders TO nimphy_app;
REVOKE DELETE ON orders FROM nimphy_app;

GRANT SELECT, INSERT, UPDATE ON payment_events TO nimphy_app;
REVOKE DELETE ON payment_events FROM nimphy_app;

GRANT SELECT, INSERT, UPDATE ON entitlements TO nimphy_app;
REVOKE DELETE ON entitlements FROM nimphy_app;

REVOKE ALL ON FUNCTION nimphy_enforce_payment_event_immutability() FROM PUBLIC;

REVOKE INSERT, UPDATE, DELETE ON price_points FROM nimphy_purge;
REVOKE INSERT, UPDATE, DELETE ON orders FROM nimphy_purge;
REVOKE INSERT, UPDATE, DELETE ON payment_events FROM nimphy_purge;
REVOKE INSERT, UPDATE, DELETE ON entitlements FROM nimphy_purge;
