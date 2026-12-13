import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { computeSha256Prefixed } from '@nimphy/documents';
import {
  DossierStorageError,
  S3DossierStorageAdapter,
  resolveDossierStorageConfigFromEnv,
} from '../../apps/web/lib/dossiers/s3-storage-adapter';

const LOCAL_STORAGE_HOSTS = new Set(['localhost', '127.0.0.1', '::1', '[::1]']);

function assertIsolatedLocalStorageEndpoint(rawEndpoint: string | undefined): string {
  const trimmed = rawEndpoint?.trim();
  if (!trimmed) {
    throw new Error(
      'Refusing to run storage integration tests without a local DOSSIER_STORAGE_ENDPOINT (run via `pnpm test:storage`).',
    );
  }

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    throw new Error(`Invalid DOSSIER_STORAGE_ENDPOINT "${trimmed}" in storage integration test.`);
  }

  if (parsed.protocol !== 'http:' || !LOCAL_STORAGE_HOSTS.has(parsed.hostname.toLowerCase())) {
    throw new Error(
      `Storage integration tests must target an isolated local HTTP endpoint, got "${trimmed}".`,
    );
  }

  return trimmed;
}

describe('RustFS / S3DossierStorageAdapter integration (ADR-013)', () => {
  let adapter: S3DossierStorageAdapter;
  let endpoint: string;
  let bucket: string;
  const createdKeys: string[] = [];

  beforeAll(async () => {
    assertIsolatedLocalStorageEndpoint(process.env.DOSSIER_STORAGE_ENDPOINT);
    const config = resolveDossierStorageConfigFromEnv(process.env);
    endpoint = assertIsolatedLocalStorageEndpoint(config.endpoint);
    bucket = config.bucket;
    adapter = new S3DossierStorageAdapter(config);
    await adapter.ensureBucketExists();
  });

  afterAll(async () => {
    for (const key of createdKeys) {
      try {
        await adapter.deleteObjectIdempotent(key);
      } catch {
        // Best-effort cleanup
      }
    }
    adapter.destroy();
  });

  it('supports put, head, get, idempotent repeat put, and idempotent delete', async () => {
    const bytes = new TextEncoder().encode('{"hello":"rustfs","amount":1234}');
    const hash = computeSha256Prefixed(bytes);
    const key = `test/canonical/${hash.slice('sha256:'.length)}.json`;
    createdKeys.push(key);

    const headBefore = await adapter.headObject(key);
    expect(headBefore.exists).toBe(false);

    const put1 = await adapter.putImmutableObject({
      objectKey: key,
      bytes,
      sha256Hash: hash,
      contentType: 'application/json; charset=utf-8',
    });
    expect(put1.alreadyExisted).toBe(false);
    expect(put1.sha256Hash).toBe(hash);
    expect(put1.byteLength).toBe(bytes.byteLength);

    // Idempotent repeated upload reuses existing object
    const put2 = await adapter.putImmutableObject({
      objectKey: key,
      bytes,
      sha256Hash: hash,
      contentType: 'application/json; charset=utf-8',
    });
    expect(put2.alreadyExisted).toBe(true);
    expect(put2.sha256Hash).toBe(hash);

    const headAfter = await adapter.headObject(key);
    expect(headAfter.exists).toBe(true);
    expect(headAfter.metadata?.byteLength).toBe(bytes.byteLength);
    expect(headAfter.metadata?.sha256Hash).toBe(hash);

    const fetched = await adapter.getObject(key);
    expect(fetched).not.toBeNull();
    expect(fetched?.sha256Hash).toBe(hash);
    expect(fetched?.byteLength).toBe(bytes.byteLength);
    expect(Buffer.from(fetched!.bytes)).toEqual(Buffer.from(bytes));

    const del1 = await adapter.deleteObjectIdempotent(key);
    expect(del1.deleted).toBe(true);

    // Idempotent second delete succeeds even when object is already gone
    const del2 = await adapter.deleteObjectIdempotent(key);
    expect(del2.deleted).toBe(true);

    const headDeleted = await adapter.headObject(key);
    expect(headDeleted.exists).toBe(false);
    expect(await adapter.getObject(key)).toBeNull();
  });

  it('rejects overwriting an existing key with different bytes or mismatched declared hash', async () => {
    const bytesA = new TextEncoder().encode('%PDF-1.4\n%content-A\n%%EOF');
    const hashA = computeSha256Prefixed(bytesA);
    const key = `test/pdf/${hashA.slice('sha256:'.length)}.pdf`;
    createdKeys.push(key);

    await adapter.putImmutableObject({
      objectKey: key,
      bytes: bytesA,
      sha256Hash: hashA,
      contentType: 'application/pdf',
    });

    const bytesB = new TextEncoder().encode('%PDF-1.4\n%content-B-longer\n%%EOF');
    const hashB = computeSha256Prefixed(bytesB);

    await expect(
      adapter.putImmutableObject({
        objectKey: key,
        bytes: bytesB,
        sha256Hash: hashB,
        contentType: 'application/pdf',
      }),
    ).rejects.toThrow(DossierStorageError);

    await expect(
      adapter.putImmutableObject({
        objectKey: key,
        bytes: bytesB,
        sha256Hash: hashA, // declared hash doesn't match bytesB
        contentType: 'application/pdf',
      }),
    ).rejects.toThrow(DossierStorageError);
  });

  it('keeps objects private (unauthenticated HTTP GET is denied)', async () => {
    const bytes = new TextEncoder().encode('private-dossier-artifact');
    const hash = computeSha256Prefixed(bytes);
    const key = `test/private/${hash.slice('sha256:'.length)}.bin`;
    createdKeys.push(key);

    await adapter.putImmutableObject({
      objectKey: key,
      bytes,
      sha256Hash: hash,
      contentType: 'application/octet-stream',
    });

    const unauthRes = await fetch(`${endpoint}/${bucket}/${key}`);
    expect(unauthRes.ok).toBe(false);
    expect(unauthRes.status).toBe(403);
  });
});
