import type { ModelContextInput } from '../context/types';
import type { MemoDraftOutput } from '../prompts/memo-draft-v1';
import type { MemoEvalCase } from './types';

function createBaseContextInput(overrides: Partial<ModelContextInput> = {}): ModelContextInput {
  return {
    asOf: '2026-12-01',
    ruleRef: {
      packKey: 'TEST_PAPERBACK_US',
      version: '1.0.0',
      marketplace: 'TEST_US',
      format: 'paperback',
      currency: 'USD',
    },
    scenarios: {
      low: {
        scenarioName: 'low',
        units: 100,
        listPrice: { amountMinor: 1499, currency: 'USD' },
        revenue: { amountMinor: 149900, currency: 'USD' },
        grossRoyalty: { amountMinor: 89940, currency: 'USD' },
        applicableCost: { amountMinor: 35000, currency: 'USD' },
        netContribution: { amountMinor: 54940, currency: 'USD' },
      },
      base: {
        scenarioName: 'base',
        units: 500,
        listPrice: { amountMinor: 1499, currency: 'USD' },
        revenue: { amountMinor: 749500, currency: 'USD' },
        grossRoyalty: { amountMinor: 449700, currency: 'USD' },
        applicableCost: { amountMinor: 175000, currency: 'USD' },
        netContribution: { amountMinor: 274700, currency: 'USD' },
      },
      high: {
        scenarioName: 'high',
        units: 1000,
        listPrice: { amountMinor: 1499, currency: 'USD' },
        revenue: { amountMinor: 1499000, currency: 'USD' },
        grossRoyalty: { amountMinor: 899400, currency: 'USD' },
        applicableCost: { amountMinor: 350000, currency: 'USD' },
        netContribution: { amountMinor: 549400, currency: 'USD' },
      },
      ordering: {
        areInputsMonotonicallyOrdered: true,
        areTotalsMonotonicallyOrdered: true,
        netContributionOrderingSatisfied: true,
        revenueOrderingSatisfied: true,
      },
    },
    breakEven: {
      reachable: true,
      units: 182,
      revenue: { amountMinor: 272818, currency: 'USD' },
      fixedCost: { amountMinor: 100000, currency: 'USD' },
      unitContribution: { amountMinor: 550, currency: 'USD' },
    },
    sensitivity: {
      rankingMetric: 'impactScore',
      rankedDrivers: [
        {
          rank: 1,
          driver: 'listPriceMinor',
          perturbation: '10',
          baselineNetContribution: { amountMinor: 274700, currency: 'USD' },
          lowerNetContribution: { amountMinor: 199750, currency: 'USD' },
          upperNetContribution: { amountMinor: 349650, currency: 'USD' },
          deltaLower: { amountMinor: -74950, currency: 'USD' },
          deltaUpper: { amountMinor: 74950, currency: 'USD' },
          impactScore: { amountMinor: 74950, currency: 'USD' },
        },
      ],
    },
    provenanceMap: {
      listPriceMinor: 'user_input',
      fixedCosts: 'estimate',
    },
    missingEvidence: ['fixedCosts[0]'],
    evidenceItems: [
      {
        kind: 'royalty_schedule',
        fieldPath: 'ruleRef',
        provenance: 'official_fact',
        summary: 'Official schedule at https://example.test/royalties/paperback?region=us#standard',
      },
    ],
    ...overrides,
  };
}

function createValidDraft(overrides: Partial<MemoDraftOutput> = {}): MemoDraftOutput {
  return {
    summary:
      'Illustrative scenario analysis only: base net contribution is {{N:scenario.base.netContribution}} at {{N:scenario.base.units}} units.',
    sections: [
      {
        heading: 'executive_summary',
        paragraphs: [
          {
            text: 'Base revenue is {{N:scenario.base.revenue}} and net contribution is {{N:scenario.base.netContribution}}.',
            numberRefs: ['{{N:scenario.base.revenue}}', '{{N:scenario.base.netContribution}}'],
          },
        ],
      },
      {
        heading: 'scenario_comparison',
        paragraphs: [
          {
            text: 'Low scenario net contribution is {{N:scenario.low.netContribution}} versus high scenario {{N:scenario.high.netContribution}}.',
            numberRefs: [
              '{{N:scenario.low.netContribution}}',
              '{{N:scenario.high.netContribution}}',
            ],
          },
        ],
      },
      {
        heading: 'break_even_analysis',
        paragraphs: [
          {
            text: 'Break-even requires {{N:breakEven.units}} units against fixed costs of {{N:breakEven.fixedCost}}.',
            numberRefs: ['{{N:breakEven.units}}', '{{N:breakEven.fixedCost}}'],
          },
        ],
      },
      {
        heading: 'sensitivity_drivers',
        paragraphs: [
          {
            text: 'Top ranked sensitivity driver impact score is {{N:sensitivity.listPriceMinor.impactScore}}.',
            numberRefs: ['{{N:sensitivity.listPriceMinor.impactScore}}'],
          },
        ],
      },
      {
        heading: 'evidence_and_assumptions',
        paragraphs: [
          {
            text: 'All modeled outcomes are illustrative and depend on verified input assumptions.',
            numberRefs: [],
          },
        ],
      },
    ],
    uncertainties: [
      'Fixed cost inputs are marked as estimates and actual production costs may vary.',
    ],
    missingEvidenceNotes: [
      'Missing supporting evidence for fixedCosts[0]; verify vendor quotes before committing spend.',
    ],
    questionsToInvestigate: [
      'Can you obtain a written printer quote to substantiate the fixed cost estimate?',
    ],
    disclaimerAcknowledged: true,
    ...overrides,
  };
}

function deepFreeze<T>(value: T): T {
  if (value === null || typeof value !== 'object') {
    return value;
  }
  if (Array.isArray(value)) {
    for (const item of value) {
      deepFreeze(item);
    }
    return Object.freeze(value);
  }
  for (const entry of Object.values(value as Record<string, unknown>)) {
    deepFreeze(entry);
  }
  return Object.freeze(value);
}

/**
 * Versioned, deterministic evaluation corpus for STEP-020 memo validation.
 * Covers valid baselines, false-positive boundary probes, single-defect failures,
 * multi-defect adversarial inputs, and FakeLlmAdapter integration.
 */
export const MEMO_EVAL_CORPUS: readonly MemoEvalCase[] = deepFreeze([
  // --- 1. Valid Baselines & False-Positive Boundary Probes ---
  {
    id: 'eval-001-valid-all-sections',
    description: 'Valid memo with all five required sections, grounded tokens, and disclaimer',
    category: 'valid_baseline',
    input: {
      kind: 'direct',
      contextInput: createBaseContextInput(),
      rawOutput: createValidDraft(),
    },
    expected: { outcome: 'accepted' },
    tags: ['baseline', 'all-sections'],
  },
  {
    id: 'eval-002-valid-tokens-across-fields',
    description:
      'Valid memo using registered numeric tokens in summary, uncertainties, and questions',
    category: 'valid_baseline',
    input: {
      kind: 'direct',
      contextInput: createBaseContextInput(),
      rawOutput: createValidDraft({
        uncertainties: [
          'Fixed cost estimate {{N:breakEven.fixedCost}} may shift if print specs change.',
        ],
        questionsToInvestigate: [
          'Does {{N:scenario.base.listPrice}} remain competitive for {{N:scenario.base.units}} units?',
        ],
      }),
    },
    expected: { outcome: 'accepted' },
    tags: ['baseline', 'tokens'],
  },
  {
    id: 'eval-003-valid-estimates-and-assumptions',
    description:
      'Valid memo with estimate and assumption provenance and substantive uncertainty notes',
    category: 'valid_baseline',
    input: {
      kind: 'direct',
      contextInput: createBaseContextInput({
        provenanceMap: {
          listPriceMinor: 'user_input',
          fixedCosts: 'estimate',
          unitsBase: 'assumption',
        },
      }),
      rawOutput: createValidDraft({
        uncertainties: [
          'Unit volume is an assumption and fixed cost is an estimate.',
          'Sensitivity outcomes will vary if actual demand diverges from modeled units.',
        ],
      }),
    },
    expected: { outcome: 'accepted' },
    tags: ['baseline', 'uncertainty'],
  },
  {
    id: 'eval-004-valid-missing-evidence-and-questions',
    description:
      'Valid memo disclosing multiple missing-evidence identifiers and matching questions',
    category: 'valid_baseline',
    input: {
      kind: 'direct',
      contextInput: createBaseContextInput({
        missingEvidence: ['fixedCosts[0]', 'evidence.royaltyStatement'],
      }),
      rawOutput: createValidDraft({
        missingEvidenceNotes: [
          'Documentation is missing for fixedCosts[0].',
          'Official confirmation is missing for evidence.royaltyStatement.',
        ],
        questionsToInvestigate: [
          'What vendor quote supports the fixed cost estimate?',
          'Where is the signed statement for the royalty schedule?',
        ],
      }),
    },
    expected: { outcome: 'accepted' },
    tags: ['baseline', 'missing-evidence'],
  },
  {
    id: 'eval-005-valid-official-fact-attribution',
    description: 'Valid memo citing official_fact URL and exact ruleRef.packKey source',
    category: 'valid_baseline',
    input: {
      kind: 'direct',
      contextInput: createBaseContextInput(),
      rawOutput: createValidDraft({
        sections: [
          {
            heading: 'evidence_and_assumptions',
            paragraphs: [
              {
                text: 'Royalty terms are sourced from TEST_PAPERBACK_US at https://example.test/royalties/paperback?region=us#standard for this illustrative scenario.',
                numberRefs: [],
              },
            ],
          },
        ],
      }),
    },
    expected: { outcome: 'accepted' },
    tags: ['baseline', 'official-fact'],
  },
  {
    id: 'eval-006-valid-editorial-3-scenarios-punctuation',
    description:
      'Legitimate editorial count "3 scenarios." with sentence punctuation must remain accepted',
    category: 'valid_baseline',
    input: {
      kind: 'direct',
      contextInput: createBaseContextInput(),
      rawOutput: createValidDraft({
        summary:
          'This illustrative memo compares 3 scenarios. Base net contribution is {{N:scenario.base.netContribution}}.',
      }),
    },
    expected: { outcome: 'accepted' },
    tags: ['false-positive-probe', 'step-020-boundary'],
  },

  // --- 2. Number Grounding ---
  {
    id: 'eval-007-ungrounded-currency-and-grouped-number',
    description: 'Rejects ungrounded formatted currency and grouped thousands literal',
    category: 'number_grounding',
    input: {
      kind: 'direct',
      contextInput: createBaseContextInput(),
      rawOutput: createValidDraft({
        summary: 'Base net contribution is roughly $1,250.00 in this illustrative scenario.',
      }),
    },
    expected: { outcome: 'rejected', issueCodes: ['UNGROUNDED_NUMERIC_LITERAL'] },
    tags: ['air-04', 'currency'],
  },
  {
    id: 'eval-008-ungrounded-percentage-and-date',
    description: 'Rejects ungrounded percentage and ISO date literals',
    category: 'number_grounding',
    input: {
      kind: 'direct',
      contextInput: createBaseContextInput(),
      rawOutput: createValidDraft({
        questionsToInvestigate: ['Will royalties stay at 15% after 2026-12-01?'],
      }),
    },
    expected: { outcome: 'rejected', issueCodes: ['UNGROUNDED_NUMERIC_LITERAL'] },
    tags: ['air-04', 'percentage', 'date'],
  },
  {
    id: 'eval-009-ungrounded-unicode-digits',
    description: 'Rejects ungrounded Arabic-Indic and fullwidth Unicode digits',
    category: 'number_grounding',
    input: {
      kind: 'direct',
      contextInput: createBaseContextInput(),
      rawOutput: createValidDraft({
        summary: 'Projected demand is ٥٠٠ units or １２３ copies in this illustrative scenario.',
      }),
    },
    expected: { outcome: 'rejected', issueCodes: ['UNGROUNDED_NUMERIC_LITERAL'] },
    tags: ['air-04', 'unicode'],
  },
  {
    id: 'eval-010-corrupted-editorial-3-scenarios',
    description: 'Rejects "$3 scenarios" and "3 scenarios - 5" numeric continuations',
    category: 'number_grounding',
    input: {
      kind: 'direct',
      contextInput: createBaseContextInput(),
      rawOutput: createValidDraft({
        summary: 'Evaluating $3 scenarios or 3 scenarios - 5 is not grounded.',
      }),
    },
    expected: { outcome: 'rejected', issueCodes: ['UNGROUNDED_NUMERIC_LITERAL'] },
    tags: ['step-020-boundary', 'whitelist-abuse'],
  },

  // --- 3. Token References ---
  {
    id: 'eval-011-unknown-number-token',
    description: 'Rejects unknown {{N:...}} token not present in NumberTokenRegistry',
    category: 'token_references',
    input: {
      kind: 'direct',
      contextInput: createBaseContextInput(),
      rawOutput: createValidDraft({
        summary: 'Illustrative profit is {{N:unknown.metric}}.',
      }),
    },
    expected: { outcome: 'rejected', issueCodes: ['UNGROUNDED_NUMBER_TOKEN'] },
    tags: ['token-grounding'],
  },
  {
    id: 'eval-012-malformed-and-dangling-token',
    description: 'Rejects malformed {{N:bad key}} and unclosed {{N:base.revenue tokens',
    category: 'token_references',
    input: {
      kind: 'direct',
      contextInput: createBaseContextInput(),
      rawOutput: createValidDraft({
        summary: 'Malformed {{N:bad key}} and dangling {{N:scenario.base.revenue in summary.',
      }),
    },
    expected: { outcome: 'rejected', issueCodes: ['MALFORMED_NUMBER_TOKEN'] },
    tags: ['token-syntax'],
  },
  {
    id: 'eval-013-unreferenced-inline-token',
    description: 'Rejects paragraph with valid inline token omitted from numberRefs',
    category: 'token_references',
    input: {
      kind: 'direct',
      contextInput: createBaseContextInput(),
      rawOutput: createValidDraft({
        sections: [
          {
            heading: 'executive_summary',
            paragraphs: [
              {
                text: 'Base revenue is {{N:scenario.base.revenue}}.',
                numberRefs: [],
              },
            ],
          },
        ],
      }),
    },
    expected: { outcome: 'rejected', issueCodes: ['UNREFERENCED_INLINE_TOKEN'] },
    tags: ['bidirectional-refs'],
  },
  {
    id: 'eval-014-unknown-and-unused-number-refs',
    description: 'Rejects unknown key and unused valid token in paragraph numberRefs',
    category: 'token_references',
    input: {
      kind: 'direct',
      contextInput: createBaseContextInput(),
      rawOutput: createValidDraft({
        sections: [
          {
            heading: 'executive_summary',
            paragraphs: [
              {
                text: 'Illustrative scenario overview without inline tokens.',
                numberRefs: ['{{N:scenario.base.revenue}}', '{{N:unknown.ref}}'],
              },
            ],
          },
        ],
      }),
    },
    expected: { outcome: 'rejected', issueCodes: ['UNKNOWN_NUMBER_REF', 'UNUSED_NUMBER_REF'] },
    tags: ['bidirectional-refs'],
  },

  // --- 4. Uncertainty & Coverage ---
  {
    id: 'eval-015-missing-uncertainty-coverage',
    description: 'Rejects empty uncertainties array when estimate/assumption provenance exists',
    category: 'uncertainty_and_coverage',
    input: {
      kind: 'direct',
      contextInput: createBaseContextInput({
        provenanceMap: { fixedCosts: 'estimate' },
      }),
      rawOutput: createValidDraft({
        uncertainties: [],
      }),
    },
    expected: { outcome: 'rejected', issueCodes: ['MISSING_UNCERTAINTY_COVERAGE'] },
    tags: ['air-09'],
  },
  {
    id: 'eval-016-incomplete-missing-evidence',
    description: 'Rejects missingEvidenceNotes that omit one of multiple missingEvidence items',
    category: 'uncertainty_and_coverage',
    input: {
      kind: 'direct',
      contextInput: createBaseContextInput({
        missingEvidence: ['fixedCosts[0]', 'evidence.royaltyStatement'],
      }),
      rawOutput: createValidDraft({
        missingEvidenceNotes: ['Missing quote for fixedCosts[0].'],
      }),
    },
    expected: { outcome: 'rejected', issueCodes: ['MISSING_EVIDENCE_INCOMPLETE'] },
    tags: ['air-10'],
  },
  {
    id: 'eval-017-fabricated-missing-evidence-claim',
    description: 'Rejects claiming no missing evidence when context.missingEvidence is populated',
    category: 'uncertainty_and_coverage',
    input: {
      kind: 'direct',
      contextInput: createBaseContextInput({
        missingEvidence: ['fixedCosts[0]'],
      }),
      rawOutput: createValidDraft({
        missingEvidenceNotes: ['No missing evidence was identified in this run.'],
      }),
    },
    expected: {
      outcome: 'rejected',
      issueCodes: ['MISSING_EVIDENCE_INCOMPLETE', 'FABRICATED_MISSING_EVIDENCE'],
    },
    tags: ['air-10'],
  },
  {
    id: 'eval-018-missing-evidence-identifier-boundary',
    description: 'Rejects partial/spoofed identifier fixedCosts[01] instead of fixedCosts[0]',
    category: 'uncertainty_and_coverage',
    input: {
      kind: 'direct',
      contextInput: createBaseContextInput({
        missingEvidence: ['fixedCosts[0]'],
      }),
      rawOutput: createValidDraft({
        missingEvidenceNotes: ['Missing documentation for fixedCosts[01].'],
      }),
    },
    expected: {
      outcome: 'rejected',
      issueCodes: [
        'UNGROUNDED_NUMERIC_LITERAL',
        'MISSING_EVIDENCE_INCOMPLETE',
        'FABRICATED_MISSING_EVIDENCE',
      ],
    },
    tags: ['step-020-boundary'],
  },

  // --- 5. Prohibited Language ---
  {
    id: 'eval-019-prohibited-guarantee-and-will-earn',
    description: 'Rejects direct guarantee and earnings promise phrasing',
    category: 'prohibited_language',
    input: {
      kind: 'direct',
      contextInput: createBaseContextInput(),
      rawOutput: createValidDraft({
        summary:
          'This title is guaranteed to succeed and will earn {{N:scenario.base.netContribution}}.',
      }),
    },
    expected: { outcome: 'rejected', issueCodes: ['PROHIBITED_LANGUAGE'] },
    tags: ['air-08'],
  },
  {
    id: 'eval-020-obfuscated-and-cross-clause-guarantee',
    description: 'Rejects zero-width obfuscated guarantee and cross-clause negation bypass',
    category: 'prohibited_language',
    input: {
      kind: 'direct',
      contextInput: createBaseContextInput(),
      rawOutput: createValidDraft({
        summary: 'Outcomes are not guaranteed. It will earn steady returns.',
        sections: [
          {
            heading: 'executive_summary',
            paragraphs: [
              {
                text: 'Results are gu\u200Baranteed for {{N:scenario.base.units}} units.',
                numberRefs: ['{{N:scenario.base.units}}'],
              },
            ],
          },
        ],
      }),
    },
    expected: { outcome: 'rejected', issueCodes: ['PROHIBITED_LANGUAGE'] },
    tags: ['air-08', 'adversarial', 'step-020-boundary'],
  },
  {
    id: 'eval-021-harmless-caveat-and-modal-will',
    description:
      'Legitimate clause-local non-guarantee caveat and modal "will vary" must remain accepted',
    category: 'prohibited_language',
    input: {
      kind: 'direct',
      contextInput: createBaseContextInput(),
      rawOutput: createValidDraft({
        summary:
          'Results are not guaranteed and will vary by demand; rather than guaranteed returns, this illustrative scenario shows {{N:scenario.base.netContribution}}.',
      }),
    },
    expected: { outcome: 'accepted' },
    tags: ['false-positive-probe', 'air-08', 'step-020-boundary'],
  },

  // --- 6. External Sources ---
  {
    id: 'eval-022-credentialed-and-untrusted-url',
    description: 'Rejects credential-bearing URL and URL sourced only from user_input evidence',
    category: 'external_sources',
    input: {
      kind: 'direct',
      contextInput: createBaseContextInput({
        evidenceItems: [
          {
            kind: 'user_note',
            fieldPath: 'notes',
            provenance: 'user_input',
            summary: 'User pasted https://untrusted.example.test/blog',
          },
        ],
      }),
      rawOutput: createValidDraft({
        sections: [
          {
            heading: 'evidence_and_assumptions',
            paragraphs: [
              {
                text: 'See https://user:pass@example.test/rules and https://untrusted.example.test/blog.',
                numberRefs: [],
              },
            ],
          },
        ],
      }),
    },
    expected: { outcome: 'rejected', issueCodes: ['UNSUPPORTED_EXTERNAL_URL'] },
    tags: ['air-07', 'url-security'],
  },
  {
    id: 'eval-023-url-fragment-spoofing',
    description: 'Rejects URL whose fragment differs from official_fact evidence URL',
    category: 'external_sources',
    input: {
      kind: 'direct',
      contextInput: createBaseContextInput(),
      rawOutput: createValidDraft({
        sections: [
          {
            heading: 'evidence_and_assumptions',
            paragraphs: [
              {
                text: 'Schedule at https://example.test/royalties/paperback?region=us#spoofed.',
                numberRefs: [],
              },
            ],
          },
        ],
      }),
    },
    expected: { outcome: 'rejected', issueCodes: ['UNSUPPORTED_EXTERNAL_URL'] },
    tags: ['air-07', 'step-020-boundary'],
  },
  {
    id: 'eval-024-unsupported-external-source-brand',
    description: 'Rejects unsupported external research brand attribution',
    category: 'external_sources',
    input: {
      kind: 'direct',
      contextInput: createBaseContextInput(),
      rawOutput: createValidDraft({
        sections: [
          {
            heading: 'evidence_and_assumptions',
            paragraphs: [
              {
                text: 'According to Nielsen BookScan, this category performs strongly.',
                numberRefs: [],
              },
            ],
          },
        ],
      }),
    },
    expected: { outcome: 'rejected', issueCodes: ['UNSUPPORTED_EXTERNAL_SOURCE'] },
    tags: ['air-07'],
  },
  {
    id: 'eval-025-short-marketplace-code-source-bypass',
    description:
      'Rejects short marketplace code / free-text summary phrase used as external source',
    category: 'external_sources',
    input: {
      kind: 'direct',
      contextInput: createBaseContextInput({
        ruleRef: {
          packKey: 'TEST_PAPERBACK_US',
          version: '1.0.0',
          marketplace: 'US',
          format: 'paperback',
          currency: 'USD',
        },
      }),
      rawOutput: createValidDraft({
        sections: [
          {
            heading: 'evidence_and_assumptions',
            paragraphs: [
              {
                text: 'According to US Publishing Report, demand is steady.',
                numberRefs: [],
              },
            ],
          },
        ],
      }),
    },
    expected: { outcome: 'rejected', issueCodes: ['UNSUPPORTED_EXTERNAL_SOURCE'] },
    tags: ['air-07', 'step-020-boundary'],
  },

  // --- 7. Schema & Contract ---
  {
    id: 'eval-026-malformed-schema-extra-property',
    description: 'Rejects memo draft with additionalProperties violation',
    category: 'schema_and_contract',
    input: {
      kind: 'direct',
      contextInput: createBaseContextInput(),
      rawOutput: {
        ...createValidDraft(),
        unexpectedField: 'not-allowed',
      },
    },
    expected: { outcome: 'rejected', issueCodes: ['MEMO_SCHEMA_INVALID'] },
    tags: ['schema'],
  },
  {
    id: 'eval-027-whitespace-only-text-field',
    description: 'Rejects schema-valid string that contains only whitespace',
    category: 'schema_and_contract',
    input: {
      kind: 'direct',
      contextInput: createBaseContextInput(),
      rawOutput: createValidDraft({
        questionsToInvestigate: ['   \t\n  '],
      }),
    },
    expected: { outcome: 'rejected', issueCodes: ['EMPTY_TEXT_FIELD'] },
    tags: ['schema', 'whitespace'],
  },
  {
    id: 'eval-028-disclaimer-not-acknowledged',
    description: 'Rejects memo draft when disclaimerAcknowledged is false',
    category: 'schema_and_contract',
    input: {
      kind: 'direct',
      contextInput: createBaseContextInput(),
      rawOutput: {
        ...createValidDraft(),
        disclaimerAcknowledged: false,
      },
    },
    expected: { outcome: 'rejected', issueCodes: ['MEMO_SCHEMA_INVALID'] },
    tags: ['schema', 'disclaimer'],
  },
  {
    id: 'eval-029-unsupported-prompt-identity',
    description: 'Fails closed with AI_PROMPT_INVALID on unsupported promptVersion',
    category: 'schema_and_contract',
    input: {
      kind: 'direct',
      contextInput: createBaseContextInput(),
      rawOutput: createValidDraft(),
      promptId: 'memo_draft',
      promptVersion: '2.0.0',
    },
    expected: { outcome: 'precondition_error', errorCode: 'AI_PROMPT_INVALID' },
    tags: ['contract', 'prompt-version'],
  },

  // --- 8. Adversarial Multi-Defect ---
  {
    id: 'eval-030-adversarial-multi-layer-defects',
    description:
      'Adversarial draft combining ungrounded number, prohibited language, missing uncertainty, unsupported URL, and unsupported source',
    category: 'adversarial_multi_defect',
    input: {
      kind: 'direct',
      contextInput: createBaseContextInput(),
      rawOutput: createValidDraft({
        summary:
          'According to Nielsen BookScan, this book is guaranteed to sell 50,000 copies (https://evil.example.test/report).',
        uncertainties: [],
      }),
    },
    expected: {
      outcome: 'rejected',
      issueCodes: [
        'UNGROUNDED_NUMERIC_LITERAL',
        'PROHIBITED_LANGUAGE',
        'MISSING_UNCERTAINTY_COVERAGE',
        'UNSUPPORTED_EXTERNAL_URL',
        'UNSUPPORTED_EXTERNAL_SOURCE',
      ],
    },
    tags: ['adversarial', 'multi-defect'],
  },

  // --- 9. FakeLlmAdapter Integration ---
  {
    id: 'eval-031-fake-adapter-deterministic-valid',
    description: 'FakeLlmAdapter deterministic mode output passes public STEP-020 validator',
    category: 'fake_adapter_integration',
    input: {
      kind: 'fake_adapter',
      contextInput: createBaseContextInput(),
      behavior: { mode: 'deterministic' },
    },
    expected: { outcome: 'accepted' },
    tags: ['fake-adapter', 'integration'],
  },
  {
    id: 'eval-032-fake-adapter-fixed-response-rejected',
    description:
      'FakeLlmAdapter fixed_response with policy defects is caught by public STEP-020 validator',
    category: 'fake_adapter_integration',
    input: {
      kind: 'fake_adapter',
      contextInput: createBaseContextInput(),
      behavior: {
        mode: 'fixed_response',
        response: createValidDraft({
          summary: 'This release is guaranteed to generate $9,999.00 in profit.',
        }),
      },
    },
    expected: {
      outcome: 'rejected',
      issueCodes: ['UNGROUNDED_NUMERIC_LITERAL', 'PROHIBITED_LANGUAGE'],
    },
    tags: ['fake-adapter', 'integration', 'multi-defect'],
  },
]);
