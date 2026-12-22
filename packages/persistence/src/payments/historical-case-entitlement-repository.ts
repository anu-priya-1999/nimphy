import type { CaseId, UserId } from '@nimphy/domain';
import type { SqlQueryClient } from '../db/types';
import type { HistoricalCaseEntitlementRepository } from './types';

/**
 * Narrow, read-only PostgreSQL reader for historical per-case dossier export
 * entitlements (ADR-018 compatibility). Never creates or modifies entitlements
 * and has no dependency on PayPal, order creation, or OrderRepository.
 */
export class PgHistoricalCaseEntitlementRepository implements HistoricalCaseEntitlementRepository {
  constructor(private readonly queryClient: SqlQueryClient) {}

  async hasActiveEntitlementForCaseForUser(input: {
    readonly caseId: CaseId;
    readonly userId: UserId;
  }): Promise<boolean> {
    const res = await this.queryClient.query<{ id: string }>(
      `SELECT id
         FROM entitlements
        WHERE case_id = $1
          AND user_id = $2
          AND status = 'active'
        LIMIT 1`,
      [input.caseId, input.userId],
    );
    return res.rows.length > 0;
  }
}

export function createPgHistoricalCaseEntitlementRepository(
  client: SqlQueryClient,
): HistoricalCaseEntitlementRepository {
  return new PgHistoricalCaseEntitlementRepository(client);
}
