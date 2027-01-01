import type { Pool, PoolClient } from 'pg';
import type { SqlQueryClient } from '../db/types';

const PUBLISH_FUNCTION_SIGNATURE =
  'public.nimphy_publish_rule_pack(text, text, text, text, char(3), date, date, jsonb, text, text, date, text, text)';

const PUBLISH_FUNCTION_V2_SIGNATURE =
  'public.nimphy_publish_rule_pack_v2(text, text, text, text, text, text, text, char(3), text, text, text, jsonb, text, date, date, jsonb, text, uuid, text, date, uuid, text, text)';

async function verifySinglePublisherFunction(
  client: SqlQueryClient,
  proname: 'nimphy_publish_rule_pack' | 'nimphy_publish_rule_pack_v2',
): Promise<void> {
  // 1. Verify function owner, SECURITY DEFINER, and search_path
  const procResult = await client.query<{
    owner_name: string;
    prosecdef: boolean;
    proconfig: string[] | null;
    proacl_is_null: boolean;
  }>(
    `
    SELECT
      pg_get_userbyid(p.proowner) AS owner_name,
      p.prosecdef,
      p.proconfig,
      (p.proacl IS NULL) AS proacl_is_null
    FROM pg_proc p
    JOIN pg_namespace n ON n.oid = p.pronamespace
    WHERE n.nspname = 'public'
      AND p.proname = $1;
  `,
    [proname],
  );

  if (procResult.rows.length !== 1) {
    throw new Error(
      `Finalization verification failed: expected exactly 1 public.${proname} function, found ${procResult.rows.length}`,
    );
  }

  const proc = procResult.rows[0]!;
  if (proc.owner_name !== 'nimphy_rule_publisher') {
    throw new Error(
      `Finalization verification failed: public.${proname} owner is "${proc.owner_name}", expected "nimphy_rule_publisher"`,
    );
  }

  if (!proc.prosecdef) {
    throw new Error(`Finalization verification failed: public.${proname} is not SECURITY DEFINER`);
  }

  const config = proc.proconfig ?? [];
  if (!config.includes('search_path=public, pg_temp')) {
    throw new Error(
      `Finalization verification failed: unexpected proconfig [${config.join(', ')}] on public.${proname}, expected "search_path=public, pg_temp"`,
    );
  }

  if (proc.proacl_is_null) {
    throw new Error(
      `Finalization verification failed: public.${proname} proacl is NULL (default PUBLIC execute not revoked)`,
    );
  }

  // 2. Verify effective ACL: PUBLIC has no EXECUTE, and only nimphy_operator has non-owner EXECUTE
  const aclResult = await client.query<{
    grantee_oid: number;
    grantee_name: string | null;
    privilege_type: string;
  }>(
    `
    SELECT
      a.grantee::int AS grantee_oid,
      CASE WHEN a.grantee = 0 THEN 'PUBLIC' ELSE pg_get_userbyid(a.grantee) END AS grantee_name,
      a.privilege_type
    FROM pg_proc p
    JOIN pg_namespace n ON n.oid = p.pronamespace
    CROSS JOIN LATERAL aclexplode(p.proacl) AS a
    WHERE n.nspname = 'public'
      AND p.proname = $1;
  `,
    [proname],
  );

  let hasOperatorExecute = false;
  for (const entry of aclResult.rows) {
    if (entry.privilege_type !== 'EXECUTE') {
      throw new Error(
        `Finalization verification failed: unexpected privilege "${entry.privilege_type}" for "${entry.grantee_name}" on public.${proname}`,
      );
    }
    if (entry.grantee_oid === 0 || entry.grantee_name === 'PUBLIC') {
      throw new Error(
        `Finalization verification failed: PUBLIC retains EXECUTE privilege on public.${proname}`,
      );
    }
    if (entry.grantee_name === 'nimphy_operator') {
      hasOperatorExecute = true;
    } else if (entry.grantee_name !== 'nimphy_rule_publisher') {
      throw new Error(
        `Finalization verification failed: unexpected EXECUTE grantee "${entry.grantee_name}" on public.${proname}`,
      );
    }
  }

  if (!hasOperatorExecute) {
    throw new Error(
      `Finalization verification failed: nimphy_operator was not granted EXECUTE on public.${proname}`,
    );
  }
}

/**
 * Verifies that `public.nimphy_publish_rule_pack(...)` (and `public.nimphy_publish_rule_pack_v2(...)`
 * when Migration 010 is applied) and their associated roles satisfy all ADR-026 security invariants.
 * Fails closed on any mismatch.
 */
export async function verifyRulePublisherFinalization(client: SqlQueryClient): Promise<void> {
  await verifySinglePublisherFunction(client, 'nimphy_publish_rule_pack');

  const v2ExistsRes = await client.query<{ cnt: string }>(`
    SELECT count(*)::text AS cnt
    FROM pg_proc p
    JOIN pg_namespace n ON n.oid = p.pronamespace
    WHERE n.nspname = 'public'
      AND p.proname = 'nimphy_publish_rule_pack_v2';
  `);
  if (Number(v2ExistsRes.rows[0]?.cnt ?? '0') > 0) {
    await verifySinglePublisherFunction(client, 'nimphy_publish_rule_pack_v2');
  }

  // 3. Verify role attributes and membership graph
  const roleAttrResult = await client.query<{
    rolname: string;
    rolcanlogin: boolean;
    rolsuper: boolean;
    rolcreatedb: boolean;
    rolcreaterole: boolean;
    rolbypassrls: boolean;
    rolreplication: boolean;
  }>(`
    SELECT rolname, rolcanlogin, rolsuper, rolcreatedb, rolcreaterole, rolbypassrls, rolreplication
    FROM pg_roles
    WHERE rolname IN ('nimphy_operator', 'nimphy_rule_publisher');
  `);

  if (roleAttrResult.rows.length !== 2) {
    throw new Error(
      'Finalization verification failed: nimphy_operator or nimphy_rule_publisher role is missing',
    );
  }

  for (const role of roleAttrResult.rows) {
    if (
      role.rolcanlogin ||
      role.rolsuper ||
      role.rolcreatedb ||
      role.rolcreaterole ||
      role.rolbypassrls ||
      role.rolreplication
    ) {
      throw new Error(
        `Finalization verification failed: role "${role.rolname}" has insecure attributes`,
      );
    }
  }

  // Verify nimphy_rule_publisher has zero members and zero parent roles
  const publisherMembershipResult = await client.query<{ cnt: string }>(`
    SELECT count(*)::text AS cnt
    FROM pg_auth_members pam
    JOIN pg_roles r ON r.oid = pam.roleid OR r.oid = pam.member
    WHERE r.rolname = 'nimphy_rule_publisher';
  `);

  if (Number(publisherMembershipResult.rows[0]?.cnt ?? '0') > 0) {
    throw new Error(
      'Finalization verification failed: nimphy_rule_publisher must have zero members and zero parent roles',
    );
  }

  // Verify non-superuser service principals cannot assume nimphy_rule_publisher or nimphy_migrator
  const escalationResult = await client.query<{
    principal: string;
    can_assume_publisher: boolean;
  }>(`
    SELECT
      r.rolname AS principal,
      pg_has_role(r.oid, 'nimphy_rule_publisher', 'MEMBER') AS can_assume_publisher
    FROM pg_roles r
    WHERE r.rolname IN (
      'nimphy_migrator',
      'nimphy_migrator_login',
      'nimphy_app',
      'nimphy_app_login',
      'nimphy_purge',
      'nimphy_purge_login',
      'nimphy_operator',
      'nimphy_operator_login'
    );
  `);

  for (const row of escalationResult.rows) {
    if (row.can_assume_publisher) {
      throw new Error(
        `Finalization verification failed: principal "${row.principal}" can assume nimphy_rule_publisher`,
      );
    }
  }
}

/**
 * Executes the privileged post-Migration-003 DBA finalization procedure in a single
 * administrative transaction (ADR-026):
 * 1. Verifies the connection is a PostgreSQL SUPERUSER.
 * 2. Transfers ownership of `public.nimphy_publish_rule_pack` to `nimphy_rule_publisher`.
 * 3. Ensures `PUBLIC` has no `EXECUTE` and grants `EXECUTE` solely to `nimphy_operator`.
 * 4. Verifies `proowner`, `prosecdef`, `proconfig`, effective ACL, and role-membership graph.
 * 5. Rolls back and fails closed if any step or verification fails.
 */
export async function finalizeRulePublisherFunction(
  clientOrPool: Pool | PoolClient,
): Promise<void> {
  const isPool = 'connect' in clientOrPool && typeof clientOrPool.connect === 'function';
  const poolClient: PoolClient | null = isPool ? await (clientOrPool as Pool).connect() : null;
  const client: PoolClient = poolClient ?? (clientOrPool as PoolClient);

  try {
    await client.query('BEGIN');

    const superCheck = await client.query<{ rolsuper: boolean }>(`
      SELECT rolsuper FROM pg_roles WHERE rolname = current_user;
    `);
    if (!superCheck.rows[0]?.rolsuper) {
      throw new Error(
        'Privileged finalization failed: administrative SUPERUSER connection is required',
      );
    }

    await client.query(
      `ALTER FUNCTION ${PUBLISH_FUNCTION_SIGNATURE} OWNER TO nimphy_rule_publisher;`,
    );
    await client.query(`REVOKE ALL ON FUNCTION ${PUBLISH_FUNCTION_SIGNATURE} FROM PUBLIC;`);
    await client.query(
      `GRANT EXECUTE ON FUNCTION ${PUBLISH_FUNCTION_SIGNATURE} TO nimphy_operator;`,
    );

    const v2ExistsRes = await client.query<{ cnt: string }>(`
      SELECT count(*)::text AS cnt
      FROM pg_proc p
      JOIN pg_namespace n ON n.oid = p.pronamespace
      WHERE n.nspname = 'public'
        AND p.proname = 'nimphy_publish_rule_pack_v2';
    `);
    if (Number(v2ExistsRes.rows[0]?.cnt ?? '0') > 0) {
      await client.query(
        `ALTER FUNCTION ${PUBLISH_FUNCTION_V2_SIGNATURE} OWNER TO nimphy_rule_publisher;`,
      );
      await client.query(`REVOKE ALL ON FUNCTION ${PUBLISH_FUNCTION_V2_SIGNATURE} FROM PUBLIC;`);
      await client.query(
        `GRANT EXECUTE ON FUNCTION ${PUBLISH_FUNCTION_V2_SIGNATURE} TO nimphy_operator;`,
      );
    }

    await verifyRulePublisherFinalization(client);

    await client.query('COMMIT');
  } catch (err) {
    try {
      await client.query('ROLLBACK');
    } catch {
      // Ignore rollback failure so original error surfaces
    }
    throw err;
  } finally {
    if (poolClient) {
      poolClient.release();
    }
  }
}
