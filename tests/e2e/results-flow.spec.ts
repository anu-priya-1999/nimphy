import { expect, test } from '@playwright/test';
import { clerk } from '@clerk/testing/playwright';

const clerkEmail = process.env.E2E_CLERK_USER_EMAIL?.trim();
const clerkPassword = process.env.E2E_CLERK_USER_PASSWORD?.trim();
const hasAuthCredentials = Boolean(clerkEmail && clerkPassword);

test.describe('Results UI E2E (STEP-018)', () => {
  test('unauthenticated visitor to /cases/[id]/runs/[runId] is redirected to /sign-in', async ({
    page,
  }) => {
    await page.goto(
      '/cases/11111111-1111-4111-8111-111111111111/runs/22222222-2222-4222-8222-222222222222',
    );
    await expect(page).toHaveURL(/\/sign-in/);
  });

  test('authenticated user saves revision, runs calculation, views persisted results, loads trace, reloads without recalculating, and gets 404 for unknown run', async ({
    page,
  }) => {
    test.skip(
      !hasAuthCredentials,
      'Requires E2E_CLERK_USER_EMAIL, E2E_CLERK_USER_PASSWORD, DATABASE_URL, and CSRF_SECRET',
    );

    // 1. Authenticate using Clerk's official Playwright helper
    await page.goto('/sign-in');
    await clerk.loaded({ page });
    await clerk.signIn({
      page,
      emailAddress: clerkEmail!,
    });

    // 2. Unknown / non-owned run returns 404
    const notFoundResponse = await page.goto(
      '/cases/00000000-0000-4000-8000-000000000000/runs/00000000-0000-4000-8000-000000000001',
    );
    expect(notFoundResponse?.status()).toBe(404);

    // 3. Create a case and save a valid revision matching synthetic TEST_PAPERBACK_US
    await page.goto('/cases/new');
    const caseTitle = `E2E Results Case ${Date.now()}`;
    await page.getByLabel(/Case title/i).fill(caseTitle);
    await page.getByRole('button', { name: 'Create case' }).click();

    await expect(page).toHaveURL(/\/cases\/[0-9a-f-]+\/inputs$/);

    await page.getByLabel(/^Marketplace/i).fill('TEST_MARKETPLACE');
    await page.getByLabel(/^Page count/i).fill('200');
    await page.getByRole('textbox', { name: /^List price/i }).fill('14.99');
    await page.getByRole('textbox', { name: /^Unit production cost/i }).fill('4.50');

    await page.getByRole('button', { name: 'Add fixed cost' }).click();
    await page.getByLabel(/^Label/i).fill('Copyediting');
    await page.getByLabel(/^Amount/i).fill('900.00');

    const unitInputs = page.getByLabel(/^Units/i);
    await unitInputs.nth(0).fill('100');
    await unitInputs.nth(1).fill('400');
    await unitInputs.nth(2).fill('1200');

    const scenarioPriceInputs = page.getByLabel(/Scenario list price/i);
    await scenarioPriceInputs.nth(0).fill('12.99');
    await scenarioPriceInputs.nth(2).fill('17.99');

    await page.getByRole('button', { name: 'Save revision' }).click();
    await expect(page.getByText('Saved Revision #1')).toBeVisible();

    // 4. Select sensitivity drivers and perturbations, then run calculation
    await page.getByLabel('List price perturbation').check();
    await page.getByLabel('Cost variance % perturbation').check();

    // Track POST /runs calls to ensure reload does NOT silently recalculate
    let postRunsCount = 0;
    page.on('request', (req) => {
      if (
        req.method() === 'POST' &&
        /\/api\/v1\/cases\/[^/]+\/revisions\/\d+\/runs$/.test(req.url())
      ) {
        postRunsCount += 1;
      }
    });

    await page.getByRole('button', { name: 'Run calculation' }).click();

    // 5. Navigates to persisted results route /cases/[id]/runs/[runId]
    await expect(page).toHaveURL(/\/cases\/[0-9a-f-]+\/runs\/[0-9a-f-]+$/);
    const resultsUrl = page.url();
    const runIdMatch = resultsUrl.match(/\/runs\/([0-9a-f-]+)$/);
    const runId = runIdMatch?.[1];
    expect(runId).toBeTruthy();
    expect(postRunsCount).toBe(1);

    // 6. Verify Rule Pack identity, Scenario results, Break-even, and Sensitivity ranking
    await expect(
      page.getByRole('heading', { name: `${caseTitle} — Calculation Results` }),
    ).toBeVisible();
    await expect(page.getByText(/TEST_PAPERBACK_US v\d+\.\d+\.\d+/)).toBeVisible();
    await expect(page.getByText('Scenario Results')).toBeVisible();
    await expect(page.getByText('Break-Even Analysis')).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Sensitivity Analysis' })).toBeVisible();
    await expect(page.getByText('3 declared drivers')).toBeVisible();

    // 7. Lazy-load trace viewer
    await page.getByRole('button', { name: 'Load calculation trace' }).click();
    await expect(page.getByRole('tab', { name: 'Base scenario' })).toBeVisible();
    await page.getByRole('tab', { name: 'Break-even' }).click();
    await expect(page.getByText('Exact unit contribution')).toBeVisible();

    // 8. Reload retains the same run and does NOT trigger another POST /runs
    await page.reload();
    await expect(page).toHaveURL(resultsUrl);
    await expect(page.getByText(runId!)).toBeVisible();
    expect(postRunsCount).toBe(1);
  });
});
