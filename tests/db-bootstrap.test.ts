import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import {
  bootstrap,
  FUNCTIONAL_ROLES,
  loadCanonicalBootstrapSql,
  resolveBootstrapConfig,
  runCli,
  sanitizeBootstrapError,
  SERVICE_LOGIN_SPECS,
} from '../scripts/db-bootstrap.mjs';

const VALID_ENV = {
  DBA_DATABASE_URL: 'postgresql://dba_admin:super-secret-dba-pw@db.internal:5432/nimphy_prod',
  NIMPHY_MIGRATOR_PASSWORD: 'migrator-unique-secret-1234',
  NIMPHY_APP_PASSWORD: 'app-unique-secret-5678',
  NIMPHY_PURGE_PASSWORD: 'purge-unique-secret-9012',
  NIMPHY_OPERATOR_PASSWORD: 'operator-unique-secret-3456',
};

describe('Canonical PostgreSQL Bootstrap (scripts/db-bootstrap.mjs)', () => {
  describe('resolveBootstrapConfig — credential and configuration validation', () => {
    it('accepts valid DBA_DATABASE_URL and 4 distinct >=12-char passwords', () => {
      const cfg = resolveBootstrapConfig(VALID_ENV);
      expect(cfg.targetDatabase).toBe('nimphy_prod');
      expect(cfg.targetHost).toBe('db.internal');
      expect(cfg.policy).toBe('fail_closed');
      expect(cfg.credentials).toHaveLength(4);
      expect(cfg.credentials.map((c) => c.loginRole)).toEqual([
        'nimphy_migrator_login',
        'nimphy_app_login',
        'nimphy_purge_login',
        'nimphy_operator_login',
      ]);
      expect(cfg.secretsToRedact).toContain('super-secret-dba-pw');
      expect(cfg.secretsToRedact).toContain(VALID_ENV.NIMPHY_APP_PASSWORD);
    });

    it('requires DBA_DATABASE_URL and never falls back to DATABASE_URL', () => {
      expect(() =>
        resolveBootstrapConfig({
          DATABASE_URL: 'postgres://nimphy_app_login:app-pw-123456@localhost:5432/nimphy_dev',
          NIMPHY_MIGRATOR_PASSWORD: VALID_ENV.NIMPHY_MIGRATOR_PASSWORD,
          NIMPHY_APP_PASSWORD: VALID_ENV.NIMPHY_APP_PASSWORD,
          NIMPHY_PURGE_PASSWORD: VALID_ENV.NIMPHY_PURGE_PASSWORD,
          NIMPHY_OPERATOR_PASSWORD: VALID_ENV.NIMPHY_OPERATOR_PASSWORD,
        }),
      ).toThrow(
        /DBA_DATABASE_URL environment variable is required \(never falls back to DATABASE_URL\)/,
      );
    });

    it('fails closed when DBA_DATABASE_URL is missing, invalid, or lacks a database name', () => {
      expect(() => resolveBootstrapConfig({ ...VALID_ENV, DBA_DATABASE_URL: '' })).toThrow(
        /DBA_DATABASE_URL environment variable is required/,
      );
      expect(() => resolveBootstrapConfig({ ...VALID_ENV, DBA_DATABASE_URL: 'not-a-url' })).toThrow(
        /DBA_DATABASE_URL is not a valid PostgreSQL connection URL/,
      );
      expect(() =>
        resolveBootstrapConfig({ ...VALID_ENV, DBA_DATABASE_URL: 'mysql://u:p@host:3306/db' }),
      ).toThrow(/postgres:\/\/ or postgresql:\/\//);
      expect(() =>
        resolveBootstrapConfig({
          ...VALID_ENV,
          DBA_DATABASE_URL: 'postgresql://u:p@localhost:5432/',
        }),
      ).toThrow(/must specify a target database name/);
    });

    it.each(SERVICE_LOGIN_SPECS.map((s) => s.envVar))(
      'fails closed when %s is missing, empty, too short, or contains NUL',
      (envVar) => {
        const missingEnv = { ...VALID_ENV };
        delete missingEnv[envVar as keyof typeof VALID_ENV];
        expect(() => resolveBootstrapConfig(missingEnv)).toThrow(
          new RegExp(`${envVar} is required`),
        );

        expect(() => resolveBootstrapConfig({ ...VALID_ENV, [envVar]: '   ' })).toThrow(
          new RegExp(`${envVar} is required`),
        );

        expect(() => resolveBootstrapConfig({ ...VALID_ENV, [envVar]: 'short_pw' })).toThrow(
          /at least 12 characters/,
        );

        expect(() =>
          resolveBootstrapConfig({ ...VALID_ENV, [envVar]: 'valid_prefix_\0_suffix' }),
        ).toThrow(/NUL characters/);
      },
    );

    it('rejects legacy hard-coded placeholder passwords', () => {
      expect(() =>
        resolveBootstrapConfig({
          ...VALID_ENV,
          NIMPHY_MIGRATOR_PASSWORD: 'migrator_pwd',
        }),
      ).toThrow(/weak or default placeholder/);
    });

    it('rejects duplicate passwords shared across service login principals', () => {
      expect(() =>
        resolveBootstrapConfig({
          ...VALID_ENV,
          NIMPHY_APP_PASSWORD: VALID_ENV.NIMPHY_MIGRATOR_PASSWORD,
        }),
      ).toThrow(/must be distinct/);
    });

    it('rejects invalid NIMPHY_BOOTSTRAP_POLICY values', () => {
      expect(() =>
        resolveBootstrapConfig({
          ...VALID_ENV,
          NIMPHY_BOOTSTRAP_POLICY: 'permissive',
        }),
      ).toThrow(/invalid NIMPHY_BOOTSTRAP_POLICY/);
    });
  });

  describe('sanitizeBootstrapError — password and URL redaction', () => {
    it('redacts full postgresql URLs, password= clauses, JSON passwords, and literal secrets', () => {
      const msg =
        'connect failed for postgresql://dba_admin:super-secret@db.internal:5432/nimphy_prod?sslmode=require ' +
        'with password=\'inline-secret\' and {"password": "json-secret"} and raw leaked_token_xyz';
      const sanitized = sanitizeBootstrapError(msg, ['leaked_token_xyz']);

      expect(sanitized).not.toContain('super-secret');
      expect(sanitized).not.toContain('dba_admin');
      expect(sanitized).not.toContain('db.internal:5432/nimphy_prod');
      expect(sanitized).not.toContain('inline-secret');
      expect(sanitized).not.toContain('json-secret');
      expect(sanitized).not.toContain('leaked_token_xyz');
      expect(sanitized).toContain('postgresql://[REDACTED]');
    });
  });

  describe('loadCanonicalBootstrapSql — canonical SQL invariants & single source of truth', () => {
    it('loads bootstrap.sql with all 5 functional roles, 4 service logins, INHERIT FALSE SET TRUE, and drift audits', () => {
      const { sql, clusterRolesSql, databaseSchemaSql } = loadCanonicalBootstrapSql();
      expect(sql).toContain(clusterRolesSql);
      expect(sql).toContain(databaseSchemaSql);

      for (const role of FUNCTIONAL_ROLES) {
        expect(clusterRolesSql).toContain(role);
      }
      for (const spec of SERVICE_LOGIN_SPECS) {
        expect(clusterRolesSql).toContain(spec.loginRole);
        expect(clusterRolesSql).toContain(spec.passwordSetting);
      }
      expect(clusterRolesSql).toContain('nimphy.bootstrap_provision_logins');
      expect(clusterRolesSql).toContain('nimphy_rule_publisher must have zero members');
      expect(clusterRolesSql).toContain('inherit_option');
      expect(clusterRolesSql).toContain('set_option');
      expect(clusterRolesSql).toContain('WITH RECURSIVE login_memberships');
      expect(databaseSchemaSql).toContain('ALTER SCHEMA public OWNER TO nimphy_migrator');
      expect(databaseSchemaSql).toContain('REVOKE CREATE ON SCHEMA public FROM PUBLIC');
      expect(databaseSchemaSql).toContain(
        'GRANT CONNECT, CREATE ON DATABASE %I TO nimphy_migrator',
      );
    });

    it('keeps scripts/db-bootstrap.mjs and bootstrap.ts free of duplicated provisioning SQL and hard-coded passwords', () => {
      const sqlPath = path.resolve(__dirname, '../packages/persistence/scripts/bootstrap.sql');
      const scriptPath = path.resolve(__dirname, '../scripts/db-bootstrap.mjs');
      const tsBootstrapPath = path.resolve(
        __dirname,
        '../packages/persistence/src/migrations/bootstrap.ts',
      );
      const sqlContent = fs.readFileSync(sqlPath, 'utf8');
      const scriptContent = fs.readFileSync(scriptPath, 'utf8');
      const tsBootstrapContent = fs.readFileSync(tsBootstrapPath, 'utf8');

      expect(sqlContent).not.toMatch(/PASSWORD\s+'[^']+'/i);
      expect(scriptContent).not.toMatch(/\bCREATE\s+ROLE\b/i);
      expect(scriptContent).not.toMatch(/\bALTER\s+ROLE\b/i);
      expect(scriptContent).not.toMatch(/\bGRANT\s+/i);
      expect(scriptContent).not.toMatch(/\bALTER\s+SCHEMA\b/i);
      expect(scriptContent).not.toMatch(/\bREVOKE\s+CREATE\b/i);

      expect(tsBootstrapContent).not.toMatch(/\bALTER\s+SCHEMA\b/i);
      expect(tsBootstrapContent).not.toMatch(/\bGRANT\s+CONNECT,\s*CREATE\s+ON\s+DATABASE\b/i);
    });
  });

  describe('bootstrap & runCli — privilege gate, execution, and lifecycle', () => {
    it('executes parameterized set_config and canonical bootstrap.sql in one SUPERUSER transaction', async () => {
      const executedQueries: Array<{ sql: string; params?: unknown[] }> = [];
      let released = false;
      let ended = false;

      class FakePool {
        async connect() {
          return {
            async query(sql: string, params?: unknown[]) {
              executedQueries.push({ sql, params });
              if (sql.includes('SELECT rolsuper, rolcreaterole')) {
                return { rows: [{ rolsuper: true, rolcreaterole: true }] };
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

      const cfg = resolveBootstrapConfig(VALID_ENV);
      await bootstrap(cfg, { Pool: FakePool });

      expect(released).toBe(true);
      expect(ended).toBe(true);
      expect(executedQueries[0]?.sql).toBe('BEGIN');
      expect(executedQueries[executedQueries.length - 1]?.sql).toBe('COMMIT');

      const configCall = executedQueries.find(
        (q) =>
          Array.isArray(q.params) &&
          q.sql.includes("set_config('nimphy.bootstrap_provision_logins'"),
      );
      expect(configCall).toBeDefined();
      expect(configCall?.params).toEqual([
        'fail_closed',
        VALID_ENV.NIMPHY_MIGRATOR_PASSWORD,
        VALID_ENV.NIMPHY_APP_PASSWORD,
        VALID_ENV.NIMPHY_PURGE_PASSWORD,
        VALID_ENV.NIMPHY_OPERATOR_PASSWORD,
      ]);
      for (const secret of cfg.secretsToRedact) {
        expect(configCall?.sql).not.toContain(secret);
      }

      const canonicalExec = executedQueries.find((q) =>
        q.sql.includes('nimphy_rule_publisher must have zero members'),
      );
      expect(canonicalExec).toBeDefined();
      expect(canonicalExec?.sql).toContain('ALTER SCHEMA public OWNER TO nimphy_migrator');
    });

    it('rejects CREATEROLE-only administrative connections before any provisioning SQL runs', async () => {
      const executedSql: string[] = [];
      class FakePool {
        async connect() {
          return {
            async query(sql: string) {
              executedSql.push(sql);
              if (sql.includes('SELECT rolsuper, rolcreaterole')) {
                return { rows: [{ rolsuper: false, rolcreaterole: true }] };
              }
              return { rows: [] };
            },
            release() {},
          };
        }
        async end() {}
      }

      const cfg = resolveBootstrapConfig(VALID_ENV);
      await expect(bootstrap(cfg, { Pool: FakePool })).rejects.toThrow(
        /requires PostgreSQL SUPERUSER privileges.*CREATEROLE-only connections are rejected/,
      );
      expect(executedSql).toContain('ROLLBACK');
      expect(executedSql).not.toContain('COMMIT');
      expect(executedSql.some((s) => s.includes('set_config'))).toBe(false);
      expect(executedSql.some((s) => s.includes('CREATE ROLE'))).toBe(false);
    });

    it('rejects ordinary logins lacking SUPERUSER before any provisioning SQL runs', async () => {
      const executedSql: string[] = [];
      class FakePool {
        async connect() {
          return {
            async query(sql: string) {
              executedSql.push(sql);
              if (sql.includes('SELECT rolsuper, rolcreaterole')) {
                return { rows: [{ rolsuper: false, rolcreaterole: false }] };
              }
              return { rows: [] };
            },
            release() {},
          };
        }
        async end() {}
      }

      const cfg = resolveBootstrapConfig(VALID_ENV);
      await expect(bootstrap(cfg, { Pool: FakePool })).rejects.toThrow(
        /requires PostgreSQL SUPERUSER privileges/,
      );
      expect(executedSql).toContain('ROLLBACK');
      expect(executedSql).not.toContain('COMMIT');
      expect(executedSql.some((s) => s.includes('set_config'))).toBe(false);
    });

    it('calls pool.end() and sanitizes errors even when pool.connect() rejects', async () => {
      let ended = false;
      class FailingConnectPool {
        async connect() {
          throw new Error(
            `ECONNREFUSED ${VALID_ENV.DBA_DATABASE_URL} password=${VALID_ENV.NIMPHY_MIGRATOR_PASSWORD}`,
          );
        }
        async end() {
          ended = true;
        }
      }

      const cfg = resolveBootstrapConfig(VALID_ENV);
      let caughtError: Error | null = null;
      try {
        await bootstrap(cfg, { Pool: FailingConnectPool });
      } catch (err) {
        caughtError = err as Error;
      }

      expect(ended).toBe(true);
      expect(caughtError).not.toBeNull();
      expect(caughtError?.message).not.toContain('super-secret-dba-pw');
      expect(caughtError?.message).not.toContain(VALID_ENV.NIMPHY_MIGRATOR_PASSWORD);
      expect(caughtError?.message).toContain('postgresql://[REDACTED]');
    });

    it('preserves sanitized original error when rollback, release, or pool.end() also fails', async () => {
      class DoubleFailPool {
        async connect() {
          return {
            async query(sql: string) {
              if (sql === 'BEGIN') return { rows: [] };
              if (sql === 'ROLLBACK') throw new Error('rollback failed');
              throw new Error(
                `SQL error with ${VALID_ENV.NIMPHY_PURGE_PASSWORD} on ${VALID_ENV.DBA_DATABASE_URL}`,
              );
            },
            release() {
              throw new Error(`release failed ${VALID_ENV.NIMPHY_APP_PASSWORD}`);
            },
          };
        }
        async end() {
          throw new Error(`pool.end failed ${VALID_ENV.NIMPHY_OPERATOR_PASSWORD}`);
        }
      }

      const cfg = resolveBootstrapConfig(VALID_ENV);
      let caughtError: Error | null = null;
      try {
        await bootstrap(cfg, { Pool: DoubleFailPool });
      } catch (err) {
        caughtError = err as Error;
      }

      expect(caughtError).not.toBeNull();
      expect(caughtError?.message).toContain('SQL error with [REDACTED]');
      expect(caughtError?.message).not.toContain(VALID_ENV.NIMPHY_PURGE_PASSWORD);
      expect(caughtError?.message).not.toContain('super-secret-dba-pw');
      expect(caughtError?.message).not.toContain('pool.end failed');
    });

    it('runCli redacts passwords and URLs and never logs success on failure', async () => {
      const logSpy = vi.spyOn(console, 'log').mockImplementation(() => {});
      const errSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
      class FailingPool {
        async connect() {
          throw new Error(
            `ECONNREFUSED for ${VALID_ENV.DBA_DATABASE_URL} password=${VALID_ENV.NIMPHY_APP_PASSWORD}`,
          );
        }
        async end() {}
      }

      const exitCode = await runCli(VALID_ENV, { Pool: FailingPool });
      expect(exitCode).toBe(1);
      expect(logSpy).not.toHaveBeenCalled();
      expect(errSpy).toHaveBeenCalled();
      const logged = errSpy.mock.calls.flat().join(' ');
      expect(logged).not.toContain('super-secret-dba-pw');
      expect(logged).not.toContain(VALID_ENV.NIMPHY_APP_PASSWORD);
      expect(logged).not.toContain('db.internal:5432/nimphy_prod');
      logSpy.mockRestore();
      errSpy.mockRestore();
    });
  });
});
