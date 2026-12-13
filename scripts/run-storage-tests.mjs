import { spawn, spawnSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

function findLocalRustfsBin() {
  const candidates = [];
  if (process.platform === 'win32' && process.env.LOCALAPPDATA) {
    candidates.push(path.join(process.env.LOCALAPPDATA, 'nimphy-tools', 'rustfs', 'rustfs.exe'));
  }
  candidates.push('/usr/local/bin/rustfs', '/usr/bin/rustfs');

  for (const candidate of candidates) {
    if (fs.existsSync(candidate)) {
      return candidate;
    }
  }

  const check = spawnSync(process.platform === 'win32' ? 'where' : 'which', ['rustfs'], {
    encoding: 'utf8',
  });
  if (check.status === 0 && check.stdout.trim()) {
    return check.stdout.trim().split(/\r?\n/)[0];
  }

  return null;
}

function getFreePort() {
  return new Promise((resolve, reject) => {
    const srv = net.createServer();
    srv.unref();
    srv.on('error', reject);
    srv.listen(0, '127.0.0.1', () => {
      const addr = srv.address();
      if (!addr || typeof addr === 'string') {
        srv.close(() => reject(new Error('Failed to allocate free port')));
        return;
      }
      const port = addr.port;
      srv.close(() => resolve(port));
    });
  });
}

async function waitForPort(port, timeoutMs = 15000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const ok = await new Promise((resolve) => {
      const socket = net.createConnection({ host: '127.0.0.1', port });
      socket.once('connect', () => {
        socket.destroy();
        resolve(true);
      });
      socket.once('error', () => {
        socket.destroy();
        resolve(false);
      });
    });
    if (ok) {
      return;
    }
    await new Promise((r) => setTimeout(r, 200));
  }
  throw new Error(`Timed out waiting for RustFS to listen on 127.0.0.1:${port}`);
}

function runVitest(env) {
  return new Promise((resolve) => {
    const vitestMjs = path.resolve(__dirname, '../node_modules/vitest/vitest.mjs');
    const extraArgs = process.argv.slice(2);
    const child = spawn(
      process.execPath,
      [vitestMjs, 'run', '--config', 'vitest.storage.config.ts', ...extraArgs],
      {
        stdio: 'inherit',
        env: {
          ...process.env,
          ...env,
        },
      },
    );

    child.on('close', (code) => {
      resolve(code ?? 1);
    });
  });
}

async function main() {
  if (process.env.DOSSIER_STORAGE_ENDPOINT) {
    console.log(
      `Running storage integration tests against DOSSIER_STORAGE_ENDPOINT=${process.env.DOSSIER_STORAGE_ENDPOINT}`,
    );
    const exitCode = await runVitest({});
    process.exit(exitCode);
  }

  const rustfsBin = findLocalRustfsBin();
  if (!rustfsBin) {
    console.error(
      'Error: Storage integration tests require DOSSIER_STORAGE_ENDPOINT or a local rustfs binary.',
    );
    process.exit(1);
  }

  const port = await getFreePort();
  const consolePort = await getFreePort();
  const tempDataDir = path.join(os.tmpdir(), `nimphy-rustfs-test-${Date.now()}`);
  fs.mkdirSync(tempDataDir, { recursive: true });

  const accessKey = `nimphy_test_${crypto.randomBytes(8).toString('hex')}`;
  const secretKey = crypto.randomBytes(24).toString('hex');
  const testBucket = `nimphy-test-${crypto.randomBytes(4).toString('hex')}`;
  const endpoint = `http://127.0.0.1:${port}`;

  console.log(`Starting ephemeral RustFS on ${endpoint} (bucket: ${testBucket})...`);

  const rustfsProc = spawn(rustfsBin, [tempDataDir], {
    stdio: 'pipe',
    env: {
      ...process.env,
      RUSTFS_ADDRESS: `127.0.0.1:${port}`,
      RUSTFS_CONSOLE_ADDRESS: `127.0.0.1:${consolePort}`,
      RUSTFS_ACCESS_KEY: accessKey,
      RUSTFS_SECRET_KEY: secretKey,
    },
  });

  let exitCode = 1;
  try {
    await waitForPort(port, 20000);
    exitCode = await runVitest({
      DOSSIER_STORAGE_ENDPOINT: endpoint,
      DOSSIER_STORAGE_REGION: 'us-east-1',
      DOSSIER_STORAGE_BUCKET: testBucket,
      DOSSIER_STORAGE_FORCE_PATH_STYLE: 'true',
      DOSSIER_STORAGE_ACCESS_KEY_ID: accessKey,
      DOSSIER_STORAGE_SECRET_ACCESS_KEY: secretKey,
    });
  } finally {
    console.log('Stopping ephemeral RustFS...');
    rustfsProc.kill('SIGTERM');
    await new Promise((r) => setTimeout(r, 500));
    try {
      fs.rmSync(tempDataDir, { recursive: true, force: true });
    } catch {
      // Best-effort cleanup
    }
  }

  process.exit(exitCode);
}

main();
