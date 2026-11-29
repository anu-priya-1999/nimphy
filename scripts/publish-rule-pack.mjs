import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const require = createRequire(import.meta.url);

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

function parseArgs(argv) {
  let filePath = null;
  let correlationId = null;

  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === '--file' && argv[i + 1]) {
      filePath = argv[++i];
    } else if (arg === '--correlation-id' && argv[i + 1]) {
      correlationId = argv[++i];
    }
  }

  return { filePath, correlationId };
}

async function main() {
  const { filePath, correlationId } = parseArgs(process.argv.slice(2));
  if (!filePath) {
    console.error(
      'Usage: node scripts/publish-rule-pack.mjs --file <path-to-pack.json> [--correlation-id <id>]',
    );
    process.exit(1);
  }

  const connectionString = process.env.OPERATOR_DATABASE_URL?.trim();
  if (!connectionString) {
    console.error(
      'Error: OPERATOR_DATABASE_URL environment variable is required (service-only nimphy_operator_login credential).',
    );
    process.exit(1);
  }

  const resolvedFile = path.resolve(process.cwd(), filePath);
  if (!fs.existsSync(resolvedFile)) {
    console.error(`Error: Rule Pack file not found: ${resolvedFile}`);
    process.exit(1);
  }

  const rawJson = fs.readFileSync(resolvedFile, 'utf8');
  const artifact = JSON.parse(rawJson);

  // Use vite's bundled esbuild/ssr loader via vitest or vite? No: use vite's createServer SSR module loader
  // so @nimphy/rules, @nimphy/persistence, and @nimphy/domain TypeScript sources execute cleanly.
  const { createServer } = require(path.resolve(__dirname, '../node_modules/vite'));
  const vite = await createServer({
    root: path.resolve(__dirname, '..'),
    server: { middlewareMode: true },
    appType: 'custom',
    optimizeDeps: { noDiscovery: true },
  });

  try {
    const mod = await vite.ssrLoadModule('/apps/web/lib/rules/publisher.ts');
    const result = await mod.publishRulePackWithOperatorPool({
      connectionString,
      artifact,
      correlationId: correlationId ?? undefined,
    });
    console.log(
      JSON.stringify({
        published: true,
        id: result.record.id,
        packKey: result.record.packKey,
        version: result.record.version,
        contentHash: result.record.contentHash,
        status: result.record.status,
      }),
    );
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    console.error('Rule Pack publication failed:', sanitizeErrorMessage(msg));
    process.exit(1);
  } finally {
    await vite.close();
  }
}

if (process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1])) {
  main();
}
