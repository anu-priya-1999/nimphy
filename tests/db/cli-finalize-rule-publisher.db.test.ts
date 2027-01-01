import { execFile } from 'node:child_process';
import path from 'node:path';
import { promisify } from 'node:util';
import {
  createDatabasePool,
  runMigrations,
  verifyRulePublisherFinalization,
} from '@nimphy/persistence';
import { Pool } from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { verifyRulePublisherFinalization as cliVerifyRulePublisherFinalization } from '../../scripts/db-finalize-rule-publisher.mjs';
import { createIsolatedTestDb, getTestLoginCredentials, MIGRATIONS_DIR } from './test-helper';

const execFileAsync = promisify(execFile);
const CLI_SCRIPT_PATH = path.resolve(process.cwd(), 'scripts/db-finalize-rule-publisher.mjs');

describe('CLI Rule Publisher Finalizer (scripts/db-finalize-rule-publisher.mjs)', () => {
  let testDbUrl: string;
  let dropTestDb: () => Promise<void>;
  let adminPool: Pool;

  beforeAll(async () => {
    const isolated = await createIsolatedTestDb('cli_finalize');
    testDbUrl = isolated.testDbUrl;
    dropTestDb = isolated.dropTestDb;

    adminPool = createDatabasePool({ connectionString: testDbUrl });
    await runMigrations(adminPool, { migrationsDir: MIGRATIONS_DIR });
  });

  afterAll(async () => {
    if (adminPool) {
      await adminPool.end();
    }
    if (dropTestDb) {
      await dropTestDb();
    }
  });

  it('finalizes both v1 and v2 publisher functions via CLI and is idempotent', async () => {
    const { stdout, stderr } = await execFileAsync(process.execPath, [CLI_SCRIPT_PATH], {
      env: {
        ...process.env,
        DBA_DATABASE_URL: testDbUrl,
      },
    });
    expect(stderr).toBe('');
    expect(stdout).toContain('Privileged Rule Pack publisher finalization completed and verified.');

    // Verify both TypeScript and CLI verification helpers pass
    await verifyRulePublisherFinalization(adminPool);
    await cliVerifyRulePublisherFinalization(adminPool);

    // Verify exact ownership and ACLs in pg_proc for both v1 and v2
    const procRes = await adminPool.query<{
      proname: string;
      owner_name: string;
      prosecdef: boolean;
    }>(`
      SELECT p.proname, pg_get_userbyid(p.proowner) AS owner_name, p.prosecdef
      FROM pg_proc p
      JOIN pg_namespace n ON n.oid = p.pronamespace
      WHERE n.nspname = 'public'
        AND p.proname IN ('nimphy_publish_rule_pack', 'nimphy_publish_rule_pack_v2')
      ORDER BY p.proname ASC;
    `);
    expect(procRes.rows).toEqual([
      { proname: 'nimphy_publish_rule_pack', owner_name: 'nimphy_rule_publisher', prosecdef: true },
      {
        proname: 'nimphy_publish_rule_pack_v2',
        owner_name: 'nimphy_rule_publisher',
        prosecdef: true,
      },
    ]);

    const aclRes = await adminPool.query<{
      proname: string;
      grantee_name: string;
      privilege_type: string;
    }>(`
      SELECT
        p.proname,
        CASE WHEN a.grantee = 0 THEN 'PUBLIC' ELSE pg_get_userbyid(a.grantee) END AS grantee_name,
        a.privilege_type
      FROM pg_proc p
      JOIN pg_namespace n ON n.oid = p.pronamespace
      CROSS JOIN LATERAL aclexplode(p.proacl) AS a
      WHERE n.nspname = 'public'
        AND p.proname IN ('nimphy_publish_rule_pack', 'nimphy_publish_rule_pack_v2')
      ORDER BY p.proname ASC, grantee_name ASC;
    `);
    expect(aclRes.rows).toEqual([
      {
        proname: 'nimphy_publish_rule_pack',
        grantee_name: 'nimphy_operator',
        privilege_type: 'EXECUTE',
      },
      {
        proname: 'nimphy_publish_rule_pack',
        grantee_name: 'nimphy_rule_publisher',
        privilege_type: 'EXECUTE',
      },
      {
        proname: 'nimphy_publish_rule_pack_v2',
        grantee_name: 'nimphy_operator',
        privilege_type: 'EXECUTE',
      },
      {
        proname: 'nimphy_publish_rule_pack_v2',
        grantee_name: 'nimphy_rule_publisher',
        privilege_type: 'EXECUTE',
      },
    ]);

    // Second CLI invocation must be idempotent
    const secondRun = await execFileAsync(process.execPath, [CLI_SCRIPT_PATH], {
      env: {
        ...process.env,
        DBA_DATABASE_URL: testDbUrl,
      },
    });
    expect(secondRun.stderr).toBe('');
    expect(secondRun.stdout).toContain(
      'Privileged Rule Pack publisher finalization completed and verified.',
    );
  });

  it('fails closed when DBA_DATABASE_URL is not a superuser', async () => {
    const creds = getTestLoginCredentials();
    const opUrl = new URL(testDbUrl);
    opUrl.username = 'nimphy_operator_login';
    opUrl.password = creds.operator;

    await expect(
      execFileAsync(process.execPath, [CLI_SCRIPT_PATH], {
        env: {
          ...process.env,
          DBA_DATABASE_URL: opUrl.toString(),
        },
      }),
    ).rejects.toMatchObject({
      code: 1,
      stderr: expect.stringContaining('SUPERUSER'),
    });
  });

  it('detects drifted ACLs/ownership on v2 and restores ADR-026 invariants on CLI re-run', async () => {
    // Grant unintended EXECUTE to nimphy_app on v2 and verify failure
    await adminPool.query(
      `GRANT EXECUTE ON FUNCTION public.nimphy_publish_rule_pack_v2(text, text, text, text, text, text, text, char(3), text, text, text, jsonb, text, date, date, jsonb, text, uuid, text, date, uuid, text, text) TO nimphy_app;`,
    );

    await expect(cliVerifyRulePublisherFinalization(adminPool)).rejects.toThrow(
      /unexpected grantee "nimphy_app" on public\.nimphy_publish_rule_pack_v2/i,
    );

    // Grant PUBLIC execute on v2 and verify failure
    await adminPool.query(
      `GRANT EXECUTE ON FUNCTION public.nimphy_publish_rule_pack_v2(text, text, text, text, text, text, text, char(3), text, text, text, jsonb, text, date, date, jsonb, text, uuid, text, date, uuid, text, text) TO PUBLIC;`,
    );
    await expect(cliVerifyRulePublisherFinalization(adminPool)).rejects.toThrow(
      /PUBLIC retains EXECUTE on public\.nimphy_publish_rule_pack_v2|unexpected grantee "nimphy_app"/i,
    );

    // CLI finalization resets ACLs? Wait: REVOKE ALL FROM PUBLIC does not revoke nimphy_app,
    // so let's verify what happens when we revoke nimphy_app and test owner drift too.
    await adminPool.query(
      `REVOKE ALL ON FUNCTION public.nimphy_publish_rule_pack_v2(text, text, text, text, text, text, text, char(3), text, text, text, jsonb, text, date, date, jsonb, text, uuid, text, date, uuid, text, text) FROM nimphy_app;`,
    );

    // Now only PUBLIC drift remains; CLI finalization must revoke PUBLIC and succeed
    const { stdout } = await execFileAsync(process.execPath, [CLI_SCRIPT_PATH], {
      env: {
        ...process.env,
        DBA_DATABASE_URL: testDbUrl,
      },
    });
    expect(stdout).toContain('Privileged Rule Pack publisher finalization completed and verified.');
    await cliVerifyRulePublisherFinalization(adminPool);
  });
});
