import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, mkdir, writeFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  parseArgs,
  summarizeResources,
  summarizeSamples,
  summarizeOverlap,
  captureRoute,
  runAudit,
} from "./performance-bundle-audit.mjs";

const origin = "http://localhost:3000";
const asset = {
  type: "js",
  file: "chunks/a.js",
  bytes: 500,
  gzip: 180,
  brotli: 160,
};
const timing = (path, transferSize = 200, initiatorType = "script") => ({
  name: new URL(path, origin).href,
  initiatorType,
  transferSize,
  encodedBodySize: transferSize ? 100 : 0,
  decodedBodySize: 500,
});
const opts = parseArgs([
  "--path",
  "/",
  "--profile",
  "desktop",
  "--samples",
  "1",
  "--settle-ms",
  "0",
]);

test("defaults and explicit multi-route selection", () => {
  assert.deepEqual(parseArgs([]).paths, ["/", "/search"]);
  const options = parseArgs([
    "--base-url",
    origin,
    "--path",
    "/search?q=first",
    "--path",
    "/es-us",
    "--path",
    "/es-us",
    "--profile",
    "mobile",
    "--samples",
    "2",
  ]);
  assert.deepEqual(options.paths, ["/search?q=first", "/es-us"]);
  assert.deepEqual(options.profiles, ["mobile"]);
  assert.equal(options.samples, 2);
});

test("rejects bad options and unsafe origins/paths", () => {
  for (const args of [
    ["--bogus"],
    ["--path"],
    ["--path", "//other.example"],
    ["--path", "/\\other.example"],
    ["--path", "/x#fragment"],
    ["--base-url", "https://u:p@example.com"],
    ["--base-url", "https://example.com/path"],
    ["--samples", "0"],
    ["--samples", "1.5"],
    ["--profile", "bad"],
    ["--settle-ms", "10001"],
  ])
    assert.throws(() => parseArgs(args), args.join(" "));
});

test("accounts for repeated scripts, zero transfer, and third-party origin only", () => {
  const result = summarizeResources(
    [
      timing("/_next/static/chunks/a.js?token=not-retained"),
      timing("/_next/static/chunks/a.js", 0, "link"),
      timing("/extensionless"),
      timing("/image.png", 800, "img"),
      timing("https://external.example/private.js?secret=redacted"),
    ],
    origin,
    [asset],
  );
  assert.equal(result.requests, 3);
  assert.equal(result.uniqueFiles, 2);
  assert.equal(result.transferBytes, 400);
  assert.equal(result.encodedBytes, 200);
  assert.equal(result.decodedBytes, 1500);
  assert.equal(result.zeroTransferRequests, 1);
  assert.deepEqual(
    result.chunks.find((c) => c.file.endsWith("a.js")).buildAsset,
    asset,
  );
  assert.deepEqual(result.thirdPartyScriptRequests, [
    { origin: "https://external.example", requests: 1 },
  ]);
  assert.ok(!JSON.stringify(result).includes("secret="));
  assert.ok(!JSON.stringify(result).includes("token="));
});

test("unmatched Next.js scripts are distinct from ordinary same-origin JS", () => {
  const result = summarizeResources(
    [timing("/_next/static/chunks/unknown.js"), timing("/custom.js")],
    origin,
    [asset],
  );
  assert.deepEqual(result.unmatchedNextChunks, [
    "/_next/static/chunks/unknown.js",
  ]);
});

test("medians use raw bytes, not rounded KiB", () => {
  const a = summarizeResources([timing("/a.js", 1)], origin, []);
  const b = summarizeResources([timing("/a.js", 4)], origin, []);
  assert.equal(summarizeSamples([a, b]).transferBytes, 2.5);
});

test("route overlap is profile-specific and based on union across samples", () => {
  const s = (...paths) =>
    summarizeResources(
      paths.map((p) => timing(p)),
      origin,
      [],
    );
  const cases = [
    { profile: "desktop", path: "/", samples: [s("/a.js"), s("/b.js")] },
    { profile: "desktop", path: "/search", samples: [s("/a.js", "/c.js")] },
    { profile: "mobile", path: "/", samples: [s("/z.js")] },
  ];
  assert.deepEqual(summarizeOverlap(cases, "desktop"), {
    profile: "desktop",
    paths: ["/", "/search"],
    observedUnion: ["/a.js", "/b.js", "/c.js"],
    observedOnEveryRoute: ["/a.js"],
    onlyOnOneRoute: [
      { file: "/b.js", path: "/" },
      { file: "/c.js", path: "/search" },
    ],
  });
});

function fakeBrowser({
  status = 200,
  redirect = false,
  overflow = false,
  failed = false,
  entries = [timing("/_next/static/chunks/a.js")],
} = {}) {
  const state = { contexts: 0, closed: 0, browserClosed: false };
  const browser = {
    version: () => "test",
    close: async () => {
      state.browserClosed = true;
    },
    newContext: async (options) => {
      state.contexts++;
      assert.equal(options.serviceWorkers, "block");
      let url;
      const handlers = {};
      return {
        close: async () => {
          state.closed++;
        },
        newPage: async () => ({
          on: (event, fn) => {
            handlers[event] = fn;
          },
          addInitScript: async () => {},
          goto: async (input) => {
            url = redirect ? origin + "/other" : input;
            if (failed)
              handlers.requestfailed({
                url: () => origin + "/broken.js",
                resourceType: () => "script",
              });
            return {
              status: () => status,
              url: () => url,
              headers: () => ({ "content-type": "text/html" }),
            };
          },
          url: () => url,
          waitForTimeout: async () => {},
          evaluate: async () => ({ overflow, entries }),
        }),
      };
    },
  };
  return { browser, state };
}

test("capture checks HTTP, redirects, missing scripts, errors and build mismatch, closing contexts", async () => {
  for (const [input, pattern] of [
    [{ status: 404 }, /HTTP 200/],
    [{ redirect: true }, /redirect/],
    [{ overflow: true }, /overflow/],
    [{ failed: true }, /script failures/],
    [{ entries: [] }, /No first-party/],
    [
      { entries: [timing("/_next/static/chunks/wrong.js")] },
      /absent from local build/,
    ],
  ]) {
    const { browser, state } = fakeBrowser(input);
    await assert.rejects(
      captureRoute(browser, opts, "desktop", "/", [asset]),
      pattern,
    );
    assert.equal(state.closed, 1);
  }
  const { browser, state } = fakeBrowser();
  assert.equal(
    (await captureRoute(browser, opts, "desktop", "/", [asset])).requests,
    1,
  );
  assert.equal(state.closed, 1);
});

test("end-to-end report orchestration with real fixture build and mocked browser", async () => {
  const dir = await mkdtemp(join(tmpdir(), "proti-bundle-"));
  try {
    await mkdir(join(dir, "chunks"));
    await writeFile(join(dir, "chunks/a.js"), "console.log('test');");
    const { browser, state } = fakeBrowser();
    const report = await runAudit(
      {
        ...opts,
        staticDir: dir,
        paths: ["/", "/search"],
        profiles: ["desktop", "mobile"],
        samples: 2,
      },
      { launch: async () => browser },
    );
    assert.equal(report.build.summary.js.files, 1);
    assert.equal(report.cases.length, 4);
    assert.equal(state.contexts, 8);
    assert.equal(state.closed, 8);
    assert.equal(state.browserClosed, true);
    assert.equal(report.cases[0].median.transferBytes, 200);
    assert.deepEqual(report.overlap[0].observedOnEveryRoute, [
      "/_next/static/chunks/a.js",
    ]);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});
