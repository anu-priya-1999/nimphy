import { Pool } from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  AuditValidationError,
  createDatabasePool,
  runMigrations,
  validateAuditEvent,
  writeAuditEvent,
} from '../../packages/persistence/src/index';
import { createIsolatedTestDb, MIGRATIONS_DIR } from './test-helper';

describe('Database Foundation — Audit Writer Tests', () => {
  let testDbUrl: string;
  let dropTestDb: () => Promise<void>;
  let pool: Pool;

  beforeAll(async () => {
    const isolated = await createIsolatedTestDb('audit');
    testDbUrl = isolated.testDbUrl;
    dropTestDb = isolated.dropTestDb;
    pool = createDatabasePool({ connectionString: testDbUrl });
    await runMigrations(pool, { migrationsDir: MIGRATIONS_DIR });
  });

  afterAll(async () => {
    if (pool) await pool.end();
    if (dropTestDb) await dropTestDb();
  });

  it('persists a valid structured audit event and returns database identity and timestamp', async () => {
    const client = await pool.connect();
    try {
      const record = await writeAuditEvent(client, {
        actorUserId: '00000000-0000-0000-0000-000000000001',
        actorKind: 'user',
        action: 'case.created',
        entityType: 'business_case',
        entityId: 'case_uuid_123',
        correlationId: 'req_abc123',
        details: {
          case_id: 'case_uuid_123',
          template_id: 'kdp_standard',
        },
      });

      expect(record.id).toBeDefined();
      expect(Number(record.id)).toBeGreaterThan(0);
      expect(record.at).toBeInstanceOf(Date);
      expect(record.action).toBe('case.created');
      expect(record.actorKind).toBe('user');
      expect(record.entityType).toBe('business_case');
      expect(record.entityId).toBe('case_uuid_123');
      expect(record.correlationId).toBe('req_abc123');
      expect(record.details).toEqual({
        case_id: 'case_uuid_123',
        template_id: 'kdp_standard',
      });
    } finally {
      client.release();
    }
  });

  it('rejects an invalid actor kind', () => {
    expect(() =>
      validateAuditEvent({
        // @ts-expect-error invalid actorKind
        actorKind: 'superadmin',
        action: 'case.created',
      }),
    ).toThrowError(AuditValidationError);
  });

  it('rejects an unknown action code not in the allow-list registry', () => {
    expect(() =>
      validateAuditEvent({
        actorKind: 'system',
        action: 'unknown.action.code',
      }),
    ).toThrowError(AuditValidationError);
  });

  it('rejects an invalid entity type', () => {
    expect(() =>
      validateAuditEvent({
        actorKind: 'system',
        action: 'case.created',
        // @ts-expect-error invalid entityType
        entityType: 'order_payment',
      }),
    ).toThrowError(AuditValidationError);
  });

  it('rejects disallowed detail keys for an action', () => {
    expect(() =>
      validateAuditEvent({
        actorKind: 'user',
        action: 'case.archived',
        details: {
          case_id: 'case_1',
          unexpected_key: 'foo',
        },
      }),
    ).toThrowError(AuditValidationError);
  });

  it('rejects prohibited PII or sensitive keys (email, name, title, password, secret, prompt)', () => {
    const prohibitedKeys = [
      'user_email',
      'full_name',
      'case_title',
      'password',
      'api_secret',
      'user_prompt',
      'raw_payload',
    ];

    for (const key of prohibitedKeys) {
      expect(() =>
        validateAuditEvent({
          actorKind: 'user',
          action: 'auth.signed_in',
          details: {
            ip_hash: 'abc',
            [key]: 'sensitive_data',
          },
        }),
      ).toThrowError(AuditValidationError);
    }
  });

  it('rejects non-primitive detail values (nested objects, arrays)', () => {
    expect(() =>
      validateAuditEvent({
        actorKind: 'operator',
        action: 'admin.action',
        details: {
          action_type: 'kill_switch',
          // @ts-expect-error nested object
          reason_code: { nested: 'object' },
        },
      }),
    ).toThrowError(AuditValidationError);

    expect(() =>
      validateAuditEvent({
        actorKind: 'operator',
        action: 'admin.action',
        details: {
          action_type: 'kill_switch',
          // @ts-expect-error nested array
          reason_code: ['array', 'value'],
        },
      }),
    ).toThrowError(AuditValidationError);
  });

  it('allows application role (nimphy_app) to write audit events via writeAuditEvent but not update or delete', async () => {
    const client = await pool.connect();
    try {
      await client.query('SET ROLE nimphy_app;');

      const record = await writeAuditEvent(client, {
        actorKind: 'system',
        action: 'revision.saved',
        entityType: 'case_revision',
        entityId: 'rev_999',
        details: {
          case_id: 'case_100',
          revision_no: 2,
          inputs_hash: 'sha256_dummy',
        },
      });

      expect(record.id).toBeDefined();

      // Directly modifying audit row fails
      await expect(
        client.query("UPDATE audit_log SET details = '{}' WHERE id = $1;", [record.id]),
      ).rejects.toThrow();

      await expect(
        client.query('DELETE FROM audit_log WHERE id = $1;', [record.id]),
      ).rejects.toThrow();
    } finally {
      await client.query('RESET ROLE;');
      client.release();
    }
  });

  it('strictly prohibits direct INSERT on audit_log by application role (nimphy_app)', async () => {
    const client = await pool.connect();
    try {
      await client.query('SET ROLE nimphy_app;');

      // Direct INSERT attempt must be blocked at database permission level
      await expect(
        client.query(
          "INSERT INTO audit_log (actor_kind, action) VALUES ('system', 'case.created');",
        ),
      ).rejects.toThrow(/permission denied for table audit_log/i);
    } finally {
      await client.query('RESET ROLE;');
      client.release();
    }
  });

  it('database write function rejects unauthorized action code and disallowed detail keys', async () => {
    const client = await pool.connect();
    try {
      await client.query('SET ROLE nimphy_app;');

      // Unknown action rejected by DB function
      await expect(
        client.query(
          "SELECT * FROM nimphy_write_audit_log(null, 'system', 'evil.unregistered_action', null, null, null, null);",
        ),
      ).rejects.toThrow(/disallowed audit action/i);

      // Disallowed detail key for valid action rejected by DB function
      await expect(
        client.query(
          "SELECT * FROM nimphy_write_audit_log(null, 'system', 'case.archived', null, null, null, '{\"unauthorized_key\": \"value\"}');",
        ),
      ).rejects.toThrow(/Disallowed key "unauthorized_key" for action "case.archived"/i);

      // Non-scalar detail value rejected by DB function
      await expect(
        client.query(
          'SELECT * FROM nimphy_write_audit_log(null, \'system\', \'admin.action\', null, null, null, \'{"action_type": "kill", "target_id": "1", "reason_code": {"nested": "obj"}}\');',
        ),
      ).rejects.toThrow(/must have scalar primitive value/i);
    } finally {
      await client.query('RESET ROLE;');
      client.release();
    }
  });

  it('rejects prototype keys, unknown top-level properties, invalid types, non-finite numbers, control chars, and oversized values', () => {
    // Prototype-chain keys
    for (const protoAction of ['toString', 'constructor', '__proto__', 'valueOf']) {
      expect(() =>
        validateAuditEvent({
          actorKind: 'system',
          action: protoAction,
        }),
      ).toThrowError(AuditValidationError);
    }

    // Non-object, null, array inputs
    expect(() =>
      validateAuditEvent(null as unknown as Parameters<typeof validateAuditEvent>[0]),
    ).toThrowError(AuditValidationError);
    expect(() =>
      validateAuditEvent([] as unknown as Parameters<typeof validateAuditEvent>[0]),
    ).toThrowError(AuditValidationError);

    // Unknown top-level property
    expect(() =>
      validateAuditEvent({
        actorKind: 'system',
        action: 'case.created',
        // @ts-expect-error unknown top-level key
        extraField: 'not-allowed',
      }),
    ).toThrowError(AuditValidationError);

    // Non-finite numbers (NaN, Infinity, -Infinity)
    for (const badNum of [Number.NaN, Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY]) {
      expect(() =>
        validateAuditEvent({
          actorKind: 'system',
          action: 'case.purged',
          details: { case_id: 'case_1', duration_ms: badNum },
        }),
      ).toThrowError(AuditValidationError);
    }

    // Control characters and newlines in identifiers
    expect(() =>
      validateAuditEvent({
        actorKind: 'user',
        action: 'case.created',
        actorUserId: 'user\n123',
      }),
    ).toThrowError(AuditValidationError);

    expect(() =>
      validateAuditEvent({
        actorKind: 'user',
        action: 'case.created',
        entityId: 'case\r\n123',
      }),
    ).toThrowError(AuditValidationError);

    expect(() =>
      validateAuditEvent({
        actorKind: 'user',
        action: 'case.created',
        correlationId: 'corr-1\r\nX-Injected: true',
      }),
    ).toThrowError(AuditValidationError);

    // Oversized detail value (>2000 chars)
    expect(() =>
      validateAuditEvent({
        actorKind: 'user',
        action: 'auth.signed_out',
        details: { reason: 'a'.repeat(2001) },
      }),
    ).toThrowError(AuditValidationError);
  });

  it('fails closed by rejecting sensitive or PII values embedded under allowed detail keys', async () => {
    const client = await pool.connect();
    try {
      await client.query('SET ROLE nimphy_app;');

      const unsafeDetailsList = [
        { reason: 'User user@example.com signed out' },
        { reason: 'Bearer sentinel_bearer_token_123456' },
        {
          reason:
            'JWT eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJzdWIiOiJ1c2VyXzEifQ.sentinel_sig_123',
        },
        { reason: 'DB postgresql://admin:sentinel_pwd@db.internal:5432/nimphy' },
        { reason: 'password=sentinel_pass_123' },
      ];

      for (const unsafeDetails of unsafeDetailsList) {
        await expect(
          writeAuditEvent(client, {
            actorKind: 'user',
            action: 'auth.signed_out',
            details: unsafeDetails,
          }),
        ).rejects.toThrowError(AuditValidationError);
      }
    } finally {
      await client.query('RESET ROLE;');
      client.release();
    }
  });

  it('preserves all valid STEP-010 through STEP-013 audit event contracts', () => {
    const validEvents: Array<Parameters<typeof validateAuditEvent>[0]> = [
      {
        actorUserId: '00000000-0000-0000-0000-000000000001',
        actorKind: 'user',
        action: 'case.created',
        entityType: 'business_case',
        entityId: 'case_1',
        correlationId: 'corr-step-012',
        details: { case_id: 'case_1', template_id: 'kdp_standard' },
      },
      {
        actorUserId: '00000000-0000-0000-0000-000000000001',
        actorKind: 'user',
        action: 'revision.saved',
        entityType: 'case_revision',
        entityId: 'rev_1',
        correlationId: 'corr-step-012',
        details: { case_id: 'case_1', revision_no: 1, inputs_hash: 'sha256:abc123' },
      },
      {
        actorUserId: '00000000-0000-0000-0000-000000000001',
        actorKind: 'user',
        action: 'calculation.run_completed',
        entityType: 'calculation_run',
        entityId: 'run_1',
        correlationId: 'corr-step-013',
        details: {
          revision_id: 'rev_1',
          rule_pack_id: 'pack_1',
          engine_version: '0.1.0',
          results_hash: 'sha256:def456',
        },
      },
      {
        actorKind: 'operator',
        action: 'rule_pack.published',
        entityType: 'rule_pack',
        entityId: 'pack_1',
        correlationId: 'corr-step-013',
        details: { pack_key: 'TEST_EBOOK_STANDARD', version: '1.0.0', content_hash: 'sha256:789' },
      },
      {
        actorKind: 'user',
        action: 'auth.signed_in',
        entityType: 'user',
        entityId: 'user_1',
        details: { ip_hash: 'sha256:ip123', user_agent: 'Mozilla/5.0' },
      },
      {
        actorKind: 'user',
        action: 'export.downloaded',
        entityType: 'business_case',
        entityId: 'case_1',
        details: { case_id: 'case_1', format: 'pdf', content_hash: 'sha256:exp123' },
      },
      {
        actorKind: 'operator',
        action: 'admin.action',
        entityType: 'system',
        details: { action_type: 'kill_switch', target_id: 'checkout', reason_code: 'MAINT_01' },
      },
    ];

    for (const evt of validEvents) {
      expect(() => validateAuditEvent(evt)).not.toThrow();
    }
  });
});
