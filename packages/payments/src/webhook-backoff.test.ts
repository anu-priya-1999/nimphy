import { describe, expect, it } from 'vitest';
import { DEFAULT_MAX_WEBHOOK_ATTEMPTS, computeWebhookRetryDelaySeconds } from './index';

describe('webhook-backoff', () => {
  it('returns the ADR-019 backoff schedule and clamps out-of-range attempts', () => {
    expect(DEFAULT_MAX_WEBHOOK_ATTEMPTS).toBe(8);
    expect(computeWebhookRetryDelaySeconds(0)).toBe(60);
    expect(computeWebhookRetryDelaySeconds(-2)).toBe(60);
    expect(computeWebhookRetryDelaySeconds(1.5)).toBe(60);
    expect(computeWebhookRetryDelaySeconds(1)).toBe(60);
    expect(computeWebhookRetryDelaySeconds(2)).toBe(300);
    expect(computeWebhookRetryDelaySeconds(3)).toBe(900);
    expect(computeWebhookRetryDelaySeconds(4)).toBe(3600);
    expect(computeWebhookRetryDelaySeconds(5)).toBe(10800);
    expect(computeWebhookRetryDelaySeconds(6)).toBe(21600);
    expect(computeWebhookRetryDelaySeconds(7)).toBe(43200);
    expect(computeWebhookRetryDelaySeconds(8)).toBe(43200);
  });
});
