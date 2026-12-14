import { describe, expect, it } from 'vitest';
import {
  ORDER_STATUSES,
  evaluateOrderTransition,
  isOpenOrderStatus,
  isUnpaidExpirableOrderStatus,
  type OrderStatus,
  type OrderTransitionEvidence,
} from './index';

const ALL_EVIDENCE: readonly OrderTransitionEvidence[] = [
  'capture_response',
  'webhook',
  'reconciliation',
  'create_response',
  'create_error',
  'capture_cas',
  'capture_cas_stale_lease',
  'ttl_expiry',
  'reconciliation_expiry',
  'case_deletion',
];

const EXPECTED_ALLOWED: ReadonlyMap<string, readonly OrderTransitionEvidence[]> = new Map([
  ['CREATED->APPROVAL_PENDING', ['create_response']],
  ['CREATED->FAILED', ['create_error']],
  ['CREATED->EXPIRED', ['ttl_expiry', 'case_deletion']],
  ['APPROVAL_PENDING->APPROVED', ['webhook', 'reconciliation']],
  ['APPROVAL_PENDING->CAPTURE_REQUESTED', ['capture_cas']],
  ['APPROVAL_PENDING->EXPIRED', ['ttl_expiry', 'case_deletion']],
  ['APPROVED->CAPTURE_REQUESTED', ['capture_cas']],
  ['APPROVED->EXPIRED', ['ttl_expiry', 'case_deletion']],
  ['CAPTURE_REQUESTED->COMPLETED', ['capture_response', 'webhook', 'reconciliation']],
  ['CAPTURE_REQUESTED->FAILED', ['capture_response', 'webhook', 'reconciliation']],
  ['CAPTURE_REQUESTED->CAPTURE_REQUESTED', ['capture_cas_stale_lease']],
  ['CAPTURE_REQUESTED->EXPIRED', ['reconciliation_expiry']],
  ['COMPLETED->REFUNDED', ['webhook', 'reconciliation']],
  ['COMPLETED->REVERSED', ['webhook', 'reconciliation']],
]);

describe('evaluateOrderTransition', () => {
  it('allows or rejects every (from, to, evidence) tuple exactly as tabled in doc 08 §6', () => {
    for (const from of ORDER_STATUSES) {
      for (const to of ORDER_STATUSES) {
        const allowedEvidence = EXPECTED_ALLOWED.get(`${from}->${to}`);
        for (const evidence of ALL_EVIDENCE) {
          const result = evaluateOrderTransition(from, to, evidence);
          if (!allowedEvidence) {
            expect(result).toEqual({
              allowed: false,
              from,
              to,
              reason: 'INVALID_TRANSITION',
            });
          } else if (!allowedEvidence.includes(evidence)) {
            expect(result).toEqual({
              allowed: false,
              from,
              to,
              reason: 'DISALLOWED_EVIDENCE_SOURCE',
            });
          } else {
            expect(result.allowed).toBe(true);
            if (result.allowed) {
              expect(result.from).toBe(from);
              expect(result.to).toBe(to);
              if (to === 'COMPLETED') {
                expect(result.entitlementEffect).toBe('grant');
                expect(result.revokeReason).toBeUndefined();
              } else if (to === 'REFUNDED') {
                expect(result.entitlementEffect).toBe('revoke');
                expect(result.revokeReason).toBe('refund');
              } else if (to === 'REVERSED') {
                expect(result.entitlementEffect).toBe('revoke');
                expect(result.revokeReason).toBe('reversal');
              } else {
                expect(result.entitlementEffect).toBe('none');
              }
            }
          }
        }
      }
    }
  });

  it('classifies open and unpaid-expirable order statuses accurately', () => {
    const expectedOpen: ReadonlySet<OrderStatus> = new Set([
      'CREATED',
      'APPROVAL_PENDING',
      'APPROVED',
      'CAPTURE_REQUESTED',
    ]);
    const expectedUnpaidExpirable: ReadonlySet<OrderStatus> = new Set([
      'CREATED',
      'APPROVAL_PENDING',
      'APPROVED',
    ]);

    for (const status of ORDER_STATUSES) {
      expect(isOpenOrderStatus(status)).toBe(expectedOpen.has(status));
      expect(isUnpaidExpirableOrderStatus(status)).toBe(expectedUnpaidExpirable.has(status));
    }
  });
});
