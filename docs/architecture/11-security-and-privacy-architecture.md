# 11 — Security and Privacy Architecture

Related: [04](04-system-architecture.md) (trust boundaries), [07](07-api-architecture.md), [08](08-event-schema-and-payment-lifecycle.md), [09](09-ai-architecture.md). **No legal or compliance assessment has been performed.** Nothing here claims compliance with any regulation (GDPR, CCPA, PCI, etc.). Legal review is an open prerequisite (RISK-025).

## 1. Assets

Payment/entitlement integrity; users' unpublished book plans and cost data; account identity; Rule Pack integrity; secrets (PayPal, AI, DB, session); reputation of calculations.

## 2. Threat model (STRIDE-oriented)

| ID | Threat | Mitigation |
|---|---|---|
| TH-01 | Forged webhook grants free entitlement | Raw-body signature verification via PayPal before anything is stored; certificate-host allow-list; unverified requests never persisted; amount/currency/payee/order validation in `settleCapture` |
| TH-02 | Replay or duplicate delivery of a valid webhook | Unique `paypal_event_id` plus `processing_status` (a duplicate id is never proof of success); monotonic state machines; unique `entitlements.order_id`; row locks |
| TH-03 | Client spoofs "payment success" or tampers with the return URL | The redirect and any browser-supplied value have no authority; EP-023 uses only the locally stored PayPal order id, owner-only; entitlement only from server-side evidence (own capture response, verified webhook, own authenticated read) |
| TH-04 | Price tampering | Price from server `price_points`; request carries no amount; order snapshot compared on capture and on webhook |
| TH-05 | IDOR on cases/runs/dossiers | Ownership predicate in every query; 404 on non-owned; authorization tests |
| TH-06 | Export without entitlement | Entitlement checked per download; paid content never in preview payload |
| TH-07 | Prompt injection via evidence text | Delimited data; output validator; no tools/write access for AI |
| TH-08 | AI cost abuse | Auth required; rate and budget caps; kill switch |
| TH-09 | Account takeover | Managed IdP, secure cookies, session expiry; MFA availability via IdP (**OPEN**) |
| TH-10 | XSS via user text in UI/dossier | Output encoding; no `dangerouslySetInnerHTML` on user content; Markdown sanitiser; CSP |
| TH-11 | CSRF | SameSite cookies + origin check + token on mutations |
| TH-12 | SQL injection | Parameterised queries only; ORM/query builder; no string-built SQL |
| TH-13 | SSRF | Server never fetches user-supplied URLs; `source_ref` is stored text; PDFKit adapter (`ADR-012` Accepted) has zero HTML interpretation, no remote resources, no browser rendering, and no outbound network access; webhook cert URL restricted to PayPal hosts |
| TH-14 | Rule Pack tampering | Immutable published packs + content hash; operator-only publish; audit |
| TH-15 | Secrets leakage | Env-managed secrets, never in repo/client bundle; centralized log scrubbing (`@nimphy/domain` redaction + `apps/web` JSON logger); safe stack-free error serialization; correlation ID validation (`^[A-Za-z0-9._-]{1,128}$`); fail-closed audit value validation (`AuditValidationError`); secret scanning in CI |
| TH-16 | Denial of service / scraping | Rate limits, body limits, timeouts, cost caps |
| TH-17 | Data loss | Backups and restore drills (§12) |
| TH-18 | Malicious file/PDF injection | Programmatic PDFKit adapter (`ADR-012` Accepted) renders escaped/validated `DossierDocument` text only with locally bundled licensed fonts, zero HTML interpretation, no remote resources, and no user-uploaded files at MVP |
| TH-19 | Supply-chain compromise | Lockfile, dependency audit in CI, minimal dependencies, pinned versions |
| TH-20 | Double capture / double charge | Single capture initiator (EP-023) enforced structurally; compare-and-set under the order row lock; deterministic `PayPal-Request-Id` (≤ 38 chars); read-before-retry after ambiguous outcomes (doc 08 §3) |
| TH-21 | Valid payment event silently lost or stuck | Persisted inbox with explicit status, lease and attempt budget; sweeper independent of PayPal retries; terminal failures alert; unmappable capture events never ignored; invariant queries (doc 08 §5.11) |
| TH-22 | PII retained in payment payloads or deletion leaves orphans | Allow-listed `summary` is all processing needs; `raw_body` redacted at account deletion and after a legally reviewed window; two-phase deletion with durable, retryable purge orchestration for external dossier objects (`dossier_artifacts`, `ADR-013` Accepted); backups handled by deletion-ledger replay (doc 06 §8) |

## 3. Authentication

Delegated to **Clerk** (`ADR-011 Accepted`), provisioned as a separate Clerk application isolated from Fluxora. Supports verified email and OAuth identities with secure Clerk-managed session cookies (`HttpOnly`, `Secure`, `SameSite=Lax`), automatic rotation on sign-in, and zero password handling in Nimphy. Visitors may run non-persistent calculations anonymously (`OQ-010` closed); sign-in is required before creating or saving persistent business cases or accessing user-specific data. Server-side identity resolution maps the Clerk subject to `app_users.idp_subject` (never matching/merging by email alone and never resurrecting tombstoned rows) and permits only `active` local accounts.

## 4. Authorization

Single role (`user`) plus non-public operator capability. Policy: *a user may access only rows reachable from their `user_id`*. Implemented in use-cases and server-side guards (`requirePageUser`, `requireApiUser`, `assertResourceOwner`), not solely in `proxy.ts` middleware. Optional Postgres row-level security as defence-in-depth (`ADR-014 OPEN`). Operator functions are not exposed on public routes and require separate credentials. For Rule Pack publication (`ADR-026 Accepted`, 2026-11-28), the intended publishing runtime is a protected GitHub Actions workflow restricted to trusted protected branches/tags and approved environments, storing `nimphy_operator_login` credentials exclusively in protected GitHub Environment Secrets; secrets must never be exposed to untrusted pull-request code, human operators must not receive these credentials or direct PostgreSQL publishing access, and administrative `SUPERUSER` / DBA credentials must never be exposed to untrusted pull-request workflows or the publishing runtime. The trusted TypeScript publisher runs `parseRulePack` and `verifyRulePackContentHash` (`@nimphy/rules`), connects via `createDatabasePool({ role: 'nimphy_operator' })` (`INHERIT FALSE, SET TRUE`), and invokes `public.nimphy_publish_rule_pack(...)` (`SECURITY DEFINER`, `SET search_path = public, pg_temp`, `REVOKE ALL FROM PUBLIC`, `GRANT EXECUTE TO nimphy_operator`, schema-qualified references) owned by `nimphy_rule_publisher` (`NOLOGIN`, no schema/migration ownership, no permanent membership path from `nimphy_migrator`, `nimphy_migrator_login`, `nimphy_operator`, `nimphy_operator_login`, or `nimphy_app`), with zero direct `INSERT`/`UPDATE`/`DELETE` privileges on `public.rule_packs` for `nimphy_operator` or `nimphy_app`. Migration 003 (`nimphy_migrator`) must not grant `EXECUTE` to `nimphy_operator` while the function is owned by `nimphy_migrator`; `EXECUTE` is granted to `nimphy_operator` only in the same privileged post-migration administrative transaction that transfers ownership to `nimphy_rule_publisher` and verifies `proowner`, `prosecdef`, `proconfig`, effective ACL, and the role-membership graph (failing closed if verification fails). SQL checks (`status = 'published'`, `content_hash` regex, JSON object & required top-level fields, metadata/constraints, `(pack_key, version)` conflict-safe idempotency comparing all immutable metadata under `jsonb` semantic equality, and atomic `rule_pack.published` audit logging only on genuinely new inserts) are defense-in-depth guards rather than substitutes for TypeScript structural or RFC 8785 verification. Compromise of the trusted publishing runtime or `nimphy_operator_login` credential could bypass the TypeScript CLI; this design does not protect against a compromised service credential, database owner, or superuser.

## 5. Session management

Clerk owns authentication session creation, rotation, and session cookies; Nimphy stores no provider session tokens in PostgreSQL and implements no second session system. Under the initial Hobby-tier policy, Nimphy accepts Clerk's default **fixed 7-day session lifetime** without custom idle-timeout overrides. **Security trade-off / limitation:** a fixed 7-day session window remains valid until expiry or sign-out/revocation even during periods of inactivity, and sensitive actions (e.g. account deletion in STEP-030) will enforce recent-authentication / step-up checks when implemented. Server-side `currentUser()` / `requireCurrentUser()` enforce `app_users.status = 'active'` on every protected request so `pending_deletion` or `deleted` local accounts are immediately denied. Application mutations are additionally protected by signed double-submit CSRF tokens (`__Host-nimphy_csrf` in production, `CSRF_SECRET` HMAC-SHA256, `crypto.timingSafeEqual`) and strict `Origin` validation against `APP_BASE_URL` (fail-closed if missing).

## 6. Secrets management

Per-environment secrets in the host's secret store; separate PayPal sandbox and live credentials and webhook ids; rotation procedure documented in operations notes (doc 13); no secrets in `NEXT_PUBLIC_*`-style client-exposed variables.

## 7. Input validation and output encoding

Schema-validate every input at the edge (type, range, length, enum); reject unknown fields; canonicalise before hashing; encode on output by context (HTML, Markdown, PDF text); strict Content-Security-Policy (details OPEN until UI exists); Markdown rendering via a sanitising renderer with raw HTML disabled.

## 8. Payment security

Card data is handled entirely by PayPal; Nimphy stores no card numbers, only order/capture ids and amounts. Server-side order creation; **one** server-side capture operation (EP-023) that reads PayPal's state first and is guarded by a compare-and-set; payment facts accepted only from server-side authenticated sources (own capture response, signature-verified webhook, own authenticated read), all funnelled through one `settleCapture`; amount/currency/payee checks; reconciliation that reads but never captures; least-privilege PayPal app credentials (OAuth client credentials, server-only, tokens never logged); alerting on mismatches, stuck events and the two entitlement invariants. Detail in doc 08.

## 9. Webhook security

Dedicated endpoint; raw-body capture; max body size; signature verification (PayPal verification API with the event posted back exactly as received, or self-verification) **before** parse and before any write; only verified events are persisted; certificate URLs restricted to PayPal hosts (SSRF); no secrets in responses; retry-safe and idempotent through the persisted inbox (doc 08 §5); `5xx` on transient failure so PayPal retries, `2xx` only after the event is durable; separate sandbox/live webhook ids; operator `requeue`/`dismiss` of events is authenticated, audited and not exposed publicly.

## 10. Data protection and privacy boundaries

- Minimise: no collection beyond identity, case data, payment references.
- Encryption in transit (TLS) and at rest (managed DB/storage defaults — verify with chosen host). Object storage (`DossierStoragePort`, `ADR-013` Accepted) uses private buckets only (RustFS optional local Docker dev; future AWS S3 in a separate AWS account for Nimphy), with PostgreSQL authoritative for ownership, SHA-256 byte hashes, byte lengths, and lifecycle state.
- AI boundary: only grounded run data and evidence summaries leave the system (doc 09 §9). Provider retention/training terms must be reviewed before launch.
- No selling or sharing of user case data; no use of user data to train anything without explicit, separate consent (**OPEN** policy).
- Explicit exclusion: KDP sales-report ingestion is out of MVP partly because of unresolved data-rights questions.
- Privacy notice, cookie notice, DPA/subprocessor list: **OPEN — requires legal input**.
- Deletion: two-phase, resumable; user content is purged, the user row is tombstoned only when orders exist, payment records are retained in minimised, PII-free form, payer data in raw webhook bodies is redacted (doc 06 §8). Payment, audit and event retention periods are **OPEN — requires legal/tax review (OQ-011)**; none is asserted here.

## 11. Audit logs & centralized log scrubbing

Append-only `audit_log` (doc 06); records who/what/when/outcome for auth-sensitive and money actions; no secrets/PII beyond ids; access restricted to operators; retention OPEN.

- **Centralized log scrubbing (`TH-15`):** Pure redaction utilities in `@nimphy/domain` (`redactString`, `redactValue`, `isSensitiveKey`, `containsSensitiveValue`) scrub sensitive keys (case-insensitive across camelCase, snake_case, and kebab-case: `authorization`, `cookie`, `set-cookie`, `password`, `secret`, `token`, `apiKey`, `credential`, `prompt`, `completion`, `rawBody`, `signature`, `email`, database URLs) and embedded credential patterns (PostgreSQL/DB URIs, Bearer tokens, JWTs, `sk-`/`pk_`/`rk_` API keys, key-value/JSON assignments, sensitive query parameters, and email addresses) while preserving harmless UUIDs, SemVer strings, and `sha256:` hashes. Database error sanitization (`sanitizeErrorMessage` in `@nimphy/persistence`) delegates to `redactString` and never falls back to logging raw unsanitized database errors.
- **Correlation ID validation and propagation:** Incoming `x-correlation-id` headers are validated against `^[A-Za-z0-9._-]{1,128}$`. Invalid, control-character, CRLF, or missing headers are never reflected; a fresh `crypto.randomUUID()` is generated once per request at the application boundary and propagated consistently across `x-correlation-id` headers, RFC 7807 `correlationId` error bodies, and structured logs.
- **Safe error serialization:** `serializeSafeError` omits raw stack traces and redacts error messages, codes, and nested `cause` chains. HTTP error mapping (`mapErrorToResponse`) returns standardized RFC 7807 problem details (`ERR-SYS-001` for unexpected failures) without exposing internal exceptions or database credentials.
- **Audit value validation:** `validateAuditEvent` (`@nimphy/persistence`) enforces `Object.hasOwn` action allow-list lookup (blocking prototype-chain keys), rejects non-object/null/array inputs, unknown top-level keys, non-finite numbers, oversized strings, control characters/newlines in identifiers, invalid correlation IDs, and fails closed with `AuditValidationError` when `containsSensitiveValue` detects PII or credentials inside otherwise permitted detail strings.

## 12. Data retention, backup, recovery

Retention table in doc 06 §8.4 (periods OPEN, legal review required). Backups: use managed point-in-time recovery if the chosen tier offers it (**verify**); deleted data persists in backups until they expire (provider-specific, not asserted), which the privacy notice must state honestly; a **deletion ledger** (ids only, no PII) is kept outside the primary database and **replayed on every restore before the restored database serves traffic**, so deleted users and cases do not reappear (doc 06 §8.2 row 11). Documented restore procedure and a restore drill (including ledger replay) before real-money launch. RPO/RTO targets: *Assumption — not yet validated* (e.g., RPO ≤ 24 h, RTO ≤ 1 business day) — decide explicitly (OPEN).

## 13. Abuse prevention

Rate limits (doc 07 §9, including EP-023), per-user AI quotas, signup friction proportional to cost (email verification), monitoring for repeated failed webhooks or order creation spikes, ability to suspend an account (operator), bot protection on public endpoints if abuse appears (trigger-based, not preemptive).

## 14. Security testing (see doc 12 §8)

Authorization matrix tests, forged-webhook tests, dependency and secret scanning, SAST in CI, manual pre-launch review against this document, optional external review before scaling spend.
