import fs from 'node:fs';
import { afterEach, describe, expect, it, vi } from 'vitest';

describe('@nimphy/persistence runtime barrel', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('does not eagerly read bootstrap.sql or export admin bootstrap helpers when imported', async () => {
    vi.resetModules();
    const readFileSyncSpy = vi.spyOn(fs, 'readFileSync');

    const persistence = await import('./index');

    const bootstrapReads = readFileSyncSpy.mock.calls.filter(([filePath]) =>
      String(filePath).includes('bootstrap.sql'),
    );
    expect(bootstrapReads).toHaveLength(0);
    expect(persistence.createPgCaseRepository).toBeTypeOf('function');
    expect('BOOTSTRAP_ROLES_SQL' in persistence).toBe(false);
    expect('bootstrapDatabase' in persistence).toBe(false);
    expect('getBootstrapRolesSql' in persistence).toBe(false);
    expect('getBootstrapDatabaseSql' in persistence).toBe(false);
  });
});
