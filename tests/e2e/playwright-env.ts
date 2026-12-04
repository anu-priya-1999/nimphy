import type { PlaywrightTestConfig } from '@playwright/test';
import { devices } from '@playwright/test';

export type EnvRecord = Record<string, string | undefined>;

/**
 * Resolves and validates the dedicated PostgreSQL connection string for
 * Playwright E2E tests. Requires `E2E_DATABASE_URL` to point explicitly to
 * the `nimphy_e2e` database and never falls back to `DATABASE_URL` or
 * `nimphy_dev`.
 */
export function resolveE2eDatabaseUrl(env: EnvRecord = process.env): string {
  const rawUrl = env.E2E_DATABASE_URL?.trim();
  if (!rawUrl) {
    throw new Error(
      'E2E_DATABASE_URL environment variable is required for Playwright E2E tests and must point to the nimphy_e2e database (never falls back to DATABASE_URL or nimphy_dev).',
    );
  }

  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    throw new Error(
      'E2E_DATABASE_URL must be a valid PostgreSQL connection URL (postgres:// or postgresql://) targeting nimphy_e2e.',
    );
  }

  if (parsed.protocol !== 'postgres:' && parsed.protocol !== 'postgresql:') {
    throw new Error(
      'E2E_DATABASE_URL must use the postgres:// or postgresql:// scheme and target nimphy_e2e.',
    );
  }

  const dbName = parsed.pathname.replace(/^\/+/, '');
  if (!dbName) {
    throw new Error('E2E_DATABASE_URL must specify the target database name "nimphy_e2e".');
  }

  if (dbName === 'nimphy_dev') {
    throw new Error(
      'Refusing to run Playwright E2E tests against nimphy_dev. E2E_DATABASE_URL must target nimphy_e2e.',
    );
  }

  if (dbName !== 'nimphy_e2e') {
    throw new Error(
      `E2E_DATABASE_URL must target the "nimphy_e2e" database (received "${dbName}").`,
    );
  }

  return rawUrl;
}

/**
 * Builds the environment map passed to Playwright's managed Next.js webServer,
 * preserving existing process environment variables (such as PATH, Clerk keys,
 * and CSRF_SECRET) while injecting `DATABASE_URL` from `E2E_DATABASE_URL` and
 * aligning `APP_BASE_URL` with the managed server origin when provided.
 */
export function buildWebServerEnv(
  env: EnvRecord,
  e2eDatabaseUrl: string,
  appBaseUrl?: string,
): Record<string, string> {
  const webServerEnv: Record<string, string> = {};

  for (const [key, value] of Object.entries(env)) {
    if (typeof value !== 'string') {
      continue;
    }
    const upperKey = key.toUpperCase();
    // Strip any case-insensitive DATABASE_URL key (notably on Windows) before injecting E2E_DATABASE_URL.
    if (upperKey === 'DATABASE_URL') {
      continue;
    }
    // Strip any case-insensitive APP_BASE_URL key when aligning the managed webServer origin.
    if (appBaseUrl && upperKey === 'APP_BASE_URL') {
      continue;
    }
    webServerEnv[key] = value;
  }

  webServerEnv.DATABASE_URL = e2eDatabaseUrl;
  if (appBaseUrl) {
    webServerEnv.APP_BASE_URL = appBaseUrl;
  }
  return webServerEnv;
}

/**
 * Constructs the Playwright configuration. When Playwright manages its own
 * Next.js `webServer`, `E2E_DATABASE_URL` is required, validated for
 * `nimphy_e2e`, and injected as `DATABASE_URL`. When `E2E_BASE_URL` selects an
 * external server, Playwright disables its managed `webServer` and does not
 * inject `E2E_DATABASE_URL` into that external server; that external server's
 * database configuration must independently target `nimphy_e2e`.
 */
export function createPlaywrightConfig(env: EnvRecord = process.env): PlaywrightTestConfig {
  const e2ePort = env.E2E_PORT?.trim() || '3100';
  const externalBaseUrl = env.E2E_BASE_URL?.trim();
  const baseURL = externalBaseUrl || `http://localhost:${e2ePort}`;

  const webServer = externalBaseUrl
    ? undefined
    : {
        command: `pnpm --filter @nimphy/web exec next dev --port ${e2ePort}`,
        url: baseURL,
        reuseExistingServer: false,
        timeout: 120_000,
        env: buildWebServerEnv(env, resolveE2eDatabaseUrl(env), baseURL),
      };

  return {
    testDir: './tests/e2e',
    timeout: 60_000,
    expect: {
      timeout: 30_000,
    },
    fullyParallel: false,
    forbidOnly: Boolean(env.CI),
    retries: env.CI ? 1 : 0,
    workers: 1,
    reporter: 'list',
    use: {
      baseURL,
      trace: 'on-first-retry',
    },
    projects: [
      {
        name: 'clerk-setup',
        testMatch: /clerk\.setup\.ts/,
      },
      {
        name: 'chromium',
        dependencies: ['clerk-setup'],
        testIgnore: /clerk\.setup\.ts/,
        use: {
          ...devices['Desktop Chrome'],
        },
      },
    ],
    webServer,
  };
}
