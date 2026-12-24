# 06 — Database Architecture and Schema

Related: [05](05-component-responsibilities.md), [08](08-event-schema-and-payment-lifecycle.md) (owns payment/event state vocabulary), [11](11-security-and-privacy-architecture.md), [18](18-architecture-decision-records.md) (ADR-019, ADR-021). All DDL is **design-level**; it has not been executed against a database.

**Revision note (0.2.0):** deletion semantics were redesigned (two-phase deletion, tombstoned user, nullable/`SET NULL` financial links) because 0.1.0 combined "cascade delete" with non-null foreign keys from `orders`/`entitlements`, which would either block deletion or destroy payment records. Webhook event rows gained an explicit processing status (ADR-019). `CAPTURED` was removed from order statuses.

**Review note (0.3.0):** the 0.2.0 text of this document was found on disk at the start of the 0.3.0 pass (author not recorded) and was reviewed, not rewritten. Changes: the global lock order that doc 08 refers to is now actually defined (§7); `payment_events.summary` must include the payee (merchant) id because settlement validates it; deletion of a paid case or account requires explicit acknowledgement (`ERR-LIFE-002`); redaction of `raw_body` waits for final event status; `CAPTURE_REQUESTED` can now leave via the read-only expiry path (doc 08 §6), so deletion refusal (`ERR-LIFE-001`) is bounded in time.

## 1. Choice and rationale

**PostgreSQL** (ADR-003, Proposed): relational integrity for money and entitlements, unique and partial unique constraints for idempotency, `jsonb` for versioned snapshots, row locks and `SKIP LOCKED` for safe concurrent processing, transactional DDL (NFR-013). Host is **OPEN** (ADR-010), and the production PostgreSQL version remains undecided until that hosting/deployment decision is made (`18.6` is primary for local development/testing; CI verifies `18.6` primary and `16.16` backward-compatibility).

Conventions: `uuid` PKs (`gen_random_uuid()`); `timestamptz` UTC; money as `bigint` minor units plus `char(3)` currency; enums as `text` + `CHECK`; deletion is explicit and two-phase (§8), not an incidental side effect of `ON DELETE CASCADE`.

## 2. Entity relationships

```mermaid
erDiagram
  app_users ||--o{ business_cases : owns
  business_cases ||--o{ case_revisions : has
  case_revisions ||--o{ evidence_items : references
  case_revisions ||--o{ calculation_runs : "calculated by"
  rule_packs ||--o{ calculation_runs : "used by"
  calculation_runs ||--o{ memos : "explained by"
  calculation_runs ||--o{ dossiers : "rendered as"
  memos |o--o{ dossiers : "included in"
  memos |o--o{ ai_invocations : "produced by"
  app_users |o--o{ ai_invocations : "anonymised on deletion"
  price_points ||--o{ orders : "priced by"
  app_users ||--o{ orders : "places (row kept as tombstone)"
  business_cases |o--o{ orders : "purchased for (nullable after deletion)"
  orders |o--o{ payment_events : "affected by"
  orders ||--o| entitlements : grants
  app_users ||--o{ entitlements : holds
  business_cases |o--o{ entitlements : "scope (null only when revoked)"
  app_users ||--o{ idempotency_keys : uses
```

`audit_log` has **no foreign keys** (it stores ids only, by design); it is omitted from the diagram.

## 3. Tables and ownership

| Table | Owner module | Purpose | Deletable by user flow? |
|---|---|---|---|
| `app_users` | auth / lifecycle | Local profile keyed to IdP subject; becomes a tombstone | Tombstoned or removed (§8.2) |
| `business_cases` | cases | A user's title case | Purged (§8.1) |
| `case_revisions` | cases | **Immutable** input snapshot | Cascade with case |
| `evidence_items` | cases | Evidence/notes with provenance | Cascade |
| `rule_packs` | rules | **Immutable** versioned rules | Never |
| `calculation_runs` | cases | **Immutable** engine output + trace | Cascade |
| `memos` | cases/ai | AI-drafted memo bound to one run | Cascade |
| `ai_invocations` | ai | Content-free cost/latency telemetry | Anonymised, retained |
| `dossiers` | documents | Rendered artefact metadata (+ hash, storage key) | Cascade + file deletion |
| `price_points` | payments | Configurable price | Never |
| `orders` | payments | Purchase state machine (doc 08 §6) | **Retained** (minimised) |
| `payment_events` | payments | Verified PayPal notifications inbox | **Retained** (redacted) |
| `entitlements` | payments | Right to export a case's dossier | **Retained** (revoked) |
| `idempotency_keys` | web | Replay protection | Purged by TTL/user purge |
| `audit_log` | ops | Append-only ids-and-codes log | Retained per retention (OPEN) |

No table was added for deletion tracking: `status`, `deletion_requested_at`, `purge_attempts`, `purge_last_error` columns on `app_users` and `business_cases` carry the two-phase workflow (§8).

## 4. Table definitions (design-level DDL)

```sql
create table app_users (
  id uuid primary key default gen_random_uuid(),
  idp_subject text,                       -- null once tombstoned
  email text,                             -- OPEN: store or delegate to IdP; null once tombstoned
  status text not null default 'active'
    check (status in ('active','pending_deletion','deleted')),
  created_at timestamptz not null default now(),
  deletion_requested_at timestamptz,
  deleted_at timestamptz,
  purge_attempts int not null default 0,
  purge_last_error text,
  check (status <> 'deleted' or (idp_subject is null and email is null and deleted_at is not null))
);
create unique index app_users_idp_subject_uq on app_users (idp_subject) where idp_subject is not null;
create index on app_users (deletion_requested_at) where status = 'pending_deletion';

create table business_cases (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references app_users(id) on delete cascade,   -- safety net only; see §8
  title text not null check (char_length(title) between 1 and 200),
  status text not null default 'active'
    check (status in ('active','archived','pending_deletion')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deletion_requested_at timestamptz,
  purge_attempts int not null default 0,
  purge_last_error text
);
create index on business_cases (user_id, updated_at desc) where status <> 'pending_deletion';
create index on business_cases (deletion_requested_at) where status = 'pending_deletion';

create table case_revisions (
  id uuid primary key default gen_random_uuid(),
  case_id uuid not null references business_cases(id) on delete cascade,
  revision_no int not null check (revision_no > 0),
  inputs jsonb not null,               -- validated against inputs schema vN
  inputs_schema_version int not null,
  inputs_hash text not null,           -- sha256 of canonical JSON
  created_at timestamptz not null default now(),
  unique (case_id, revision_no)
);

create table evidence_items (
  id uuid primary key default gen_random_uuid(),
  revision_id uuid not null references case_revisions(id) on delete cascade,
  field_path text,
  provenance text not null check (provenance in ('user_input','official_fact','estimate','assumption')),
  kind text not null check (kind in ('quote','url','note','document_ref')),
  summary text not null check (char_length(summary) <= 2000),
  source_ref text,                     -- stored text; never fetched server-side
  captured_at date,
  created_at timestamptz not null default now()
);
create index on evidence_items (revision_id);

create table rule_packs (
  id uuid primary key default gen_random_uuid(),
  pack_key text not null,
  version text not null,               -- semver
  effective_from date not null,
  effective_to date,
  content jsonb not null,
  content_hash text not null,
  source_ref text not null,            -- official document reference
  source_retrieved_at date not null,
  status text not null check (status in ('draft','published','retired')),
  created_at timestamptz not null default now(),
  unique (pack_key, version),
  check (effective_to is null or effective_to > effective_from)
);
-- Published rows immutable: trigger rejects UPDATE of content/hash when status <> 'draft'.

create table calculation_runs (
  id uuid primary key default gen_random_uuid(),
  revision_id uuid not null references case_revisions(id) on delete cascade,
  rule_pack_id uuid not null references rule_packs(id),
  engine_version text not null,
  scenario_params jsonb not null,
  results jsonb not null,
  trace jsonb not null,
  results_hash text not null,
  created_at timestamptz not null default now(),
  unique (revision_id, rule_pack_id, engine_version, results_hash)
);
create index on calculation_runs (revision_id, created_at desc);

create table memos (
  id uuid primary key default gen_random_uuid(),
  run_id uuid not null references calculation_runs(id) on delete cascade,
  content jsonb not null,
  prompt_version text not null,
  model_id text not null,
  validation_status text not null check (validation_status in ('passed','failed')),
  created_at timestamptz not null default now()
);
create index on memos (run_id, created_at desc);

create table ai_invocations (          -- content-free telemetry: no prompts, no completions
  id uuid primary key default gen_random_uuid(),
  memo_id uuid references memos(id) on delete set null,
  user_id uuid references app_users(id) on delete set null,   -- anonymised when the user row is removed
  model_id text not null,
  prompt_version text not null,
  input_tokens int, output_tokens int,
  cost_micros bigint,
  latency_ms int,
  outcome text not null check (outcome in ('ok','rejected','error','budget_blocked')),
  created_at timestamptz not null default now()
);

create table dossiers (
  id uuid primary key default gen_random_uuid(),
  run_id uuid not null references calculation_runs(id) on delete cascade,
  memo_id uuid references memos(id) on delete set null,
  version int not null check (version >= 1),
  format text not null check (format in ('markdown','pdf')),
  content_hash text not null,
  storage_key text,                    -- legacy/nullable (null for EP-013 free previews); do NOT overload for STEP-023 dual artifacts (see dossier_artifacts, ADR-013)
  created_at timestamptz not null default now(),
  unique (run_id, format, version)
);
-- OQ-003 (Closed 2026-12-10): immutable, versioned dossier snapshot per calculation run; regeneration creates a distinct version and never overwrites an existing dossier artifact.

-- ADR-013 (Accepted 2026-12-12): Two-artifact historical integrity model (STEP-023).
-- Do not overload dossiers.storage_key to represent both canonical DossierDocument JSON and rendered PDF bytes.
-- PostgreSQL remains authoritative for versioning, ownership, hashes, artifact references, and lifecycle state; object storage holds binary artifacts.
create table dossier_artifacts (
  id uuid primary key default gen_random_uuid(),
  dossier_id uuid not null references dossiers(id) on delete cascade,
  artifact_kind text not null check (artifact_kind in ('canonical_document','pdf')),
  object_key text not null unique,
  sha256_hash text not null check (sha256_hash ~ '^sha256:[0-9a-f]{64}$'),
  byte_length bigint not null check (byte_length > 0),
  content_type text not null,
  renderer_version text,               -- recorded for pdf artifacts (e.g. pdfkit adapter version)
  font_bundle_version text,            -- recorded for pdf artifacts
  created_at timestamptz not null default now(),
  unique (dossier_id, artifact_kind)
);

create table price_points (
  id uuid primary key default gen_random_uuid(),
  code text not null unique,
  amount_minor bigint not null check (amount_minor > 0),
  currency char(3) not null,
  active boolean not null default false,
  created_at timestamptz not null default now()
);

create table orders (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references app_users(id) on delete restrict,       -- tombstone row keeps this valid
  case_id uuid references business_cases(id) on delete set null,           -- null after case deletion
  price_point_id uuid not null references price_points(id),
  amount_minor bigint not null check (amount_minor > 0),                   -- snapshot at order time
  currency char(3) not null,
  status text not null default 'CREATED' check (status in
    ('CREATED','APPROVAL_PENDING','APPROVED','CAPTURE_REQUESTED','COMPLETED',
     'FAILED','EXPIRED','REFUNDED','REVERSED')),
  paypal_order_id text unique,
  paypal_capture_id text unique,
  capture_status text,                  -- PayPal's reported capture status (e.g. PENDING, COMPLETED)
  capture_requested_at timestamptz,
  expires_at timestamptz,               -- approval/capture TTL
  review_flag text,                     -- e.g. AMOUNT_MISMATCH, UNEXPECTED_CAPTURE
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index on orders (user_id, created_at desc);
create index on orders (status, updated_at) where status in ('CAPTURE_REQUESTED','APPROVAL_PENDING','APPROVED');
-- one open order per case (duplicate-click guard; null case_id rows are never "open"):
create unique index orders_one_open_per_case on orders (case_id)
  where status in ('CREATED','APPROVAL_PENDING','APPROVED','CAPTURE_REQUESTED');

create table payment_events (
  id uuid primary key default gen_random_uuid(),
  paypal_event_id text not null unique,               -- identity of the notification
  event_type text not null,
  order_id uuid references orders(id) on delete restrict,   -- resolved from custom_id; null if unknown
  summary jsonb not null,                              -- allow-listed projection: ids, type, amount, currency, capture status, payee (merchant) id. No names/emails. Processing reads only this, never raw_body.
  raw_body jsonb,                                      -- redactable; null after redaction
  raw_body_redacted_at timestamptz,
  processing_status text not null default 'RECEIVED' check (processing_status in
    ('RECEIVED','FAILED_RETRYABLE','PROCESSED','IGNORED','REJECTED','FAILED_TERMINAL')),
  outcome_reason text,                                 -- e.g. ALREADY_APPLIED, UNKNOWN_ORDER, AMOUNT_MISMATCH
  attempt_count int not null default 0,
  next_retry_at timestamptz,                           -- doubles as the processing lease
  last_error_code text,
  last_error_at timestamptz,
  received_at timestamptz not null default now(),
  processed_at timestamptz,
  check ((processing_status in ('PROCESSED','IGNORED','REJECTED')) = (processed_at is not null))
);
create index payment_events_due on payment_events (next_retry_at, received_at)
  where processing_status in ('RECEIVED','FAILED_RETRYABLE');
create index on payment_events (order_id);
create index on payment_events (processing_status) where processing_status in ('FAILED_TERMINAL','REJECTED');
-- Only signature-verified events are ever inserted; unverified requests are not stored.

create table entitlements (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references app_users(id) on delete restrict,
  case_id uuid references business_cases(id) on delete set null,
  order_id uuid not null unique references orders(id) on delete restrict,
  scope text not null check (scope in ('dossier_export')),
  status text not null check (status in ('active','revoked')),
  revoke_reason text check (revoke_reason in ('refund','reversal','case_deleted','account_deleted','operator')),
  granted_at timestamptz not null default now(),
  revoked_at timestamptz,
  check ((status = 'revoked') = (revoked_at is not null)),
  check (status = 'revoked' or case_id is not null)    -- an active entitlement always has its case
);
create index on entitlements (user_id, case_id) where status = 'active';

create table idempotency_keys (
  key text not null,
  user_id uuid not null references app_users(id) on delete cascade,
  endpoint text not null, request_hash text not null,
  response_status int, response_body jsonb,
  created_at timestamptz not null default now(),
  primary key (user_id, endpoint, key)
);

create table audit_log (               -- no foreign keys; ids and codes only, never PII
  id bigint generated always as identity primary key,
  at timestamptz not null default now(),
  actor_user_id uuid,
  actor_kind text not null check (actor_kind in ('user','system','operator','webhook')),
  action text not null, entity_type text, entity_id text,
  correlation_id text, details jsonb     -- written only through an allow-list mapper
);
create index on audit_log (entity_type, entity_id);
```

Dossier cardinality/lifecycle is **Closed (2026-12-10, OQ-003)**: immutable, versioned dossier snapshots associated with a specific calculation run, where regeneration creates a distinct version and never overwrites an existing dossier artifact. Entitlement scope and refund policy are **Closed (2026-12-13, ADR-018 Accepted / OQ-007)**: per-case `dossier_export` entitlement covering eligible dossier exports across runs, revisions, and regenerated versions (no subscriptions); verified refunds/reversals revoke with `revoke_reason = 'refund' | 'reversal'`; case deletion requires `acknowledgePaidLoss = true` for active entitlements, revokes with `revoke_reason = 'case_deleted'`, expires eligible unpaid open orders, and implies no refund.

## 5. Constraints worth stating explicitly

| Guarantee | Mechanism |
|---|---|
| One notification identity | `payment_events.paypal_event_id` unique (identity only — **not** proof that processing succeeded; processing is judged by `processing_status`, doc 08 §5.3) |
| At most one entitlement per order | `entitlements.order_id` unique + `insert … on conflict do nothing` |
| One PayPal order / capture per local order | unique `paypal_order_id`, `paypal_capture_id` |
| One open order per case | partial unique index `orders_one_open_per_case` |
| No active entitlement without a case | `CHECK (status='revoked' or case_id is not null)` — forces phase-1 revocation before a case row can be purged |
| Tombstone integrity | `CHECK` on `app_users` for `deleted` rows |
| Payment records survive deletions | `ON DELETE RESTRICT` from `orders.user_id`, `entitlements.user_id/order_id`, `payment_events.order_id`; `SET NULL` for case links |
| Immutability | triggers or revoked privileges: no UPDATE/DELETE by the application role on `case_revisions`, `calculation_runs`, `dossiers`, `dossier_artifacts`, published `rule_packs`, `audit_log`; `payment_events` may only change processing/redaction columns; DELETE of `case_revisions`/`calculation_runs`/`dossiers`/`dossier_artifacts` is permitted **only** through the purge path (the purge role/function), tested in migrations |
| Row-level security as a second line of defence | **OPEN** (ADR-014); application ownership predicates are mandatory regardless |

## 6. Foreign-key behaviour (complete list)

| FK | On delete | Reason |
|---|---|---|
| `business_cases.user_id → app_users` | `CASCADE` | Safety net for users with no retained records; normal path purges cases explicitly first (storage cleanup) |
| `case_revisions.case_id`, `evidence_items.revision_id`, `calculation_runs.revision_id`, `memos.run_id`, `dossiers.run_id`, `dossier_artifacts.dossier_id` | `CASCADE` | User content disappears with its case |
| `calculation_runs.rule_pack_id` | `NO ACTION` | Rule packs are never deleted |
| `dossiers.memo_id`, `ai_invocations.memo_id` | `SET NULL` | Avoid ordering problems and keep telemetry |
| `ai_invocations.user_id` | `SET NULL` | Telemetry becomes anonymous when the user row is removed |
| `orders.user_id`, `entitlements.user_id` | `RESTRICT` | Financial rows must keep a valid owner — the tombstone user row |
| `orders.case_id`, `entitlements.case_id` | `SET NULL` | Case content may be purged without erasing the financial record |
| `entitlements.order_id`, `payment_events.order_id` | `RESTRICT` | Orders are retained |
| `idempotency_keys.user_id` | `CASCADE` | No retention value |

## 7. Transaction boundaries

| Operation | Transaction scope |
|---|---|
| Save revision | insert revision + evidence + audit (one tx) |
| Run calculation | read inputs → engine (outside tx) → insert run + audit (one tx) |
| Create order | Tx A: insert `orders(CREATED)` → **PayPal call outside any DB tx** → Tx B: store `paypal_order_id`, `APPROVAL_PENDING` (or `FAILED`) |
| Capture (EP-023) | Tx C: lock order, validate, CAS to `CAPTURE_REQUESTED` → PayPal capture call outside tx → Tx D: `settleCapture` (order state + capture id + entitlement + audit, atomically) |
| Webhook intake | verify signature (outside tx) → Tx P: persist event + first lease → Tx X: lock event, lock order, apply, set event status (atomic) → on failure Tx F: record `FAILED_RETRYABLE` |
| Sweeper | per event: claim (short tx) → Tx X |
| Case deletion | phase 1 tx (hide, revoke, expire) → purge: delete files, then one `DELETE business_cases` tx (§8.1) |
| Account deletion | phase 1 tx → purge steps, each idempotent (§8.2) |

PayPal and object-storage calls are never made inside a database transaction.

**Global lock order (deadlock avoidance; owned here, applied by doc 08):** every transaction that touches more than one of these row types acquires locks in the order **`business_cases` → `orders` → `payment_events`** (then `entitlements`, which is only reached through its order). Rules:
- Order creation (Tx A), capture CAS (Tx C), settlement (Tx D / Tx X) and the expiry job first take `FOR SHARE` on the order's case row when `orders.case_id` is not null (creation additionally requires `business_cases.status = 'active'`), then `FOR UPDATE` on the order row, and re-read `orders.case_id`; if it changed meanwhile (case purged) they restart once.
- Case deletion phase 1 takes `FOR UPDATE` on the case row, then on that case's orders; phase 2's `DELETE FROM business_cases` acquires the case lock first, so its `SET NULL` updates on `orders`/`entitlements` follow the same order.
- The webhook claim and Tx F touch only the event row and take no other locks, so they cannot participate in a cycle.
- Lock waits use a bounded `lock_timeout`; a timeout is a retryable failure (doc 08 §5.5), never a partial update.

## 8. Data lifecycle and deletion (Correction C)

### 8.1 Options considered

| Option | Verdict |
|---|---|
| Hard-delete everything with `CASCADE` | Destroys payment records and any chance of dispute handling; or is blocked by non-null FKs. Rejected. |
| Soft delete only (`deleted_at`) | Leaves personal content and PII in place indefinitely. Rejected for content; used only transiently (phase 1). |
| Anonymise orders in place, drop user row | Requires nullable `user_id` everywhere and loses a stable owner key for reconciliation. Rejected. |
| **Two-phase deletion + tombstoned user + content purge + minimised retained financial records (chosen, ADR-021)** | Content is erased; financial/audit facts are kept in minimal, PII-free form; every FK stays valid. |

### 8.2 Deletion semantics (answers to the eleven questions)

| # | Question | Behaviour |
|---|---|---|
| 1 | User deletes a business case | **Phase 1 (one tx, immediate):** `status='pending_deletion'` (the case disappears from every API and query: 404); active entitlements → `revoked` (`case_deleted`); unpaid open orders (`CREATED/APPROVAL_PENDING/APPROVED`) → `EXPIRED`; audit. **Rejected with `409 ERR-LIFE-001`** if any order for the case is `CAPTURE_REQUESTED` (payment in flight; the refusal clears when the order settles, or at the latest when it expires at `expires_at` + grace, doc 08 §6). **Rejected with `409 ERR-LIFE-002`** if an active entitlement exists (paid access would be lost) unless the request carries the explicit acknowledgement `acknowledgePaidLoss=true`; deletion implies no refund. **Phase 2 (purge, idempotent):** delete stored dossier objects from object storage (reading `dossier_artifacts.object_key` and any legacy `dossiers.storage_key` via durable, retryable purge orchestration), then one `DELETE FROM business_cases` that cascades revisions, evidence, runs, memos, dossiers, and `dossier_artifacts`; `orders.case_id` and `entitlements.case_id` become null. Failures set `purge_last_error`, increment `purge_attempts`, and are retried by the sweeper. |
| 2 | User deletes their account | **Phase 1 (one tx):** `app_users.status='pending_deletion'`; sessions revoked (IdP/session adapter); every case → `pending_deletion` (as above); active entitlements → `revoked` (`account_deleted`); unpaid open orders → `EXPIRED`; audit. **Rejected with `409 ERR-LIFE-001`** if any order is `CAPTURE_REQUESTED`, and with `409 ERR-LIFE-002` if any active entitlement exists unless `acknowledgePaidLoss=true` is sent. Requires recent authentication (OPEN). **Phase 2 (purge, idempotent steps):** purge all cases (as above); delete `idempotency_keys`; redact PII in this user's `payment_events.raw_body` (§8.3); delete the IdP identity via adapter (ADR-011); then **if the user has no `orders`** delete the `app_users` row; **otherwise tombstone it** (`status='deleted'`, `email=null`, `idp_subject=null`, `deleted_at=now()`). |
| 3 | Orders | Retained. Contain no personal content: ids, amount, currency, status, PayPal order/capture ids, timestamps, flags. `case_id` null if the case was purged; `user_id` points to the tombstone. |
| 4 | Payment records (`payment_events`) | Retained as the verified notification inbox. `summary` (allow-listed, PII-free) stays. `raw_body` is redacted (set to null, `raw_body_redacted_at` set) at account deletion and, for non-deleted users, after a retention window that **requires legal review** (OPEN). Redaction applies only to events whose `processing_status` is final (`PROCESSED`, `IGNORED`, `REJECTED`, `FAILED_TERMINAL`): processing reads only `summary`, so redaction cannot break a retry, but diagnostic material is kept until the event is final. The account purge step therefore retries until none of the user's events is non-final (bounded by the retry budget, doc 08 §5.7). Until that decision, the redaction-by-age job is disabled; this package asserts **no** retention period. |
| 5 | Entitlements | Retained but `revoked` with a reason (`case_deleted` or `account_deleted`). No refund is initiated or implied by deletion (ADR-018 Accepted / OQ-007 Closed 2026-12-13). The UI warns before deletion that paid export access is lost. |
| 6 | Generated dossiers | `dossiers` and `dossier_artifacts` rows cascade with the case; external objects in object storage (`dossier_artifacts.object_key` and any legacy `dossiers.storage_key`) are deleted in phase 2 via durable, retryable purge orchestration before the PostgreSQL row delete (so authoritative keys are still known). Copies the user already downloaded cannot be recalled. |
| 7 | AI-related records | `memos` cascade with the case. `ai_invocations` hold **no content** (tokens, cost, latency, outcome, ids): `memo_id` → null and, when the user row is removed, `user_id` → null; they remain as anonymous cost telemetry. If the user row is only tombstoned, `user_id` still points at the tombstone (no PII). Data already sent to the AI provider is governed by the provider's retention terms (legal review, RISK-020); zero-retention options are to be checked, not assumed. Application logs must not contain prompts/completions (doc 09 §9). |
| 8 | Audit records | `audit_log` is append-only, has no FKs, and holds only ids and action codes written through an allow-list mapper — no emails, titles, free text or payloads. It is retained for a window **requiring legal review** (OPEN). `actor_user_id` is a random UUID; whether such pseudonymous ids count as personal data is a legal question (RISK-036). |
| 9 | PII removal | Removed or nulled: `app_users.email`, `idp_subject`; all case content (titles, inputs, evidence, memos, dossiers) via purge; payer data in `raw_body`; IdP identity; idempotency keys. By construction not stored: card data, payer names/emails in `summary`, prompts. Logs: structured, ids only, short retention set at the host (verify). |
| 10 | Foreign keys stay valid | Financial FKs are `RESTRICT` to a user row that is **kept** as a tombstone; case links are `SET NULL`; only content tables cascade. The `CHECK (status='revoked' or case_id is not null)` on entitlements makes it impossible to purge a case that still has an active entitlement. |
| 11 | Backups | Deleted data remains in provider backups until those backups expire (retention window is host-specific — verify; not asserted here). Therefore: (a) the privacy notice must state this honestly (legal text OPEN); (b) a **deletion ledger** — subject type, id, completion time, **no PII** — is written outside the primary database at purge completion (mechanism OPEN: operator-held export or separate log sink); (c) any restore runbook **must replay the ledger** before the restored database serves traffic, so deleted users/cases do not reappear. Restore without ledger replay is a defect. |

### 8.3 Deletion state machines

```mermaid
stateDiagram-v2
  [*] --> active
  active --> archived: user archives
  archived --> active: user restores
  active --> pending_deletion: delete requested, phase 1
  archived --> pending_deletion: delete requested, phase 1
  pending_deletion --> pending_deletion: purge retry after failure
  pending_deletion --> [*]: purge complete, row deleted
```

```mermaid
stateDiagram-v2
  [*] --> active
  active --> pending_deletion: account deletion requested, phase 1
  pending_deletion --> pending_deletion: purge retry after failure
  pending_deletion --> [*]: purge complete, no orders, row deleted
  pending_deletion --> deleted: purge complete, orders exist, tombstoned
  deleted --> [*]
```

`pending_deletion` rows older than a threshold (proposal: 1 hour for cases, 24 hours for accounts) raise an alert. The purge is resumable: every step tolerates already-completed work.

### 8.4 Retention summary (all periods OPEN, legal review required)

| Data | Behaviour | Period |
|---|---|---|
| Cases, revisions, runs, memos, dossiers | Deleted by user action or account deletion | until user deletes |
| Orders, entitlements, tombstone user | Retained minimised after deletion | **OPEN — requires legal/tax review** |
| `payment_events.summary` | Retained with orders | **OPEN** |
| `payment_events.raw_body` | Redacted at account deletion; age-based redaction disabled until decided | **OPEN** |
| `audit_log` | Retained | **OPEN** |
| `ai_invocations` | Anonymous telemetry retained | **OPEN** (aggregate-only is an option) |
| `idempotency_keys` | TTL 24–72 h | proposal |
| Backups | Provider-defined; ledger replay on restore | verify |

No legal compliance is claimed. Until periods are decided, the safe default is to keep only the minimised records above and to run no age-based deletion on them.

## 9. Versioning

- `inputs_schema_version` on revisions; old revisions never rewritten.
- `rule_packs.version` semver; runs reference `rule_pack_id`.
- `engine_version` on runs (git SHA or semver — OPEN).
- Reproducibility: identical (revision, rule pack, params, engine version) ⇒ identical `results_hash` (NFR-001, NFR-014).

## 10. Migration strategy

Forward-only numbered SQL migrations (ADR-015 Accepted: plain SQL with a lightweight Node.js runner using `pg`), applied in CI to an empty PostgreSQL database and verified against migration metadata (`nimphy_meta.schema_migrations`); expand/contract for destructive changes; no data migration without tested rollback or backup point. Test cleanup uses disposable databases rather than destructive down-migrations.

**Role Separation & Bootstrap Architecture (P-06 Least Privilege):**
- **Cluster & Database Bootstrap (Canonical Administrative Process):** `pnpm db:bootstrap` (`scripts/db-bootstrap.mjs`) is the single canonical bootstrap entrypoint, executed by a **PostgreSQL `SUPERUSER`** administrative connection (`DBA_DATABASE_URL`, never falling back to `DATABASE_URL`) once per cluster/database before migrations. `CREATEROLE`-only connections are rejected because transferring `public` schema ownership to `nimphy_migrator` and preventing role-creator membership conflicts require `SUPERUSER`; the superuser connection is used strictly for provisioning and never for runtime, migration, purge, or operator connections. `db-bootstrap.mjs` is orchestration-only: it validates `DBA_DATABASE_URL` and four distinct >= 12-character passwords (`NIMPHY_MIGRATOR_PASSWORD`, `NIMPHY_APP_PASSWORD`, `NIMPHY_PURGE_PASSWORD`, `NIMPHY_OPERATOR_PASSWORD`, rejecting empty/weak/placeholder values), enters a protected pool/client/transaction lifecycle, passes validated settings and passwords via parameterized transaction-local `set_config(..., true)`, and executes the complete `packages/persistence/scripts/bootstrap.sql` (also shared as the single SQL source by `@nimphy/persistence`'s `bootstrapDatabase()`). The canonical SQL provisions the five `NOLOGIN` functional roles (`nimphy_migrator`, `nimphy_app`, `nimphy_purge`, `nimphy_operator`, `nimphy_rule_publisher`), provisions or syncs passwords for the four designated service login principals using `format('%I ... %L')`, clears sensitive transaction-local settings immediately, establishes initial `WITH INHERIT FALSE, SET TRUE` memberships only when absent, enforces strict fail-closed attribute and membership-drift audits (zero members on `nimphy_rule_publisher`, recursive transitive-membership checks), transfers ownership of schema `public` to `nimphy_migrator`, revokes `CREATE ON SCHEMA public FROM PUBLIC`, and grants `CONNECT, CREATE ON DATABASE` to `nimphy_migrator` via `format('%I', current_database())`. PostgreSQL roles are cluster-wide while schema ownership and database privileges are per-database, so running `pnpm db:bootstrap` against a second Nimphy database (e.g., `nimphy_e2e` alongside `nimphy_dev`) safely provisions that database without damaging the first. Errors redact complete database URLs and secret values.
- **Complete Runtime Login Authentication Model:**
  Production authentication uses four dedicated login principals with separate credentials provisioned via an external secrets manager:
  1. **Migration Runner Login (`nimphy_migrator_login`):** Dedicated non-superuser login for CI/CD or CLI migration execution (`WITH LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOBYPASSRLS NOREPLICATION`). Granted controlled membership: `GRANT nimphy_migrator TO nimphy_migrator_login WITH INHERIT FALSE, SET TRUE;`. On connection, assumes `nimphy_migrator` via `SET ROLE nimphy_migrator`.
  2. **Application Pool Login (`nimphy_app_login`):** Dedicated non-superuser login for web application servers and API connection pools (`WITH LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOBYPASSRLS NOREPLICATION`). Granted controlled membership: `GRANT nimphy_app TO nimphy_app_login WITH INHERIT FALSE, SET TRUE;`. Assumes `nimphy_app` via `SET ROLE nimphy_app`. Cannot assume `nimphy_migrator`, `nimphy_purge`, `nimphy_operator`, or `nimphy_rule_publisher`.
  3. **Purge Worker Login (`nimphy_purge_login`):** Dedicated non-superuser login for scheduled lifecycle purge workers (`WITH LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOBYPASSRLS NOREPLICATION`). Granted controlled membership: `GRANT nimphy_purge TO nimphy_purge_login WITH INHERIT FALSE, SET TRUE;`. Assumes `nimphy_purge` via `SET ROLE nimphy_purge`. Cannot assume `nimphy_migrator`, `nimphy_app`, `nimphy_operator`, or `nimphy_rule_publisher`.
  4. **Operator Publisher Login (`nimphy_operator_login`):** Dedicated non-superuser login for protected Rule Pack publishing (`WITH LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOBYPASSRLS NOREPLICATION`). Granted controlled membership: `GRANT nimphy_operator TO nimphy_operator_login WITH INHERIT FALSE, SET TRUE;`. Assumes `nimphy_operator` via `SET ROLE nimphy_operator` to invoke `public.nimphy_publish_rule_pack(...)` (owned by `nimphy_rule_publisher`, which has zero members).
  Controlled membership (`WITH INHERIT FALSE, SET TRUE`) ensures that connection pools do not ambiently inherit functional table or function permissions; permissions become active only after an explicit `SET ROLE` command. Credentials and connection strings are managed entirely outside this repository; no passwords appear in repository SQL, source files, or Git history.
- **Schema Migration Execution (Restricted Process):** Versioned schema migrations (e.g., `001_initial_schema.sql`) contain no `CREATE ROLE` or role-membership management statements. `pnpm db:migrate` (`scripts/db-migrate.mjs`) and `packages/persistence/src/migrations/cli.ts` require `MIGRATION_DATABASE_URL` (never falling back to `DATABASE_URL` or `DBA_DATABASE_URL`), connecting as the dedicated migration login (`nimphy_migrator_login`), executing `SET ROLE nimphy_migrator` on the connection, verifying `current_user = 'nimphy_migrator'`, and failing closed if the role is absent or verification fails. Migrations apply under session advisory locking (`pg_advisory_lock(481927, 391823)`) and transactional boundaries (`BEGIN ... COMMIT / ROLLBACK`). All schema objects, sequences, and functions are created and owned exclusively by `nimphy_migrator`.
- **Runtime Least Privilege:** `nimphy_app` is granted `USAGE` on `public` and granular table privileges (`SELECT, INSERT, UPDATE` on approved tables), but cannot modify schema objects or assume `nimphy_migrator` or `nimphy_purge`. `nimphy_purge` is granted execution on dedicated purge procedures only and has no direct table modification privileges. All future routines created under `SET ROLE nimphy_migrator` have default `EXECUTE` privileges revoked from `PUBLIC` and `nimphy_app` via `ALTER DEFAULT PRIVILEGES`.

**Implementation staging:**
- **Migration 001 (STEP-010):** establishes exactly the seven initial domain tables (`app_users`, `business_cases`, `case_revisions`, `evidence_items`, `rule_packs`, `calculation_runs`, `audit_log`), immutability triggers, the purge security definer functions, role privileges (`nimphy_app`, `nimphy_purge`), default ACL hardening, and internal metadata table `nimphy_meta.schema_migrations`.
- **Migration 002 (STEP-012):** establishes `idempotency_keys` with least-privilege `nimphy_app` grants.
- **Migration 003 (STEP-013 — Architecture Accepted 2026-11-28; Implementation Unauthorized):** adds `rule_packs` selection columns (`marketplace`, `format`, `currency`), `calculation_runs.request_params_hash`, `revision_rule_pack_selections` with immutability trigger, and least-privilege operator publishing (`nimphy_operator`, `nimphy_operator_login`, `nimphy_rule_publisher`, `nimphy_publish_rule_pack`).
- **Subsequent migrations:** `memos` and `ai_invocations` (Migration `004`, STEP-021), `dossiers` (Migration `005`, STEP-022B), `dossier_artifacts` (Migration `006`, STEP-023, ADR-013 Accepted), payment tables `price_points`, `orders`, `payment_events`, `entitlements` (Migration `007`, STEP-024).
- **Migration test staging:** Migration 001 tests cover immutability triggers, tombstone checks, title and revision checks, rule pack checks, cascade safety through the purge path, audit append-only behavior, and non-superuser role model verification (`tests/db/role-model.db.test.ts`). Payment-specific tests (entitlement `CHECK`, `payment_events` `SKIP LOCKED` claims, and payment lock-order concurrency) execute when their schema migrations are introduced in STEP-024.

### 10.1 Migration 003 Design & Preconditions (STEP-013 — Architecture Accepted 2026-11-28; Implementation Unauthorized)

**Intended schema changes:**
1. **`rule_packs` selection columns & index:** add `marketplace text NOT NULL`, `format text NOT NULL CHECK (format IN ('ebook','paperback','hardcover'))`, `currency char(3) NOT NULL CHECK (currency IN ('USD','EUR','GBP','CAD','AUD','JPY'))`, and index `(marketplace, format, currency, status, effective_from, effective_to)`.
2. **`calculation_runs.request_params_hash` & natural idempotency:** add `request_params_hash text NOT NULL` and `UNIQUE (revision_id, engine_version, request_params_hash)` while preserving `UNIQUE (revision_id, rule_pack_id, engine_version, results_hash)`.
3. **`revision_rule_pack_selections` (one immutable Rule Pack per revision):**
   - Columns: `revision_id uuid PRIMARY KEY REFERENCES case_revisions(id) ON DELETE CASCADE`, `rule_pack_id uuid NOT NULL REFERENCES rule_packs(id) ON DELETE NO ACTION`, `selected_as_of date NOT NULL`, `created_at timestamptz NOT NULL DEFAULT now()`.
   - Immutability trigger rejects `UPDATE` and rejects `DELETE` unless `current_setting('nimphy.allow_purge', true) = 'on'`.
   - Grants: `SELECT, INSERT` to `nimphy_app`; `UPDATE, DELETE` revoked from `nimphy_app`; `INSERT, UPDATE, DELETE` revoked from `nimphy_purge`.
4. **Concurrency, atomicity & lifecycle:**
   - **Guarantees:**
     1. A calculation never leaves a committed `revision_rule_pack_selections` row without its corresponding successful `calculation_runs` row.
     2. The `revision_rule_pack_selections` insertion (when first established), the successful `calculation_runs` insertion, and the calculation completion audit event (`calculation.run_completed` via `public.nimphy_write_audit_log(...)`) occur within **one database transaction**.
     3. Pure calculation in `@nimphy/calc-engine` may execute outside the database transaction, but the transaction atomically establishes or verifies the pinned selection and persists the run.
     4. If concurrent requests select different Rule Pack candidates (e.g., around a concurrent publish/retire), the request that loses the selection race discards its previous calculation result.
     5. The losing request loads the winning pinned Rule Pack by ID—including if its status has subsequently become `retired`—recomputes using that Rule Pack, and only then persists its run.
     6. Failed calculations (missing Rule Pack, engine bounds violation, or validation error) never open a selection-pinning transaction and never commit a `revision_rule_pack_selections` row.
     7. Concurrent requests with identical `(revision_id, engine_version, request_params_hash)` converge on one persisted `calculation_runs` row.
   - **Transaction boundaries & retry behavior:** An ordinary lookup alone does not provide these guarantees; they are enforced by combining a pre-transaction read/compute step with an atomic persistence transaction and race-loser retry loop:
     - *Fast-path idempotency read:* Check `calculation_runs` by `(revision_id, engine_version, request_params_hash)`; if found, return the persisted run immediately.
     - *Pre-transaction compute:* Read `revision_rule_pack_selections` for `revision_id` (if present, load that pinned Rule Pack by ID regardless of `published`/`retired` status; otherwise select the candidate via `selectRulePack`). Run `@nimphy/calc-engine` outside the transaction; if it fails, abort without writing to the database.
     - *Atomic persistence transaction:* Open a transaction, `INSERT INTO public.revision_rule_pack_selections (revision_id, rule_pack_id, selected_as_of) VALUES (...) ON CONFLICT (revision_id) DO NOTHING`, then re-read `rule_pack_id` for `revision_id`. If the winning `rule_pack_id` differs from the Rule Pack used for the pre-transaction calculation, **roll back the transaction**, discard the stale calculation result, load the winning pinned Rule Pack by ID (even if `retired`), recompute, and re-enter the persistence transaction. Once the pinned `rule_pack_id` matches, insert into `calculation_runs` using `INSERT INTO public.calculation_runs (...) VALUES (...) ON CONFLICT (revision_id, engine_version, request_params_hash) DO NOTHING RETURNING ...` to distinguish a newly created run from an idempotent replay. Only the transaction that successfully inserts a new `calculation_runs` row (i.e., `INSERT ... RETURNING` returns a row) writes `calculation.run_completed` via `public.nimphy_write_audit_log(...)` in the same transaction. A transaction that loses the `calculation_runs` unique-key race (no row returned) must roll back/discard its stale result, fetch the winning persisted run, and return it without writing another audit event. Failed calculations must never commit a Rule Pack selection.
   - **Lifecycle:** Retired Rule Packs remain usable for historical pinned calculations; recalculation under new rules requires a new `case_revision`. Engine-version upgrades preserve historical runs under prior `engine_version` rows.

**Canonical `request_params_hash` and `results_hash` contracts:**
- `request_params_hash = hashCanonicalJson({ requestParamsSchemaVersion: 1, sensitivityDrivers: normalizedSensitivityDrivers })` (RFC 8785 JCS + SHA-256), where `normalizedSensitivityDrivers` is sorted by `driver` UTF-16 code-point order and `costVariancePercent` is normalized to canonical exact decimal string. `requestParamsSchemaVersion: 1` prevents hash collisions if request parameters evolve in future versions.
- `results_hash = hashCanonicalJson(envelope)` over the canonical envelope: `resultsHashSchemaVersion: 1`, `revisionId`, `inputsHash`, `inputsSchemaVersion`, UTC `asOf` (`YYYY-MM-DD`), `requestParamsHash`, normalized `sensitivityDrivers`, `rulePack` (`id`, `packKey`, `version`, `contentHash`, `marketplace`, `format`, `currency`), `engineVersion`, and normalized financial `results` (excluding presentation-only fields such as `disclaimer`, `isIllustrative`, `createdAt`, `runId`, and `missingEvidence`). `calculation_runs.trace` is persisted and immutable but excluded from `results_hash`; a separate `trace_hash` is reserved only as a future option if independent trace verification is needed.

**Operator publishing security (least privilege, trust boundary, and ownership transfer):**
- `nimphy_operator` (`NOLOGIN`) and `nimphy_operator_login` (`LOGIN`, `GRANT nimphy_operator TO nimphy_operator_login WITH INHERIT FALSE, SET TRUE`). The intended publishing runtime is a protected GitHub Actions workflow storing `nimphy_operator_login` credentials exclusively in protected GitHub Environment Secrets; human operators must not receive these credentials or direct PostgreSQL publishing access.
- Dedicated `NOLOGIN` function-owner role `nimphy_rule_publisher` (no schema/migration ownership, `NOSUPERUSER NOCREATEDB NOCREATEROLE`) owns `public.nimphy_publish_rule_pack(...)` (`SECURITY DEFINER`, `SET search_path = public, pg_temp`, `REVOKE ALL FROM PUBLIC`, `GRANT EXECUTE TO nimphy_operator`) once privileged post-migration finalization completes.
- All object and routine references inside the `SECURITY DEFINER` function body must be schema-qualified, including `public.rule_packs` and `public.nimphy_write_audit_log(...)`.
- `nimphy_rule_publisher` holds `USAGE` on `public`, `SELECT, INSERT` on `public.rule_packs`, and `EXECUTE` on `public.nimphy_write_audit_log`. Neither `nimphy_operator` nor `nimphy_app` has direct `INSERT`, `UPDATE`, or `DELETE` privileges on `public.rule_packs`.
- **Content-hash & SQL defense-in-depth boundary:**
  - **Trusted TypeScript publisher CLI:** validates Rule Pack structure (`parseRulePack`) and verifies RFC 8785 canonical `content_hash` (`verifyRulePackContentHash`) before invoking the database function, connecting via `createDatabasePool({ role: 'nimphy_operator' })`.
  - **PostgreSQL publication function (`public.nimphy_publish_rule_pack`):** SQL checks are defense-in-depth guards—not substitutes for TypeScript structural validation or RFC 8785 verification. The function enforces `status = 'published'`, `content_hash ~ '^sha256:[0-9a-f]{64}$'`, `jsonb_typeof(content) = 'object'`, presence of required top-level `content` keys, required publication metadata, and database constraints.
  - **Idempotency & immutability:** Uses `UNIQUE (pack_key, version)` as the concurrency-safe identity boundary (`INSERT ... ON CONFLICT (pack_key, version) DO NOTHING RETURNING ...` plus re-read on conflict, not only a pre-insert lookup). On conflict, it compares the complete immutable artifact metadata (`pack_key`, `version`, `content`, `content_hash`, `marketplace`, `format`, `currency`, `effective_from`, `effective_to`, `source_ref`, `source_retrieved_at`, and `status`, excluding generated `id` and `created_at`, and respecting PostgreSQL `jsonb` semantic equality without claiming byte-for-byte JSON formatting preservation). Identical existing artifacts return the existing record without inserting a row or writing a duplicate `rule_pack.published` audit event; conflicting artifacts fail closed. Genuinely new publications write `rule_pack.published` atomically via `public.nimphy_write_audit_log(...)`.
  - **Threat boundary:** Compromise of the trusted publishing runtime or `nimphy_operator_login` credential could bypass the TypeScript CLI; this design does not protect against a compromised service credential, database owner, or superuser.
- **Safe lifecycle, ownership transfer & deployment prerequisite:**
  1. **Administrative bootstrap (before migrations):** Provision `nimphy_operator` (`NOLOGIN`), `nimphy_operator_login` (`LOGIN`, `INHERIT FALSE, SET TRUE`), and `nimphy_rule_publisher` (`NOLOGIN`). Never establish a permanent role-membership path allowing `nimphy_migrator`, `nimphy_migrator_login`, `nimphy_operator`, `nimphy_operator_login`, or `nimphy_app` to assume `nimphy_rule_publisher`.
  2. **Migration 003 (running as `nimphy_migrator`):** Create `public.nimphy_publish_rule_pack(...)` as `SECURITY DEFINER` with `SET search_path = public, pg_temp` and revoke execution from `PUBLIC`. **Do not grant `EXECUTE` to `nimphy_operator` while the function is still owned by `nimphy_migrator`**, and leave no other unintended caller with execution access. An ordinary migration role (`nimphy_migrator`, `NOSUPERUSER NOCREATEROLE`) cannot transfer ownership to `nimphy_rule_publisher` without membership and schema privileges, and permanent membership must not be granted to `nimphy_migrator` as a workaround.
  3. **Privileged post-migration finalization (administrative `SUPERUSER` / DBA principal):** PostgreSQL superusers can change function ownership without assuming the new owner role. In a single administrative transaction, execute `ALTER FUNCTION public.nimphy_publish_rule_pack(<exact argument types>) OWNER TO nimphy_rule_publisher;`, ensure `PUBLIC` has no `EXECUTE` permission, grant `EXECUTE` only to `nimphy_operator`, and verify `proowner`, `prosecdef`, `proconfig`, effective function ACL, and the three functional roles (`nimphy_operator`, `nimphy_operator_login`, `nimphy_rule_publisher`) plus their membership graph. **Fail closed** on any verification failure: the deployment must fail, `nimphy_operator` must remain unable to invoke the function in its temporary `nimphy_migrator` ownership state, and deployment must never silently continue with weaker privileges.
  4. **Deployment ordering prerequisite:** In `.github/workflows/ci.yml`, `pnpm db:bootstrap` (`scripts/db-bootstrap.mjs`) runs *before* `pnpm db:migrate` (`scripts/db-migrate.mjs`) against ephemeral CI PostgreSQL containers (`postgres:18.6` primary and `postgres:16.16` backward-compatibility); the repository does not yet wire a protected post-migration deployment step or administrative `SUPERUSER` / DBA credential, and `bootstrap.sql`/`bootstrap.ts` must be extended to provision and audit `nimphy_operator`, `nimphy_operator_login`, and `nimphy_rule_publisher`. Administrative credentials must never be exposed to untrusted pull-request workflows or to the Rule Pack publisher runtime (`nimphy_operator_login`).

**Existing data safety & preflight SQL (read-only):**
Historical backfill preconditions apply only when migrating an existing populated database; a fresh future Nimphy database must follow the documented bootstrap (`pnpm db:bootstrap`) and forward-only migration sequence (`pnpm db:migrate`). Never assume an existing database has zero rows without inspecting it, and do not run preflight queries against a nonexistent persistent database. When an existing database is present, run these read-only queries before Migration 003:
```sql
-- 1. Rule Pack row count and metadata
SELECT count(*) AS rule_pack_count FROM public.rule_packs;
SELECT id, pack_key, version, status, effective_from, effective_to, content_hash FROM public.rule_packs ORDER BY pack_key, version;

-- 2. Calculation-run row count
SELECT count(*) AS calculation_run_count FROM public.calculation_runs;

-- 3. Distinct Rule Packs per revision
SELECT revision_id, count(DISTINCT rule_pack_id) AS distinct_packs FROM public.calculation_runs GROUP BY revision_id;

-- 4. Existing scenario_params inspection for request_params_hash derivation
SELECT id, revision_id, engine_version, scenario_params FROM public.calculation_runs ORDER BY created_at;

-- 5. Revisions with ambiguous (>1) Rule Packs
SELECT revision_id FROM public.calculation_runs GROUP BY revision_id HAVING count(DISTINCT rule_pack_id) > 1;

-- 6. Duplicate (revision_id, engine_version, request_params_hash) identity check (after deriving historical hashes)
-- Replace `derived_hashes(id, request_params_hash)` with the preflight-derived mapping from query 4.
WITH derived_hashes (id, request_params_hash) AS (
  VALUES (NULL::uuid, NULL::text) -- populated by preflight script from query 4
)
SELECT
  cr.revision_id,
  cr.engine_version,
  dh.request_params_hash,
  count(*) AS duplicate_count,
  array_agg(cr.id ORDER BY cr.created_at) AS run_ids
FROM public.calculation_runs cr
JOIN derived_hashes dh ON dh.id = cr.id
GROUP BY cr.revision_id, cr.engine_version, dh.request_params_hash
HAVING count(*) > 1;
```
- **Empty-database path:** if both tables have 0 rows, apply DDL directly in one transaction.
- **Populated-database backfill path:** requires an authoritative manifest mapping existing `(pack_key, version)` rows to `(marketplace, format, currency)` and deterministic `scenario_params` containing `sensitivityDrivers` to compute `request_params_hash` and `revision_rule_pack_selections` (`selected_as_of` from `case_revisions.created_at` UTC date).
- **Fail-closed & duplicate-identity rule:** duplicate `(revision_id, engine_version, request_params_hash)` identities detected by query 6 must be investigated—ambiguous rows must **never** be silently merged or deleted. If any existing row lacks manifest metadata, any revision has `> 1` distinct `rule_pack_id`, `scenario_params` cannot unambiguously yield `request_params_hash`, or duplicate `(revision_id, engine_version, request_params_hash)` identities exist, **abort Migration 003** before enforcing the unique constraint. Migration 003 runs inside a single advisory-locked transaction (`BEGIN ... COMMIT / ROLLBACK`) so any failure rolls back cleanly.

## 11. Audit requirements

Record: sign-in events (if available), case/account deletion phases, order creation and every order transition, webhook intake outcome and event-status changes, operator requeues, entitlement grant/revoke, rule pack publish, export download, admin actions. Never store secrets, card data, PII, payloads or prompts.

## 12. Subscription Persistence Expansion (`Migration 009`, `STEP-028`)

Forward-only `009_subscription_persistence_expansion.sql` extends `008_subscription_foundation.sql` without modifying `008` or historical `orders`/`entitlements` (`007`):
- **`subscriptions` FX provenance columns:** Nullable `confirmed_amount_minor`, `confirmed_currency`, and `fx_snapshot` (`jsonb`) preserve confirmed recurring amounts so FX fluctuations never silently modify existing debits (`STEP-027` `OQ-015-03`).
- **`recurring_payments`:** Tracks individual billing-cycle debit attempts (`INITIATED`, `PENDING`, `SUCCESSFUL`, `FAILED`, `REVERSED`, `REFUNDED`), enforcing `UNIQUE (subscription_id, billing_cycle_number, attempt_number)`, partial unique `recurring_payments_one_successful_per_cycle`, and provider-scoped `recurring_payments_provider_ref_uq`.
- **`settlement_records`:** Tracks merchant bank payouts and reconciliation (`SETTLEMENT_PENDING`, `SETTLEMENT_COMPLETED`, `SETTLEMENT_DELAYED_OR_HELD`, `SETTLEMENT_FAILED`, `RECONCILED_OR_DISCREPANT`) with `UNIQUE (recurring_payment_id)`, integer minor-unit gross/fee/tax/net amounts, exact decimal string `fx_rate`, and `reconciliation_diff_minor`.
- **`webhook_events`:** Generalized provider-scoped inbox enforcing `UNIQUE (provider_key, provider_event_id)`, `nimphy_enforce_webhook_event_immutability()` trigger (append-only identity/summary, one-way `raw_body` redaction, no `DELETE`), and lease-based `FOR UPDATE SKIP LOCKED` claiming.
- **Least-privilege grants:** `nimphy_app` has `SELECT, INSERT, UPDATE` (`REVOKE DELETE`); `nimphy_purge` has `INSERT, UPDATE, DELETE` revoked.
