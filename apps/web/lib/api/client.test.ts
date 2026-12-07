import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  ApiClientError,
  attachEvidenceApi,
  createCaseApi,
  getRevisionApi,
  IdempotencyIntentManager,
  saveRevisionApi,
} from './client';

describe('Browser API Client', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('reuses Idempotency-Key for unchanged payloads and rotates on change or reset', () => {
    const tracker = new IdempotencyIntentManager();
    const key1 = tracker.getKeyForPayload({ title: 'My Book' });
    const key2 = tracker.getKeyForPayload({ title: 'My Book' });
    expect(key1).toBe(key2);

    const key3 = tracker.getKeyForPayload({ title: 'Updated Book' });
    expect(key3).not.toBe(key1);

    tracker.reset();
    const key4 = tracker.getKeyForPayload({ title: 'Updated Book' });
    expect(key4).not.toBe(key3);
  });

  it('fetches CSRF token and attaches x-csrf-token and idempotency-key on mutations', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ csrfToken: 'csrf-tok-123' }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        }),
      )
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            id: '11111111-1111-4111-8111-111111111111',
            title: 'Test Case',
            status: 'active',
            createdAt: '2026-11-30T00:00:00.000Z',
            updatedAt: '2026-11-30T00:00:00.000Z',
          }),
          { status: 201, headers: { 'Content-Type': 'application/json' } },
        ),
      );
    vi.stubGlobal('fetch', fetchMock);

    const created = await createCaseApi({ title: 'Test Case' }, { idempotencyKey: 'idem-key-1' });
    expect(created.title).toBe('Test Case');

    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(fetchMock.mock.calls[0]?.[0]).toBe('/api/auth/csrf');
    expect(fetchMock.mock.calls[0]?.[1]).toMatchObject({
      method: 'GET',
      credentials: 'same-origin',
    });

    expect(fetchMock.mock.calls[1]?.[0]).toBe('/api/v1/cases');
    expect(fetchMock.mock.calls[1]?.[1]).toMatchObject({
      method: 'POST',
      credentials: 'same-origin',
      headers: expect.objectContaining({
        'x-csrf-token': 'csrf-tok-123',
        'idempotency-key': 'idem-key-1',
        'Content-Type': 'application/json',
      }),
    });
  });

  it('parses RFC 7807 ApiProblemBody with correlationId and fieldErrors', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ csrfToken: 'csrf-tok-123' }), { status: 200 }),
      )
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            type: 'https://nimphy.example/errors/ERR-VAL-001',
            code: 'ERR-VAL-001',
            title: 'Validation failed',
            status: 422,
            correlationId: 'corr-abc-123',
            errors: [
              {
                path: 'inputs.marketplace',
                code: 'ERR-VAL-002',
                message: 'marketplace must be a non-empty string',
              },
            ],
          }),
          {
            status: 422,
            headers: {
              'Content-Type': 'application/json',
              'x-correlation-id': 'corr-abc-123',
            },
          },
        ),
      );
    vi.stubGlobal('fetch', fetchMock);

    let caught: unknown;
    try {
      await saveRevisionApi('11111111-1111-4111-8111-111111111111', {
        inputsSchemaVersion: 1,
        inputs: {
          marketplace: '',
          format: 'ebook',
          listPrice: { value: { amountMinor: 999, currency: 'USD' }, provenance: 'user_input' },
          fixedCosts: [],
          scenarios: {
            low: { units: 10, listPriceMinor: 999 },
            base: { units: 50, listPriceMinor: 999 },
            high: { units: 100, listPriceMinor: 999 },
          },
        },
      });
    } catch (err) {
      caught = err;
    }

    expect(caught).toBeInstanceOf(ApiClientError);
    if (caught instanceof ApiClientError) {
      expect(caught.code).toBe('ERR-VAL-001');
      expect(caught.status).toBe(422);
      expect(caught.correlationId).toBe('corr-abc-123');
      expect(caught.fieldErrors).toHaveLength(1);
      expect(caught.fieldErrors[0]?.path).toBe('inputs.marketplace');
    }
  });

  it('fetches revision with evidence items via getRevisionApi and attaches evidence with CSRF + Idempotency-Key', async () => {
    const fetchMock = vi
      .fn()
      // 1. GET revision
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            revisionId: '22222222-2222-4222-8222-222222222222',
            caseId: '11111111-1111-4111-8111-111111111111',
            revisionNo: 1,
            inputsSchemaVersion: 1,
            inputs: {},
            inputsHash: 'hash-1',
            createdAt: '2026-11-30T00:00:00.000Z',
            evidenceItems: [],
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        ),
      )
      // 2. GET csrf token
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ csrfToken: 'csrf-ev-1' }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        }),
      )
      // 3. POST attachEvidence
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            id: '33333333-3333-4333-8333-333333333333',
            revisionId: '22222222-2222-4222-8222-222222222222',
            fieldPath: 'listPrice',
            provenance: 'official_fact',
            kind: 'url',
            summary: 'KDP rate table',
            sourceRef: 'https://kdp.amazon.com/rates',
            capturedAt: '2026-11-30',
            createdAt: '2026-11-30T00:01:00.000Z',
          }),
          { status: 201, headers: { 'Content-Type': 'application/json' } },
        ),
      );
    vi.stubGlobal('fetch', fetchMock);

    const rev = await getRevisionApi('11111111-1111-4111-8111-111111111111', 1);
    expect(rev.revisionNo).toBe(1);
    expect(rev.evidenceItems).toEqual([]);

    const created = await attachEvidenceApi(
      '11111111-1111-4111-8111-111111111111',
      1,
      {
        fieldPath: 'listPrice',
        provenance: 'official_fact',
        kind: 'url',
        summary: 'KDP rate table',
        sourceRef: 'https://kdp.amazon.com/rates',
        capturedAt: '2026-11-30',
      },
      { idempotencyKey: 'ev-idem-1' },
    );
    expect(created.fieldPath).toBe('listPrice');
    expect(fetchMock.mock.calls[2]?.[0]).toBe(
      '/api/v1/cases/11111111-1111-4111-8111-111111111111/revisions/1/evidence',
    );
    expect(fetchMock.mock.calls[2]?.[1]).toMatchObject({
      method: 'POST',
      credentials: 'same-origin',
      headers: expect.objectContaining({
        'Content-Type': 'application/json',
        'x-csrf-token': 'csrf-ev-1',
        'idempotency-key': 'ev-idem-1',
      }),
    });
  });
});
