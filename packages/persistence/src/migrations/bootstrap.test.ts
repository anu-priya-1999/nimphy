import { describe, expect, it } from 'vitest';
import {
  BOOTSTRAP_ROLES_SQL,
  bootstrapDatabase,
  getBootstrapDatabaseSql,
  getBootstrapRolesSql,
  loadBootstrapSqlSections,
} from './bootstrap';

describe('Persistence Bootstrap Helper (@nimphy/persistence)', () => {
  it('loads cluster and database SQL sections directly from canonical bootstrap.sql', () => {
    const { clusterRolesSql, databaseSchemaSql } = loadBootstrapSqlSections();
    expect(BOOTSTRAP_ROLES_SQL).toBe(clusterRolesSql);
    expect(getBootstrapRolesSql()).toBe(clusterRolesSql);
    expect(getBootstrapDatabaseSql()).toBe(databaseSchemaSql);
  });

  it('rejects empty, duplicate, overlapping, comma-containing, or NUL allow-lists', () => {
    expect(() => getBootstrapRolesSql({ allowedMembers: { nimphy_migrator: [] } })).toThrow(
      /cannot be empty/,
    );
    expect(() => getBootstrapRolesSql({ allowedMembers: { nimphy_app: ['a', 'a'] } })).toThrow(
      /duplicate login principal/,
    );
    expect(() =>
      getBootstrapRolesSql({
        allowedMembers: { nimphy_app: ['shared_login'], nimphy_purge: ['shared_login'] },
      }),
    ).toThrow(/overlapping login principal/);
    expect(() =>
      getBootstrapRolesSql({ allowedMembers: { nimphy_operator: ['bad,name'] } }),
    ).toThrow(/cannot contain commas/);
    expect(() =>
      getBootstrapRolesSql({ allowedMembers: { nimphy_operator: ['bad\0name'] } }),
    ).toThrow(/invalid login principal/);
    expect(() => getBootstrapDatabaseSql('   ')).toThrow(/dbName must be a non-empty string/);
  });

  it('executes parameterized set_config, resets session settings in finally, and never grants nimphy_rule_publisher', async () => {
    const queries: Array<{ sql: string; params?: unknown[] }> = [];
    const fakeClient = {
      async query(sql: string, params?: unknown[]) {
        queries.push({ sql, params });
        return { rows: [], command: '', rowCount: 0, oid: 0, fields: [] };
      },
    };

    await bootstrapDatabase(fakeClient as never, {
      dbName: 'nimphy_test_db',
      onRoleDrift: 'normalize',
      grantToCurrentUser: true,
    });

    expect(
      queries.some(
        (q) =>
          q.sql.includes("set_config('nimphy.bootstrap_policy'") && q.params?.[0] === 'normalize',
      ),
    ).toBe(true);
    expect(
      queries.some((q) => q.sql.includes("set_config('nimphy.bootstrap_policy', '', false)")),
    ).toBe(true);
    expect(
      queries.some(
        (q) =>
          q.sql.includes('ALTER SCHEMA public OWNER TO nimphy_migrator') &&
          q.sql.includes('GRANT CONNECT, CREATE ON DATABASE %I TO nimphy_migrator'),
      ),
    ).toBe(true);

    const grantCurrentUserQuery = queries.find((q) => q.sql.includes('TO CURRENT_USER'));
    expect(grantCurrentUserQuery).toBeDefined();
    expect(grantCurrentUserQuery?.sql).not.toContain('nimphy_rule_publisher');
  });
});
