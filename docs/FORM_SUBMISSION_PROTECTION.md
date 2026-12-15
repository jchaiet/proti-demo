# Form submission protection (v0.9.0 Batch 2B)

## Request pipeline

`POST /api/forms/submit` retains exact origin and JSON content-type checks, a 40 KiB body limit, the existing honeypot, published-only form lookup, trusted destination selection, server-side conditional field validation and signed webhook delivery. No Redis, CAPTCHA, new credentials or Sanity schema changes are required.

- The shared bounded reader rejects malformed Content-Length, oversized actual streams (413), invalid UTF-8/JSON (400), and body reads that exceed 10 seconds (408). It cancels rejected streams without waiting for a producer's cancellation promise. This deadline covers body reading, not the entire route or Sanity lookup; hosting may buffer or reject requests before the handler runs.
- Honeypot submissions still receive apparent success before the CMS lookup, with no outbound delivery. A missing honeypot remains supported for older clients. No minimum form completion time is enforced: autofill, assistive technology and short forms must continue to work. A honeypot is not a reliable bot authenticator.
- A missing/non-object fields envelope, more than 100 field names, or an empty/over-100-character field name is rejected before Sanity work. The published form still controls all per-field and conditional validation; malformed answers on known hidden fields are discarded rather than forwarded.
- A supplied `submissionId` must be exactly 32 lowercase hexadecimal characters. Invalid identifiers return 400. Legacy clients may omit the field.
- A bounded process-local in-flight guard allows up to 256 concurrent eligible submissions per loaded module instance, including legacy requests. Identical scoped identifiers (site, locale, form key, block key and ID) already in flight receive 409 before another CMS lookup. At capacity, new attempts receive 503. Slots are released on every exit or exception after acquisition; active entries are never evicted to make room. The guard stores no answers, IP addresses or secrets, and retains no completed history.

The current eight-second outbound webhook timeout and no-redirect policy are unchanged. Proti does not automatically retry an ambiguous delivery failure. New diagnostics contain only fixed event, stage and status values.

## Browser attempt identifiers

The Form adapter retains its synchronous click lock. It generates a cryptographically random 128-bit ID using browser `crypto.getRandomValues` when a submission is attempted. A retry of the same serialized form payload in the same mounted component reuses the ID; a changed payload creates a new one. The last attempt is held only in component memory and cleared on success or discarded on unmount. No browser storage, identity fingerprint or cookie is added. Reloads, separate tabs and different browsers may create new IDs. Older cached clients continue to work without an identifier.

## Webhook compatibility and receiver-side deduplication

**Before rollout, verify each configured webhook receiver accepts the optional string `submissionId` property.** The new browser sends it to Proti, and Proti copies it into the validated outgoing JSON body. Legacy client submissions retain the old payload shape. All other existing fields and the `X-Proti-Signature: sha256=...` HMAC algorithm are unchanged. The ID is covered by the signature of the exact received bytes, not sent as an unsigned authentication token.

Example signed body (illustrative synthetic data):

```json
{
  "formKey": "contact",
  "blockKey": "block-1",
  "siteId": "site-1",
  "locale": "en-us",
  "fields": { "email": "visitor@example.com" },
  "submissionId": "0123456789abcdef0123456789abcdef",
  "submittedAt": "2026-12-04T12:00:00.000Z"
}
```

If the receiving integration needs durable duplicate protection:

1. Verify the body HMAC using the configured destination secret and exact raw bytes, with constant-time comparison. Validate the signed schema and timestamp freshness using a retry-compatible policy. Treat the ID as untrusted correlation metadata, not proof of identity or authorization.
2. Scope the deduplication key to the receiving integration and the signed Site, locale, Form Key, Block Key and ID. Use an atomic uniqueness/transaction mechanism in the receiver's existing durable storage, if available. Do not use only the ID globally. Compare the validated logical answers, not the entire body or signature: `submittedAt` and HMAC change on each retry. Reject an ID reused with different answers rather than acknowledging an unrelated submission.
3. Acknowledge a duplicate with success only after the prior logical delivery is known to have succeeded; handle in-progress and uncertain outcomes explicitly. Make downstream side effects idempotent as well or use the receiver's transactional delivery mechanism. Choose retention appropriate to the retry window and applicable privacy requirements.
4. Legacy requests without an ID require the receiver's existing handling; do not merge all missing IDs into a single key. Test a normal delivery, an overlapping attempt, a lost response after delivery and an unchanged retry using synthetic data.

Proti cannot determine whether a receiver processed a timed-out/failed request. An ID alone does not deduplicate sequential retries, and the in-flight guard is not shared across serverless instances. Without durable receiver support duplicate side effects are still possible. If a visitor changes answers after an ambiguous failure, the new attempt can coexist with an earlier delivered attempt. No automatic cross-browser, cross-tab or exactly-once guarantee is claimed. The 256-slot capacity is a local resource bound, not a per-user request quota or a distributed rate limiter; hostile traffic can fill it or use multiple instances. Batch 2D adds a separate [request budget](RATE_LIMITING.md) before body reads and webhook delivery. Hosting-level controls remain a separate deployment decision.

## Verification

```bash
pnpm --dir web exec vitest run \
  src/lib/security/request-body.test.ts \
  src/lib/forms/in-flight.test.ts \
  src/lib/forms/webhook.test.ts \
  src/app/api/forms/submit/route.test.ts \
  src/components/BlockRenderer/Form.test.tsx \
  src/components/BlockRenderer/Form.conditional.test.tsx
pnpm test:proti:security
pnpm verify:all
```

Use a configured test Form and a controlled webhook receiver. Verify success message/redirect, single-page and stepped conditional forms, autofill, retry after failure, and unchanged payload ID on retry versus a new ID for changed answers. Confirm the signed outbound body includes the ID, older clients still work, the trap is never forwarded, and a duplicate overlapping request does not trigger a second delivery in the same process. Verify strict receiver schemas and actual receiver deduplication independently. No live customer webhook or data is needed for unit tests. Poll behavior is unchanged in Batch 2B.

### Local receiver (Batch 2E)

Use `pnpm proti:forms:webhook` with the default loopback destination in development, and type `fail` or `ok` to exercise real signed delivery failures and recovery. The utility is not a persistent receiver or deduplication service. See [Abuse prevention acceptance](ABUSE_PREVENTION.md).
