import { expect, test } from '@playwright/test';
import { clerk } from '@clerk/testing/playwright';
const clerkEmail = process.env.E2E_CLERK_USER_EMAIL?.trim();
const clerkPassword = process.env.E2E_CLERK_USER_PASSWORD?.trim();
const hasAuthCredentials = Boolean(clerkEmail && clerkPassword);

test.describe('Case List, Create, and Input Form E2E', () => {
  test('unauthenticated visitor to /cases is redirected to /sign-in', async ({ page }) => {
    await page.goto('/cases');
    await expect(page).toHaveURL(/\/sign-in/);
  });

  test('authenticated user can create a case, save an immutable revision, and reload persisted values', async ({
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

    // 2. Open the case list
    await page.goto('/cases');
    await expect(page.getByRole('heading', { name: 'Business Cases' })).toBeVisible();

    // 3. Create a case
    const caseTitle = `E2E Book Case ${Date.now()}`;
    await page.getByRole('link', { name: 'New case' }).click();
    await expect(page).toHaveURL(/\/cases\/new$/);

    await page.getByLabel(/Case title/i).fill(caseTitle);
    await page.getByRole('button', { name: 'Create case' }).click();

    // 4. Open its input form
    await expect(page).toHaveURL(/\/cases\/[0-9a-f-]+\/inputs$/);
    await expect(page.getByRole('heading', { name: caseTitle })).toBeVisible();

    // 5. Enter a valid financial input set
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
    await expect(scenarioPriceInputs.nth(1)).toBeDisabled();
    await expect(scenarioPriceInputs.nth(1)).toHaveValue('14.99');
    await scenarioPriceInputs.nth(2).fill('17.99');

    // 6. Save an immutable revision
    await page.getByRole('button', { name: 'Save revision' }).click();
    await expect(page.getByText('Saved Revision #1')).toBeVisible();

    // 7. Reload and confirm persisted values
    await page.reload();
    await expect(page.getByText('Revision #1', { exact: true })).toBeVisible();
    await expect(page.getByLabel(/^Marketplace/i)).toHaveValue('Amazon KDP US');
    await expect(page.getByRole('textbox', { name: /^List price/i })).toHaveValue('14.99');
    await expect(page.getByRole('textbox', { name: /^Unit production cost/i })).toHaveValue('4.50');
    await expect(page.getByLabel(/^Label/i)).toHaveValue('Copyediting');
    await expect(page.getByLabel(/^Amount/i)).toHaveValue('900.00');
  });
});
