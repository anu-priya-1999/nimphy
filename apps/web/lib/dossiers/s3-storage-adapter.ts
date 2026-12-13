import {
  CreateBucketCommand,
  DeleteObjectCommand,
  GetObjectCommand,
  HeadBucketCommand,
  HeadObjectCommand,
  PutObjectCommand,
  S3Client,
} from '@aws-sdk/client-s3';
import {
  computeSha256Prefixed,
  extractSha256Hex,
  type DossierStoragePort,
  type StorageDeleteResult,
  type StorageGetResult,
  type StorageHeadResult,
  type StoragePutRequest,
  type StoragePutResult,
} from '@nimphy/documents';
import { DomainError, redactString } from '@nimphy/domain';

export class DossierStorageError extends DomainError {
  constructor(message: string, code = 'STORAGE_ERROR', details?: Record<string, unknown>) {
    super(redactString(message), code, details);
  }
}

export interface DossierStorageConfig {
  readonly bucket: string;
  readonly region: string;
  readonly endpoint?: string;
  readonly forcePathStyle?: boolean;
  readonly credentials?: {
    readonly accessKeyId: string;
    readonly secretAccessKey: string;
  };
}

function isLocalHttpEndpoint(endpoint: string): boolean {
  try {
    const url = new URL(endpoint);
    if (url.protocol === 'https:') {
      return true;
    }
    if (url.protocol !== 'http:') {
      return false;
    }
    const host = url.hostname.toLowerCase();
    return host === 'localhost' || host === '127.0.0.1' || host === '::1' || host === '[::1]';
  } catch {
    return false;
  }
}

function isNotFoundError(error: unknown): boolean {
  if (!error || typeof error !== 'object') {
    return false;
  }
  const err = error as {
    name?: string;
    Code?: string;
    $metadata?: { httpStatusCode?: number };
  };
  return (
    err.name === 'NotFound' ||
    err.name === 'NoSuchKey' ||
    err.Code === 'NoSuchKey' ||
    err.Code === 'NotFound' ||
    err.$metadata?.httpStatusCode === 404
  );
}

function sha256PrefixedToBase64(prefixedHash: string): string {
  const hex = extractSha256Hex(prefixedHash);
  return Buffer.from(hex, 'hex').toString('base64');
}

function base64ToSha256Prefixed(base64: string | undefined): string {
  if (!base64) {
    return '';
  }
  const hex = Buffer.from(base64, 'base64').toString('hex');
  return /^[0-9a-f]{64}$/.test(hex) ? `sha256:${hex}` : '';
}

export function resolveDossierStorageConfigFromEnv(
  env: NodeJS.ProcessEnv = process.env,
): DossierStorageConfig {
  const bucket = env.DOSSIER_STORAGE_BUCKET?.trim();
  const region = env.DOSSIER_STORAGE_REGION?.trim() || 'us-east-1';
  const endpoint = env.DOSSIER_STORAGE_ENDPOINT?.trim() || undefined;
  const forcePathStyle = env.DOSSIER_STORAGE_FORCE_PATH_STYLE === 'true';
  const accessKeyId = env.DOSSIER_STORAGE_ACCESS_KEY_ID?.trim();
  const secretAccessKey = env.DOSSIER_STORAGE_SECRET_ACCESS_KEY?.trim();

  if (!bucket) {
    throw new DossierStorageError('DOSSIER_STORAGE_BUCKET is required', 'STORAGE_CONFIG_ERROR');
  }

  if (endpoint && !isLocalHttpEndpoint(endpoint)) {
    throw new DossierStorageError(
      'Non-local DOSSIER_STORAGE_ENDPOINT must use HTTPS',
      'STORAGE_CONFIG_ERROR',
    );
  }

  if ((accessKeyId && !secretAccessKey) || (!accessKeyId && secretAccessKey)) {
    throw new DossierStorageError(
      'Both DOSSIER_STORAGE_ACCESS_KEY_ID and DOSSIER_STORAGE_SECRET_ACCESS_KEY must be set together',
      'STORAGE_CONFIG_ERROR',
    );
  }

  return {
    bucket,
    region,
    endpoint,
    forcePathStyle,
    ...(accessKeyId && secretAccessKey ? { credentials: { accessKeyId, secretAccessKey } } : {}),
  };
}

export class S3DossierStorageAdapter implements DossierStoragePort {
  private readonly client: S3Client;
  private readonly bucket: string;

  constructor(config: DossierStorageConfig) {
    if (!config.bucket || config.bucket.trim().length === 0) {
      throw new DossierStorageError('Storage bucket must be non-empty', 'STORAGE_CONFIG_ERROR');
    }
    if (config.endpoint && !isLocalHttpEndpoint(config.endpoint)) {
      throw new DossierStorageError(
        'Non-local storage endpoint must use HTTPS',
        'STORAGE_CONFIG_ERROR',
      );
    }

    this.bucket = config.bucket;
    this.client = new S3Client({
      region: config.region,
      ...(config.endpoint ? { endpoint: config.endpoint } : {}),
      forcePathStyle: config.forcePathStyle ?? false,
      ...(config.credentials ? { credentials: config.credentials } : {}),
    });
  }

  async ensureBucketExists(): Promise<void> {
    try {
      await this.client.send(new HeadBucketCommand({ Bucket: this.bucket }));
    } catch (error) {
      if (isNotFoundError(error)) {
        await this.client.send(new CreateBucketCommand({ Bucket: this.bucket }));
        return;
      }
      throw error;
    }
  }

  async putImmutableObject(request: StoragePutRequest): Promise<StoragePutResult> {
    const computedHash = computeSha256Prefixed(request.bytes);
    const expectedHash = `sha256:${extractSha256Hex(request.sha256Hash)}`;
    if (computedHash !== expectedHash) {
      throw new DossierStorageError(
        'Refusing to upload object whose bytes do not match declared SHA-256 hash',
        'STORAGE_INTEGRITY_ERROR',
      );
    }

    const existing = await this.headObject(request.objectKey);
    if (existing.exists && existing.metadata) {
      const existingHash = existing.metadata.sha256Hash;
      if (
        existing.metadata.byteLength !== request.bytes.byteLength ||
        (existingHash && existingHash !== expectedHash)
      ) {
        throw new DossierStorageError(
          `Immutable object collision for key "${request.objectKey}": existing metadata does not match`,
          'STORAGE_INTEGRITY_ERROR',
        );
      }

      // If metadata hash wasn't returned by HEAD (e.g. external upload), verify via GET
      if (!existingHash) {
        const fetched = await this.getObject(request.objectKey);
        if (!fetched || fetched.sha256Hash !== expectedHash) {
          throw new DossierStorageError(
            `Immutable object collision for key "${request.objectKey}": existing bytes do not match`,
            'STORAGE_INTEGRITY_ERROR',
          );
        }
      }

      return {
        objectKey: request.objectKey,
        sha256Hash: expectedHash,
        byteLength: request.bytes.byteLength,
        contentType: existing.metadata.contentType || request.contentType,
        eTag: existing.metadata.eTag,
        alreadyExisted: true,
      };
    }

    const putRes = await this.client.send(
      new PutObjectCommand({
        Bucket: this.bucket,
        Key: request.objectKey,
        Body: request.bytes,
        ContentType: request.contentType,
        ContentLength: request.bytes.byteLength,
        ChecksumSHA256: sha256PrefixedToBase64(expectedHash),
        Metadata: {
          ...(request.metadata ?? {}),
          'nimphy-sha256': expectedHash,
        },
      }),
    );

    return {
      objectKey: request.objectKey,
      sha256Hash: expectedHash,
      byteLength: request.bytes.byteLength,
      contentType: request.contentType,
      eTag: putRes.ETag,
      alreadyExisted: false,
    };
  }

  async getObject(objectKey: string): Promise<StorageGetResult | null> {
    try {
      const res = await this.client.send(
        new GetObjectCommand({
          Bucket: this.bucket,
          Key: objectKey,
        }),
      );
      if (!res.Body) {
        return null;
      }
      const bytes = await res.Body.transformToByteArray();
      const actualHash = computeSha256Prefixed(bytes);
      const declaredHash =
        res.Metadata?.['nimphy-sha256'] || base64ToSha256Prefixed(res.ChecksumSHA256);

      if (declaredHash && declaredHash !== actualHash) {
        throw new DossierStorageError(
          `Downloaded object "${objectKey}" failed SHA-256 integrity check`,
          'STORAGE_INTEGRITY_ERROR',
        );
      }

      return {
        objectKey,
        bytes,
        sha256Hash: actualHash,
        byteLength: bytes.byteLength,
        contentType: res.ContentType ?? 'application/octet-stream',
        eTag: res.ETag,
      };
    } catch (error) {
      if (isNotFoundError(error)) {
        return null;
      }
      throw error;
    }
  }

  async headObject(objectKey: string): Promise<StorageHeadResult> {
    try {
      const res = await this.client.send(
        new HeadObjectCommand({
          Bucket: this.bucket,
          Key: objectKey,
        }),
      );
      const sha256Hash =
        res.Metadata?.['nimphy-sha256'] || base64ToSha256Prefixed(res.ChecksumSHA256);

      return {
        exists: true,
        metadata: {
          objectKey,
          sha256Hash,
          byteLength: Number(res.ContentLength ?? 0),
          contentType: res.ContentType ?? 'application/octet-stream',
          eTag: res.ETag,
        },
      };
    } catch (error) {
      if (isNotFoundError(error)) {
        return { exists: false };
      }
      throw error;
    }
  }

  async deleteObjectIdempotent(objectKey: string): Promise<StorageDeleteResult> {
    await this.client.send(
      new DeleteObjectCommand({
        Bucket: this.bucket,
        Key: objectKey,
      }),
    );
    return {
      objectKey,
      deleted: true,
    };
  }

  destroy(): void {
    this.client.destroy();
  }
}
