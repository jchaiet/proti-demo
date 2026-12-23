import assert from "node:assert/strict";
import test from "node:test";
import {
  parseArgs,
  assetUrl,
  assetType,
  summarizeResources,
  summarizeImages,
  summarizeAssetSamples,
  summarizeNetworkBytes,
  captureRoute,
  runAudit,
} from "./performance-asset-audit.mjs";
const origin = "http://localhost:3000";
const entry = (name, extra = {}) => ({
  name,
  initiatorType: "link",
  transferSize: 1000,
  encodedBodySize: 700,
  decodedBodySize: 2000,
  startTime: 10,
  duration: 20,
  ...extra,
});
const options = parseArgs([
  "--path",
  "/",
  "--samples",
  "1",
  "--settle-ms",
  "0",
  "--json-out",
  "/tmp/proti-assets.json",
]);

test("validates explicit public paths, profile, bounds and output file", () => {
  assert.deepEqual(options.profiles, ["desktop", "mobile"]);
  assert.equal(options.samples, 1);
  for (const args of [
    [],
    ["--path", "/"],
    ["--path", "//other.example", "--json-out", "x"],
    ["--path", "/", "--samples", "0", "--json-out", "x"],
    ["--path", "/", "--profile", "tablet", "--json-out", "x"],
    ["--path", "/", "--static-dir", "x", "--json-out", "x"],
  ])
    assert.throws(() => parseArgs(args));
});
test("strips arbitrary query values, credentials, fragments and inline content", () => {
  assert.equal(
    assetUrl(
      "https://u:p@cdn.example/a.jpg?w=800&q=85&auto=format&token=secret#foo",
    ),
    "https://cdn.example/a.jpg?w=800&q=85&auto=format",
  );
  assert.equal(
    assetUrl("data:image/svg+xml,sensitive"),
    "data:(inline or non-HTTP)",
  );
  assert.equal(assetUrl("/a.css", origin), origin + "/a.css");
  assert.equal(assetUrl(""), null);
});
test("classifies fonts, CSS, optimized images and extensionless typed assets", () => {
  assert.equal(assetType(origin + "/asset", "link", "font"), "font");
  assert.equal(assetType(origin + "/a.woff2", "css"), "font");
  assert.equal(assetType(origin + "/a.css", "link"), "stylesheet");
  assert.equal(assetType(origin + "/_next/image?w=800", "fetch"), "image");
  assert.equal(assetType(origin + "/background", "css", "image"), "image");
  assert.equal(assetType(origin + "/api/search", "fetch"), null);
  assert.equal(assetType(origin + "/asset", "css"), null);
});
test("cross-origin masked sizes are null, not measured zeros", () => {
  const hidden = entry("https://cdn.example/a.jpg?w=800&token=secret", {
    transferSize: 0,
    encodedBodySize: 0,
    decodedBodySize: 0,
  });
  const cached = entry(origin + "/a.css", {
    transferSize: 0,
    encodedBodySize: 700,
  });
  const r = summarizeResources(
    [
      hidden,
      cached,
      entry(origin + "/font.woff2"),
      entry(origin + "/api/search"),
    ],
    new Map(),
    origin,
  );
  assert.equal(r.byType.image.unavailableSizeRequests, 1);
  assert.equal(r.resources[0].transferBytes, null);
  assert.equal(r.resources[0].encodedBytes, null);
  assert.equal(r.byType.stylesheet.zeroTransferRequests, 1);
  assert.equal(r.byType.font.observedTransferBytes, 1000);
  assert.equal(r.resources.length, 3);
  assert.ok(!JSON.stringify(r).includes("secret"));
});
test("keeps exposed cross-origin sizes and response metadata", () => {
  const url = "https://cdn.example/image";
  const r = summarizeResources(
    [entry(url)],
    new Map([
      [
        url,
        {
          type: "image",
          status: 200,
          contentType: "image/webp",
          cacheControl: "public, max-age=600",
        },
      ],
    ]),
    origin,
  );
  assert.equal(r.byType.image.observedTransferBytes, 1000);
  assert.equal(r.byType.image.crossOriginRequests, 1);
  assert.equal(r.resources[0].contentType, "image/webp");
  assert.equal(r.resources[0].status, 200);
});
test("uses explicit requested width and DPR, not density-corrected natural width", () => {
  const images = summarizeImages(
    [
      {
        currentSrc: "https://cdn.example/a?w=1200",
        src: "https://cdn.example/a?w=800",
        renderedWidth: 300,
        naturalWidth: 600,
      },
      { currentSrc: "", src: "/a.svg", renderedWidth: 100 },
    ],
    origin,
    2,
  );
  assert.equal(images[0].requestedToDisplayRatio, 2);
  assert.equal(images[0].requestedWidth, 1200);
  assert.equal(images[1].requestedToDisplayRatio, null);
});
test("summaries use medians, count absent LCP and asset-failure samples", () => {
  const empty = summarizeResources([], new Map(), origin);
  const one = summarizeResources([entry(origin + "/a.css")], new Map(), origin);
  const r = summarizeAssetSamples([
    { ...empty, lcp: null, failures: [] },
    { ...one, lcp: { timeMs: 500 }, failures: [{}] },
    { ...one, lcp: { timeMs: 700 }, failures: [] },
  ]);
  assert.equal(r.byType.stylesheet.observedTransferBytes, 1000);
  assert.equal(r.lcpMs, 600);
  assert.equal(r.lcpSamples, 2);
  assert.equal(r.assetFailureSamples, 1);
});
function fakeBrowser({
  overflow = false,
  status = 200,
  redirect = false,
} = {}) {
  const events = {};
  let closed = 0,
    browserClosed = 0,
    url;
  const req = {
    url: () => origin + "/a.jpg?w=800",
    resourceType: () => "image",
    sizes: async () => ({ responseBodySize: 700, responseHeadersSize: 300 }),
  };
  const missing = {
    url: () => origin + "/font.woff2",
    resourceType: () => "font",
    failure: () => ({ errorText: "net::ERR_FAILED" }),
  };
  const page = {
    on: (name, cb) => (events[name] = cb),
    addInitScript: async () => {},
    goto: async (u) => {
      url = u;
      events.request(req);
      events.request(missing);
      events.response({
        request: () => req,
        url: req.url,
        status: () => 200,
        headers: () => ({ "content-type": "image/jpeg" }),
      });
      events.requestfinished(req);
      events.requestfailed(missing);
      return {
        status: () => status,
        url: () => (redirect ? origin + "/other" : u),
        headers: () => ({ "content-type": "text/html" }),
      };
    },
    url: () => url,
    waitForTimeout: async () => {},
    evaluate: async () => ({
      overflow,
      viewport: { width: 390, height: 844, dpr: 2 },
      entries: [entry(req.url())],
      images: [{ src: req.url(), currentSrc: req.url(), renderedWidth: 390 }],
      lcp: { timeMs: 100, tag: "IMG", url: req.url() },
      fonts: { status: "loaded", faces: [] },
      stylesheets: [],
      preloads: [],
    }),
  };
  return {
    newContext: async (config) => {
      assert.equal(config.serviceWorkers, "block");
      return { newPage: async () => page, close: async () => closed++ };
    },
    close: async () => browserClosed++,
    version: () => "test",
    get closed() {
      return closed;
    },
    get browserClosed() {
      return browserClosed;
    },
  };
}
test("capture keeps failure and missing timing evidence, closes context", async () => {
  const browser = fakeBrowser();
  const result = await captureRoute(browser, options, "mobile", "/");
  assert.equal(result.byType.image.requests, 1);
  assert.equal(result.failures[0].type, "font");
  assert.equal(result.requestsWithoutTiming[0].type, "font");
  assert.equal(result.lcp.timeMs, 100);
  assert.equal(result.networkBytes.byType.image.observedResponseBodyBytes, 700);
  assert.equal(result.networkBytes.byType.font.unavailableRequests, 1);
  assert.equal(browser.closed, 1);
});
test("invalid navigation and timing buffer overflow close context", async () => {
  for (const condition of [
    { status: 404 },
    { redirect: true },
    { overflow: true },
  ]) {
    const browser = fakeBrowser(condition);
    await assert.rejects(captureRoute(browser, options, "desktop", "/"));
    assert.equal(browser.closed, 1);
  }
});
test("audit records each profile and closes browser on success and error", async () => {
  const browser = fakeBrowser();
  const r = await runAudit(options, { launch: async () => browser });
  assert.equal(r.cases.length, 2);
  assert.equal(r.benchmark, "proti-asset-delivery-v2");
  assert.equal(browser.closed, 2);
  assert.equal(browser.browserClosed, 1);
  const failed = fakeBrowser({ status: 404 });
  await assert.rejects(runAudit(options, { launch: async () => failed }));
  assert.equal(failed.browserClosed, 1);
});

const networkRequest = (url, sizes, type = "image") => ({
  url: () => url,
  resourceType: () => type,
  sizes,
});
test("network measurement counts cross-origin response sizes without replacing masked timing", async () => {
  const url = "https://cdn.example/a.webp?w=960&token=secret";
  const timing = summarizeResources(
    [entry(url, { transferSize: 0, encodedBodySize: 0, decodedBodySize: 0 })],
    new Map(),
    origin,
  );
  const result = await summarizeNetworkBytes(
    [
      {
        request: networkRequest(url, async () => ({
          responseBodySize: 8300,
          responseHeadersSize: 240,
        })),
        state: "finished",
      },
    ],
    origin,
  );
  assert.equal(timing.resources[0].encodedBytes, null);
  assert.equal(result.byType.image.observedResponseBodyBytes, 8300);
  assert.equal(result.requests[0].crossOrigin, true);
  assert.ok(!JSON.stringify(result).includes("secret"));
});
test("same URL request identities are counted separately; zero sizes remain valid", async () => {
  const url = origin + "/same.webp";
  const make = (body) => ({
    request: networkRequest(url, async () => ({
      responseBodySize: body,
      responseHeadersSize: 100,
    })),
    state: "finished",
  });
  const result = await summarizeNetworkBytes([make(500), make(0)], origin);
  assert.equal(result.byType.image.measuredRequests, 2);
  assert.equal(result.byType.image.observedResponseBodyBytes, 500);
  assert.equal(result.byType.image.observedResponseHeaderBytes, 200);
});
test("failed, pending, invalid and timed out sizes remain unavailable", async () => {
  let called = 0;
  const forbidden = () => {
    called++;
    throw Error("must not read unfinished request");
  };
  const make = (state, sizes) => ({
    request: networkRequest(origin + "/asset", sizes),
    state,
  });
  const result = await summarizeNetworkBytes(
    [
      make("pending", forbidden),
      make("failed", forbidden),
      make("finished", async () => {
        throw Error("unavailable");
      }),
      make("finished", async () => ({
        responseBodySize: -1,
        responseHeadersSize: 0,
      })),
      make("finished", () => new Promise(() => {})),
    ],
    origin,
    5,
  );
  assert.equal(called, 0);
  assert.equal(result.byType.image.unavailableRequests, 5);
  assert.ok(result.requests.every((r) => r.responseBodyBytes === null));
});
test("network medians are distinct from Resource Timing medians", async () => {
  const empty = summarizeResources([], new Map(), origin);
  const samples = await Promise.all(
    [100, 200, 900].map(async (bytes) => ({
      ...empty,
      failures: [],
      networkBytes: await summarizeNetworkBytes(
        [
          {
            request: networkRequest(origin + "/image", async () => ({
              responseBodySize: bytes,
              responseHeadersSize: 10,
            })),
            state: "finished",
          },
        ],
        origin,
      ),
    })),
  );
  const summary = summarizeAssetSamples(samples);
  assert.equal(summary.networkBytes.image.observedResponseBodyBytes, 200);
  assert.equal(summary.byType.image.observedEncodedBytes, 0);
});
