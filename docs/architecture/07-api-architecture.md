# 07 — API Architecture

Related: [05](05-component-responsibilities.md), [06](06-database-architecture-and-schema.md), [08](08-event-schema-and-payment-lifecycle.md) (owns payment/order/event state names), [11](11-security-and-privacy-architecture.md). Shapes are design-level and unimplemented.

**Revision note (0.3.0):** added EP-023 (the single capture operation), redefined EP-005/EP-021 as two-phase deletion, defined ERR-PAY-004/005 and ERR-LIFE-001/002 (referenced by docs 06 and 08 but previously undefined), aligned EP-016/017/020 with the doc 08 state vocabulary, and corrected the "no endpoint declares an order paid" statement so it covers EP-023.

## 1. Conventions

- Base path `/api/v1`. JSON only (`application/json`), except file exports and the webhook (raw body).
- Resource-oriented nouns; `kebab-case` paths; `camelCase` JSON fields.
- Money: `{ "amountMinor": 1999, "currency": "USD" }` — never floats.
- IDs: UUID strings. Timestamps: ISO-8601 UTC.
- Every response carries `x-correlation-id`.
- Validation: Strict schemas (implemented as pure TypeScript validators in `apps/web/lib/cases/validation.ts` for EP-001…EP-008); reject unknown fields (`ERR-VAL-001` / `ERR-VAL-002`).
- Versioning: URI major version; additive changes are non-breaking; breaking ⇒ `/v2`.
- Resources whose status is `pending_deletion` (cases, accounts) behave as **404** on every endpoint (doc 06 §8).
- Order statuses in responses use exactly the doc 08 §1 vocabulary: `CREATED`, `APPROVAL_PENDING`, `APPROVED`, `CAPTURE_REQUESTED`, `COMPLETED`, `FAILED`, `EXPIRED`, `REFUNDED`, `REVERSED`.

## 2. Authentication and authorization

- Session cookie (HttpOnly, Secure, SameSite=Lax) established by the identity provider (ADR-011 OPEN). Mutating requests additionally require CSRF protection (origin check + token or SameSite strategy; doc 11).
- Authorization: resource ownership (`business_cases.user_id = session.user`; `orders.user_id = session.user`). A non-owned resource returns **404** (avoid existence leaks).
- Export and dossier-detail endpoints require an `active` Entitlement for the case (**402** semantics below).
- Webhook endpoint is unauthenticated by session but **authenticated by PayPal signature verification** (doc 08 §5.1).
- Operator actions (requeue/dismiss events, publish Rule Packs) are **not** part of the public API (FR-023).

## 3. Endpoint catalogue

| ID | Method & path | Auth | Purpose | Idempotency |
|---|---|---|---|---|
| EP-001 | `POST /cases` | user | Create case | `Idempotency-Key` |
| EP-002 | `GET /cases` | user | List own cases (paginated) | n/a |
| EP-003 | `GET /cases/{caseId}` | owner | Case + latest revision summary | n/a |
| EP-004 | `PATCH /cases/{caseId}` | owner | Title / archive / restore (never sets deletion status) | — |
| EP-005 | `DELETE /cases/{caseId}?acknowledgePaidLoss=true\|false` | owner | **Two-phase delete** (§6): phase 1 immediate, purge asynchronous | natural (repeat ⇒ 404) |
| EP-006 | `POST /cases/{caseId}/revisions` | owner | Save inputs → new revision | `Idempotency-Key` |
| EP-007 | `GET /cases/{caseId}/revisions/{n}` | owner | Read revision | n/a |
| EP-008 | `POST /cases/{caseId}/revisions/{n}/evidence` | owner | Attach evidence | `Idempotency-Key` |
| EP-009 | `POST /cases/{caseId}/revisions/{n}/runs` | owner | Run calculation | natural (same inputs ⇒ same hash) |
| EP-010 | `GET /runs/{runId}` | owner | Results (+ `?include=trace`) | n/a |
| EP-011 | `POST /runs/{runId}/memos` | owner | Generate memo | `Idempotency-Key` required |
| EP-012 | `GET /memos/{memoId}` | owner | Read memo | n/a |
| EP-013 | `GET /runs/{runId}/dossier/preview` | owner | Free preview (OQ-004 closed 2026-12-10: server-side exclusion of paid content; never triggers paid AI generation) | n/a |
| EP-014 | `GET /rule-packs/{packId}` | user | Read pack used by a run | n/a |
| EP-015 | `GET /price-points/active` | user | Current price(s) | n/a |
| EP-016 | `POST /cases/{caseId}/orders` | owner | Create local order + PayPal order; returns approval URL | `Idempotency-Key` required |
| EP-017 | `GET /orders/{orderId}` | owner | Order status + entitlement summary (**polling**) | n/a |
| EP-018 | `GET /cases/{caseId}/entitlement` | owner | Entitlement status | n/a |
| EP-019 | `GET /runs/{runId}/dossier?format=markdown\|pdf` | owner + entitlement | Download export (remains deferred to STEP-028; ADR-012/013 Accepted for STEP-023 rendering/storage foundation) | n/a |
| EP-020 | `POST /webhooks/paypal` | PayPal signature | Receive notifications (doc 08 §5) | by `paypal_event_id` + `processing_status` |
| EP-021 | `DELETE /me?acknowledgePaidLoss=true\|false` | user | **Two-phase account deletion** (§6) | natural |
| EP-022 | `GET /me/export` | user | Data export (P1) | — |
| EP-023 | `POST /orders/{orderId}/capture` | owner | **The only operation that initiates a PayPal capture** (doc 08 §3) | `Idempotency-Key` optional; natural via compare-and-set |

There is deliberately **no** endpoint that lets a client *declare* an order paid. EP-023 asks the **server** to capture; it accepts no amount, no PayPal token or payer id, and no success flag, and it uses only the PayPal order id stored locally. EP-017 only *reports* state derived from server-side evidence (doc 08 §4).

## 4. Request/response examples

**EP-006 Save revision**

```http
POST /api/v1/cases/7c1e…/revisions
Idempotency-Key: 2f6c…
Content-Type: application/json

{
  "inputsSchemaVersion": 1,
  "inputs": {
    "marketplace": "EXAMPLE_MARKETPLACE",
    "format": "paperback",
    "listPrice": { "value": { "amountMinor": 1499, "currency": "USD" }, "provenance": "user_input" },
    "unitProductionCost": { "value": { "amountMinor": 450, "currency": "USD" }, "provenance": "estimate", "evidenceRefs": ["ev_1"] },
    "fixedCosts": [
      { "label": "Editing", "value": { "amountMinor": 90000, "currency": "USD" }, "provenance": "user_input" }
    ],
    "scenarios": {
      "low":  { "units": 100,  "listPriceMinor": 1299, "costVariancePercent": "10" },
      "base": { "units": 400,  "listPriceMinor": 1499, "costVariancePercent": "0" },
      "high": { "units": 1200, "listPriceMinor": 1799, "costVariancePercent": "-10" }
    }
  }
}
```
(All numbers synthetic. `EXAMPLE_MARKETPLACE` is a placeholder; real marketplaces are OPEN, OQ-005.)

Response `201`:
```json
{ "revisionId": "…", "revisionNo": 3, "inputsHash": "sha256:…", "warnings": [
  { "code": "WARN-MISSING-EVIDENCE", "fieldPath": "listPrice", "message": "No evidence attached." } ] }
```

**EP-009 Run calculation**

```http
POST /api/v1/cases/7c1e…/revisions/3/runs
Cookie: __session=…
Content-Type: application/json

{
  "sensitivityDrivers": [
    { "driver": "units", "perturbation": 100 },
    { "driver": "listPriceMinor", "perturbation": 100 },
    { "driver": "costVariancePercent", "perturbation": "10" }
  ]
}
```

- **Request validation (strict, unknown fields rejected with `422 ERR-VAL-001` / `ERR-VAL-002`):**
  - Top-level body allows only `sensitivityDrivers` (no caller-supplied `asOf` override; no server-side perturbation defaults).
  - `sensitivityDrivers` must be an array of **1 to 3 unique** driver configs (`units`, `listPriceMinor`, `costVariancePercent`); each item allows only `driver` and `perturbation`.
  - `driver: "units"`: `perturbation` must be a strictly positive safe integer (`number`, `> 0`, absolute units).
  - `driver: "listPriceMinor"`: `perturbation` must be a strictly positive safe integer (`number`, `> 0`, absolute minor currency units).
  - `driver: "costVariancePercent"`: `perturbation` must be a strictly positive exact decimal string (`string`, length `1..50`, `/^\d+(\.\d+)?$/`, `> 0`, absolute percentage points).
- **Revision & `asOf` invariants:**
  - `asOf` is derived server-side from immutable `revision.createdAt`, normalized to UTC `YYYY-MM-DD`.
  - Calculation-time equality check: `revision.inputs.listPrice.value.amountMinor === revision.inputs.scenarios.base.listPriceMinor`; mismatch fails closed with `422 ERR-VAL-001` / `ERR-VAL-002`.
  - Missing Rule Pack ⇒ `422 ERR-CALC-001`; Rule Pack / engine bounds violation (including out-of-bounds perturbed sensitivity values) ⇒ `422 ERR-CALC-002`.
- **Natural idempotency & audit atomicity:** Same `(revisionId, engineVersion, requestParamsHash)` returns HTTP `200` with the existing persisted `runId` and `resultsHash` (both newly created and replayed runs return `200`). Only the transaction that successfully inserts a new `calculation_runs` row (determined via `INSERT ... RETURNING`) writes `calculation.run_completed`; a transaction that loses a unique-key race rolls back/discards its stale result, fetches the winning persisted run, and returns it without writing another audit event. Failed calculations never commit a Rule Pack selection.

Response `200` (stable API DTO mapped from `TEST_EBOOK_STANDARD` `1.0.0` golden fixtures; `trace` omitted):
```json
{
  "runId": "019372a0-0000-7000-8000-000000000001",
  "revisionId": "01937290-0000-7000-8000-000000000003",
  "ruleRef": {
    "id": "550e8400-e29b-41d4-a716-446655440001",
    "packKey": "TEST_EBOOK_STANDARD",
    "version": "1.0.0",
    "contentHash": "sha256:bd44021f5ba36887d329b32f56455855ed1152b9a951e64e1f04dea4eaeeb627",
    "marketplace": "TEST_MARKETPLACE",
    "format": "ebook",
    "currency": "USD"
  },
  "engineVersion": "0.1.0",
  "asOf": "2026-11-28",
  "resultsHash": "sha256:…",
  "scenarios": {
    "low": {
      "scenarioName": "low",
      "units": 100,
      "listPrice": { "amountMinor": 299, "currency": "USD" },
      "revenue": { "amountMinor": 29900, "currency": "USD" },
      "grossRoyalty": { "amountMinor": 20900, "currency": "USD" },
      "applicableCost": { "amountMinor": 1700, "currency": "USD" },
      "netContribution": { "amountMinor": 19200, "currency": "USD" }
    },
    "base": {
      "scenarioName": "base",
      "units": 400,
      "listPrice": { "amountMinor": 499, "currency": "USD" },
      "revenue": { "amountMinor": 199600, "currency": "USD" },
      "grossRoyalty": { "amountMinor": 139600, "currency": "USD" },
      "applicableCost": { "amountMinor": 6000, "currency": "USD" },
      "netContribution": { "amountMinor": 133600, "currency": "USD" }
    },
    "high": {
      "scenarioName": "high",
      "units": 1200,
      "listPrice": { "amountMinor": 999, "currency": "USD" },
      "revenue": { "amountMinor": 1198800, "currency": "USD" },
      "grossRoyalty": { "amountMinor": 838800, "currency": "USD" },
      "applicableCost": { "amountMinor": 14400, "currency": "USD" },
      "netContribution": { "amountMinor": 824400, "currency": "USD" }
    },
    "ordering": {
      "areInputsMonotonicallyOrdered": true,
      "areTotalsMonotonicallyOrdered": true,
      "netContributionOrderingSatisfied": true,
      "revenueOrderingSatisfied": true
    }
  },
  "breakEven": {
    "reachable": true,
    "units": 270,
    "revenue": { "amountMinor": 134730, "currency": "USD" },
    "fixedCost": { "amountMinor": 90000, "currency": "USD" },
    "unitContributionMinor": 334
  },
  "sensitivity": {
    "rankingMetric": "total_net_contribution",
    "declaredDrivers": [
      { "driver": "units", "perturbation": 100 },
      { "driver": "listPriceMinor", "perturbation": 100 },
      { "driver": "costVariancePercent", "perturbation": "10" }
    ],
    "rankedDrivers": [
      {
        "rank": 1,
        "driver": "listPriceMinor",
        "perturbation": 100,
        "baselineValue": 499,
        "lowerValue": 399,
        "upperValue": 599,
        "baselineNetContribution": { "amountMinor": 167000, "currency": "USD" },
        "lowerNetContribution": { "amountMinor": 132000, "currency": "USD" },
        "upperNetContribution": { "amountMinor": 202000, "currency": "USD" },
        "deltaLower": { "amountMinor": -35000, "currency": "USD" },
        "deltaUpper": { "amountMinor": 35000, "currency": "USD" },
        "impactScore": { "amountMinor": 35000, "currency": "USD" }
      }
    ]
  },
  "missingEvidence": ["listPrice"],
  "isIllustrative": true,
  "disclaimer": "Illustrative scenarios for planning purposes only; not guaranteed financial outcomes.",
  "createdAt": "2026-11-28T12:00:00.000Z"
}
```
(Scenario values match `golden-scenario-cases.json` `golden_scen_ebook_low_per_unit`, `golden_scen_ebook_base_per_unit`, `golden_scen_ebook_high_per_unit` under `TEST_EBOOK_STANDARD` `1.0.0`; sensitivity entry illustrates `golden_sens_ebook_01_all_three` at 500-unit baseline from `golden-sensitivity-cases.json`. When `breakEven.reachable === false`, `unreachableReason` is `"ZERO_CONTRIBUTION" | "NEGATIVE_CONTRIBUTION"`, `units` and `revenue` are omitted, and `unitContributionMinor` may be `null` — preserved as `null` throughout application and document boundaries without fabricating zero.)

**EP-010 Read calculation run**

`GET /api/v1/runs/{runId}` (optional `?include=trace`; any unknown query parameter or unsupported `include` value ⇒ `422 ERR-VAL-001` / `ERR-VAL-002`).
- Ownership-isolated: non-owned run or parent case in `pending_deletion` ⇒ `404 ERR-RES-001`.
- Returns `200` with the immutable persisted Run DTO above. Without `?include=trace`, `trace` is omitted. With `?include=trace`, the response includes `trace: { scenarios: { low, base, high }, breakEven, sensitivity }` matching the engine's persisted `ScenarioCalculationTrace`, `BreakEvenCalculationTrace`, and `SensitivityCalculationTrace` structures.

**EP-013 Read dossier free preview**

`GET /api/v1/runs/{runId}/dossier/preview`
- Authenticated owner (`executeAuthenticatedRequest`); non-owned, missing, or `pending_deletion` run ⇒ `404 ERR-RES-001`; unauthenticated ⇒ `401 ERR-AUTH-001`.
- Assembles and hashes the deterministic non-AI Markdown dossier (`memo_id = null`, `storage_key = null`), atomically reusing the latest `markdown` snapshot when `contentHash` matches or creating a new immutable version (`version + 1`) when content differs (OQ-003).
- Returns `200` with `{ snapshot: { dossierId, runId, version, format: "markdown", contentHash, storageKey: null, memoId: null, createdAt }, preview: DossierFreePreview }` (OQ-004). Excludes rendered Markdown, detailed scenarios, sensitivity analysis, calculation trace, full evidence items, and memo/AI content, and never triggers AI generation.

**EP-014 Read Rule Pack**

`GET /api/v1/rule-packs/{packId}`
- Authenticated active user (`requireApiUser`). Returns `200` for `published` or `retired` Rule Packs; `draft` or unknown `packId` returns `404 ERR-RES-001`.
- Response `200` returns the immutable Rule Pack metadata and `content`: `{ id, packKey, version, status, marketplace, format, currency, effectiveFrom, effectiveTo, sourceRef, sourceRetrievedAt, content, contentHash, createdAt }`.

**STEP-025 Subscription-First Endpoints (Implemented):**

- `GET /api/v1/plans`: Authenticated user (`executeAuthenticatedRequest`). Returns server-authoritative `{ commercialModel: 'subscription_only', plans: [...] }` for the three canonical plans (`free_permanent`, `creator_monthly`, `creator_annual`, `publisher_monthly`, `publisher_annual`). Paid pricing and `Free` quotas report `pending_policy` until `STEP-027` ratification.
- `GET /api/v1/subscriptions/me`: Authenticated user (`executeAuthenticatedRequest`). Returns server-derived `{ commercialModel: 'subscription_only', effectivePlanTier, billingInterval, subscriptionId, subscriptionStatus, isPaidActive, quotaPolicyStatus, calculationQuota, capabilities, evaluatedAtIso }`. `calculationQuota.used` reflects period-scoped usage only when a billing period boundary exists (`periodStatus: 'determined'`); otherwise `used` is `null` (`periodStatus: 'pending_policy'`) and any lifetime count is labelled separately as `lifetimeUsed`.

**Legacy One-Time Purchase Endpoints (Permanently Retired in STEP-025 — `410 Gone` Tombstones):**

- `GET /api/v1/price-points/active` (`EP-015`), `POST /api/v1/cases/{caseId}/orders` (`EP-016`), and `GET /api/v1/orders/{orderId}` (`EP-017`) remain authenticated and reject all requests server-side with `410 ERR-PAY-006` (`Legacy one-time purchase model retired`), without invoking PayPal, writing orders, or granting entitlements. Legacy `EP-023` capture was never implemented and is superseded by `ADR-027`/`ADR-028`.

**EP-016 Create order (Legacy — Disabled `410 ERR-PAY-006`)** → `201` (historical spec):
```json
{ "orderId": "…", "paypalOrderId": "…", "approvalUrl": "https://…", "status": "APPROVAL_PENDING", "expiresAt": "…" }
```
Amount and currency come from the active `price_point` server-side; the request body contains **no price**. If an open order for the case already exists in `APPROVAL_PENDING` the same order is returned (`200`, idempotent); if it is `CAPTURE_REQUESTED` the response is `409 ERR-PAY-003`.

**EP-017 Poll** → `{ "orderId": "…", "status": "CAPTURE_REQUESTED", "entitlement": null, "retryAfterMs": 2000 }` until the order is `COMPLETED`, then `{ "status": "COMPLETED", "entitlement": { "status": "active" } }`. Terminal statuses (`FAILED`, `EXPIRED`, `REFUNDED`, `REVERSED`) carry no `retryAfterMs`.

**EP-023 Capture**

```http
POST /api/v1/orders/9b2d…/capture
Cookie: session=…
```
(no body). The server (1) loads the local order owned by the caller, (2) reads the order from PayPal with its own credentials and validates approval, amount, currency and payee, (3) moves the order to `CAPTURE_REQUESTED` by compare-and-set under the order row lock, (4) performs the single PayPal capture call, (5) settles through `settleCapture` (doc 08 §3–4). Responses:

| Status | Body | Meaning |
|---|---|---|
| `200` | `{ "status": "COMPLETED", "entitlement": { "status": "active" } }` | Captured, validated, entitlement granted in the same transaction |
| `202` | `{ "status": "CAPTURE_REQUESTED", "retryAfterMs": 2000 }` | Outcome not yet known (timeout, `PENDING` capture, concurrent request); poll EP-017; never retried with a different key |
| `409` | `ERR-PAY-005` | PayPal reports the buyer has not completed approval |
| `409` | `ERR-PAY-003` | Order not in a capturable state (`EXPIRED`, `FAILED`, `COMPLETED`, …) |
| `409` | `ERR-PAY-004` | Server-side validation failed (amount, currency or payee mismatch); not captured, order flagged |
| `502` | `ERR-PAY-002` | PayPal unavailable before any capture was attempted |

**EP-005 / EP-021 Delete** → `202`: `{ "status": "deletion_requested" }`. After the `202` the case (or account) is already invisible (404 everywhere); purge completes asynchronously and is retried until done. `409 ERR-LIFE-001` if a payment is in flight (`CAPTURE_REQUESTED`); `409 ERR-LIFE-002` if paid access would be lost and `acknowledgePaidLoss=true` was not supplied.

## 5. Error contract

RFC 7807-style:
```json
{ "type": "https://nimphy.example/errors/ERR-VAL-001", "code": "ERR-VAL-001",
  "title": "Validation failed", "status": 422, "correlationId": "…",
  "errors": [ { "path": "inputs.listPrice.value.amountMinor", "code": "ERR-VAL-002", "message": "Must be > 0" } ] }
```

| Code | HTTP | Meaning |
|---|---|---|
| ERR-AUTH-001 | 401 | Not authenticated |
| ERR-AUTH-002 | 403 | CSRF/origin check failed |
| ERR-RES-001 | 404 | Not found, not owned, or `pending_deletion` |
| ERR-VAL-001 | 422 | Request validation failed |
| ERR-VAL-002 | 422 | Field-level violation |
| ERR-IDEM-001 | 409 | Idempotency key reused with different request |
| ERR-IDEM-002 | 400 | Idempotency key missing where required |
| ERR-CALC-001 | 422 | No applicable Rule Pack |
| ERR-CALC-002 | 422 | Inputs out of supported range |
| ERR-AI-001 | 503 | AI unavailable (numbers still available) |
| ERR-AI-002 | 502 | AI output rejected by validator |
| ERR-AI-003 | 429 | AI budget/regeneration limit reached |
| ERR-PAY-001 | 402 | Entitlement required |
| ERR-PAY-002 | 502 | PayPal unavailable |
| ERR-PAY-003 | 409 | Order in non-actionable state (also: open order already capturing) |
| ERR-PAY-004 | 409 | Order failed server-side validation (amount/currency/payee mismatch); not captured |
| ERR-PAY-005 | 409 | Buyer approval not completed at PayPal |
| ERR-PAY-006 | 410 | Legacy one-time purchase model retired (`EP-015`, `EP-016`, `EP-017` disabled) |
| ERR-LIFE-001 | 409 | Deletion refused: a payment is in flight (`CAPTURE_REQUESTED`); retry after it settles or expires |
| ERR-LIFE-002 | 409 | Deletion would revoke paid access; resend with `acknowledgePaidLoss=true` |
| ERR-HOOK-001 | 400 | Webhook signature verification failed |
| ERR-HOOK-002 | 400 | Webhook malformed |
| ERR-RATE-001 | 429 | Rate limit exceeded (`Retry-After`) |
| ERR-SYS-001 | 500 | Unexpected error (no internals leaked) |

**Webhook response policy (EP-020; authoritative table in doc 08 §5.3):**

| Situation | HTTP | Stored? |
|---|---|---|
| Signature invalid | `400` (ERR-HOOK-001) | No (audit row without body) |
| Malformed after verification | `400` (ERR-HOOK-002) | No |
| Verification service or database unavailable | `503` | No — PayPal retries (non-2xx = failed delivery; up to 25 attempts over 3 days, doc 08 §0) |
| New event stored; processing succeeded or ended `IGNORED`/`REJECTED` | `200` | Yes |
| New event stored; processing failed (`FAILED_RETRYABLE`) | `500` | Yes — our sweeper also retries |
| Duplicate whose stored status is final (`PROCESSED`, `IGNORED`, `REJECTED`, `FAILED_TERMINAL`) | `200` | Already stored |
| Duplicate whose stored status is non-final and lease expired | claim and process; `200` / `500` as above | Already stored |
| Duplicate whose lease is still active | `200 {"status":"deferred"}` | Already stored; the sweeper guarantees pickup |

A duplicate event id is **never** treated as proof of successful processing; the stored `processing_status` decides.

## 6. Deletion semantics (summary; owner: doc 06 §8)

- EP-005: phase 1 (one transaction) hides the case, revokes its active entitlements, expires unpaid open orders; refused with `ERR-LIFE-001` while an order is `CAPTURE_REQUESTED`; requires `acknowledgePaidLoss=true` when an active entitlement exists (`ERR-LIFE-002`). Phase 2 purges content and stored files; orders and payment records remain in minimised form.
- EP-021: the same for every case of the account, then redaction and tombstoning of the user row (the row is removed only when the user has no orders). Requires recent authentication (OPEN).
- Neither endpoint initiates or implies a payment refund (ADR-018 Accepted / OQ-007 Closed 2026-12-13).

## 7. Idempotency

`Idempotency-Key` (client UUID or opaque string ≤ 200 chars) stored in `idempotency_keys` with a canonical JSON SHA-256 request hash; replay with the same key and body returns the stored response; same key with different body ⇒ `ERR-IDEM-001`. Optional on EP-001, EP-006, and EP-008 (enforced when the header is supplied); required on EP-011 and EP-016 (cost and money); optional on EP-023, which is idempotent by construction (compare-and-set under the order lock plus a deterministic PayPal request id, doc 08 §3.2 Q7). Webhooks are idempotent by `paypal_event_id` combined with `processing_status` (doc 08 §5.3).

## 8. Pagination

Cursor-based for lists: `?limit=20&cursor=…`, max `limit=100`, stable ordering by `(updated_at desc, id)`. Response: `{ "items": [...], "nextCursor": "…" | null }`.

## 9. Rate limiting (starting values — *Assumption — not yet validated*)

| Scope | Limit |
|---|---|
| Unauthenticated | low per-IP |
| Authenticated reads | moderate per user |
| EP-009 | e.g. 30/min per user |
| EP-011 (AI) | e.g. 5/hour per case, daily per user cap |
| EP-016 | e.g. 10/hour per user |
| EP-023 | e.g. 10/min per user (the server also coalesces concurrent calls through the order lock) |
| EP-005 / EP-021 | low per user |
| EP-020 | not user-rate-limited; protected by signature verification and body-size cap |

Mechanism (in-DB counter vs edge vs managed) is **OPEN** (doc 15).

## 10. Security notes

Body-size limits; strict content types; no reflection of user input into error messages unescaped; webhook uses raw body for signature; CORS closed by default (same-origin); responses for other users' resources are 404; no stack traces; secrets never logged; the redirect parameters PayPal appends to the return URL are ignored by EP-023 (the server uses only its stored `paypal_order_id`). Full controls in doc 11.
