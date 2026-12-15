import assert from "node:assert/strict";
import { createServer } from "node:http";
import { once } from "node:events";
import test from "node:test";
import {
  assertNoStorePolicy,
  collect,
  measurePage,
  parseArguments,
  summarize,
  verifyRscPolicy,
} from "./published-performance-baseline.mjs";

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
const args = ["--base-url", "http://localhost:3000", "--path", "/"];

test("requires explicit routes and validates bounded sampling options", () => {
  assert.deepEqual(parseArguments(args), {
    origin: "http://localhost:3000",
    paths: ["/"],
    samples: 5,
    warmup: 1,
    delayMs: 250,
    jsonOut: undefined,
  });
  for (const extra of [
    ["--samples", "11"],
    ["--warmup", "4"],
    ["--delay-ms", "0"],
    ["--samples", "0"],
    ["--unknown", "1"],
    ["--path", "/"],
  ]) {
    assert.throws(() => parseArguments([...args, ...extra]));
  }
  assert.throws(() => parseArguments(args.slice(0, 2)));
});

test("rejects redirects in input, private URL details and non-page routes", () => {
  for (const path of [
    "//evil.invalid",
    "/\\evil.invalid",
    "/api/search",
    "/visual-fixtures/hero",
    "/_next/static/x",
    "/page?q=private",
    "/page#fragment",
    "/a/../b",
    "/%2fexample",
  ]) {
    assert.throws(() => parseArguments([...args.slice(0, 3), path]), path);
  }
  assert.throws(() =>
    parseArguments([
      "--base-url",
      "http://user:pass@localhost:3000",
      "--path",
      "/",
    ]),
  );
});

test("computes medians and nearest-rank p95 without mixing metrics", () => {
  const samples = [20, 10, 40, 30].map((n) => ({
    ttfbMs: n,
    totalMs: n * 2,
    decodedHtmlBytes: n * 10,
  }));
  assert.deepEqual(summarize(samples), {
    ttfbMs: { median: 25, p95: 40 },
    totalMs: { median: 50, p95: 80 },
    decodedHtmlBytes: { median: 250, p95: 400 },
  });
  assert.throws(() => summarize([]));
});

test("collects sequential warmups and samples, with no credentials or body logging", async () => {
  const requests = [];
  const body = "<html>Published example</html>";
  await withServer(
    (req, res) => {
      requests.push({
        url: req.url,
        cookie: req.headers.cookie,
        auth: req.headers.authorization,
      });
      res.writeHead(200, {
        "Content-Type": "text/html; charset=utf-8",
        "Cache-Control": "public, max-age=60",
        "X-Nextjs-Cache": "HIT",
      });
      res.end(body);
    },
    async (origin) => {
      const result = await collect({
        origin,
        paths: ["/", "/about"],
        samples: 2,
        warmup: 1,
        delayMs: 1,
      });
      assert.deepEqual(
        requests.map((r) => r.url),
        ["/", "/", "/", "/about", "/about", "/about"],
      );
      assert.ok(requests.every((r) => !r.cookie && !r.auth));
      for (const item of result.cases) {
        assert.equal(item.warmup.length, 1);
        assert.equal(item.samples.length, 2);
        assert.equal(
          item.summary.decodedHtmlBytes.median,
          Buffer.byteLength(body),
        );
        assert.equal(item.samples[0].cacheHeaders["x-nextjs-cache"], "HIT");
        assert.ok(item.samples[0].totalMs >= item.samples[0].ttfbMs);
      }
      assert.ok(!JSON.stringify(result).includes(body));
    },
  );
});

test("rejects redirects, rate limits, non-HTML and empty responses", async () => {
  const paths = [];
  await withServer(
    (req, res) => {
      paths.push(req.url);
      if (req.url === "/redirect") {
        res.writeHead(307, { Location: "/target" });
        res.end();
      } else if (req.url === "/limited") {
        res.writeHead(429);
        res.end();
      } else if (req.url === "/json") {
        res.writeHead(200, { "Content-Type": "application/json" });
        res.end("{}");
      } else {
        res.writeHead(200, { "Content-Type": "text/html" });
        res.end();
      }
    },
    async (origin) => {
      for (const path of ["/redirect", "/limited", "/json", "/empty"])
        await assert.rejects(measurePage(origin, path));
      assert.deepEqual(paths, ["/redirect", "/limited", "/json", "/empty"]);
    },
  );
});

test("accepts the optional no-store guard without changing default options", () => {
  assert.equal(
    parseArguments([...args, "--require-no-store"]).requireNoStore,
    true,
  );
  assert.throws(() =>
    parseArguments([...args, "--require-no-store", "--require-no-store"]),
  );
});

test("requires an explicit unambiguous no-store policy on visible cache headers", () => {
  const current = {
    "cache-control": "private, no-cache, no-store, max-age=0, must-revalidate",
  };
  assert.doesNotThrow(() => assertNoStorePolicy(current, "/"));
  assert.doesNotThrow(() =>
    assertNoStorePolicy(
      { "cache-control": "NO-STORE", "cdn-cache-control": "no-store" },
      "/",
    ),
  );
  for (const value of [
    null,
    "private, no-cache",
    "public, max-age=60",
    "no-store, public",
    "no-store, s-maxage=0",
    'ext="x,no-store,y"',
  ]) {
    assert.throws(() => assertNoStorePolicy({ "cache-control": value }, "/"));
  }
  for (const name of ["cdn-cache-control", "vercel-cdn-cache-control"]) {
    assert.throws(() =>
      assertNoStorePolicy({ ...current, [name]: "public, s-maxage=60" }, "/"),
    );
  }
});

test("checks warmups and measured responses and records only visible cache metadata", async () => {
  let count = 0;
  await withServer(
    (req, res) => {
      count++;
      res.writeHead(200, {
        "Content-Type": "text/html",
        "Cache-Control":
          count === 3 ? "public, max-age=60" : "private, no-store",
        Vary: "RSC",
        "CDN-Cache-Control": "no-store",
      });
      res.end("<html>example</html>");
    },
    async (origin) => {
      const options = {
        origin,
        paths: ["/"],
        warmup: 1,
        samples: 1,
        delayMs: 1,
        requireNoStore: true,
      };
      const report = await collect(options);
      assert.equal(report.requiredNoStore, true);
      assert.equal(report.cases[0].samples[0].cacheHeaders.vary, "RSC");
      assert.equal(
        report.cases[0].samples[0].cacheHeaders["cdn-cache-control"],
        "no-store",
      );
      await assert.rejects(collect(options), /no-store Cache-Control/);
      assert.equal(count, 3); // failure occurred on warmup, before sampling
    },
  );
});

test("rejects a policy regression in a measured response after a safe warmup", async () => {
  let count = 0;
  await withServer(
    (req, res) => {
      count++;
      res.writeHead(200, {
        "Content-Type": "text/html",
        "Cache-Control": "private, no-store",
        ...(count === 2 ? { "Vercel-CDN-Cache-Control": "s-maxage=60" } : {}),
      });
      res.end("<html>example</html>");
    },
    async (origin) => {
      await assert.rejects(
        collect({
          origin,
          paths: ["/"],
          warmup: 1,
          samples: 1,
          delayMs: 1,
          requireNoStore: true,
        }),
        /vercel-cdn-cache-control/,
      );
      assert.equal(count, 2);
    },
  );
});

test("RSC verification is opt-in and requires the HTML no-store guard", () => {
  assert.throws(() => parseArguments([...args, "--verify-rsc"]), /requires/);
  assert.equal(
    parseArguments([...args, "--require-no-store", "--verify-rsc"]).verifyRsc,
    true,
  );
  assert.throws(() =>
    parseArguments([
      ...args,
      "--require-no-store",
      "--verify-rsc",
      "--verify-rsc",
    ]),
  );
});

test("collects anonymous RSC policy separately from HTML timings and follows one same-path key correction", async () => {
  const requests = [];
  await withServer(
    (req, res) => {
      requests.push({
        path: req.url,
        rsc: req.headers.rsc,
        cookie: req.headers.cookie,
        auth: req.headers.authorization,
      });
      if (req.url === "/?_rsc=") {
        res.writeHead(307, { Location: "/?_rsc=key123" });
        res.end();
        return;
      }
      res.writeHead(200, {
        "Content-Type": req.headers.rsc ? "text/x-component" : "text/html",
        "Cache-Control": "private, no-store",
      });
      res.end(
        req.headers.rsc ? "0:synthetic-flight-content" : "<html>sample</html>",
      );
    },
    async (origin) => {
      const report = await collect({
        origin,
        paths: ["/"],
        warmup: 1,
        samples: 1,
        delayMs: 1,
        requireNoStore: true,
        verifyRsc: true,
      });
      assert.equal(report.verifiedRsc, true);
      assert.equal(report.cases[0].rsc.corrected, true);
      assert.equal(
        report.cases[0].rsc.decodedRscBytes,
        Buffer.byteLength("0:synthetic-flight-content"),
      );
      assert.equal(report.cases[0].samples.length, 1);
      assert.deepEqual(
        requests.map((r) => r.path),
        ["/", "/", "/?_rsc=", "/?_rsc=key123"],
      );
      assert.ok(requests.every((r) => !r.cookie && !r.auth));
      assert.ok(!JSON.stringify(report).includes("synthetic-flight-content"));
    },
  );
});

test("rejects unsafe RSC redirects and never follows a second correction", async () => {
  const paths = [];
  await withServer(
    (req, res) => {
      paths.push(req.url);
      const locations = {
        "/cross?_rsc=": "https://example.invalid/cross?_rsc=x",
        "/other?_rsc=": "/target?_rsc=x",
        "/extra?_rsc=": "/extra?_rsc=x&q=private",
        "/twice?_rsc=": "/twice?_rsc=x",
        "/twice?_rsc=x": "/twice?_rsc=y",
      };
      res.writeHead(307, { Location: locations[req.url] ?? "/bad" });
      res.end();
    },
    async (origin) => {
      for (const path of ["/cross", "/other", "/extra", "/twice"])
        await assert.rejects(
          verifyRscPolicy(origin, path),
          /expected HTTP 200 RSC/,
        );
      assert.deepEqual(paths, [
        "/cross?_rsc=",
        "/other?_rsc=",
        "/extra?_rsc=",
        "/twice?_rsc=",
        "/twice?_rsc=x",
      ]);
    },
  );
});

test("rejects shared RSC caching, wrong content type and empty Flight body", async () => {
  await withServer(
    (req, res) => {
      const path = new URL(req.url, "http://localhost").pathname;
      res.writeHead(200, {
        "Content-Type": path === "/html" ? "text/html" : "text/x-component",
        "Cache-Control": path === "/shared" ? "public, max-age=60" : "no-store",
      });
      res.end(path === "/empty" ? "" : "sample");
    },
    async (origin) => {
      await assert.rejects(
        verifyRscPolicy(origin, "/shared"),
        /no-store Cache-Control/,
      );
      await assert.rejects(
        verifyRscPolicy(origin, "/html"),
        /expected HTTP 200 RSC/,
      );
      await assert.rejects(verifyRscPolicy(origin, "/empty"), /empty RSC/);
    },
  );
});
