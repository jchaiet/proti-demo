# Poll vote integrity (v0.9.0 Batch 2C)

## Contracts and compatibility

The Poll API keeps its existing `GET /api/poll/vote` and `POST /api/poll/vote` endpoints, `votes` / `alreadyVoted` response shape, result document IDs, aggregate counts, signing secret and signed `v1` history cookie. Existing signed cookies still short-circuit mutations. GET remains read-only. No migration, new Sanity documents per vote, new environment settings, Redis, CAPTCHA or paid service is required. Older cached clients that omit `attemptId` retain the original cookie-only mutation path, including its limitations.

New browser POSTs include an optional `attemptId`: 32 lowercase hex characters generated from 16 random bytes by Web Crypto. One ID is generated per mounted Poll's first attempt, retained through failed responses and reused even if an alternative option is selected. The first successful server commit wins; the API returns the actual current totals rather than a second increment. The synchronous adapter ref coalesces overlapping calls and retains the completed result until remount. Reloading or unmounting discards the ID. No persistent visitor ID, session/local storage, IP fingerprint or tracking cookie is added. The signed history cookie is still used for normal refresh/repeat protection. Concurrent independent Poll components/tabs do not necessarily share an attempt ID; simultaneous votes on different polls can overwrite portions of the shared browser history cookie.

## Server-side processing

POST retains origin/content-type, option and published Page/Blog validation. The shared body reader bounds payloads to 2 KiB and ten seconds, rejects malformed lengths and invalid UTF-8, and responds 408 for a stalled body. After validating the request and configuration, a bounded process-local guard (256 active POSTs) rejects overlapping copies of the same poll-scoped receipt with 409, and excess concurrent work with 503. Legacy requests also count toward capacity. The guard releases in `finally`. This guard does not rate-limit requests over time, cover GET or coordinate server instances. Batch 2D adds separate [local rate limits](RATE_LIMITING.md) for both GET and POST.

For an eligible new-client attempt:

1. Compute a domain-separated HMAC-SHA256 digest using the existing visitor secret, result document ID and attempt ID. Raw IDs are not sent to the published Poll lookup query, stored in Sanity or included in responses/diagnostics.
2. Read the existing `pollResult` document directly using the authenticated non-CDN client. If it does not exist, use `createIfNotExists` and read it again. Existing result documents without `recentVoteReceipts` are treated as having an empty receipt list.
3. If a digest is already present, return the current totals with `alreadyVoted: true` and restore the signed history cookie without another increment.
4. Otherwise, condition the patch on the `_rev` read in step 2 using `ifRevisionId`. In the same mutation, set the bounded `recentVoteReceipts` list and atomically increment the chosen counter. The receipt and counter must succeed together. Only an explicit Sanity 409 revision conflict triggers a fresh read and retry, for at most three patch attempts; persistent contention returns 409. Other failures return controlled 503 rather than automatically repeating an ambiguous write.
5. Verify the returned document contains the receipt and the expected increment before issuing a signed cookie. If the commit succeeded but its response was lost, a subsequent POST with the same ID can recover the receipt. Corrupt receipt metadata or missing revision data fails closed for new-client votes; existing GET response shape remains unchanged.

Sanity documents revision conditions and 409 conflict behavior in its [transactions guide](https://www.sanity.io/docs/content-lake/transactions) and [client mutation guide](https://www.sanity.io/docs/apis-and-sdks/js-client-mutations). No separate transaction document is needed: the single conditional patch is the atomic operation.

## Storage, privacy and limits

The existing result document receives one additional backend-managed property, `recentVoteReceipts`, containing at most 128 HMAC hex strings (about 8.4 KiB of current JSON at capacity). There is no registered `pollResult` Studio schema in the supplied baseline; no Studio schema changes are needed. The receipt list is not exposed by Proti's API, but the published result document in a public dataset can be queried directly. Digests are not raw IDs, contain no visitor identity or answers and do not share a cross-Poll identifier. Sanity may retain document revisions/history; bounding the current list does not bound provider history or API usage. Do not use a public dataset for sensitive voter records. Existing write permissions must allow updating the new result field; a custom role may require review.

This design trades additional direct reads, a bounded write payload, and optimistic contention for better retry safety without allocating one document per vote. It is intended for normal anonymous feedback Polls, not election, authenticated voting or high-integrity surveys. Load-test very busy Polls; the receipt window is count-based, not time-based. A retry after its receipt has been evicted by 128 later accepted new-client attempts, a page reload without a saved cookie, secret rotation, a new attempt ID, cleared cookies, another browser, cookie expiry or history eviction is not guaranteed to deduplicate. Attackers can submit new IDs; the guard and receipts are not bot verification or distributed rate limiting. The preflight deduplication warning therefore remains intentional. Rotating the visitor secret invalidates both existing history signatures and the ability to recover old receipts.

## Verification

```sh
pnpm --dir web exec vitest run src/lib/polls src/app/api/poll/vote/route.test.ts src/components/BlockRenderer/Poll.test.tsx
pnpm test:proti:security
pnpm verify:all
```

Use a disposable published test Poll, not a real production tally. Record the starting totals; vote once, confirm one increment, refresh, confirm the same tally and no vote buttons, and confirm the old signed cookie still works. With a second test browser, vote for another option and confirm both increments. Inspect the Network tab: GET must never contain `attemptId`; POST must contain a 32-character lowercase hex ID; responses must not contain receipt metadata. Inspect the test result in Sanity's query tooling if desired, without printing production IDs or credentials. Test the same POST payload twice in the same test origin (using a disposable Poll and omitting credentials in a test request to exercise receipt recovery): first increments, second returns `alreadyVoted: true`, sets a signed cookie, and does not increment. Simulate overlapping identical requests and retry any 409 with the same ID. Simulate a failed request/response, then retry without remounting and confirm the ID remains unchanged. Verify Mino's buttons, cards and list layouts, results-only settings, thank-you message, error and retry UX, and secondary locales. Existing old-client requests still work but are not protected by receipts.

Unit tests model Sanity revision conflicts and response loss; only actual integration tests against the configured Sanity project establish provider compatibility. No production data is mutated by unit tests.
