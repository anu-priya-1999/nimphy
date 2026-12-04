import { defineConfig } from '@playwright/test';
import process from 'node:process';
import { createPlaywrightConfig } from './tests/e2e/playwright-env';

// Reuse the publishable key already configured for the Next.js application.
if (!process.env.CLERK_PUBLISHABLE_KEY && process.env.NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY) {
  process.env.CLERK_PUBLISHABLE_KEY = process.env.NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY;
}

export default defineConfig(createPlaywrightConfig(process.env));
