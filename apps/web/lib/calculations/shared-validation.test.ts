import { describe, expect, it, vi, afterEach } from 'vitest';
import {
  ApiClientError,
  getCalculationRunApi,
  getRulePackApi,
  runCalculationApi,
} from '../api/client';
import {
  mapCalculationApiErrorMessage,
  validateRunCalculationRequestBody,
} from './shared-validation';

describe('validateRunCalculationRequestBody (EP-009 parity)', () => {
  it('accepts 1 to 3 unique valid sensitivity drivers with exact decimal costVariancePercent', () => {
    const result = validateRunCalculationRequestBody({
      sensitivityDrivers: [
        { driver: 'units', perturbation: 100 },
        { driver: 'listPriceMinor', perturbation: 250 },
        { driver: 'costVariancePercent', perturbation: '2.5' },
      ],
    });

    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.data.sensitivityDrivers).toHaveLength(3);
    }
  });

  it('rejects unknown top-level and nested driver fields', () => {
    const result = validateRunCalculationRequestBody({
      asOf: '2026-01-01',
      sensitivityDrivers: [{ driver: 'units', perturbation: 50, extra: true }],
    });

    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.issues.some((i) => i.path === 'asOf')).toBe(true);
      expect(result.issues.some((i) => i.path === 'sensitivityDrivers[0].extra')).toBe(true);
    }
  });

  it('rejects empty, duplicate, and unsupported drivers', () => {
    const emptyRes = validateRunCalculationRequestBody({ sensitivityDrivers: [] });
    expect(emptyRes.ok).toBe(false);

    const dupRes = validateRunCalculationRequestBody({
      sensitivityDrivers: [
        { driver: 'units', perturbation: 10 },
        { driver: 'units', perturbation: 20 },
      ],
    });
    expect(dupRes.ok).toBe(false);
    if (!dupRes.ok) {
      expect(dupRes.issues.some((i) => i.message.includes('Duplicate'))).toBe(true);
    }

    const unsupportedRes = validateRunCalculationRequestBody({
      sensitivityDrivers: [{ driver: 'royaltyRate', perturbation: 5 }],
    });
    expect(unsupportedRes.ok).toBe(false);
  });

  it('rejects non-positive or non-integer perturbations and invalid decimal strings', () => {
    const zeroUnits = validateRunCalculationRequestBody({
      sensitivityDrivers: [{ driver: 'units', perturbation: 0 }],
    });
    expect(zeroUnits.ok).toBe(false);

    const floatPrice = validateRunCalculationRequestBody({
      sensitivityDrivers: [{ driver: 'listPriceMinor', perturbation: 12.5 }],
    });
    expect(floatPrice.ok).toBe(false);

    const zeroPercent = validateRunCalculationRequestBody({
      sensitivityDrivers: [{ driver: 'costVariancePercent', perturbation: '0.00' }],
    });
    expect(zeroPercent.ok).toBe(false);

    const badPercent = validateRunCalculationRequestBody({
      sensitivityDrivers: [{ driver: 'costVariancePercent', perturbation: '-5' }],
    });
    expect(badPercent.ok).toBe(false);
  });
});

describe('Calculation API client methods (EP-009, EP-010, EP-014)', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('runCalculationApi fetches CSRF token and posts to EP-009', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ csrfToken: 'csrf-123' }), {
          status: 200,
          headers: { 'content-type': 'application/json' },
        }),
      )
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            runId: 'run-1',
            resultsHash: 'sha256:abc',
          }),
          {
            status: 200,
            headers: { 'content-type': 'application/json' },
          },
        ),
      );

    vi.stubGlobal('fetch', fetchMock);

    const res = await runCalculationApi('case-1', 2, {
      sensitivityDrivers: [{ driver: 'units', perturbation: 100 }],
    });

    expect(res.runId).toBe('run-1');
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(fetchMock.mock.calls[1]?.[0]).toBe('/api/v1/cases/case-1/revisions/2/runs');
    const init = fetchMock.mock.calls[1]?.[1] as RequestInit;
    expect(init.method).toBe('POST');
    expect((init.headers as Record<string, string>)['x-csrf-token']).toBe('csrf-123');
  });

  it('getCalculationRunApi omits or includes ?include=trace based on options', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ runId: 'run-1' }), {
          status: 200,
          headers: { 'content-type': 'application/json' },
        }),
      )
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ runId: 'run-1', trace: {} }), {
          status: 200,
          headers: { 'content-type': 'application/json' },
        }),
      );

    vi.stubGlobal('fetch', fetchMock);

    await getCalculationRunApi('run-1');
    expect(fetchMock.mock.calls[0]?.[0]).toBe('/api/v1/runs/run-1');

    await getCalculationRunApi('run-1', { includeTrace: true });
    expect(fetchMock.mock.calls[1]?.[0]).toBe('/api/v1/runs/run-1?include=trace');
  });

  it('getRulePackApi fetches EP-014 and parses RFC 7807 error with correlationId', async () => {
    const fetchMock = vi.fn().mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          code: 'ERR-RES-001',
          title: 'Resource not found',
          status: 404,
          correlationId: 'corr-xyz',
        }),
        {
          status: 404,
          headers: {
            'content-type': 'application/problem+json',
            'x-correlation-id': 'corr-xyz',
          },
        },
      ),
    );

    vi.stubGlobal('fetch', fetchMock);

    await expect(getRulePackApi('pack-1')).rejects.toThrowError(ApiClientError);
    expect(mapCalculationApiErrorMessage('ERR-CALC-001', 'fallback')).toContain('Rule Pack');
    expect(mapCalculationApiErrorMessage('ERR-AUTH-001', 'fallback')).toContain('session');
  });
});
