import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { resolveBootstrapConfig } from '../scripts/db-bootstrap.mjs';
import {
  migrate,
  resolveMigrationDatabaseUrl,
  runCli as runMigrateCli,
  sanitizeErrorMessage,
} from '../scripts/db-migrate.mjs';
import {
  buildWebServerEnv,
  createPlaywrightConfig,
  resolveE2eDatabaseUrl,
} from './e2e/playwright-env';

const createDatabasePoolMock = vi.fn();

vi.mock('@nimphy/persistence', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@nimphy/persistence')>();
  return {
    ...actual,
    createDatabasePool: (...args: unknown[]) => createDatabasePoolMock(...args),
  };
});

describe('Database Connection Identity Separation', () => {
  const originalEnv = { ...process.env };

  afterEach(() => {
    process.env = { ...originalEnv };
    createDatabasePoolMock.mockReset();
    vi.restoreAllMocks();
    vi.resetModules();
  });

  describe('Application runtime connection (apps/web/lib/db/server-db.ts)', () => {
    it('uses DATABASE_URL and activates only the nimphy_app role', async () => {
      const appPool = { query: vi.fn(), end: vi.fn() };
      createDatabasePoolMock.mockReturnValue(appPool);

      process.env.DATABASE_URL =
        'postgresql://nimphy_app_login:app-secret-1234@localhost:5432/nimphy_dev';
      process.env.MIGRATION_DATABASE_URL =
        'postgresql://nimphy_migrator_login:migrator-secret-1234@localhost:5432/nimphy_dev';
      process.env.DBA_DATABASE_URL =
        'postgresql://postgres:dba-secret-1234@localhost:5432/nimphy_dev';

      const { getServerDatabasePool } = await import('../apps/web/lib/db/server-db');
      const pool = getServerDatabasePool();

      expect(pool).toBe(appPool);
      expect(createDatabasePoolMock).toHaveBeenCalledTimes(1);
      expect(createDatabasePoolMock).toHaveBeenCalledWith({
        connectionString: 'postgresql://nimphy_app_login:app-secret-1234@localhost:5432/nimphy_dev',
        role: 'nimphy_app',
      });
    });

    it('fails safely when DATABASE_URL is missing even if MIGRATION_DATABASE_URL or DBA_DATABASE_URL are set', async () => {
      delete process.env.DATABASE_URL;
      process.env.MIGRATION_DATABASE_URL =
        'postgresql://nimphy_migrator_login:migrator-secret-1234@localhost:5432/nimphy_dev';
      process.env.DBA_DATABASE_URL =
        'postgresql://postgres:dba-secret-1234@localhost:5432/nimphy_dev';

      const { getServerDatabasePool } = await import('../apps/web/lib/db/server-db');

      expect(() => getServerDatabasePool()).toThrow(
        'DATABASE_URL environment variable is not configured',
      );
      expect(createDatabasePoolMock).not.toHaveBeenCalled();
    });
  });

  describe('Migration connection (scripts/db-migrate.mjs)', () => {
    it('requires MIGRATION_DATABASE_URL and never falls back to DATABASE_URL or DBA_DATABASE_URL', () => {
      expect(() =>
        resolveMigrationDatabaseUrl({
          DATABASE_URL: 'postgresql://nimphy_app_login:app-secret-1234@localhost:5432/nimphy_dev',
          DBA_DATABASE_URL: 'postgresql://postgres:dba-secret-1234@localhost:5432/nimphy_dev',
        }),
      ).toThrow(
        /MIGRATION_DATABASE_URL environment variable is required \(never falls back to DATABASE_URL\)/,
      );
    });

    it('accepts a valid MIGRATION_DATABASE_URL', () => {
      const url =
        'postgresql://nimphy_migrator_login:migrator-secret-1234@localhost:5432/nimphy_dev';
      expect(resolveMigrationDatabaseUrl({ MIGRATION_DATABASE_URL: `  ${url}  ` })).toBe(url);
    });

    it('rejects malformed or incomplete MIGRATION_DATABASE_URL without leaking secrets', () => {
      expect(() =>
        resolveMigrationDatabaseUrl({
          MIGRATION_DATABASE_URL:
            'mysql://nimphy_migrator_login:super-secret@localhost:3306/nimphy_dev',
        }),
      ).toThrow(/postgres:\/\/ or postgresql:\/\//);

      try {
        resolveMigrationDatabaseUrl({
          MIGRATION_DATABASE_URL:
            'postgresql://nimphy_migrator_login:super-secret-pw@localhost:5432/',
        });
        expect.unreachable('Expected error for missing database name');
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        expect(msg).toMatch(/must specify a target database name/);
        expect(msg).not.toContain('super-secret-pw');
      }
    });

    it('runCli exits with a safe error when MIGRATION_DATABASE_URL is missing', async () => {
      const errSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
      const exitSpy = vi.spyOn(process, 'exit').mockImplementation((() => undefined) as never);

      await runMigrateCli({
        DATABASE_URL: 'postgresql://nimphy_app_login:app-secret-1234@localhost:5432/nimphy_dev',
      });

      expect(exitSpy).toHaveBeenCalledWith(1);
      expect(errSpy).toHaveBeenCalledWith(
        expect.stringContaining('MIGRATION_DATABASE_URL environment variable is required'),
      );
      expect(errSpy.mock.calls[0]?.[0]).not.toContain('app-secret-1234');
    });

    it('retains SET ROLE nimphy_migrator, role verification, and advisory locking by default', async () => {
      const executedQueries: Array<{ sql: string; params?: unknown[] }> = [];
      let released = false;
      let ended = false;

      class FakePool {
        async connect() {
          return {
            async query(sql: string, params?: unknown[]) {
              executedQueries.push({ sql, params });
              if (sql === 'SELECT current_user;') {
                return { rows: [{ current_user: 'nimphy_migrator' }] };
              }
              return { rows: [] };
            },
            release() {
              released = true;
            },
          };
        }
        async end() {
          ended = true;
        }
      }

      const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'nimphy-migrate-test-'));
      try {
        const report = await migrate(
          'postgresql://nimphy_migrator_login:secret@localhost:5432/nimphy_dev',
          tempDir,
          { Pool: FakePool },
        );

        expect(report.total).toBe(0);
        expect(executedQueries[0]?.sql).toBe('SET ROLE "nimphy_migrator";');
        expect(executedQueries[1]?.sql).toBe('SELECT current_user;');
        expect(executedQueries[2]?.sql).toBe('SELECT pg_advisory_lock($1, $2);');
        expect(executedQueries.some((q) => q.sql === 'SELECT pg_advisory_unlock($1, $2);')).toBe(
          true,
        );
        expect(executedQueries.some((q) => q.sql === 'RESET ROLE;')).toBe(true);
        expect(released).toBe(true);
        expect(ended).toBe(true);
      } finally {
        fs.rmSync(tempDir, { recursive: true, force: true });
      }
    });

    it('fails closed when role verification does not match nimphy_migrator', async () => {
      class FakePool {
        async connect() {
          return {
            async query(sql: string) {
              if (sql === 'SELECT current_user;') {
                return { rows: [{ current_user: 'nimphy_app' }] };
              }
              return { rows: [] };
            },
            release() {},
          };
        }
        async end() {}
      }

      const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'nimphy-migrate-fail-'));
      try {
        await expect(
          migrate('postgresql://nimphy_migrator_login:secret@localhost:5432/nimphy_dev', tempDir, {
            Pool: FakePool,
          }),
        ).rejects.toThrow(
          /Role switch verification failed: expected current_user "nimphy_migrator", got "nimphy_app"/,
        );
      } finally {
        fs.rmSync(tempDir, { recursive: true, force: true });
      }
    });

    it('sanitizes PostgreSQL credentials in migration errors', () => {
      const sanitized = sanitizeErrorMessage(
        'connect failed for postgresql://nimphy_migrator_login:top-secret-pw@localhost:5432/nimphy_dev',
      );
      expect(sanitized).toContain('postgresql://[REDACTED]:[REDACTED]@localhost:5432/nimphy_dev');
      expect(sanitized).not.toContain('top-secret-pw');
    });
  });

  describe('Administrative connection separation & env template', () => {
    it('keeps DBA_DATABASE_URL separate from DATABASE_URL and MIGRATION_DATABASE_URL', () => {
      expect(() =>
        resolveBootstrapConfig({
          DATABASE_URL: 'postgresql://nimphy_app_login:app-secret-1234@localhost:5432/nimphy_dev',
          MIGRATION_DATABASE_URL:
            'postgresql://nimphy_migrator_login:migrator-secret-1234@localhost:5432/nimphy_dev',
          NIMPHY_MIGRATOR_PASSWORD: 'migrator-unique-secret-1234',
          NIMPHY_APP_PASSWORD: 'app-unique-secret-5678',
          NIMPHY_PURGE_PASSWORD: 'purge-unique-secret-9012',
          NIMPHY_OPERATOR_PASSWORD: 'operator-unique-secret-3456',
        }),
      ).toThrow(
        /DBA_DATABASE_URL environment variable is required \(never falls back to DATABASE_URL\)/,
      );
    });

    it('documents all four confirmed connection contracts in .env.example without postgres:dev for app', () => {
      const envExample = fs.readFileSync(path.resolve(__dirname, '../.env.example'), 'utf8');
      expect(envExample).toContain('DATABASE_URL="postgresql://nimphy_app_login:');
      expect(envExample).toContain('E2E_DATABASE_URL="postgresql://nimphy_app_login:');
      expect(envExample).toContain('nimphy_e2e');
      expect(envExample).toContain('MIGRATION_DATABASE_URL="postgresql://nimphy_migrator_login:');
      expect(envExample).toContain('DBA_DATABASE_URL="postgresql://postgres:');
      expect(envExample).not.toContain('postgres:dev');
    });

    it('wires ephemeral 32-byte hex credentials and DBA_DATABASE_URL for bootstrap in .github/workflows/ci.yml', () => {
      const ciYaml = fs.readFileSync(
        path.resolve(__dirname, '../.github/workflows/ci.yml'),
        'utf8',
      );
      const dbJobIndex = ciYaml.indexOf('  database-integration:');
      expect(dbJobIndex).toBeGreaterThan(-1);
      const dbJob = ciYaml.slice(dbJobIndex);

      expect(dbJob).toMatch(
        /matrix:\s+include:\s+-\s*pg-version:\s*'18\.6'\s+lane:\s*primary[\s\S]*?services:/,
      );
      expect(dbJob).toMatch(
        /matrix:\s+include:[\s\S]*?-\s*pg-version:\s*'16\.16'\s+lane:\s*compatibility[\s\S]*?services:/,
      );
      expect(dbJob).toMatch(
        /services:\s+postgres:\s+image:\s*postgres:\$\{\{\s*matrix\.pg-version\s*\}\}/,
      );

      expect(dbJob).toContain('NIMPHY_MIGRATOR_PASSWORD');
      expect(dbJob).toContain('NIMPHY_APP_PASSWORD');
      expect(dbJob).toContain('NIMPHY_PURGE_PASSWORD');
      expect(dbJob).toContain('NIMPHY_OPERATOR_PASSWORD');
      expect(dbJob).toContain('randomBytes(32).toString("hex")');
      expect(dbJob).toContain('::add-mask::');
      expect(dbJob).toContain('GITHUB_ENV');

      expect(dbJob).toMatch(
        /Bootstrap PostgreSQL \$\{\{\s*matrix\.pg-version\s*\}\} cluster and database[\s\S]*?DBA_DATABASE_URL:\s*postgresql:\/\/postgres:dev@localhost:5432\/nimphy_test[\s\S]*?run:\s*pnpm db:bootstrap/,
      );
      expect(dbJob).toMatch(
        /Run database migrations on empty PostgreSQL \$\{\{\s*matrix\.pg-version\s*\}\} database\s+run:\s*\|\s+: "\$\{NIMPHY_MIGRATOR_PASSWORD:\?[^"}]*\}"\s+MIGRATION_DATABASE_URL="postgresql:\/\/nimphy_migrator_login:\$\{NIMPHY_MIGRATOR_PASSWORD\}@localhost:5432\/nimphy_test" pnpm db:migrate/,
      );
      expect(dbJob).not.toContain('${{ env.NIMPHY_MIGRATOR_PASSWORD }}');
      expect(dbJob).toMatch(
        /Finalize Rule Pack publisher ownership and grants \(ADR-026\)[\s\S]*?DBA_DATABASE_URL:\s*postgresql:\/\/postgres:dev@localhost:5432\/nimphy_test[\s\S]*?run:\s*pnpm db:finalize-rule-publisher/,
      );
      expect(dbJob).toMatch(
        /Run PostgreSQL integration, constraint, and immutability tests[\s\S]*?DATABASE_URL:\s*postgresql:\/\/postgres:dev@localhost:5432\/nimphy_test[\s\S]*?run:\s*pnpm test:db/,
      );
    });
  });

  describe('Playwright E2E database isolation (tests/e2e/playwright-env.ts)', () => {
    it('fails closed when E2E_DATABASE_URL is missing even if DATABASE_URL targets nimphy_dev', () => {
      expect(() =>
        resolveE2eDatabaseUrl({
          DATABASE_URL: 'postgresql://nimphy_app_login:app-secret-1234@localhost:5432/nimphy_dev',
        }),
      ).toThrow(/E2E_DATABASE_URL environment variable is required/);

      expect(() =>
        createPlaywrightConfig({
          DATABASE_URL: 'postgresql://nimphy_app_login:app-secret-1234@localhost:5432/nimphy_dev',
        }),
      ).toThrow(/E2E_DATABASE_URL environment variable is required/);
    });

    it('rejects E2E_DATABASE_URL targeting nimphy_dev or any database other than nimphy_e2e', () => {
      expect(() =>
        resolveE2eDatabaseUrl({
          E2E_DATABASE_URL:
            'postgresql://nimphy_app_login:e2e-secret-1234@localhost:5432/nimphy_dev',
        }),
      ).toThrow(/Refusing to run Playwright E2E tests against nimphy_dev/);

      try {
        resolveE2eDatabaseUrl({
          E2E_DATABASE_URL: 'postgresql://nimphy_app_login:super-secret-pw@localhost:5432/other_db',
        });
        expect.unreachable('Expected error for non-nimphy_e2e database');
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        expect(msg).toContain('nimphy_e2e');
        expect(msg).not.toContain('super-secret-pw');
      }
    });

    it('accepts a valid E2E_DATABASE_URL targeting nimphy_e2e', () => {
      const e2eUrl = 'postgresql://nimphy_app_login:e2e-secret-1234@localhost:5432/nimphy_e2e';
      expect(resolveE2eDatabaseUrl({ E2E_DATABASE_URL: `  ${e2eUrl}  ` })).toBe(e2eUrl);
    });

    it('injects E2E_DATABASE_URL as DATABASE_URL into Playwright managed webServer while preserving other env vars', () => {
      const devUrl = 'postgresql://nimphy_app_login:dev-secret-1234@localhost:5432/nimphy_dev';
      const e2eUrl = 'postgresql://nimphy_app_login:e2e-secret-1234@localhost:5432/nimphy_e2e';

      const config = createPlaywrightConfig({
        DATABASE_URL: devUrl,
        E2E_DATABASE_URL: e2eUrl,
        APP_BASE_URL: 'http://localhost:3000',
        E2E_CLERK_USER_EMAIL: 'e2e@example.com',
        E2E_CLERK_USER_PASSWORD: 'clerk-password',
        CSRF_SECRET: 'csrf-secret-value',
        PATH: 'C:\\Windows\\System32',
      });

      expect(config.use?.baseURL).toBe('http://localhost:3100');
      expect(config.use?.trace).toBe('on-first-retry');
      expect((config as Record<string, unknown>).baseURL).toBeUndefined();
      expect((config as Record<string, unknown>).trace).toBeUndefined();
      expect(Array.isArray(config.webServer)).toBe(false);
      const webServer = config.webServer as Exclude<typeof config.webServer, unknown[] | undefined>;
      expect(webServer).toBeDefined();
      expect(webServer.reuseExistingServer).toBe(false);
      expect(webServer.command).toContain('--port 3100');
      expect(webServer.env?.DATABASE_URL).toBe(e2eUrl);
      expect(webServer.env?.APP_BASE_URL).toBe('http://localhost:3100');
      expect(webServer.env?.E2E_CLERK_USER_EMAIL).toBe('e2e@example.com');
      expect(webServer.env?.E2E_CLERK_USER_PASSWORD).toBe('clerk-password');
      expect(webServer.env?.CSRF_SECRET).toBe('csrf-secret-value');
      expect(webServer.env?.PATH).toBe('C:\\Windows\\System32');

      // Case-insensitive Windows DATABASE_URL and APP_BASE_URL keys are replaced cleanly.
      const builtEnv = buildWebServerEnv(
        {
          database_url: devUrl,
          app_base_url: 'http://localhost:3000',
          Path: 'C:\\Windows',
        },
        e2eUrl,
        'http://localhost:3100',
      );
      expect(builtEnv.DATABASE_URL).toBe(e2eUrl);
      expect(builtEnv.database_url).toBeUndefined();
      expect(builtEnv.APP_BASE_URL).toBe('http://localhost:3100');
      expect(builtEnv.app_base_url).toBeUndefined();
      expect(builtEnv.Path).toBe('C:\\Windows');
    });

    it('treats E2E_BASE_URL strictly as the HTTP application URL without selecting a database', () => {
      const config = createPlaywrightConfig({
        E2E_BASE_URL: 'http://127.0.0.1:4100',
      });

      expect(config.use?.baseURL).toBe('http://127.0.0.1:4100');
      expect(config.webServer).toBeUndefined();
    });

    it('keeps ordinary development runtime using DATABASE_URL (nimphy_dev) even when E2E_DATABASE_URL is set', async () => {
      const devPool = { query: vi.fn(), end: vi.fn() };
      createDatabasePoolMock.mockReturnValue(devPool);

      process.env.DATABASE_URL =
        'postgresql://nimphy_app_login:dev-secret-1234@localhost:5432/nimphy_dev';
      process.env.E2E_DATABASE_URL =
        'postgresql://nimphy_app_login:e2e-secret-1234@localhost:5432/nimphy_e2e';

      const { getServerDatabasePool } = await import('../apps/web/lib/db/server-db');
      const pool = getServerDatabasePool();

      expect(pool).toBe(devPool);
      expect(createDatabasePoolMock).toHaveBeenCalledTimes(1);
      expect(createDatabasePoolMock).toHaveBeenCalledWith({
        connectionString: 'postgresql://nimphy_app_login:dev-secret-1234@localhost:5432/nimphy_dev',
        role: 'nimphy_app',
      });
    });
  });
});
