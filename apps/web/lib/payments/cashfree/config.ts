import { PaymentConfigError } from '@nimphy/payments';

export const CASHFREE_PROVIDER_KEY = 'cashfree_upi_autopay' as const;
export const CASHFREE_SANDBOX_BASE_URL = 'https://sandbox.cashfree.com/pg' as const;

export const SUPPORTED_CASHFREE_API_VERSIONS = ['2025-01-01', '2026-01-01'] as const;
export type CashfreeApiVersion = (typeof SUPPORTED_CASHFREE_API_VERSIONS)[number];

export const DEFAULT_CASHFREE_TIMEOUT_MS = 10_000 as const;
/**
 * Explicit ₹1.00 (100 paise) mandate authorization amount used when creating
 * Cashfree UPI AutoPay mandates, with automatic refund enabled by default.
 */
export const DEFAULT_CASHFREE_AUTHORIZATION_AMOUNT_MINOR = 100 as const;

export interface CashfreeSandboxConfig {
  readonly env: 'sandbox';
  readonly baseUrl: typeof CASHFREE_SANDBOX_BASE_URL;
  readonly appId: string;
  readonly secretKey: string;
  readonly apiVersion: CashfreeApiVersion;
  readonly timeoutMs: number;
  readonly authorizationAmountMinor: number;
  readonly authorizationAmountRefund: boolean;
  readonly afaEnabled: boolean;
  readonly allowAnnualUpi: boolean;
}

function requireNonEmptyEnv(env: Record<string, string | undefined>, key: string): string {
  const value = env[key]?.trim();
  if (!value) {
    throw new PaymentConfigError(`Missing required Cashfree configuration: ${key}`, {
      providerKey: CASHFREE_PROVIDER_KEY,
    });
  }
  if (/[\r\n\0]/.test(value)) {
    throw new PaymentConfigError(`Invalid control characters in ${key}`, {
      providerKey: CASHFREE_PROVIDER_KEY,
    });
  }
  return value;
}

function parseOptionalPositiveInt(raw: string | undefined, key: string, fallback: number): number {
  if (raw === undefined || raw.trim() === '') {
    return fallback;
  }
  const parsed = Number(raw.trim());
  if (!Number.isSafeInteger(parsed) || parsed <= 0) {
    throw new PaymentConfigError(`${key} must be a positive safe integer`, {
      providerKey: CASHFREE_PROVIDER_KEY,
    });
  }
  return parsed;
}

function parseOptionalBoolean(raw: string | undefined, key: string, fallback: boolean): boolean {
  if (raw === undefined || raw.trim() === '') {
    return fallback;
  }
  const normalized = raw.trim().toLowerCase();
  if (normalized === 'true') {
    return true;
  }
  if (normalized === 'false') {
    return false;
  }
  throw new PaymentConfigError(`${key} must be "true" or "false"`, {
    providerKey: CASHFREE_PROVIDER_KEY,
  });
}

function isSupportedCashfreeApiVersion(value: string): value is CashfreeApiVersion {
  return (SUPPORTED_CASHFREE_API_VERSIONS as readonly string[]).includes(value);
}

/**
 * Resolves strict sandbox-only Cashfree configuration from server environment variables.
 * Fails closed on missing credentials, missing/unsupported API versions, or any
 * non-sandbox environment value (production is explicitly out of scope for STEP-030).
 */
export function resolveCashfreeSandboxConfig(
  env: Record<string, string | undefined> = process.env,
): CashfreeSandboxConfig {
  const rawEnv = requireNonEmptyEnv(env, 'CASHFREE_ENV').toLowerCase();
  if (rawEnv !== 'sandbox') {
    throw new PaymentConfigError(
      'Cashfree adapter is restricted to CASHFREE_ENV=sandbox; production mode is not enabled in STEP-030',
      { providerKey: CASHFREE_PROVIDER_KEY },
    );
  }

  const appId = requireNonEmptyEnv(env, 'CASHFREE_APP_ID');
  const secretKey = requireNonEmptyEnv(env, 'CASHFREE_SECRET_KEY');
  const apiVersion = requireNonEmptyEnv(env, 'CASHFREE_API_VERSION');

  if (!isSupportedCashfreeApiVersion(apiVersion)) {
    throw new PaymentConfigError(
      `Unsupported CASHFREE_API_VERSION "${apiVersion}"; supported versions: ${SUPPORTED_CASHFREE_API_VERSIONS.join(', ')}`,
      { providerKey: CASHFREE_PROVIDER_KEY },
    );
  }

  const timeoutMs = parseOptionalPositiveInt(
    env.CASHFREE_HTTP_TIMEOUT_MS,
    'CASHFREE_HTTP_TIMEOUT_MS',
    DEFAULT_CASHFREE_TIMEOUT_MS,
  );
  const authorizationAmountMinor = parseOptionalPositiveInt(
    env.CASHFREE_AUTHORIZATION_AMOUNT_MINOR,
    'CASHFREE_AUTHORIZATION_AMOUNT_MINOR',
    DEFAULT_CASHFREE_AUTHORIZATION_AMOUNT_MINOR,
  );
  const authorizationAmountRefund = parseOptionalBoolean(
    env.CASHFREE_AUTHORIZATION_AMOUNT_REFUND,
    'CASHFREE_AUTHORIZATION_AMOUNT_REFUND',
    true,
  );
  const afaEnabled = parseOptionalBoolean(env.CASHFREE_AFA_ENABLED, 'CASHFREE_AFA_ENABLED', false);
  const allowAnnualUpi = parseOptionalBoolean(
    env.CASHFREE_ALLOW_ANNUAL_UPI,
    'CASHFREE_ALLOW_ANNUAL_UPI',
    false,
  );

  return {
    env: 'sandbox',
    baseUrl: CASHFREE_SANDBOX_BASE_URL,
    appId,
    secretKey,
    apiVersion,
    timeoutMs,
    authorizationAmountMinor,
    authorizationAmountRefund,
    afaEnabled,
    allowAnnualUpi,
  };
}
