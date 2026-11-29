import type { RulePackRepository } from '@nimphy/persistence';
import { TEST_EBOOK_STANDARD_1_0_0 } from '@nimphy/rules';
import { describe, expect, it, vi } from 'vitest';
import { publishRulePackArtifact } from './publisher';

describe('Trusted Rule Pack Publisher (unit validation)', () => {
  it('rejects structurally invalid Rule Pack before touching the database', async () => {
    const publishRulePack = vi.fn();
    const rulePackRepo = { publishRulePack } as unknown as RulePackRepository;

    await expect(
      publishRulePackArtifact({ rulePackRepo }, { artifact: { packKey: '' } }),
    ).rejects.toThrow();
    expect(publishRulePack).not.toHaveBeenCalled();
  });

  it('rejects non-published status (draft/retired) before touching the database', async () => {
    const publishRulePack = vi.fn();
    const rulePackRepo = { publishRulePack } as unknown as RulePackRepository;

    await expect(
      publishRulePackArtifact(
        { rulePackRepo },
        { artifact: { ...TEST_EBOOK_STANDARD_1_0_0, status: 'draft' } },
      ),
    ).rejects.toThrow(/status "published"/i);
    expect(publishRulePack).not.toHaveBeenCalled();
  });

  it('rejects tampered contentHash before touching the database', async () => {
    const publishRulePack = vi.fn();
    const rulePackRepo = { publishRulePack } as unknown as RulePackRepository;

    await expect(
      publishRulePackArtifact(
        { rulePackRepo },
        {
          artifact: {
            ...TEST_EBOOK_STANDARD_1_0_0,
            contentHash: 'sha256:0000000000000000000000000000000000000000000000000000000000000000',
          },
        },
      ),
    ).rejects.toThrow(/contentHash mismatch/i);
    expect(publishRulePack).not.toHaveBeenCalled();
  });

  it('invokes publishRulePack for valid published Rule Pack with verified hash', async () => {
    const publishRulePack = vi.fn(async () => ({
      ...TEST_EBOOK_STANDARD_1_0_0,
      content: TEST_EBOOK_STANDARD_1_0_0.content as unknown as Record<string, unknown>,
      createdAt: new Date('2026-11-28T00:00:00.000Z'),
    }));
    const rulePackRepo = { publishRulePack } as unknown as RulePackRepository;

    const result = await publishRulePackArtifact(
      { rulePackRepo },
      { artifact: TEST_EBOOK_STANDARD_1_0_0, correlationId: 'corr-pub-1' },
    );

    expect(publishRulePack).toHaveBeenCalledTimes(1);
    expect(result.record.packKey).toBe(TEST_EBOOK_STANDARD_1_0_0.packKey);
  });
});
