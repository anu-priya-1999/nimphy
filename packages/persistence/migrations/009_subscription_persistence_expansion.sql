-- =============================================================================
-- Migration 009: Subscription Persistence Expansion (STEP-028)
-- Authoritative Architecture: docs/architecture/06-database-architecture-and-schema.md
--                             docs/architecture/08-event-schema-and-payment-lifecycle.md §15
--                             docs/step-027-subscription-commercial-policy.md §3.3-3.5
--                             ADR-028 (Accepted 2026-12-21)
-- Extends Migration 008 (008_subscription_foundation.sql) forward-only without
-- modifying Migration 008 or historical orders/entitlements (Migration 007).
-- =============================================================================

-- -----------------------------------------------------------------------------
-- 1. Subscriptions: Confirmed Recurring Amount & Immutable FX Provenance
-- -----------------------------------------------------------------------------
-- Preserves the confirmed recurring charge amount, currency, and FX quote
-- snapshot at subscription confirmation so exchange-rate fluctuations never
-- silently modify existing recurring debits (STEP-027 OQ-015-03).
ALTER TABLE subscriptions
  ADD COLUMN confirmed_amount_minor bigint
    CHECK (confirmed_amount_minor IS NULL OR confirmed_amount_minor > 0),
  ADD COLUMN confirmed_currency char(3)
    CHECK (confirmed_currency IS NULL OR confirmed_currency IN ('USD', 'EUR', 'GBP', 'CAD', 'AUD', 'JPY', 'INR')),
  ADD COLUMN fx_snapshot jsonb,
  ADD CONSTRAINT subscriptions_confirmed_amount_currency_pair_chk
    CHECK ((confirmed_amount_minor IS NULL) = (confirmed_currency IS NULL)),
  ADD CONSTRAINT subscriptions_confirmed_inr_requires_fx_snapshot_chk
    CHECK (confirmed_currency IS DISTINCT FROM 'INR' OR fx_snapshot IS NOT NULL);

-- Enforce immutability of confirmed recurring amount, currency, and FX snapshot
-- once populated on a subscription, while permitting legitimate lifecycle updates.
CREATE OR REPLACE FUNCTION nimphy_enforce_subscription_fx_immutability()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  IF (OLD.confirmed_amount_minor IS NOT NULL
      OR OLD.confirmed_currency IS NOT NULL
      OR OLD.fx_snapshot IS NOT NULL)
     AND (NEW.confirmed_amount_minor IS DISTINCT FROM OLD.confirmed_amount_minor
          OR NEW.confirmed_currency IS DISTINCT FROM OLD.confirmed_currency
          OR NEW.fx_snapshot IS DISTINCT FROM OLD.fx_snapshot) THEN
    RAISE EXCEPTION 'subscriptions confirmed_amount_minor, confirmed_currency, and fx_snapshot are immutable once set'
      USING ERRCODE = '42501';
  END IF;

  RETURN NEW;
END;
$$;

CREATE TRIGGER trg_subscriptions_confirmed_fx_immutability
  BEFORE UPDATE ON subscriptions
  FOR EACH ROW
  EXECUTE FUNCTION nimphy_enforce_subscription_fx_immutability();

-- -----------------------------------------------------------------------------
-- 2. Recurring Payments (Billing-Cycle Debit / Charge Records)
-- -----------------------------------------------------------------------------
CREATE TABLE recurring_payments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  subscription_id uuid NOT NULL REFERENCES subscriptions(id) ON DELETE RESTRICT,
  user_id uuid NOT NULL REFERENCES app_users(id) ON DELETE RESTRICT,
  billing_cycle_number int NOT NULL CHECK (billing_cycle_number >= 1),
  attempt_number int NOT NULL DEFAULT 1 CHECK (attempt_number >= 1),
  billing_period_start timestamptz,
  billing_period_end timestamptz,
  amount_minor bigint NOT NULL CHECK (amount_minor > 0),
  currency char(3) NOT NULL CHECK (currency IN ('USD', 'EUR', 'GBP', 'CAD', 'AUD', 'JPY', 'INR')),
  fx_snapshot jsonb,
  status text NOT NULL DEFAULT 'INITIATED' CHECK (status IN (
    'INITIATED',
    'PENDING',
    'SUCCESSFUL',
    'FAILED',
    'REVERSED',
    'REFUNDED'
  )),
  provider_key text,
  provider_payment_ref text,
  provider_mandate_ref text,
  failure_code text,
  initiated_at timestamptz NOT NULL DEFAULT now(),
  completed_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CHECK (billing_period_end IS NULL OR billing_period_start IS NULL OR billing_period_end > billing_period_start),
  CHECK ((status IN ('SUCCESSFUL', 'REFUNDED', 'REVERSED')) = (completed_at IS NOT NULL)),
  UNIQUE (subscription_id, billing_cycle_number, attempt_number)
);

CREATE INDEX recurring_payments_subscription_idx
  ON recurring_payments (subscription_id, created_at DESC);

CREATE INDEX recurring_payments_user_idx
  ON recurring_payments (user_id, created_at DESC);

-- Prevent charging the same subscription billing cycle successfully more than once.
CREATE UNIQUE INDEX recurring_payments_one_successful_per_cycle
  ON recurring_payments (subscription_id, billing_cycle_number)
  WHERE status = 'SUCCESSFUL';

-- Provider-scoped external reference uniqueness (PSP IDs are never primary keys).
CREATE UNIQUE INDEX recurring_payments_provider_ref_uq
  ON recurring_payments (provider_key, provider_payment_ref)
  WHERE provider_key IS NOT NULL AND provider_payment_ref IS NOT NULL;

-- -----------------------------------------------------------------------------
-- 3. Settlement Records (Merchant Payout & Financial Reconciliation)
-- -----------------------------------------------------------------------------
-- Strictly separated from recurring_payments and subscription_entitlements:
-- a successful customer debit does not prove bank settlement, and settlement
-- status never grants or revokes customer product access (doc 08 §15.1, §15.4).
CREATE TABLE settlement_records (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  recurring_payment_id uuid NOT NULL UNIQUE REFERENCES recurring_payments(id) ON DELETE RESTRICT,
  subscription_id uuid NOT NULL REFERENCES subscriptions(id) ON DELETE RESTRICT,
  user_id uuid NOT NULL REFERENCES app_users(id) ON DELETE RESTRICT,
  provider_key text NOT NULL,
  provider_payment_ref text,
  provider_payout_ref text,
  gross_amount_minor bigint NOT NULL CHECK (gross_amount_minor > 0),
  gross_currency char(3) NOT NULL CHECK (gross_currency IN ('USD', 'EUR', 'GBP', 'CAD', 'AUD', 'JPY', 'INR')),
  provider_fee_minor bigint NOT NULL DEFAULT 0 CHECK (provider_fee_minor >= 0),
  tax_or_deduction_minor bigint NOT NULL DEFAULT 0 CHECK (tax_or_deduction_minor >= 0),
  fx_rate text CHECK (fx_rate IS NULL OR (fx_rate ~ '^[0-9]+(\.[0-9]+)?$' AND fx_rate ~ '[1-9]')),
  net_settlement_minor bigint NOT NULL CHECK (net_settlement_minor >= 0),
  settlement_currency char(3) NOT NULL CHECK (settlement_currency IN ('USD', 'EUR', 'GBP', 'CAD', 'AUD', 'JPY', 'INR')),
  status text NOT NULL DEFAULT 'SETTLEMENT_PENDING' CHECK (status IN (
    'SETTLEMENT_PENDING',
    'SETTLEMENT_COMPLETED',
    'SETTLEMENT_DELAYED_OR_HELD',
    'SETTLEMENT_FAILED',
    'RECONCILED_OR_DISCREPANT'
  )),
  expected_settlement_date timestamptz,
  actual_settlement_date timestamptz,
  reconciliation_diff_minor bigint,
  reconciliation_notes text,
  reconciled_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CHECK ((status = 'RECONCILED_OR_DISCREPANT') = (reconciled_at IS NOT NULL)),
  CHECK ((gross_currency = settlement_currency) OR (fx_rate IS NOT NULL))
);

CREATE INDEX settlement_records_status_idx
  ON settlement_records (status, created_at);

CREATE INDEX settlement_records_subscription_idx
  ON settlement_records (subscription_id, created_at DESC);

CREATE INDEX settlement_records_payout_ref_idx
  ON settlement_records (provider_key, provider_payout_ref)
  WHERE provider_payout_ref IS NOT NULL;

-- -----------------------------------------------------------------------------
-- 4. Generalized Webhook Events (Provider-Scoped Idempotent Inbox)
-- -----------------------------------------------------------------------------
CREATE TABLE webhook_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  provider_key text NOT NULL,
  provider_event_id text NOT NULL,
  event_type text NOT NULL,
  subscription_id uuid REFERENCES subscriptions(id) ON DELETE RESTRICT,
  recurring_payment_id uuid REFERENCES recurring_payments(id) ON DELETE RESTRICT,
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
  UNIQUE (provider_key, provider_event_id),
  CHECK ((processing_status IN ('PROCESSED', 'IGNORED', 'REJECTED')) = (processed_at IS NOT NULL)),
  CHECK ((raw_body IS NULL) OR (raw_body_redacted_at IS NULL))
);

CREATE INDEX webhook_events_due
  ON webhook_events (next_retry_at, received_at)
  WHERE processing_status IN ('RECEIVED', 'FAILED_RETRYABLE');

CREATE INDEX webhook_events_subscription_idx
  ON webhook_events (subscription_id)
  WHERE subscription_id IS NOT NULL;

CREATE INDEX webhook_events_recurring_payment_idx
  ON webhook_events (recurring_payment_id)
  WHERE recurring_payment_id IS NOT NULL;

CREATE INDEX webhook_events_terminal_rejected_idx
  ON webhook_events (processing_status)
  WHERE processing_status IN ('FAILED_TERMINAL', 'REJECTED');

-- Enforce append-only identity/payload invariants on webhook_events:
-- Only processing lifecycle columns, resolved entity links (once), and raw_body
-- redaction columns may change after insert; DELETE is forbidden.
CREATE OR REPLACE FUNCTION nimphy_enforce_webhook_event_immutability()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'webhook_events is append-only and cannot be deleted'
      USING ERRCODE = '42501';
  END IF;

  IF NEW.id IS DISTINCT FROM OLD.id
     OR NEW.provider_key IS DISTINCT FROM OLD.provider_key
     OR NEW.provider_event_id IS DISTINCT FROM OLD.provider_event_id
     OR NEW.event_type IS DISTINCT FROM OLD.event_type
     OR NEW.summary IS DISTINCT FROM OLD.summary
     OR NEW.received_at IS DISTINCT FROM OLD.received_at THEN
    RAISE EXCEPTION 'webhook_events immutable identity/summary columns cannot be modified'
      USING ERRCODE = '42501';
  END IF;

  IF OLD.subscription_id IS NOT NULL AND NEW.subscription_id IS DISTINCT FROM OLD.subscription_id THEN
    RAISE EXCEPTION 'webhook_events.subscription_id cannot be reassigned once resolved'
      USING ERRCODE = '42501';
  END IF;

  IF OLD.recurring_payment_id IS NOT NULL AND NEW.recurring_payment_id IS DISTINCT FROM OLD.recurring_payment_id THEN
    RAISE EXCEPTION 'webhook_events.recurring_payment_id cannot be reassigned once resolved'
      USING ERRCODE = '42501';
  END IF;

  -- Enforce one-way raw_body redaction lifecycle:
  IF OLD.raw_body IS NULL AND NEW.raw_body IS NOT NULL THEN
    RAISE EXCEPTION 'webhook_events.raw_body cannot be populated or restored after redaction'
      USING ERRCODE = '42501';
  END IF;

  IF OLD.raw_body IS NOT NULL AND NEW.raw_body IS NOT NULL AND NEW.raw_body IS DISTINCT FROM OLD.raw_body THEN
    RAISE EXCEPTION 'webhook_events.raw_body cannot be replaced with different content'
      USING ERRCODE = '42501';
  END IF;

  IF OLD.raw_body IS NOT NULL AND NEW.raw_body IS NULL AND NEW.raw_body_redacted_at IS NULL THEN
    RAISE EXCEPTION 'webhook_events.raw_body_redacted_at must be set when redacting raw_body'
      USING ERRCODE = '42501';
  END IF;

  IF OLD.raw_body_redacted_at IS NOT NULL AND NEW.raw_body_redacted_at IS DISTINCT FROM OLD.raw_body_redacted_at THEN
    RAISE EXCEPTION 'webhook_events.raw_body_redacted_at cannot be modified or cleared once set'
      USING ERRCODE = '42501';
  END IF;

  IF (OLD.raw_body IS NULL OR NEW.raw_body IS NOT NULL)
     AND NEW.raw_body_redacted_at IS DISTINCT FROM OLD.raw_body_redacted_at THEN
    RAISE EXCEPTION 'webhook_events.raw_body_redacted_at cannot be set without redacting an existing raw_body'
      USING ERRCODE = '42501';
  END IF;

  RETURN NEW;
END;
$$;

CREATE TRIGGER trg_webhook_events_immutability
  BEFORE UPDATE OR DELETE ON webhook_events
  FOR EACH ROW
  EXECUTE FUNCTION nimphy_enforce_webhook_event_immutability();

-- -----------------------------------------------------------------------------
-- 5. Least-Privilege Role Grants & Revocations
-- -----------------------------------------------------------------------------
GRANT SELECT, INSERT, UPDATE ON recurring_payments TO nimphy_app;
REVOKE DELETE ON recurring_payments FROM nimphy_app;

GRANT SELECT, INSERT, UPDATE ON settlement_records TO nimphy_app;
REVOKE DELETE ON settlement_records FROM nimphy_app;

GRANT SELECT, INSERT, UPDATE ON webhook_events TO nimphy_app;
REVOKE DELETE ON webhook_events FROM nimphy_app;

REVOKE ALL ON FUNCTION nimphy_enforce_subscription_fx_immutability() FROM PUBLIC;
REVOKE ALL ON FUNCTION nimphy_enforce_webhook_event_immutability() FROM PUBLIC;

REVOKE INSERT, UPDATE, DELETE ON recurring_payments FROM nimphy_purge;
REVOKE INSERT, UPDATE, DELETE ON settlement_records FROM nimphy_purge;
REVOKE INSERT, UPDATE, DELETE ON webhook_events FROM nimphy_purge;
