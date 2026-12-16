import { test } from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { once } from "node:events";
import { setTimeout as delay } from "node:timers/promises";
import {
  parseArguments,
  validatePayload,
  measureSearch,
  runStage,
  collect,
} from "./search-concurrency-baseline.mjs";

const args = [
  "--base-url",
  "http://localhost:3000",
  "--locale",
  "en-us",
  "--term",
  "first",
  "--second-term",
  "widget",
];
const options = parseArguments(args);
const query = options.queries[0];
const payload = (q = "first", total = 1) => ({
  query: q,
  locale: "en-us",
  page: 1,
  pageSize: 12,
  sort: "relevance",
  total,
  totalPages: Math.ceil(total / 12),
  filters: { types: ["page", "blog"], taxonomy: [], taxonomyMatch: "any" },
  facets: { types: [], taxonomy: [] },
  results: Array.from({ length: Math.min(total, 12) }, (_, i) => ({
    id: `id-${i}`,
    type: "page",
    title: "Private body fixture",
    href: `/result-${i}`,
  })),
});
function send(res, body, status = 200, headers = {}) {
  res.writeHead(status, {
    "Content-Type": "application/json",
    "Cache-Control": "no-store",
    ...headers,
  });
  res.end(JSON.stringify(body));
}
async function withServer(handler, fn) {
  const server = createServer(handler);
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  try {
    return await fn(`http://127.0.0.1:${server.address().port}`);
  } finally {
    server.closeAllConnections();
    await new Promise((r) => server.close(r));
  }
}
const ok = (q) => ({
  label: q.label,
  ok: true,
  error: null,
  status: 200,
  ttfbMs: 1,
  totalMs: 2,
  decodedJsonBytes: 100,
  search: { total: q.label === "expected-no-match" ? 0 : 1 },
});

test("parses bounded options and distinct labeled queries", () => {
  assert.equal(options.samples, 20);
  assert.deepEqual(
    options.queries.map((q) => q.label),
    ["primary", "secondary", "multi-token", "expected-no-match"],
  );
  assert.equal(options.queries[2].term, "first widget");
  assert.equal(parseArguments([...args, "--samples", "12"]).samples, 12);
});
test("rejects remote origins, credentials, paths and query strings", () => {
  for (const base of [
    "https://localhost:3000",
    "http://example.com",
    "http://localhost.example.com",
    "http://user:pass@localhost",
    "http://localhost/api/search",
    "http://localhost?q=x",
    "http://localhost/#x",
  ]) {
    assert.throws(() => parseArguments(["--base-url", base, ...args.slice(2)]));
  }
});
test("rejects uncontrolled inputs and workloads", () => {
  for (const extra of [
    ["--samples", "24"],
    ["--samples", "10"],
    ["--path", "/api/forms"],
    ["--term", "again"],
    ["--missing-term", "first"],
    ["--missing-term", "x".repeat(201)],
  ])
    assert.throws(() => parseArguments([...args, ...extra]));
  assert.throws(() => parseArguments(args.slice(0, -2)));
  assert.throws(() =>
    parseArguments([...args.slice(0, 5), "x".repeat(195), ...args.slice(6)]),
  );
});
test("validates search response counts, query, locale and filters", () => {
  assert.equal(
    validatePayload(payload("first", 15), "first", "en-us").returned,
    12,
  );
  assert.equal(validatePayload(payload("first", 0), "first", "en-us").total, 0);
  for (const override of [
    { query: "wrong" },
    { locale: "es-us" },
    { page: 2 },
    { pageSize: 50 },
    { totalPages: 99 },
    { results: [] },
    { sort: "newest" },
    { filters: {} },
    { facets: {} },
    { results: [{ id: "x", type: "resource", title: "x", href: "/x" }] },
  ])
    assert.throws(() =>
      validatePayload({ ...payload(), ...override }, "first", "en-us"),
    );
});
test("makes an anonymous GET with encoded query; stores counts not documents", async () => {
  await withServer(
    (req, res) => {
      assert.equal(req.method, "GET");
      assert.equal(req.headers.cookie, undefined);
      assert.equal(req.headers.authorization, undefined);
      const url = new URL(req.url, "http://localhost");
      assert.equal(url.pathname, "/api/search");
      assert.equal(url.searchParams.get("q"), "one & two");
      assert.equal(url.searchParams.get("locale"), "en-us");
      assert.equal(url.searchParams.get("pageSize"), "12");
      send(res, payload("one & two"));
    },
    async (origin) => {
      const result = await measureSearch(origin, "en-us", {
        label: "primary",
        term: "one & two",
      });
      assert.equal(result.ok, true);
      assert.equal(result.search.returned, 1);
      assert.ok(result.decodedJsonBytes > 0);
      assert.ok(!JSON.stringify(result).includes("Private body fixture"));
      assert.ok(!JSON.stringify(result).includes("one & two"));
    },
  );
});
test("rejects wrong content type, invalid JSON, wrong contract and shared caching", async () => {
  const cases = [
    [
      "content-type",
      (r) => send(r, payload(), 200, { "Content-Type": "text/html" }),
    ],
    [
      "invalid-json",
      (r) => {
        r.writeHead(200, {
          "Content-Type": "application/json",
          "Cache-Control": "no-store",
        });
        r.end("{");
      },
    ],
    ["search-contract", (r) => send(r, payload("other"))],
    [
      "cache-policy",
      (r) => send(r, payload(), 200, { "Cache-Control": "public, max-age=60" }),
    ],
    [
      "cache-policy",
      (r) =>
        send(r, payload(), 200, { "CDN-Cache-Control": "public, s-maxage=60" }),
    ],
  ];
  for (const [error, handler] of cases)
    await withServer(
      (_, r) => handler(r),
      async (origin) =>
        assert.equal(
          (await measureSearch(origin, "en-us", query)).error,
          error,
        ),
    );
});
test("records 429 and retry-after without retrying or following redirects", async () => {
  let calls = 0;
  await withServer(
    (_, r) => {
      calls++;
      send(r, { error: "limited" }, 429, { "Retry-After": "42" });
    },
    async (origin) => {
      const result = await measureSearch(origin, "en-us", query);
      assert.equal(result.status, 429);
      assert.equal(result.retryAfter, 42);
      assert.equal(result.ok, false);
    },
  );
  assert.equal(calls, 1);
  calls = 0;
  await withServer(
    (_, r) => {
      calls++;
      r.writeHead(302, { Location: "/other" });
      r.end();
    },
    async (origin) =>
      assert.equal((await measureSearch(origin, "en-us", query)).status, 302),
  );
  assert.equal(calls, 1);
});
test("times out on stalled body", async () => {
  await withServer(
    (_, r) => {
      r.writeHead(200, {
        "Content-Type": "application/json",
        "Cache-Control": "no-store",
      });
      r.write("{");
    },
    async (origin) =>
      assert.equal(
        (await measureSearch(origin, "en-us", query, 100)).error,
        "timeout",
      ),
  );
});
test("real HTTP workers cap concurrency and balance the fixed query mix", async () => {
  let active = 0,
    max = 0;
  await withServer(
    async (req, res) => {
      active++;
      max = Math.max(max, active);
      await delay(30);
      send(
        res,
        payload(new URL(req.url, "http://localhost").searchParams.get("q")),
      );
      active--;
    },
    async (origin) => {
      const stage = await runStage(
        (q) => measureSearch(origin, "en-us", q),
        options.queries,
        5,
        20,
      );
      assert.equal(stage.succeeded, 20);
      assert.equal(stage.failed, 0);
      assert.equal(max, 5);
      assert.deepEqual(
        Object.values(stage.byQuery).map((s) => s.succeeded),
        [5, 5, 5, 5],
      );
      assert.equal(stage.samples.length, 20);
    },
  );
});
test("stops scheduling after first failure and preserves in-flight results", async () => {
  let calls = 0;
  const stage = await runStage(
    async (q) => {
      const n = ++calls;
      if (n === 1)
        return {
          ...ok(q),
          ok: false,
          error: "http-status",
          status: 429,
          retryAfter: 20,
        };
      await delay(5);
      return ok(q);
    },
    [query],
    5,
    20,
  );
  assert.equal(calls, 5);
  assert.equal(stage.attempted, 5);
  assert.equal(stage.skipped, 15);
  assert.equal(stage.failed, 1);
  assert.equal(stage.statuses["429"], 1);
});
test("collects at most 124 requests and retains per-query diagnostics", async () => {
  let calls = 0;
  const report = await collect(options, {
    request: async (_o, _l, q) => {
      calls++;
      return ok(q);
    },
    pause: async () => {},
  });
  assert.equal(calls, 124);
  assert.equal(report.plannedRequests, 124);
  assert.equal(report.completed, true);
  assert.equal(report.cases.length, 2);
  assert.deepEqual(report.warnings, []);
  assert.equal(
    report.cases[1].stages[2].byQuery["expected-no-match"].succeeded,
    5,
  );
});
test("stops after failed preflight or stage and flags unexpected coverage", async () => {
  let calls = 0;
  const first = await collect(options, {
    request: async (_o, _l, q) => {
      calls++;
      return { ...ok(q), ok: false, status: 429, error: "http-status" };
    },
    pause: async () => {},
  });
  assert.equal(first.completed, false);
  assert.equal(calls, 1);
  assert.equal(first.cases.length, 0);
  calls = 0;
  const second = await collect(options, {
    request: async (_o, _l, q) => {
      calls++;
      return calls === 5
        ? { ...ok(q), ok: false, status: 503, error: "http-status" }
        : { ...ok(q), search: { total: 0 } };
    },
    pause: async () => {},
  });
  assert.equal(second.completed, false);
  assert.equal(calls, 5);
  assert.equal(second.cases[0].stages.length, 1);
  assert.equal(second.warnings.length, 3);
});
test("rejects an oversized decoded JSON body", async () => {
  await withServer(
    (_, r) => send(r, { ...payload(), padding: "x".repeat(4 * 1024 * 1024) }),
    async (origin) =>
      assert.equal(
        (await measureSearch(origin, "en-us", query)).error,
        "body-limit",
      ),
  );
});
test("flags changes in valid result totals without treating them as HTTP failures", async () => {
  let calls = 0;
  const report = await collect(options, {
    request: async (_o, _l, q) => {
      calls++;
      const sample = ok(q);
      if (calls > 4 && q.label === "primary") sample.search.total = 2;
      return sample;
    },
    pause: async () => {},
  });
  assert.equal(report.completed, true);
  assert.equal(report.warnings.length, 6);
  assert.match(report.warnings[0], /result count changed/);
});
