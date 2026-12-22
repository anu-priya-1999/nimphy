// @vitest-environment jsdom

import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { expectNoAxeViolations } from '../test-utils/axe';
import { SubscriptionPlanStatusPanel } from './subscription-plan-status-panel';

describe('SubscriptionPlanStatusPanel', () => {
  afterEach(() => {
    cleanup();
  });

  it('renders Free plan status without any one-time checkout button and passes axe checks', async () => {
    const { container } = render(
      <SubscriptionPlanStatusPanel
        effectivePlanTier="free"
        billingInterval="permanent"
        subscriptionStatus={null}
        quotaPolicyStatus="pending_policy"
        calculationUsed={null}
        calculationLifetimeUsed={2}
        calculationLimit={null}
        canExportDossier={false}
        hasHistoricalCaseEntitlement={false}
      />,
    );

    expect(screen.getByText('Subscription & Dossier Access')).toBeTruthy();
    expect(screen.getByText('Free (permanent)')).toBeTruthy();
    expect(screen.getByText(/2 lifetime runs/)).toBeTruthy();
    expect(screen.queryByRole('button', { name: /Unlock with PayPal/i })).toBeNull();
    expect(screen.queryByText(/One-time purchase/i)).toBeNull();

    await expectNoAxeViolations(container);
  });

  it('renders historical ADR-018 entitlement status when present on a Free account', async () => {
    const { container } = render(
      <SubscriptionPlanStatusPanel
        effectivePlanTier="free"
        billingInterval="permanent"
        subscriptionStatus={null}
        quotaPolicyStatus="configured"
        calculationUsed={1}
        calculationLimit={5}
        canExportDossier={true}
        hasHistoricalCaseEntitlement={true}
      />,
    );

    expect(screen.getByText('1 / 5 runs')).toBeTruthy();
    expect(screen.getByText('Unlocked (historical ADR-018 entitlement)')).toBeTruthy();
    await expectNoAxeViolations(container);
  });
});
