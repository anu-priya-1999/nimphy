export type DossierArtifactKind = 'canonical_document' | 'pdf';

export interface StorageObjectMetadata {
  readonly objectKey: string;
  readonly sha256Hash: string;
  readonly byteLength: number;
  readonly contentType: string;
  readonly eTag?: string;
}

export interface StoragePutRequest {
  readonly objectKey: string;
  readonly bytes: Uint8Array;
  readonly sha256Hash: string;
  readonly contentType: string;
  readonly metadata?: Readonly<Record<string, string>>;
}

export interface StoragePutResult {
  readonly objectKey: string;
  readonly sha256Hash: string;
  readonly byteLength: number;
  readonly contentType: string;
  readonly eTag?: string;
  readonly alreadyExisted: boolean;
}

export interface StorageGetResult {
  readonly objectKey: string;
  readonly bytes: Uint8Array;
  readonly sha256Hash: string;
  readonly byteLength: number;
  readonly contentType: string;
  readonly eTag?: string;
}

export interface StorageHeadResult {
  readonly exists: boolean;
  readonly metadata?: StorageObjectMetadata;
}

export interface StorageDeleteResult {
  readonly objectKey: string;
  readonly deleted: boolean;
}

/**
 * Provider-independent object storage port for immutable dossier artifacts (ADR-013).
 * Backed by S3-compatible storage (RustFS locally, AWS S3 in future production).
 */
export interface DossierStoragePort {
  putImmutableObject(request: StoragePutRequest): Promise<StoragePutResult>;
  getObject(objectKey: string): Promise<StorageGetResult | null>;
  headObject(objectKey: string): Promise<StorageHeadResult>;
  deleteObjectIdempotent(objectKey: string): Promise<StorageDeleteResult>;
}
