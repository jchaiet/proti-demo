import { readFileSync } from "node:fs";
import assert from "node:assert/strict";
import test from "node:test";
import { compareFrontend, parseArgs } from "./frontend-regression.mjs";

const baseline = JSON.parse(
  readFileSync(
    new URL("./baselines/frontend-3d3.json", import.meta.url),
    "utf8",
  ),
);
const cacheHeaders = {
  "cache-control": "private, no-cache, no-store, max-age=0, must-revalidate",
};
function reports() {
  const bundle = {
    ...baseline.bundle,
    build: { summary: structuredClone(baseline.bundle.build) },
    cases: baseline.bundle.cases.map((c) => ({
      path: c.path,
      profile: c.profile,
      samples: Array.from({ length: baseline.bundle.samplesPerCase }, () => ({
        ...c,
        status: 200,
        unmatchedNextChunks: [],
        thirdPartyScriptRequests: [],
      })),
    })),
  };
  const http = {
    ...baseline.http,
    cases: baseline.http.cases.map((c) => ({
      path: c.path,
      warmup: [{ ...c, status: 200, cacheHeaders: { ...cacheHeaders } }],
      samples: Array.from({ length: baseline.http.samplesPerPath }, () => ({
        ...c,
        status: 200,
        cacheHeaders: { ...cacheHeaders },
      })),
      rsc: {
        status: 200,
        decodedRscBytes: c.decodedRscBytes,
        cacheHeaders: { ...cacheHeaders },
      },
    })),
  };
  return { bundle, http };
}
function compare(change = () => {}) {
  const { bundle, http } = reports();
  change(bundle, http);
  return compareFrontend(baseline, bundle, http);
}
test("reference-sized reports pass all 50 checks", () => {
  const result = compare();
  assert.equal(result.results.length, 50);
  assert.equal(result.failures, 0);
  assert.equal(result.warnings, 0);
});
test("median is recalculated rather than trusting a supplied summary", () => {
  const result = compare((b) => {
    b.cases[0].median = { transferBytes: 1 };
    for (const s of b.cases[0].samples.slice(0, 2)) s.transferBytes *= 1.06;
  });
  assert.equal(result.failures, 1);
  assert.equal(
    result.results.find((r) => r.status === "fail").metric,
    "transferBytes",
  );
});
test("a single outlier does not change the median", () => {
  assert.equal(
    compare((b) => {
      b.cases[0].samples[0].transferBytes *= 2;
    }).failures,
    0,
  );
});
test("HTML and RSC increases are independent size failures", () => {
  const result = compare((b, h) => {
    for (const s of h.cases[0].samples) s.decodedHtmlBytes *= 1.1;
    h.cases[0].rsc.decodedRscBytes *= 1.1;
  });
  assert.deepEqual(
    result.results.filter((r) => r.status === "fail").map((r) => r.metric),
    ["decodedHtmlBytes", "decodedRscBytes"],
  );
});
test("timing, request count and complete-build growth are advisory", () => {
  const result = compare((b, h) => {
    for (const s of b.cases[0].samples) s.requests += 1;
    for (const s of h.cases[0].samples) s.totalMs *= 1.3;
    b.build.summary.js.bytes *= 1.1;
  });
  assert.equal(result.failures, 0);
  assert.equal(result.warnings, 3);
});
test("incompatible environment is rejected", () => {
  assert.throws(
    () =>
      compare((b) => {
        b.browserVersion = "different";
      }),
    /incompatible browserVersion/,
  );
  assert.throws(
    () =>
      compare((b, h) => {
        h.delayMs = 0;
      }),
    /incompatible delayMs/,
  );
});
test("missing and duplicate routes are rejected", () => {
  assert.throws(
    () =>
      compare((b) => {
        b.cases.pop();
      }),
    /Missing bundle case/,
  );
  assert.throws(
    () =>
      compare((b, h) => {
        h.cases.push(h.cases[0]);
      }),
    /duplicate case/,
  );
});
test("invalid samples, missing RSC, and missing numeric values are rejected", () => {
  assert.throws(
    () =>
      compare((b) => {
        b.cases[0].samples.pop();
      }),
    /wrong sample count/,
  );
  assert.throws(
    () =>
      compare((b, h) => {
        delete h.cases[0].rsc;
      }),
    /missing successful RSC/,
  );
  assert.throws(
    () =>
      compare((b) => {
        delete b.cases[0].samples[0].transferBytes;
      }),
    /invalid or missing numeric value/,
  );
});
test("cache/reuse, unknown chunks and third-party requests cannot silently pass", () => {
  assert.throws(
    () =>
      compare((b) => {
        b.cases[0].samples[0].zeroTransferRequests = 1;
      }),
    /cache\/reuse/,
  );
  assert.throws(
    () =>
      compare((b) => {
        b.cases[0].samples[0].unmatchedNextChunks.push("unknown");
      }),
    /unmatched Next.js/,
  );
  assert.throws(
    () =>
      compare((b) => {
        b.cases[0].samples[0].thirdPartyScriptRequests.push({
          origin: "https://example.test",
          requests: 1,
        });
      }),
    /third-party scripts/,
  );
});
test("failed HTTP response or unsafe cache policy cannot pass", () => {
  assert.throws(
    () =>
      compare((b, h) => {
        h.cases[0].warmup[0].status = 500;
      }),
    /expected HTTP 200/,
  );
  assert.throws(
    () =>
      compare((b, h) => {
        h.cases[0].rsc.cacheHeaders["cache-control"] = "public, max-age=3600";
      }),
    /no-store/,
  );
});
test("additional routes are explicitly reported as ungated", () => {
  const result = compare((b, h) => {
    b.cases.push({ ...b.cases[0], path: "/extra" });
    h.cases.push({ ...h.cases[0], path: "/extra" });
  });
  assert.deepEqual(result.extraBundleCases, ["desktop /extra"]);
  assert.deepEqual(result.extraHttpCases, ["/extra"]);
});
test("CLI requires reports and rejects unknown or duplicate flags", () => {
  assert.throws(() => parseArgs([]), /Usage/);
  assert.throws(
    () => parseArgs(["--bundle", "b", "--bundle", "c"]),
    /Invalid argument/,
  );
  assert.throws(() => parseArgs(["--unknown", "x"]), /Invalid argument/);
  assert.deepEqual(parseArgs(["--bundle", "b", "--http", "h"]), {
    "--bundle": "b",
    "--http": "h",
  });
});
