import {
  PaymentConfigError,
  PaymentError,
  PaymentProviderResponseInvalidError,
  PaymentProviderUnavailableError,
} from '@nimphy/payments';

export interface FetchWithTimeoutOptions {
  readonly providerKey?: string;
  readonly correlationId?: string;
  readonly fetchImpl?: typeof fetch;
}

export interface FetchTextResult {
  readonly response: Response;
  readonly text: string;
}

export interface FetchJsonResult<T = unknown> {
  readonly response: Response;
  readonly data: T;
}

const LOCAL_DEV_HOSTNAMES = new Set(['localhost', '127.0.0.1', '[::1]']);

function isProductionRuntime(): boolean {
  return (
    typeof process !== 'undefined' &&
    typeof process.env === 'object' &&
    process.env !== null &&
    process.env.NODE_ENV === 'production'
  );
}

function validateFetchInputs(
  url: string,
  timeoutMs: number,
  options?: FetchWithTimeoutOptions,
): void {
  if (!Number.isFinite(timeoutMs) || timeoutMs <= 0) {
    throw new PaymentConfigError('fetchWithTimeout requires a positive timeoutMs', {
      providerKey: options?.providerKey,
      correlationId: options?.correlationId,
    });
  }

  let parsedUrl: URL;
  try {
    parsedUrl = new URL(url);
  } catch {
    throw new PaymentConfigError('fetchWithTimeout requires a valid URL', {
      providerKey: options?.providerKey,
      correlationId: options?.correlationId,
    });
  }

  if (parsedUrl.protocol === 'https:') {
    return;
  }

  if (parsedUrl.protocol === 'http:') {
    if (isProductionRuntime() || !LOCAL_DEV_HOSTNAMES.has(parsedUrl.hostname.toLowerCase())) {
      throw new PaymentConfigError(
        'fetchWithTimeout requires HTTPS; plain HTTP is restricted to local development loopback endpoints',
        {
          providerKey: options?.providerKey,
          correlationId: options?.correlationId,
        },
      );
    }
    return;
  }

  throw new PaymentConfigError('fetchWithTimeout supports only http/https URLs', {
    providerKey: options?.providerKey,
    correlationId: options?.correlationId,
  });
}

function createCallerAbortedError(
  options?: FetchWithTimeoutOptions,
): PaymentProviderUnavailableError {
  return new PaymentProviderUnavailableError('PSP HTTP request was cancelled by caller', {
    providerKey: options?.providerKey,
    correlationId: options?.correlationId,
    retryable: false,
    details: { cancellationReason: 'caller_abort' },
  });
}

function createFetchFailure(
  error: unknown,
  timedOut: boolean,
  callerAborted: boolean,
  timeoutMs: number,
  options?: FetchWithTimeoutOptions,
): Error {
  if (callerAborted) {
    return createCallerAbortedError(options);
  }

  if (timedOut) {
    return new PaymentProviderUnavailableError(`PSP HTTP request timed out after ${timeoutMs}ms`, {
      providerKey: options?.providerKey,
      correlationId: options?.correlationId,
      retryable: true,
      details: { cancellationReason: 'timeout', timeoutMs },
    });
  }

  if (error instanceof PaymentError) {
    return error;
  }

  const rawMessage = error instanceof Error ? error.message : 'unknown error';
  return new PaymentProviderUnavailableError(`PSP HTTP request failed: ${rawMessage}`, {
    providerKey: options?.providerKey,
    correlationId: options?.correlationId,
    retryable: true,
    details: { cancellationReason: 'network_error' },
  });
}

async function readTextWithSignal(response: Response, signal: AbortSignal): Promise<string> {
  if (signal.aborted) {
    void response.body?.cancel().catch(() => undefined);
    throw new Error('Aborted');
  }

  let onAbort: (() => void) | undefined;
  const abortPromise = new Promise<never>((_resolve, reject) => {
    onAbort = () => {
      void response.body?.cancel().catch(() => undefined);
      reject(new Error('Aborted'));
    };
    signal.addEventListener('abort', onAbort, { once: true });
  });

  try {
    return await Promise.race([response.text(), abortPromise]);
  } finally {
    if (onAbort) {
      signal.removeEventListener('abort', onAbort);
    }
  }
}

async function executeWithDeadline<T>(
  url: string,
  init: RequestInit,
  timeoutMs: number,
  options: FetchWithTimeoutOptions | undefined,
  consumeResponse: (response: Response, signal: AbortSignal) => Promise<T>,
): Promise<T> {
  validateFetchInputs(url, timeoutMs, options);

  const callerSignal = init.signal ?? undefined;
  if (callerSignal?.aborted) {
    throw createCallerAbortedError(options);
  }

  const controller = new AbortController();
  let timedOut = false;
  let callerAborted = false;

  const onCallerAbort = () => {
    callerAborted = true;
    controller.abort(callerSignal?.reason);
  };
  callerSignal?.addEventListener('abort', onCallerAbort, { once: true });

  const timeoutHandle = setTimeout(() => {
    timedOut = true;
    controller.abort();
  }, timeoutMs);

  const fetchFn = options?.fetchImpl ?? fetch;

  try {
    const response = await fetchFn(url, {
      ...init,
      signal: controller.signal,
    });
    return await consumeResponse(response, controller.signal);
  } catch (error) {
    throw createFetchFailure(error, timedOut, callerAborted, timeoutMs, options);
  } finally {
    clearTimeout(timeoutHandle);
    callerSignal?.removeEventListener('abort', onCallerAbort);
  }
}

/**
 * Provider-neutral HTTP fetch wrapper with explicit AbortController timeout
 * enforcement, caller AbortSignal composition, and sanitized error mapping.
 *
 * Timeout scope: covers request dispatch through response headers only.
 * Use `fetchTextWithTimeout` or `fetchJsonWithTimeout` when the total deadline
 * must also cover response body consumption.
 */
export async function fetchWithTimeout(
  url: string,
  init: RequestInit,
  timeoutMs: number,
  options?: FetchWithTimeoutOptions,
): Promise<Response> {
  return executeWithDeadline(url, init, timeoutMs, options, async (response) => response);
}

/**
 * Provider-neutral HTTP fetch wrapper that enforces a single combined deadline
 * and caller AbortSignal across both response headers and full text body read.
 */
export async function fetchTextWithTimeout(
  url: string,
  init: RequestInit,
  timeoutMs: number,
  options?: FetchWithTimeoutOptions,
): Promise<FetchTextResult> {
  return executeWithDeadline(url, init, timeoutMs, options, async (response, signal) => {
    const text = await readTextWithSignal(response, signal);
    return { response, text };
  });
}

/**
 * Provider-neutral HTTP fetch wrapper that enforces a single combined deadline
 * and caller AbortSignal across response headers, body read, and JSON parsing.
 */
export async function fetchJsonWithTimeout<T = unknown>(
  url: string,
  init: RequestInit,
  timeoutMs: number,
  options?: FetchWithTimeoutOptions,
): Promise<FetchJsonResult<T>> {
  const { response, text } = await fetchTextWithTimeout(url, init, timeoutMs, options);
  try {
    return { response, data: JSON.parse(text) as T };
  } catch (error) {
    const rawMessage = error instanceof Error ? error.message : 'invalid JSON';
    throw new PaymentProviderResponseInvalidError(
      `PSP HTTP response was not valid JSON: ${rawMessage}`,
      {
        providerKey: options?.providerKey,
        correlationId: options?.correlationId,
      },
    );
  }
}
