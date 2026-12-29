# Poll operational diagnostics

The existing `GET /api/poll/vote` (status) and `POST /api/poll/vote` (vote) endpoints emit fixed, structured server-side diagnostic events for rejected requests, missing configuration, unavailable published polls, Sanity reads and writes, and repeated votes. The API preserves JSON response shapes, signed cookie behavior and atomic Sanity increments. Batch 2C added 408/409 responses and bounded recent receipt recovery. The separate request-rate limiter can also reject requests with HTTP 429 before Poll-specific diagnostic handling; see [API rate limiting](RATE_LIMITING.md).

## Record format

Events are one-line JSON written to the server console:

```json
{
  "source": "proti.polls",
  "event": "mutation_unconfirmed",
  "stage": "mutation",
  "status": 503
}
```

The logger has **no free-text fields**. It never receives submitted vote identifiers, cookie values, IP addresses, origin URLs, Sanity document identifiers, API tokens, response bodies, or caught error objects. Intentional repeat-vote attempts log an `info` event with only the fixed `duplicate_vote` code.

| Stage           | Relevant event codes                                                                                                                                                                        | Typical HTTP status               |
| --------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------- |
| `request`       | `status_query_rejected`, `origin_rejected`, `content_type_rejected`, `body_too_large`, `invalid_body`, `body_read_timeout`, `vote_in_flight`, `vote_capacity_reached`, `vote_data_rejected` | 400, 403, 408, 409, 413, 415, 503 |
| `configuration` | `configuration_unavailable`                                                                                                                                                                 | 503                               |
| `lookup`        | `published_poll_missing`, `published_poll_lookup_failed`                                                                                                                                    | 404, 503                          |
| `results`       | `results_unavailable`, `results_read_failed`, `duplicate_vote`                                                                                                                              | 503, 200                          |
| `mutation`      | `mutation_unconfirmed`, `mutation_failed`, `vote_revision_conflict`, `vote_receipt_recovered`                                                                                               | 200, 409, 503                     |

`info` events are emitted with `console.info`, expected upstream unavailability with `console.warn`, and caught exceptions with `console.error`. Thrown error details are **never** serialized. These are operational event severities, not additional HTTP response fields.

## Investigating failures

- `configuration_unavailable`: verify `POLL_VISITOR_SECRET` and `SANITY_API_WRITE_TOKEN` are configured. Do not print their values.
- `origin_rejected`: verify the browser's Web origin exactly matches `POLL_ALLOWED_ORIGINS`. Use `http://localhost:3000` for ordinary local development and the actual public HTTPS Web origin(s) in production. See [Configure Poll allowed origins](PROJECT_INITIALIZATION.md#configure-poll-allowed-origins-optional).
- `published_poll_missing`: ensure the requested option is published on a matching Page or Blog and uses the correct Site/Locale.
- `published_poll_lookup_failed`: investigate Sanity connectivity and the published-content lookup.
- `results_unavailable`: a signed prior-vote cookie exists but no usable totals were returned; do not display zero as a substitute.
- `results_read_failed`: a direct Sanity result read failed or returned corrupted totals.
- `mutation_unconfirmed`: Sanity did not return a confirmed incremented count. The endpoint did **not** issue a new voted cookie.
- `mutation_failed`: Sanity create/patch/commit did not complete successfully from the endpoint's perspective. A network timeout can occur after a write succeeds. New clients can recover using the same attempt ID while its receipt is retained; legacy clients still have cookie-only deduplication.

- `body_read_timeout`: the POST body exceeded the ten-second read deadline.
- `vote_in_flight`: an overlapping copy of the same attempt is active in this process; retry with the same ID.
- `vote_capacity_reached`: this process has no free POST slots; retry later.
- `vote_revision_conflict`: three revision-checked patch attempts conflicted; retry with the same ID.
- `vote_receipt_recovered`: the attempt was already recorded; current totals and a signed history cookie were returned without incrementing.

- `origin_rejected`: verify the browser's Web origin exactly matches `POLL_ALLOWED_ORIGINS`. Use `http://localhost:3000` for local development and the actual public HTTPS Web origin(s) in production.

See [Poll vote integrity](POLL_VOTE_INTEGRITY.md) for the bounded receipt window and cross-instance limitations.

## Behavioral guarantees and limits

- GET is read-only and never changes totals.
- POST checks origin, content type, body size, vote identifier, published Poll/Option, and signing/write-token settings before voting.
- A repeat vote with a signed cookie does not increment totals; it returns the current count and `alreadyVoted: true`.
- A successful new vote returns `alreadyVoted: false` and an HttpOnly signed cookie only after Sanity confirms a valid increment.
- Diagnostics and bounded receipt recovery do not require Redis, Upstash, new dependencies or new environment variables. The separate in-process rate limiter is documented in [API rate limiting](RATE_LIMITING.md); neither mechanism guarantees exactly-once voting across cleared cookies, browsers or instances.

## Test commands

```bash
pnpm --dir web exec vitest run src/app/api/poll/vote/route.test.ts
pnpm --dir web test:run
pnpm --dir web typecheck
pnpm --dir web lint
pnpm --dir web build
```

Log volume should be monitored before retaining `duplicate_vote` events long-term; the fixed diagnostic events are not a separate telemetry or distributed rate-limiting system.
