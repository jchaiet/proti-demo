import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { once } from "node:events";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import test from "node:test";

const run = promisify(execFile);
const script = fileURLToPath(
  new URL("./search-performance-baseline.mjs", import.meta.url),
);

async function withServer(handler, verify) {
  const server = createServer(handler);
  const dir = await mkdtemp(join(tmpdir(), "proti-search-baseline-"));
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  try {
    const json = join(dir, "report.json");
    const origin = `http://127.0.0.1:${server.address().port}`;
    const execute = (extra = []) =>
      run(process.execPath, [
        script,
        "--base-url",
        origin,
        "--locale",
        "en-us",
        "--term",
        "nutrition",
        "--samples",
        "1",
        "--warmup",
        "0",
        "--delay-ms",
        "0",
        "--json-out",
        json,
        ...extra,
      ]);
    await verify(execute, json);
  } finally {
    await new Promise((resolve) => {
      server.close(resolve);
      server.closeAllConnections();
    });
    await rm(dir, { recursive: true, force: true });
  }
}

function sendSearch(req, res, { locale = "en-us", total = 15 } = {}) {
  const params = new URL(req.url, "http://localhost").searchParams;
  const count = params.get("q") ? total : 0;
  const page = Number(params.get("page") ?? 1);
  res.writeHead(200, { "Content-Type": "application/json; charset=utf-8" });
  res.end(
    JSON.stringify({
      locale,
      total: count,
      totalPages: count ? Math.ceil(count / 12) : 0,
      page,
      results: count ? [{ title: "DO NOT STORE THIS DOCUMENT" }] : [],
    }),
  );
}

test("records actual locale, result counts and page counts without retaining returned documents", async () => {
  const requests = [];
  await withServer(
    (req, res) => {
      requests.push(req);
      sendSearch(req, res);
    },
    async (execute, json) => {
      await execute(["--second-term", "food"]);
      const raw = await readFile(json, "utf8");
      const report = JSON.parse(raw);
      assert.equal(report.benchmark, "proti-search-http-v2");
      assert.equal(report.cases.length, 5);
      assert.equal(report.cases[1].samples[0].search.total, 15);
      assert.equal(report.cases[3].samples[0].search.page, 2);
      assert.match(report.cases[2].path, /nutrition\+food/);
      assert.ok(!raw.includes("DO NOT STORE THIS DOCUMENT"));
      assert.ok(
        requests.every(
          (req) => !req.headers.cookie && !req.headers.authorization,
        ),
      );
    },
  );
});

test("warns explicitly when search matches or pagination are absent", async () => {
  await withServer(
    (req, res) => sendSearch(req, res, { total: 0 }),
    async (execute) => {
      const { stderr } = await execute();
      assert.match(stderr, /no matches/);
      assert.match(stderr, /fewer than two result pages/);
    },
  );
});

test("rejects wrong locale, HTML, redirects, malformed JSON and rate-limited responses", async () => {
  for (const [handler, pattern] of [
    [
      (req, res) => sendSearch(req, res, { locale: "es-us" }),
      /unexpected locale/,
    ],
    [
      (_req, res) => {
        res.writeHead(200, { "Content-Type": "text/html" });
        res.end("<html>wrong</html>");
      },
      /unexpected content type/,
    ],
    [
      (_req, res) => {
        res.writeHead(307, { Location: "/other" });
        res.end();
      },
      /Benchmark failed/,
    ],
    [
      (_req, res) => {
        res.writeHead(200, { "Content-Type": "application/json" });
        res.end("{");
      },
      /invalid JSON/,
    ],
    [
      (_req, res) => {
        res.writeHead(429);
        res.end();
      },
      /HTTP 429/,
    ],
  ]) {
    await withServer(handler, async (execute, json) => {
      await assert.rejects(execute(), (error) => pattern.test(error.stderr));
      await assert.rejects(readFile(json), { code: "ENOENT" });
    });
  }
});

test("rejects unsuccessful measured samples even after successful preflight", async () => {
  let count = 0;
  await withServer(
    (req, res) => {
      if (++count > 5) {
        res.writeHead(429);
        res.end();
      } else sendSearch(req, res);
    },
    async (execute, json) => {
      await assert.rejects(execute(), (error) => /HTTP 429/.test(error.stderr));
      await assert.rejects(readFile(json), { code: "ENOENT" });
    },
  );
});
