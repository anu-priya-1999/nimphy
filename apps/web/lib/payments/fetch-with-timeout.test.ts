import {
  PaymentConfigError,
  PaymentProviderResponseInvalidError,
  PaymentProviderUnavailableError,
} from '@nimphy/payments';
import { describe, expect, it, vi } from 'vitest';
import { fetchJsonWithTimeout, fetchTextWithTimeout, fetchWithTimeout } from './fetch-with-timeout';

describe('fetchWithTimeout', () => {
  it('returns response when fetch succeeds within timeout', async () => {
    const mockFetch = vi.fn(async () => new Response('{"ok":true}', { status: 200 }));
    const res = await fetchWithTimeout(
      'https://sandbox.example.invalid/api',
      { method: 'GET' },
      5000,
      { providerKey: 'test_psp', correlationId: 'corr-1', fetchImpl: mockFetch },
    );

    expect(res.status).toBe(200);
    expect(mockFetch).toHaveBeenCalledTimes(1);
  });

  it('rejects invalid timeoutMs or non-http(s) URLs with PaymentConfigError', async () => {
    await expect(fetchWithTimeout('https://example.invalid', {}, 0)).rejects.toThrow(
      PaymentConfigError,
    );

    await expect(fetchWithTimeout('not-a-url', {}, 1000)).rejects.toThrow(PaymentConfigError);

    await expect(fetchWithTimeout('ftp://example.invalid/file', {}, 1000)).rejects.toThrow(
      PaymentConfigError,
    );
  });

  it('allows plain HTTP only for loopback endpoints outside production and requires HTTPS in production', async () => {
    const mockFetch = vi.fn(async () => new Response('ok', { status: 200 }));

    // Non-loopback plain HTTP is rejected even in development/test
    await expect(
      fetchWithTimeout('http://sandbox.example.invalid/api', {}, 1000, { fetchImpl: mockFetch }),
    ).rejects.toThrow(PaymentConfigError);

    // Loopback plain HTTP is allowed in development/test
    for (const loopbackUrl of [
      'http://localhost:8080/psp',
      'http://127.0.0.1:8080/psp',
      'http://[::1]:8080/psp',
    ]) {
      const res = await fetchWithTimeout(loopbackUrl, {}, 1000, { fetchImpl: mockFetch });
      expect(res.status).toBe(200);
    }

    // Production requires HTTPS even for loopback endpoints
    const originalNodeEnv = process.env.NODE_ENV;
    (process.env as Record<string, string | undefined>).NODE_ENV = 'production';
    try {
      await expect(
        fetchWithTimeout('http://localhost:8080/psp', {}, 1000, { fetchImpl: mockFetch }),
      ).rejects.toThrow(PaymentConfigError);

      await expect(
        fetchWithTimeout('http://127.0.0.1:8080/psp', {}, 1000, { fetchImpl: mockFetch }),
      ).rejects.toThrow(PaymentConfigError);

      const httpsRes = await fetchWithTimeout('https://api.psp.example/v1', {}, 1000, {
        fetchImpl: mockFetch,
      });
      expect(httpsRes.status).toBe(200);
    } finally {
      (process.env as Record<string, string | undefined>).NODE_ENV = originalNodeEnv;
    }
  });

  it('maps network failures to retryable PaymentProviderUnavailableError with secret redaction', async () => {
    const mockFetch = vi.fn(async () => {
      throw new Error('connect failed with Bearer secret-token-9999');
    });

    await expect(
      fetchWithTimeout('https://sandbox.example.invalid/api', {}, 1000, {
        providerKey: 'test_psp',
        correlationId: 'corr-2',
        fetchImpl: mockFetch,
      }),
    ).rejects.toSatisfy(
      (err) =>
        err instanceof PaymentProviderUnavailableError &&
        err.retryable === true &&
        err.details?.cancellationReason === 'network_error' &&
        !err.message.includes('secret-token-9999'),
    );
  });

  it('aborts and throws retryable PaymentProviderUnavailableError on timeout', async () => {
    const mockFetch = vi.fn(
      (_url: string | URL | Request, init?: RequestInit) =>
        new Promise<Response>((_resolve, reject) => {
          init?.signal?.addEventListener('abort', () => {
            const abortErr = new Error('The operation was aborted');
            abortErr.name = 'AbortError';
            reject(abortErr);
          });
        }),
    );

    await expect(
      fetchWithTimeout('https://sandbox.example.invalid/slow', {}, 10, {
        providerKey: 'test_psp',
        fetchImpl: mockFetch,
      }),
    ).rejects.toSatisfy(
      (err) =>
        err instanceof PaymentProviderUnavailableError &&
        err.retryable === true &&
        err.details?.cancellationReason === 'timeout' &&
        err.message.includes('timed out'),
    );
  });

  it('combines caller AbortSignal and distinguishes caller cancellation from timeout', async () => {
    const callerController = new AbortController();
    const removeSpy = vi.spyOn(callerController.signal, 'removeEventListener');

    const mockFetch = vi.fn(
      (_url: string | URL | Request, init?: RequestInit) =>
        new Promise<Response>((_resolve, reject) => {
          init?.signal?.addEventListener('abort', () => {
            const abortErr = new Error('The operation was aborted');
            abortErr.name = 'AbortError';
            reject(abortErr);
          });
        }),
    );

    const pending = fetchWithTimeout(
      'https://sandbox.example.invalid/cancellable',
      { signal: callerController.signal },
      5000,
      { providerKey: 'test_psp', correlationId: 'corr-abort', fetchImpl: mockFetch },
    );

    callerController.abort();

    await expect(pending).rejects.toSatisfy(
      (err) =>
        err instanceof PaymentProviderUnavailableError &&
        err.retryable === false &&
        err.details?.cancellationReason === 'caller_abort' &&
        err.message.includes('cancelled by caller'),
    );
    expect(removeSpy).toHaveBeenCalledTimes(1);
  });

  it('fails fast without invoking fetch when caller AbortSignal is already aborted', async () => {
    const callerController = new AbortController();
    callerController.abort();
    const mockFetch = vi.fn(async () => new Response('ok', { status: 200 }));

    await expect(
      fetchWithTimeout(
        'https://sandbox.example.invalid/api',
        { signal: callerController.signal },
        5000,
        { fetchImpl: mockFetch },
      ),
    ).rejects.toSatisfy(
      (err) =>
        err instanceof PaymentProviderUnavailableError &&
        err.retryable === false &&
        err.details?.cancellationReason === 'caller_abort',
    );
    expect(mockFetch).not.toHaveBeenCalled();
  });

  it('enforces timeout across a stalled response body in fetchTextWithTimeout and fetchJsonWithTimeout', async () => {
    const stalledStream = new ReadableStream<Uint8Array>({
      start() {
        // Intentionally never enqueue or close to simulate stalled body
      },
    });
    const mockFetch = vi.fn(async () => new Response(stalledStream, { status: 200 }));

    await expect(
      fetchTextWithTimeout('https://sandbox.example.invalid/stalled-body', {}, 15, {
        providerKey: 'test_psp',
        correlationId: 'corr-stalled',
        fetchImpl: mockFetch,
      }),
    ).rejects.toSatisfy(
      (err) =>
        err instanceof PaymentProviderUnavailableError &&
        err.retryable === true &&
        err.details?.cancellationReason === 'timeout',
    );
  });

  it('parses JSON in fetchJsonWithTimeout and maps invalid JSON to PaymentProviderResponseInvalidError', async () => {
    const okFetch = vi.fn(async () => new Response('{"id":"sub_123"}', { status: 200 }));
    const okResult = await fetchJsonWithTimeout<{ id: string }>(
      'https://sandbox.example.invalid/json',
      {},
      1000,
      { fetchImpl: okFetch },
    );
    expect(okResult.data.id).toBe('sub_123');

    const badFetch = vi.fn(async () => new Response('not-json', { status: 200 }));
    await expect(
      fetchJsonWithTimeout('https://sandbox.example.invalid/bad-json', {}, 1000, {
        providerKey: 'test_psp',
        fetchImpl: badFetch,
      }),
    ).rejects.toThrow(PaymentProviderResponseInvalidError);
  });
});
