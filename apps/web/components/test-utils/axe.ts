import axe, { type AxeResults } from 'axe-core';
import { expect } from 'vitest';

export async function expectNoAxeViolations(container: HTMLElement): Promise<AxeResults> {
  const results = await axe.run(container);
  expect(results.violations).toEqual([]);
  return results;
}
