import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const require = createRequire(import.meta.url);

const pg = require(path.resolve(__dirname, '../packages/persistence/node_modules/pg'));
const { Pool } = pg;

function sanitizeErrorMessage(message) {
  return message
    .replace(/postgres(ql)?:\/\/[^:]+:([^@]+)@/gi, 'postgresql://[REDACTED]:[REDACTED]@')
    .replace(
      /(password\s*=\s*)(?:(")(?:[^"\\]|\\.)*(")|(')(?:[^'\\]|\\.)*(')|([^\s;,]+))/gi,
      (_match, p1, q1_open, _q1_close, q2_open) => {
        const quote = q1_open || q2_open || '';
        return `${p1}${quote}[REDACTED]${quote}`;
      },
    )
    .replace(
      /(["']password["']\s*:\s*)(?:(["'])((?:(?!\2)[^\\]|\\.)*)\2|([^\s,}]+))/gi,
      (_match, p1, q_open) => {
        const quote = q_open || '';
        return `${p1}${quote}[REDACTED]${quote}`;
      },
    );
}

const PUBLISH_FUNCTION_SIGNATURE =
  'public.nimphy_publish_rule_pack(text, text, text, text, char(3), date, date, jsonb, text, text, date, text, text)';

export async function finalizeRulePublisher(dbaDatabaseUrl) {
  const pool = new Pool({ connectionString: dbaDatabaseUrl });
  const client = await pool.connect();

  try {
    await client.query('BEGIN');

    const superCheck = await client.query(
      'SELECT rolsuper FROM pg_roles WHERE rolname = current_user;',
    );
    if (!superCheck.rows[0]?.rolsuper) {
      throw new Error(
        'Privileged finalization failed: DBA_DATABASE_URL must connect as a PostgreSQL SUPERUSER',
      );
    }

    await client.query(
      `ALTER FUNCTION ${PUBLISH_FUNCTION_SIGNATURE} OWNER TO nimphy_rule_publisher;`,
    );
    await client.query(`REVOKE ALL ON FUNCTION ${PUBLISH_FUNCTION_SIGNATURE} FROM PUBLIC;`);
    await client.query(
      `GRANT EXECUTE ON FUNCTION ${PUBLISH_FUNCTION_SIGNATURE} TO nimphy_operator;`,
    );

    const procResult = await client.query(`
      SELECT
        pg_get_userbyid(p.proowner) AS owner_name,
        p.prosecdef,
        p.proconfig,
        (p.proacl IS NULL) AS proacl_is_null
      FROM pg_proc p
      JOIN pg_namespace n ON n.oid = p.pronamespace
      WHERE n.nspname = 'public'
        AND p.proname = 'nimphy_publish_rule_pack';
    `);

    if (procResult.rows.length !== 1) {
      throw new Error(
        `Verification failed: expected 1 public.nimphy_publish_rule_pack function, found ${procResult.rows.length}`,
      );
    }

    const proc = procResult.rows[0];
    if (proc.owner_name !== 'nimphy_rule_publisher') {
      throw new Error(
        `Verification failed: owner is "${proc.owner_name}", expected "nimphy_rule_publisher"`,
      );
    }
    if (!proc.prosecdef) {
      throw new Error('Verification failed: function is not SECURITY DEFINER');
    }
    if (!(proc.proconfig ?? []).includes('search_path=public, pg_temp')) {
      throw new Error('Verification failed: search_path is not locked to "public, pg_temp"');
    }
    if (proc.proacl_is_null) {
      throw new Error('Verification failed: function proacl is NULL');
    }

    const aclResult = await client.query(`
      SELECT
        a.grantee::int AS grantee_oid,
        CASE WHEN a.grantee = 0 THEN 'PUBLIC' ELSE pg_get_userbyid(a.grantee) END AS grantee_name,
        a.privilege_type
      FROM pg_proc p
      JOIN pg_namespace n ON n.oid = p.pronamespace
      CROSS JOIN LATERAL aclexplode(p.proacl) AS a
      WHERE n.nspname = 'public'
        AND p.proname = 'nimphy_publish_rule_pack';
    `);

    let hasOperatorExecute = false;
    for (const entry of aclResult.rows) {
      if (entry.privilege_type !== 'EXECUTE') {
        throw new Error(`Verification failed: unexpected privilege "${entry.privilege_type}"`);
      }
      if (entry.grantee_oid === 0 || entry.grantee_name === 'PUBLIC') {
        throw new Error('Verification failed: PUBLIC retains EXECUTE');
      }
      if (entry.grantee_name === 'nimphy_operator') {
        hasOperatorExecute = true;
      } else if (entry.grantee_name !== 'nimphy_rule_publisher') {
        throw new Error(`Verification failed: unexpected grantee "${entry.grantee_name}"`);
      }
    }
    if (!hasOperatorExecute) {
      throw new Error('Verification failed: nimphy_operator missing EXECUTE grant');
    }

    const pubMemberCheck = await client.query(`
      SELECT count(*)::int AS cnt
      FROM pg_auth_members pam
      JOIN pg_roles r ON r.oid = pam.roleid OR r.oid = pam.member
      WHERE r.rolname = 'nimphy_rule_publisher';
    `);
    if (pubMemberCheck.rows[0].cnt > 0) {
      throw new Error(
        'Verification failed: nimphy_rule_publisher must have zero members and zero parent roles',
      );
    }

    await client.query('COMMIT');
    console.log('Privileged Rule Pack publisher finalization completed and verified.');
  } catch (err) {
    try {
      await client.query('ROLLBACK');
    } catch {
      // ignore
    }
    throw err;
  } finally {
    client.release();
    await pool.end();
  }
}

async function runCli() {
  // Explicit administrative connection configuration only; never fall back to DATABASE_URL.
  const dbaDatabaseUrl = process.env.DBA_DATABASE_URL?.trim();
  if (!dbaDatabaseUrl) {
    console.error(
      'Error: DBA_DATABASE_URL environment variable is required (never falls back to DATABASE_URL).',
    );
    process.exit(1);
  }

  try {
    await finalizeRulePublisher(dbaDatabaseUrl);
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    console.error('Finalization failed:', sanitizeErrorMessage(msg));
    process.exit(1);
  }
}

if (process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1])) {
  runCli();
}
