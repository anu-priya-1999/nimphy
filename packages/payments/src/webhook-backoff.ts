/**
 * Webhook retry backoff schedule (ADR-019, doc 08 §5.7).
 * 1 min, 5 min, 15 min, 1 h, 3 h, 6 h, 12 h; max_attempts = 8.
 */
export const DEFAULT_MAX_WEBHOOK_ATTEMPTS = 8;

const RETRY_DELAY_SECONDS: readonly number[] = [60, 300, 900, 3600, 10800, 21600, 43200];

export function computeWebhookRetryDelaySeconds(attemptCount: number): number {
  if (!Number.isInteger(attemptCount) || attemptCount < 1) {
    return RETRY_DELAY_SECONDS[0]!;
  }

  const index = Math.min(attemptCount - 1, RETRY_DELAY_SECONDS.length - 1);
  return RETRY_DELAY_SECONDS[index]!;
}
