import fs from 'node:fs';
import path from 'node:path';
import type { Client, Pool, PoolClient } from 'pg';

export type RoleDriftPolicy = 'fail_closed' | 'normalize';

export interface BootstrapRolesOptions {
  onRoleDrift?: RoleDriftPolicy;
  allowedMembers?: {
    nimphy_migrator?: string[];
    nimphy_app?: string[];
    nimphy_purge?: string[];
    nimphy_operator?: string[];
  };
}

export interface BootstrapOptions extends BootstrapRolesOptions {
  dbName?: string;
  grantToCurrentUser?: boolean;
}

const BOOTSTRAP_SQL_PATH = path.resolve(__dirname, '../../scripts/bootstrap.sql');
const DATABASE_SECTION_MARKER =
  '-- 2. Database & Schema ownership and privileges (executed against the target database)';

interface BootstrapSqlSections {
  clusterRolesSql: string;
  databaseSchemaSql: string;
}

let cachedSections: BootstrapSqlSections | null = null;

/**
 * Loads and splits the canonical `packages/persistence/scripts/bootstrap.sql` into
 * cluster-level role provisioning/auditing and database-level schema permissions.
 */
export function loadBootstrapSqlSections(
  sqlPath: string = BOOTSTRAP_SQL_PATH,
): BootstrapSqlSections {
  if (sqlPath === BOOTSTRAP_SQL_PATH && cachedSections) {
    return cachedSections;
  }

  const raw = fs.readFileSync(sqlPath, 'utf8');
  const markerIndex = raw.indexOf(DATABASE_SECTION_MARKER);
  if (markerIndex === -1) {
    throw new Error(
      `Invalid bootstrap.sql: missing database section marker "${DATABASE_SECTION_MARKER}"`,
    );
  }

  const clusterRolesSql = raw.slice(0, markerIndex).trim();
  const databaseSchemaSql = raw.slice(markerIndex).trim();

  if (!clusterRolesSql || !databaseSchemaSql) {
    throw new Error('Invalid bootstrap.sql: cluster or database section is empty');
  }

  const sections = { clusterRolesSql, databaseSchemaSql };
  if (sqlPath === BOOTSTRAP_SQL_PATH) {
    cachedSections = sections;
  }
  return sections;
}

function escapeSqlLiteral(value: string): string {
  return `'${value.replace(/'/g, "''")}'`;
}

function validateAllowList(roleLabel: string, logins: string[]): void {
  if (logins.length === 0) {
    throw new Error(`Bootstrap failed: ${roleLabel} login allow-list cannot be empty`);
  }

  const seen = new Set<string>();
  for (const login of logins) {
    if (typeof login !== 'string' || login.trim().length === 0 || login.includes('\0')) {
      throw new Error(`Bootstrap failed: invalid login principal in ${roleLabel} login allow-list`);
    }
    if (login.includes(',')) {
      throw new Error(
        `Bootstrap failed: login principal "${login}" in ${roleLabel} login allow-list cannot contain commas`,
      );
    }
    if (seen.has(login)) {
      throw new Error(
        `Bootstrap failed: duplicate login principal "${login}" in ${roleLabel} login allow-list`,
      );
    }
    seen.add(login);
  }
}

function validateBootstrapRolesOptions(options: BootstrapRolesOptions): {
  policy: RoleDriftPolicy;
  migratorLogins: string[];
  appLogins: string[];
  purgeLogins: string[];
  operatorLogins: string[];
} {
  const policy: RoleDriftPolicy = options.onRoleDrift === 'normalize' ? 'normalize' : 'fail_closed';
  const migratorLogins = options.allowedMembers?.nimphy_migrator ?? ['nimphy_migrator_login'];
  const appLogins = options.allowedMembers?.nimphy_app ?? ['nimphy_app_login'];
  const purgeLogins = options.allowedMembers?.nimphy_purge ?? ['nimphy_purge_login'];
  const operatorLogins = options.allowedMembers?.nimphy_operator ?? ['nimphy_operator_login'];

  validateAllowList('migrator', migratorLogins);
  validateAllowList('app', appLogins);
  validateAllowList('purge', purgeLogins);
  validateAllowList('operator', operatorLogins);

  const appSet = new Set(appLogins);
  const purgeSet = new Set(purgeLogins);
  const operatorSet = new Set(operatorLogins);

  for (const m of migratorLogins) {
    if (appSet.has(m) || purgeSet.has(m) || operatorSet.has(m)) {
      throw new Error(
        `Bootstrap failed: overlapping login principal "${m}" configured across multiple functional role allow-lists`,
      );
    }
  }
  for (const a of appLogins) {
    if (purgeSet.has(a) || operatorSet.has(a)) {
      throw new Error(
        `Bootstrap failed: overlapping login principal "${a}" configured across multiple functional role allow-lists`,
      );
    }
  }
  for (const p of purgeLogins) {
    if (operatorSet.has(p)) {
      throw new Error(
        `Bootstrap failed: overlapping login principal "${p}" configured across multiple functional role allow-lists`,
      );
    }
  }

  return { policy, migratorLogins, appLogins, purgeLogins, operatorLogins };
}

/**
 * Generates SQL statements to provision cluster roles and enforce safe role attributes & memberships
 * from the canonical `packages/persistence/scripts/bootstrap.sql` source.
 */
export function getBootstrapRolesSql(options: BootstrapRolesOptions = {}): string {
  const { policy, migratorLogins, appLogins, purgeLogins, operatorLogins } =
    validateBootstrapRolesOptions(options);
  const { clusterRolesSql } = loadBootstrapSqlSections();

  const hasCustomOptions =
    options.onRoleDrift !== undefined || options.allowedMembers !== undefined;

  if (!hasCustomOptions) {
    return clusterRolesSql;
  }

  const configStatements = [
    `SELECT set_config('nimphy.bootstrap_policy', ${escapeSqlLiteral(policy)}, false);`,
    `SELECT set_config('nimphy.migrator_logins', ${escapeSqlLiteral(migratorLogins.join(','))}, false);`,
    `SELECT set_config('nimphy.app_logins', ${escapeSqlLiteral(appLogins.join(','))}, false);`,
    `SELECT set_config('nimphy.purge_logins', ${escapeSqlLiteral(purgeLogins.join(','))}, false);`,
    `SELECT set_config('nimphy.operator_logins', ${escapeSqlLiteral(operatorLogins.join(','))}, false);`,
  ].join('\n');

  return `${configStatements}\n${clusterRolesSql}`;
}

/**
 * Default cluster-level roles bootstrap statement using fail_closed policy.
 */
export const BOOTSTRAP_ROLES_SQL = getBootstrapRolesSql();

/**
 * Returns the database-level schema ownership and privilege SQL from the canonical `bootstrap.sql`.
 */
export function getBootstrapDatabaseSql(dbName?: string): string {
  if (dbName !== undefined) {
    const trimmed = dbName.trim();
    if (trimmed.length === 0 || trimmed.includes('\0')) {
      throw new Error('Bootstrap failed: dbName must be a non-empty string when specified');
    }
  }

  const { databaseSchemaSql } = loadBootstrapSqlSections();
  return databaseSchemaSql;
}

/**
 * Bootstraps roles and database-level ownership for a target database.
 * Must be executed using an administrative connection with PostgreSQL SUPERUSER privileges.
 */
export async function bootstrapDatabase(
  client: Client | PoolClient | Pool,
  options: BootstrapOptions = {},
): Promise<void> {
  const { policy, migratorLogins, appLogins, purgeLogins, operatorLogins } =
    validateBootstrapRolesOptions(options);
  const { clusterRolesSql } = loadBootstrapSqlSections();

  try {
    await client.query(`SELECT set_config('nimphy.bootstrap_policy', $1, false)`, [policy]);
    await client.query(`SELECT set_config('nimphy.migrator_logins', $1, false)`, [
      migratorLogins.join(','),
    ]);
    await client.query(`SELECT set_config('nimphy.app_logins', $1, false)`, [appLogins.join(',')]);
    await client.query(`SELECT set_config('nimphy.purge_logins', $1, false)`, [
      purgeLogins.join(','),
    ]);
    await client.query(`SELECT set_config('nimphy.operator_logins', $1, false)`, [
      operatorLogins.join(','),
    ]);

    // 1. Ensure functional roles exist at cluster level and audit/enforce attributes & memberships
    await client.query(clusterRolesSql);
  } finally {
    // Best-effort reset of session settings so pooled connections don't retain bootstrap policy state
    try {
      await client.query(`
        SELECT
          set_config('nimphy.bootstrap_policy', '', false),
          set_config('nimphy.migrator_logins', '', false),
          set_config('nimphy.app_logins', '', false),
          set_config('nimphy.purge_logins', '', false),
          set_config('nimphy.operator_logins', '', false);
      `);
    } catch {
      // Ignore cleanup errors if the connection itself failed or aborted
    }
  }

  // 2. Setup schema public and database permissions
  await client.query(getBootstrapDatabaseSql(options.dbName));

  // 3. In local / test setups, grant role memberships to CURRENT_USER so the session can test SET ROLE
  // Note: nimphy_rule_publisher is NEVER granted to CURRENT_USER or any login/functional role.
  if (options.grantToCurrentUser) {
    await client.query(`
      GRANT nimphy_migrator TO CURRENT_USER WITH INHERIT FALSE, SET TRUE;
      GRANT nimphy_app TO CURRENT_USER WITH INHERIT FALSE, SET TRUE;
      GRANT nimphy_purge TO CURRENT_USER WITH INHERIT FALSE, SET TRUE;
      GRANT nimphy_operator TO CURRENT_USER WITH INHERIT FALSE, SET TRUE;
    `);
  }
}
