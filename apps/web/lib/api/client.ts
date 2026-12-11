import type {
  CalculationRunClientDto,
  RulePackClientDto,
  RunCalculationRequestBody,
} from '../calculations/shared-validation';
import type {
  EvidenceKindDto,
  FieldValidationIssue,
  UpdatableCaseStatus,
  ValidatedAttachEvidenceInput,
  ValidatedCreateCaseInput,
  ValidatedSaveRevisionInput,
  ValidatedUpdateCaseInput,
} from '../cases/shared-validation';

export interface ClientApiProblem {
  readonly type?: string;
  readonly code: string;
  readonly title: string;
  readonly status: number;
  readonly correlationId?: string;
  readonly errors?: readonly FieldValidationIssue[];
}

export class ApiClientError extends Error {
  readonly code: string;
  readonly status: number;
  readonly correlationId?: string;
  readonly fieldErrors: readonly FieldValidationIssue[];

  constructor(problem: ClientApiProblem) {
    super(problem.title);
    this.name = 'ApiClientError';
    this.code = problem.code;
    this.status = problem.status;
    this.correlationId = problem.correlationId;
    this.fieldErrors = problem.errors ?? [];
  }
}

export interface BusinessCaseClientDto {
  readonly id: string;
  readonly title: string;
  readonly status: 'active' | 'archived' | 'pending_deletion';
  readonly createdAt: string;
  readonly updatedAt: string;
}

export interface ListCasesClientDto {
  readonly items: readonly BusinessCaseClientDto[];
  readonly nextCursor: string | null;
}

export interface RevisionWarningClientDto {
  readonly code: 'WARN-MISSING-EVIDENCE';
  readonly fieldPath: string;
  readonly message: string;
}

export interface SaveRevisionClientDto {
  readonly revisionId: string;
  readonly revisionNo: number;
  readonly inputsHash: string;
  readonly warnings: readonly RevisionWarningClientDto[];
}

export interface EvidenceItemClientDto {
  readonly id: string;
  readonly revisionId: string;
  readonly fieldPath: string | null;
  readonly provenance: string;
  readonly kind: EvidenceKindDto;
  readonly summary: string;
  readonly sourceRef: string | null;
  readonly capturedAt: string | null;
  readonly createdAt: string;
}

export interface GetRevisionClientDto {
  readonly revisionId: string;
  readonly caseId: string;
  readonly revisionNo: number;
  readonly inputsSchemaVersion: number;
  readonly inputs: Record<string, unknown>;
  readonly inputsHash: string;
  readonly createdAt: string;
  readonly evidenceItems: readonly EvidenceItemClientDto[];
}

const CSRF_ENDPOINT = '/api/auth/csrf';
const CSRF_HEADER_NAME = 'x-csrf-token';
const IDEMPOTENCY_HEADER_NAME = 'idempotency-key';

async function fetchCsrfToken(signal?: AbortSignal): Promise<string> {
  const response = await fetch(CSRF_ENDPOINT, {
    method: 'GET',
    credentials: 'same-origin',
    cache: 'no-store',
    signal,
  });

  if (!response.ok) {
    throw await parseProblemResponse(response);
  }

  const data: unknown = await response.json();
  if (
    typeof data !== 'object' ||
    data === null ||
    typeof (data as { csrfToken?: unknown }).csrfToken !== 'string'
  ) {
    throw new ApiClientError({
      code: 'ERR-SYS-001',
      title: 'Failed to obtain a valid security token. Please refresh and try again.',
      status: response.status,
      correlationId: response.headers.get('x-correlation-id') ?? undefined,
    });
  }

  return (data as { csrfToken: string }).csrfToken;
}

async function parseProblemResponse(response: Response): Promise<ApiClientError> {
  const headerCorrelationId = response.headers.get('x-correlation-id') ?? undefined;
  try {
    const raw: unknown = await response.json();
    if (typeof raw === 'object' && raw !== null) {
      const obj = raw as Record<string, unknown>;
      const code = typeof obj.code === 'string' ? obj.code : 'ERR-SYS-001';
      const title =
        typeof obj.title === 'string' && obj.title.length > 0
          ? obj.title
          : 'Request failed. Please try again.';
      const status = typeof obj.status === 'number' ? obj.status : response.status;
      const correlationId =
        typeof obj.correlationId === 'string' ? obj.correlationId : headerCorrelationId;
      const errors = Array.isArray(obj.errors)
        ? obj.errors.filter(
            (item): item is FieldValidationIssue =>
              typeof item === 'object' &&
              item !== null &&
              typeof (item as { path?: unknown }).path === 'string' &&
              typeof (item as { message?: unknown }).message === 'string',
          )
        : undefined;

      return new ApiClientError({
        code,
        title,
        status,
        correlationId,
        errors,
      });
    }
  } catch {
    // Non-JSON error response; fall through to safe generic error.
  }

  return new ApiClientError({
    code: 'ERR-SYS-001',
    title: 'An unexpected server error occurred. Please try again.',
    status: response.status,
    correlationId: headerCorrelationId,
  });
}

async function requestJson<TResponse>(
  url: string,
  options: {
    readonly method: 'GET' | 'POST' | 'PATCH' | 'DELETE';
    readonly body?: unknown;
    readonly idempotencyKey?: string;
    readonly signal?: AbortSignal;
  },
): Promise<TResponse> {
  const headers: Record<string, string> = {
    Accept: 'application/json',
  };

  if (options.method !== 'GET') {
    const csrfToken = await fetchCsrfToken(options.signal);
    headers[CSRF_HEADER_NAME] = csrfToken;
    if (options.body !== undefined) {
      headers['Content-Type'] = 'application/json';
    }
    if (options.idempotencyKey) {
      headers[IDEMPOTENCY_HEADER_NAME] = options.idempotencyKey;
    }
  }

  let response: Response;
  try {
    response = await fetch(url, {
      method: options.method,
      credentials: 'same-origin',
      headers,
      body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
      signal: options.signal,
    });
  } catch (error) {
    if (error instanceof DOMException && error.name === 'AbortError') {
      throw error;
    }
    throw new ApiClientError({
      code: 'ERR-SYS-001',
      title: 'Network request failed. Check your connection and try again.',
      status: 0,
    });
  }

  if (!response.ok) {
    throw await parseProblemResponse(response);
  }

  return (await response.json()) as TResponse;
}

/**
 * Tracks a stable Idempotency-Key per submission intent.
 * Reuses the same key when retrying an unchanged payload, and generates a new key
 * when the serialized payload changes or after `reset()`.
 */
export class IdempotencyIntentManager {
  private lastSerializedPayload: string | null = null;
  private currentKey: string | null = null;

  getKeyForPayload(payload: unknown): string {
    const serialized = JSON.stringify(payload);
    if (this.currentKey !== null && this.lastSerializedPayload === serialized) {
      return this.currentKey;
    }
    this.lastSerializedPayload = serialized;
    this.currentKey = crypto.randomUUID();
    return this.currentKey;
  }

  reset(): void {
    this.lastSerializedPayload = null;
    this.currentKey = null;
  }
}

export async function createCaseApi(
  input: ValidatedCreateCaseInput,
  options?: { readonly idempotencyKey?: string; readonly signal?: AbortSignal },
): Promise<BusinessCaseClientDto> {
  return requestJson<BusinessCaseClientDto>('/api/v1/cases', {
    method: 'POST',
    body: input,
    idempotencyKey: options?.idempotencyKey,
    signal: options?.signal,
  });
}

export async function listCasesApi(params?: {
  readonly limit?: number;
  readonly cursor?: string | null;
  readonly status?: UpdatableCaseStatus;
  readonly signal?: AbortSignal;
}): Promise<ListCasesClientDto> {
  const search = new URLSearchParams();
  if (params?.limit !== undefined) {
    search.set('limit', String(params.limit));
  }
  if (params?.cursor) {
    search.set('cursor', params.cursor);
  }
  if (params?.status) {
    search.set('status', params.status);
  }
  const qs = search.toString();
  return requestJson<ListCasesClientDto>(qs ? `/api/v1/cases?${qs}` : '/api/v1/cases', {
    method: 'GET',
    signal: params?.signal,
  });
}

export async function updateCaseApi(
  caseId: string,
  input: ValidatedUpdateCaseInput,
  options?: { readonly signal?: AbortSignal },
): Promise<BusinessCaseClientDto> {
  return requestJson<BusinessCaseClientDto>(`/api/v1/cases/${encodeURIComponent(caseId)}`, {
    method: 'PATCH',
    body: input,
    signal: options?.signal,
  });
}

export async function saveRevisionApi(
  caseId: string,
  input: ValidatedSaveRevisionInput,
  options?: { readonly idempotencyKey?: string; readonly signal?: AbortSignal },
): Promise<SaveRevisionClientDto> {
  return requestJson<SaveRevisionClientDto>(
    `/api/v1/cases/${encodeURIComponent(caseId)}/revisions`,
    {
      method: 'POST',
      body: input,
      idempotencyKey: options?.idempotencyKey,
      signal: options?.signal,
    },
  );
}

export async function getRevisionApi(
  caseId: string,
  revisionNo: number,
  options?: { readonly signal?: AbortSignal },
): Promise<GetRevisionClientDto> {
  return requestJson<GetRevisionClientDto>(
    `/api/v1/cases/${encodeURIComponent(caseId)}/revisions/${revisionNo}`,
    {
      method: 'GET',
      signal: options?.signal,
    },
  );
}

export async function attachEvidenceApi(
  caseId: string,
  revisionNo: number,
  input: ValidatedAttachEvidenceInput,
  options?: { readonly idempotencyKey?: string; readonly signal?: AbortSignal },
): Promise<EvidenceItemClientDto> {
  return requestJson<EvidenceItemClientDto>(
    `/api/v1/cases/${encodeURIComponent(caseId)}/revisions/${revisionNo}/evidence`,
    {
      method: 'POST',
      body: input,
      idempotencyKey: options?.idempotencyKey,
      signal: options?.signal,
    },
  );
}

export async function runCalculationApi(
  caseId: string,
  revisionNo: number,
  input: RunCalculationRequestBody,
  options?: { readonly signal?: AbortSignal },
): Promise<CalculationRunClientDto> {
  return requestJson<CalculationRunClientDto>(
    `/api/v1/cases/${encodeURIComponent(caseId)}/revisions/${revisionNo}/runs`,
    {
      method: 'POST',
      body: input,
      signal: options?.signal,
    },
  );
}

export async function getCalculationRunApi(
  runId: string,
  options?: { readonly includeTrace?: boolean; readonly signal?: AbortSignal },
): Promise<CalculationRunClientDto> {
  const qs = options?.includeTrace ? '?include=trace' : '';
  return requestJson<CalculationRunClientDto>(`/api/v1/runs/${encodeURIComponent(runId)}${qs}`, {
    method: 'GET',
    signal: options?.signal,
  });
}

export async function getRulePackApi(
  packId: string,
  options?: { readonly signal?: AbortSignal },
): Promise<RulePackClientDto> {
  return requestJson<RulePackClientDto>(`/api/v1/rule-packs/${encodeURIComponent(packId)}`, {
    method: 'GET',
    signal: options?.signal,
  });
}

export async function generateMemoApi<TMemo>(
  runId: string,
  options: { readonly idempotencyKey: string; readonly signal?: AbortSignal },
): Promise<TMemo> {
  return requestJson<TMemo>(`/api/v1/runs/${encodeURIComponent(runId)}/memos`, {
    method: 'POST',
    idempotencyKey: options.idempotencyKey,
    body: {},
    signal: options.signal,
  });
}
