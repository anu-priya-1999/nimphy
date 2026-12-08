import { expect, test } from '@playwright/test';
import { clerk } from '@clerk/testing/playwright';

const clerkEmail = process.env.E2E_CLERK_USER_EMAIL?.trim();
const clerkPassword = process.env.E2E_CLERK_USER_PASSWORD?.trim();
const hasAuthCredentials = Boolean(clerkEmail && clerkPassword);

test.describe('Evidence UI E2E', () => {
  test('unauthenticated visitor to /cases/[id]/evidence is redirected to /sign-in', async ({
    page,
  }) => {
    await page.goto('/cases/11111111-1111-4111-8111-111111111111/evidence');
    await expect(page).toHaveURL(/\/sign-in/);
  });

  test('authenticated user can attach evidence, resolve missing-evidence status, reload, and gets 404 for unknown case', async ({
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

    // 2. Non-owned / non-existent case returns 404
    const notFoundResponse = await page.goto(
      '/cases/00000000-0000-4000-8000-000000000000/evidence',
    );
    expect(notFoundResponse?.status()).toBe(404);

    // 3. Create a case and save an initial revision
    await page.goto('/cases/new');
    const caseTitle = `E2E Evidence Case ${Date.now()}`;
    await page.getByLabel(/Case title/i).fill(caseTitle);
    await page.getByRole('button', { name: 'Create case' }).click();

    await expect(page).toHaveURL(/\/cases\/[0-9a-f-]+\/inputs$/);

    await page.getByLabel(/^Marketplace/i).fill('Amazon KDP US');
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

    // 4. Navigate to the Evidence UI
    await page.getByRole('link', { name: 'Evidence', exact: true }).click();
    await expect(page).toHaveURL(/\/cases\/[0-9a-f-]+\/evidence$/);
    await expect(
      page.getByRole('heading', { name: `${caseTitle} — Evidence & Provenance` }),
    ).toBeVisible();
    await expect(page.getByText('3 missing fields')).toBeVisible();

    // 5. Attach evidence to listPrice
    await page.getByRole('button', { name: 'Attach for List price' }).click();
    await page.getByLabel(/^Provenance/i).selectOption('official_fact');
    await page.getByLabel(/^Evidence kind/i).selectOption('url');
    await page.getByLabel(/^Summary/i).fill('KDP US paperback pricing benchmark verified.');
    await page
      .getByLabel(/^Source reference/i)
      .fill('https://kdp.amazon.com/en_US/help/topic/G201834340');
    await page.getByLabel(/^Captured date/i).fill('2026-11-30');

    await page.getByRole('button', { name: 'Attach evidence' }).click();
    await expect(page.getByText('Evidence attached', { exact: true })).toBeVisible();
    await expect(page.getByText('Attached Evidence (1)')).toBeVisible();
    await expect(page.getByText('2 missing fields')).toBeVisible();

    // 6. Reload and verify persistence + missing-evidence resolution
    await page.reload();
    await expect(page.getByText('Attached Evidence (1)')).toBeVisible();
    await expect(page.getByText('KDP US paperback pricing benchmark verified.')).toBeVisible();
    await expect(
      page.getByText('https://kdp.amazon.com/en_US/help/topic/G201834340'),
    ).toBeVisible();
    await expect(page.getByText('2 missing fields')).toBeVisible();
  });
});
