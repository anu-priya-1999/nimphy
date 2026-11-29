import {
  createDatabasePool,
  closeDatabasePool,
  createPgRulePackRepository,
  type RulePackRecord,
  type RulePackRepository,
} from '@nimphy/persistence';
import {
  RulePackInvalidError,
  parseRulePack,
  verifyRulePackContentHash,
  type RulePack,
} from '@nimphy/rules';

export interface PublishRulePackInput {
  readonly artifact: unknown;
  readonly correlationId?: string;
}

export interface PublishRulePackDeps {
  readonly rulePackRepo: RulePackRepository;
}

/**
 * Validates a Rule Pack artifact structurally (`parseRulePack`), verifies its
 * RFC 8785 canonical `contentHash` (`verifyRulePackContentHash`), enforces
 * publication metadata (`status === 'published'`), and publishes it through
 * the narrow `public.nimphy_publish_rule_pack(...)` PostgreSQL gate.
 */
export async function publishRulePackArtifact(
  deps: PublishRulePackDeps,
  input: PublishRulePackInput,
): Promise<{ readonly rulePack: RulePack; readonly record: RulePackRecord }> {
  const parsed = parseRulePack(input.artifact);

  if (parsed.status !== 'published') {
    throw new RulePackInvalidError(
      `Only Rule Packs with status "published" can be published (received "${parsed.status}")`,
      [
        {
          path: 'status',
          code: 'INVALID_STATUS',
          message: 'Rule Pack status must be "published" for publication',
        },
      ],
    );
  }

  // Verify RFC 8785 canonical content hash before touching the database
  verifyRulePackContentHash(parsed);

  const record = await deps.rulePackRepo.publishRulePack({
    packKey: parsed.packKey,
    version: parsed.version,
    marketplace: parsed.marketplace,
    format: parsed.format,
    currency: parsed.currency,
    effectiveFrom: parsed.effectiveFrom,
    effectiveTo: parsed.effectiveTo,
    content: parsed.content as unknown as Record<string, unknown>,
    contentHash: parsed.contentHash,
    sourceRef: parsed.sourceRef,
    sourceRetrievedAt: parsed.sourceRetrievedAt,
    status: 'published',
    correlationId: input.correlationId ?? null,
  });

  return { rulePack: parsed, record };
}

/**
 * Connects using the `nimphy_operator` role (`SET ROLE nimphy_operator`) via
 * `createDatabasePool`, validates the artifact, and publishes it.
 * Never accepts or uses DBA/superuser credentials.
 */
export async function publishRulePackWithOperatorPool(params: {
  readonly connectionString: string;
  readonly artifact: unknown;
  readonly correlationId?: string;
  readonly role?: string;
}): Promise<{ readonly rulePack: RulePack; readonly record: RulePackRecord }> {
  const pool = createDatabasePool({
    connectionString: params.connectionString,
    role: params.role ?? 'nimphy_operator',
  });

  try {
    const rulePackRepo = createPgRulePackRepository(pool);
    return await publishRulePackArtifact(
      { rulePackRepo },
      { artifact: params.artifact, correlationId: params.correlationId },
    );
  } finally {
    await closeDatabasePool(pool);
  }
}
