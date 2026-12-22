-- =============================================================================
-- Migration 008: Subscription-First Commercial Foundation (STEP-025)
-- Authoritative Architecture: docs/architecture/06-database-architecture-and-schema.md
--                             docs/architecture/08-event-schema-and-payment-lifecycle.md §12-16
--                             ADR-028 (Accepted 2026-12-21)
-- =============================================================================

-- -----------------------------------------------------------------------------
-- 1. Subscription Plans (Server-Authoritative Three-Plan Catalogue)
-- -----------------------------------------------------------------------------
CREATE TABLE subscription_plans (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  plan_key text NOT NULL UNIQUE,
  plan_tier text NOT NULL CHECK (plan_tier IN ('free', 'creator', 'publisher')),
  billing_interval text NOT NULL CHECK (billing_interval IN ('permanent', 'monthly', 'annual')),
  display_name text NOT NULL,
  description text NOT NULL,
  is_permanent_free boolean NOT NULL DEFAULT false,
  is_active boolean NOT NULL DEFAULT true,
  pricing_status text NOT NULL DEFAULT 'pending_policy'
    CHECK (pricing_status IN ('pending_policy', 'configured')),
  amount_minor bigint CHECK (amount_minor IS NULL OR amount_minor > 0),
  currency char(3) CHECK (currency IS NULL OR currency ~ '^[A-Z]{3}$'),
  quota_policy_status text NOT NULL DEFAULT 'pending_policy'
    CHECK (quota_policy_status IN ('pending_policy', 'configured')),
  quota_config jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CHECK ((plan_tier = 'free') = (billing_interval = 'permanent')),
  CHECK ((plan_tier = 'free') = is_permanent_free),
  CHECK (NOT is_permanent_free OR (amount_minor IS NULL AND currency IS NULL)),
  CHECK ((amount_minor IS NULL) = (currency IS NULL)),
  CHECK (is_permanent_free OR pricing_status = 'pending_policy' OR (amount_minor IS NOT NULL AND currency IS NOT NULL))
);

INSERT INTO subscription_plans (
  plan_key,
  plan_tier,
  billing_interval,
  display_name,
  description,
  is_permanent_free,
  is_active,
  pricing_status,
  amount_minor,
  currency,
  quota_policy_status
)
VALUES
  (
    'free_permanent',
    'free',
    'permanent',
    'Free',
    'Permanent free tier with meaningful CALCULATE access and configurable calculation limits.',
    true,
    true,
    'configured',
    NULL,
    NULL,
    'pending_policy'
  ),
  (
    'creator_monthly',
    'creator',
    'monthly',
    'Creator',
    'Paid monthly subscription for individual authors and creators.',
    false,
    true,
    'pending_policy',
    NULL,
    NULL,
    'pending_policy'
  ),
  (
    'creator_annual',
    'creator',
    'annual',
    'Creator',
    'Paid annual subscription for individual authors and creators.',
    false,
    true,
    'pending_policy',
    NULL,
    NULL,
    'pending_policy'
  ),
  (
    'publisher_monthly',
    'publisher',
    'monthly',
    'Publisher',
    'Paid monthly subscription for multi-title and publishing workflows.',
    false,
    true,
    'pending_policy',
    NULL,
    NULL,
    'pending_policy'
  ),
  (
    'publisher_annual',
    'publisher',
    'annual',
    'Publisher',
    'Paid annual subscription for multi-title and publishing workflows.',
    false,
    true,
    'pending_policy',
    NULL,
    NULL,
    'pending_policy'
  )
ON CONFLICT (plan_key) DO NOTHING;

-- -----------------------------------------------------------------------------
-- 2. Subscriptions (Provider-Independent Lifecycle Aggregate)
-- -----------------------------------------------------------------------------
CREATE TABLE subscriptions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES app_users(id) ON DELETE RESTRICT,
  plan_id uuid NOT NULL REFERENCES subscription_plans(id) ON DELETE RESTRICT,
  plan_tier text NOT NULL CHECK (plan_tier IN ('creator', 'publisher')),
  billing_interval text NOT NULL CHECK (billing_interval IN ('monthly', 'annual')),
  status text NOT NULL DEFAULT 'CREATED' CHECK (status IN (
    'CREATED',
    'AUTHORIZATION_PENDING',
    'ACTIVE',
    'RENEWAL_DUE',
    'PAST_DUE',
    'RETRY_PENDING',
    'GRACE_PERIOD',
    'CANCELLED_AT_PERIOD_END',
    'CANCELLED_IMMEDIATELY',
    'EXPIRED',
    'SUSPENDED_OR_REVOKED'
  )),
  provider_key text,
  provider_subscription_ref text,
  current_period_start timestamptz,
  current_period_end timestamptz,
  grace_period_ends_at timestamptz,
  cancel_at_period_end boolean NOT NULL DEFAULT false,
  cancelled_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CHECK (current_period_end IS NULL OR current_period_start IS NULL OR current_period_end > current_period_start)
);

CREATE INDEX subscriptions_user_created_idx ON subscriptions (user_id, created_at DESC);

CREATE UNIQUE INDEX subscriptions_one_non_terminal_per_user ON subscriptions (user_id)
  WHERE status IN (
    'CREATED',
    'AUTHORIZATION_PENDING',
    'ACTIVE',
    'RENEWAL_DUE',
    'PAST_DUE',
    'RETRY_PENDING',
    'GRACE_PERIOD',
    'CANCELLED_AT_PERIOD_END'
  );

CREATE UNIQUE INDEX subscriptions_provider_ref_uq ON subscriptions (provider_key, provider_subscription_ref)
  WHERE provider_key IS NOT NULL AND provider_subscription_ref IS NOT NULL;

-- -----------------------------------------------------------------------------
-- 3. Subscription Entitlements (Shared Access Grants)
-- -----------------------------------------------------------------------------
CREATE TABLE subscription_entitlements (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES app_users(id) ON DELETE RESTRICT,
  subscription_id uuid NOT NULL UNIQUE REFERENCES subscriptions(id) ON DELETE RESTRICT,
  plan_tier text NOT NULL CHECK (plan_tier IN ('creator', 'publisher')),
  status text NOT NULL CHECK (status IN ('active', 'revoked', 'expired')),
  capabilities jsonb NOT NULL DEFAULT '[]'::jsonb,
  revoke_reason text CHECK (
    revoke_reason IS NULL OR revoke_reason IN (
      'refund',
      'reversal',
      'mandate_revoked',
      'cancelled',
      'account_deleted',
      'operator'
    )
  ),
  granted_at timestamptz NOT NULL DEFAULT now(),
  expires_at timestamptz,
  revoked_at timestamptz,
  CHECK ((status = 'revoked') = (revoked_at IS NOT NULL)),
  CHECK ((status = 'revoked') = (revoke_reason IS NOT NULL))
);

CREATE INDEX subscription_entitlements_user_active_idx ON subscription_entitlements (user_id)
  WHERE status = 'active';

-- -----------------------------------------------------------------------------
-- 4. Least-Privilege Role Grants & Revocations
-- -----------------------------------------------------------------------------
GRANT SELECT ON subscription_plans TO nimphy_app;
REVOKE INSERT, UPDATE, DELETE ON subscription_plans FROM nimphy_app;

GRANT SELECT, INSERT, UPDATE ON subscriptions TO nimphy_app;
REVOKE DELETE ON subscriptions FROM nimphy_app;

GRANT SELECT, INSERT, UPDATE ON subscription_entitlements TO nimphy_app;
REVOKE DELETE ON subscription_entitlements FROM nimphy_app;

REVOKE INSERT, UPDATE, DELETE ON subscription_plans FROM nimphy_purge;
REVOKE INSERT, UPDATE, DELETE ON subscriptions FROM nimphy_purge;
REVOKE INSERT, UPDATE, DELETE ON subscription_entitlements FROM nimphy_purge;
