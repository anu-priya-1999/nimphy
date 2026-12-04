import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const require = createRequire(import.meta.url);

const CANONICAL_BOOTSTRAP_SQL_PATH = path.resolve(
  __dirname,
  '../packages/persistence/scripts/bootstrap.sql',
);
const DATABASE_SECTION_MARKER =
  '-- 2. Database & Schema ownership and privileges (executed against the target database)';

const MIN_PASSWORD_LENGTH = 12;
const DISALLOWED_PASSWORDS = new Set([
  'migrator_pwd',
  'app_pwd',
  'purge_pwd',
  'operator_pwd',
  'password',
  'changeme',
  'postgres',
  'dev',
  'test',
  'secret',
  '123456',
]);

export const SERVICE_LOGIN_SPECS = [
  {
    envVar: 'NIMPHY_MIGRATOR_PASSWORD',
    loginRole: 'nimphy_migrator_login',
    functionalRole: 'nimphy_migrator',
    passwordSetting: 'nimphy.migrator_password',
  },
  {
    envVar: 'NIMPHY_APP_PASSWORD',
    loginRole: 'nimphy_app_login',
    functionalRole: 'nimphy_app',
    passwordSetting: 'nimphy.app_password',
  },
  {
    envVar: 'NIMPHY_PURGE_PASSWORD',
    loginRole: 'nimphy_purge_login',
    functionalRole: 'nimphy_purge',
    passwordSetting: 'nimphy.purge_password',
  },
  {
    envVar: 'NIMPHY_OPERATOR_PASSWORD',
    loginRole: 'nimphy_operator_login',
    functionalRole: 'nimphy_operator',
    passwordSetting: 'nimphy.operator_password',
  },
];

export const FUNCTIONAL_ROLES = [
  'nimphy_migrator',
  'nimphy_app',
  'nimphy_purge',
  'nimphy_operator',
  'nimphy_rule_publisher',
];

function getPgPoolConstructor() {
  const pg = require(path.resolve(__dirname, '../packages/persistence/node_modules/pg'));
  return pg.Pool;
}

/**
 * Redacts PostgreSQL connection URLs, password parameters, and explicit secret values
 * from error messages so credentials never appear in logs or exceptions.
 */
export function sanitizeBootstrapError(errorOrMessage, secretsToRedact = []) {
  try {
    const raw =
      errorOrMessage instanceof Error
        ? errorOrMessage.message
        : typeof errorOrMessage === 'string'
          ? errorOrMessage
          : String(errorOrMessage);

    if (typeof raw !== 'string') {
      return '[REDACTED_ERROR]';
    }

    let sanitized = raw
      .replace(/postgres(?:ql)?:\/\/[^\s"'`<>]+/gi, 'postgresql://[REDACTED]')
      .replace(
        /(password\s*=\s*)(?:(")(?:[^"\\]|\\.)*(")|(')(?:[^'\\]|\\.)*(')|([^\s;,]+))/gi,
        (_match, p1, q1Open, _q1Close, q2Open) => {
          const quote = q1Open || q2Open || '';
          return `${p1}${quote}[REDACTED]${quote}`;
        },
      )
      .replace(
        /(["']password["']\s*:\s*)(?:(["'])((?:(?!\2)[^\\]|\\.)*)\2|([^\s,}]+))/gi,
        (_match, p1, qOpen) => {
          const quote = qOpen || '';
          return `${p1}${quote}[REDACTED]${quote}`;
        },
      );

    for (const secret of secretsToRedact) {
      if (typeof secret === 'string' && secret.length > 0) {
        sanitized = sanitized.split(secret).join('[REDACTED]');
      }
    }

    return sanitized;
  } catch {
    return '[REDACTED_ERROR]';
  }
}

function validatePassword(envVar, value) {
  if (typeof value !== 'string' || value.trim().length === 0) {
    throw new Error(`Bootstrap configuration error: ${envVar} is required and cannot be empty.`);
  }
  if (value.includes('\0')) {
    throw new Error(`Bootstrap configuration error: ${envVar} contains invalid NUL characters.`);
  }
  if (value.length < MIN_PASSWORD_LENGTH) {
    throw new Error(
      `Bootstrap configuration error: ${envVar} must be at least ${MIN_PASSWORD_LENGTH} characters long.`,
    );
  }
  if (DISALLOWED_PASSWORDS.has(value.toLowerCase())) {
    throw new Error(
      `Bootstrap configuration error: ${envVar} cannot use a weak or default placeholder password.`,
    );
  }
}

function validateAdminDatabaseUrl(rawUrl) {
  if (typeof rawUrl !== 'string' || rawUrl.trim().length === 0) {
    throw new Error(
      'Bootstrap configuration error: DBA_DATABASE_URL environment variable is required (never falls back to DATABASE_URL).',
    );
  }

  let parsed;
  try {
    parsed = new URL(rawUrl.trim());
  } catch {
    throw new Error(
      'Bootstrap configuration error: DBA_DATABASE_URL is not a valid PostgreSQL connection URL.',
    );
  }

  if (parsed.protocol !== 'postgres:' && parsed.protocol !== 'postgresql:') {
    throw new Error(
      'Bootstrap configuration error: DBA_DATABASE_URL must use the postgres:// or postgresql:// scheme.',
    );
  }

  if (!parsed.hostname) {
    throw new Error(
      'Bootstrap configuration error: DBA_DATABASE_URL must include a target hostname.',
    );
  }

  const dbName = parsed.pathname.replace(/^\/+/, '');
  if (!dbName) {
    throw new Error(
      'Bootstrap configuration error: DBA_DATABASE_URL must specify a target database name.',
    );
  }

  return {
    connectionString: rawUrl.trim(),
    targetDatabase: dbName,
    targetHost: parsed.hostname,
    urlPassword: parsed.password ? decodeURIComponent(parsed.password) : '',
  };
}

/**
 * Validates and resolves bootstrap configuration from environment variables.
 * Requires dedicated DBA_DATABASE_URL (never falls back to DATABASE_URL) and
 * fails closed on missing, weak, duplicate, or invalid credentials/settings.
 */
export function resolveBootstrapConfig(env = process.env) {
  const rawUrl = env.DBA_DATABASE_URL?.trim();
  const urlInfo = validateAdminDatabaseUrl(rawUrl);

  const policyRaw = env.NIMPHY_BOOTSTRAP_POLICY?.trim() || 'fail_closed';
  if (policyRaw !== 'fail_closed' && policyRaw !== 'normalize') {
    throw new Error(
      `Bootstrap configuration error: invalid NIMPHY_BOOTSTRAP_POLICY "${policyRaw}" (expected "fail_closed" or "normalize").`,
    );
  }

  const credentials = [];
  const seenPasswords = new Map();
  const secretsToRedact = [];
  if (urlInfo.urlPassword) {
    secretsToRedact.push(urlInfo.urlPassword);
  }

  for (const spec of SERVICE_LOGIN_SPECS) {
    const password = env[spec.envVar];
    validatePassword(spec.envVar, password);

    const existingOwner = seenPasswords.get(password);
    if (existingOwner) {
      throw new Error(
        `Bootstrap configuration error: ${spec.envVar} must be distinct from ${existingOwner} (separate credentials required per service principal).`,
      );
    }
    seenPasswords.set(password, spec.envVar);
    secretsToRedact.push(password);

    credentials.push({
      loginRole: spec.loginRole,
      functionalRole: spec.functionalRole,
      passwordSetting: spec.passwordSetting,
      password,
    });
  }

  return {
    databaseUrl: urlInfo.connectionString,
    targetDatabase: urlInfo.targetDatabase,
    targetHost: urlInfo.targetHost,
    policy: policyRaw,
    credentials,
    secretsToRedact,
  };
}

/**
 * Loads the canonical `packages/persistence/scripts/bootstrap.sql` file.
 */
export function loadCanonicalBootstrapSql(sqlPath = CANONICAL_BOOTSTRAP_SQL_PATH) {
  if (!fs.existsSync(sqlPath)) {
    throw new Error(`Canonical bootstrap SQL file not found: ${sqlPath}`);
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
    throw new Error('Invalid bootstrap.sql: cluster or database section is empty.');
  }

  return {
    sql: raw.trim(),
    clusterRolesSql,
    databaseSchemaSql,
  };
}

/**
 * Executes the canonical PostgreSQL bootstrap workflow inside a single administrative transaction:
 * 1. Creates the pool and enters the protected resource lifecycle before acquiring a client.
 * 2. Begins a transaction and verifies PostgreSQL SUPERUSER privileges (rejecting CREATEROLE-only).
 * 3. Passes validated policy and service login credentials via parameterized transaction-local `set_config`.
 * 4. Executes the complete canonical `packages/persistence/scripts/bootstrap.sql`.
 * 5. Commits on success, rolls back on failure, and always releases client and ends pool safely.
 */
export async function bootstrap(config, deps = {}) {
  const { sql: canonicalSql } = loadCanonicalBootstrapSql(deps.sqlPath);
  const PoolConstructor = deps.Pool ?? getPgPoolConstructor();
  const pool = new PoolConstructor({ connectionString: config.databaseUrl });
  let client = null;
  let txStarted = false;
  let txCommitted = false;
  let originalError = null;

  try {
    client = await pool.connect();
    await client.query('BEGIN');
    txStarted = true;

    const privCheck = await client.query(
      'SELECT rolsuper, rolcreaterole FROM pg_roles WHERE rolname = current_user;',
    );
    const privRow = privCheck.rows[0];
    if (!privRow || !privRow.rolsuper) {
      if (privRow?.rolcreaterole) {
        throw new Error(
          'Bootstrap failed: administrative connection requires PostgreSQL SUPERUSER privileges (CREATEROLE-only connections are rejected because public schema ownership transfer and role-creator membership rules require SUPERUSER).',
        );
      }
      throw new Error(
        'Bootstrap failed: administrative connection requires PostgreSQL SUPERUSER privileges.',
      );
    }

    const passwordBySetting = new Map(
      config.credentials.map((c) => [c.passwordSetting, c.password]),
    );

    await client.query(
      `SELECT
         set_config('nimphy.bootstrap_policy', $1, true),
         set_config('nimphy.bootstrap_provision_logins', 'true', true),
         set_config('nimphy.migrator_password', $2, true),
         set_config('nimphy.app_password', $3, true),
         set_config('nimphy.purge_password', $4, true),
         set_config('nimphy.operator_password', $5, true);`,
      [
        config.policy,
        passwordBySetting.get('nimphy.migrator_password'),
        passwordBySetting.get('nimphy.app_password'),
        passwordBySetting.get('nimphy.purge_password'),
        passwordBySetting.get('nimphy.operator_password'),
      ],
    );

    await client.query(canonicalSql);

    await client.query('COMMIT');
    txCommitted = true;
  } catch (err) {
    originalError = new Error(sanitizeBootstrapError(err, config.secretsToRedact));
    if (client && txStarted && !txCommitted) {
      try {
        await client.query('ROLLBACK');
      } catch {
        // Ignore rollback errors so sanitized original error surfaces
      }
    }
    throw originalError;
  } finally {
    if (client) {
      try {
        client.release();
      } catch {
        // Never mask original error or leak secrets during client release
      }
    }
    try {
      await pool.end();
    } catch (endErr) {
      if (!originalError) {
        throw new Error(sanitizeBootstrapError(endErr, config.secretsToRedact));
      }
    }
  }
}

export async function runCli(env = process.env, deps = {}) {
  let config;
  try {
    config = resolveBootstrapConfig(env);
  } catch (err) {
    console.error(sanitizeBootstrapError(err));
    return 1;
  }

  try {
    await bootstrap(config, deps);
    console.log(
      `Database bootstrap completed successfully for database "${config.targetDatabase}" on host "${config.targetHost}" (policy: ${config.policy}).`,
    );
    return 0;
  } catch (err) {
    console.error('Bootstrap failed:', sanitizeBootstrapError(err, config.secretsToRedact));
    return 1;
  }
}

if (process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1])) {
  const exitCode = await runCli();
  process.exit(exitCode);
}
