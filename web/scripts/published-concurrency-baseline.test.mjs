import assert from "node:assert/strict";
import { createServer } from "node:http";
import { once } from "node:events";
import { setTimeout as delay } from "node:timers/promises";
import test from "node:test";
import {
  parseArguments,
  distribution,
  measurePage,
  runStage,
  collect,
} from "./published-concurrency-baseline.mjs";

const args = ["--base-url", "http://localhost:3000", "--path", "/"];
const good = {
  ok: true,
  error: null,
  status: 200,
  ttfbMs: 5,
  totalMs: 10,
  decodedHtmlBytes: 50,
};
const bad = {
  ...good,
  ok: false,
  status: 429,
  error: "http-status",
  retryAfter: 60,
};
const html = {
  "content-type": "text/html; charset=utf-8",
  "cache-control": "private, no-store",
};

async function withServer(handler, run) {
  const server = createServer(handler);
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  try {
    await run(`http://127.0.0.1:${server.address().port}`);
  } finally {
    await new Promise((resolve) => {
      server.close(resolve);
      server.closeAllConnections();
    });
  }
}

test("bounded options and explicit loopback origin", () => {
  assert.equal(parseArguments(args).samples, 20);
  assert.equal(parseArguments([...args, "--samples", "30"]).samples, 30);
  for (const extra of [
    ["--samples", "31"],
    ["--samples", "9"],
    ["--samples", "20", "--samples", "20"],
    ["--concurrency", "99"],
    ["--path", "/"],
    ["--path", "/a", "--path", "/b", "--path", "/c", "--path", "/d"],
  ])
    assert.throws(() => parseArguments([...args, ...extra]));
  for (const origin of [
    "https://localhost:3000",
    "http://example.com",
    "http://localhost.example.com",
    "http://user:pass@localhost",
    "http://localhost/x",
  ])
    assert.throws(() => parseArguments(["--base-url", origin, "--path", "/"]));
});

test("rejects noncanonical, private and non-page paths", () => {
  for (const path of [
    "/api/search",
    "/es-us/api/search",
    "/preview",
    "/studio",
    "/visual-fixtures/grid",
    "/_next/a",
    "/a?b=1",
    "/a#b",
    "/%61pi/search",
    "//example.com",
    "/a/../b",
    "/foo.json",
  ])
    assert.throws(() => parseArguments([...args.slice(0, 3), path]), path);
  assert.deepEqual(
    parseArguments([...args, "--path", "/es-us/blog/post"]).paths,
    ["/", "/es-us/blog/post"],
  );
});

test("distributions use nearest-rank tails and ordinary median", () => {
  assert.deepEqual(distribution([30, 10, 20, 40]), {
    min: 10,
    median: 25,
    p95: 40,
    p99: 40,
    max: 40,
  });
  assert.equal(distribution([]), null);
});

test("measures successful anonymous HTML without retaining the body", async () => {
  await withServer(
    (req, res) => {
      assert.equal(req.method, "GET");
      assert.equal(req.headers.cookie, undefined);
      assert.equal(req.headers.authorization, undefined);
      res.writeHead(200, html).end("<html>example</html>");
    },
    async (origin) => {
      const result = await measurePage(origin, "/");
      assert.equal(result.ok, true);
      assert.equal(result.decodedHtmlBytes, 20);
      assert.equal(result.cacheHeaders["cache-control"], "private, no-store");
      assert.ok(result.totalMs >= result.ttfbMs);
      assert.ok(!JSON.stringify(result).includes("<html>"));
    },
  );
});

test("records 429, 503, redirect, content type, cache policy and empty body", async () => {
  let redirected = false;
  await withServer(
    (req, res) => {
      switch (req.url) {
        case "/limit":
          return res.writeHead(429, { "retry-after": "10" }).end();
        case "/unavailable":
          return res.writeHead(503).end();
        case "/redirect":
          return res.writeHead(302, { location: "/target" }).end();
        case "/target":
          redirected = true;
          return res.end();
        case "/json":
          return res
            .writeHead(200, { "content-type": "application/json" })
            .end("{}");
        case "/cache":
          return res
            .writeHead(200, { ...html, "cache-control": "public, max-age=60" })
            .end("x");
        default:
          return res.writeHead(200, html).end();
      }
    },
    async (origin) => {
      for (const [path, status, error] of [
        ["/limit", 429, "http-status"],
        ["/unavailable", 503, "http-status"],
        ["/redirect", 302, "http-status"],
        ["/json", 200, "content-type"],
        ["/cache", 200, "cache-policy"],
        ["/empty", 200, "empty-body"],
      ]) {
        const result = await measurePage(origin, path);
        assert.equal(result.ok, false);
        assert.equal(result.status, status);
        assert.equal(result.error, error);
        if (status === 429) assert.equal(result.retryAfter, 10);
      }
      assert.equal(redirected, false);
    },
  );
});

test("times out stalled bodies as well as headers", async () => {
  await withServer(
    (req, res) => {
      if (req.url === "/body") res.writeHead(200, html).write("partial");
    },
    async (origin) => {
      for (const path of ["/headers", "/body"])
        assert.equal((await measurePage(origin, path, 100)).error, "timeout");
    },
  );
});

test("limits real in-flight HTTP requests and completes all work", async () => {
  let active = 0,
    peak = 0;
  await withServer(
    async (req, res) => {
      active++;
      peak = Math.max(peak, active);
      await delay(25);
      active--;
      res.writeHead(200, html).end("ok");
    },
    async (origin) => {
      const result = await runStage(() => measurePage(origin, "/"), 5, 12);
      assert.equal(peak, 5);
      assert.equal(result.succeeded, 12);
      assert.equal(result.skipped, 0);
      assert.equal(result.failed, 0);
      assert.equal(result.statuses["200"], 12);
      assert.ok(result.successfulRps > 0);
    },
  );
});

test("stops issuing work after failure and drains in-flight requests", async () => {
  let issued = 0;
  const result = await runStage(
    async () => {
      const i = ++issued;
      await delay(i === 1 ? 1 : 20);
      return i === 1 ? bad : good;
    },
    5,
    20,
  );
  assert.equal(issued, 5);
  assert.equal(result.failed, 1);
  assert.equal(result.skipped, 15);
  assert.equal(result.errorPercent, 20);
  assert.equal(result.statuses["429"], 1);
  assert.equal(result.totalMs.p95, 10);
});

test("collects per-route warmups and three stages with fixed request counts", async () => {
  let count = 0;
  const report = await collect(
    { ...parseArguments(args), paths: ["/", "/search"], samples: 10 },
    {
      request: async () => {
        count++;
        return good;
      },
      pause: async () => {},
    },
  );
  assert.equal(report.completed, true);
  assert.equal(count, 64);
  assert.deepEqual(
    report.cases[0].stages.map((s) => s.concurrency),
    [1, 5, 10],
  );
  assert.equal(report.cases[1].warmup.length, 2);
});

test("preflight or stage failure prevents later stages and routes", async () => {
  for (const failureAt of [1, 3]) {
    let count = 0;
    const report = await collect(
      { ...parseArguments(args), paths: ["/", "/search"], samples: 10 },
      {
        request: async () => (++count === failureAt ? bad : good),
        pause: async () => {},
      },
    );
    assert.equal(report.completed, false);
    assert.equal(count, failureAt);
    assert.equal(report.cases.length, 1);
    assert.equal(report.cases[0].stages.length, failureAt === 1 ? 0 : 1);
  }
});
