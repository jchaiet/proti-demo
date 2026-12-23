import assert from "node:assert/strict";
import test from "node:test";
import {
  distribution,
  medianOfSorted,
  nearestRank,
  roundTenth,
} from "./benchmark-stats.mjs";
import { distribution as legacyDistribution } from "./published-concurrency-baseline.mjs";
import { summarize } from "./published-performance-baseline.mjs";

test("arithmetic median and nearest-rank p50 stay distinct for even samples", () => {
  const sorted = [1.14, 2.28, 3.42, 4.56];
  assert.equal(nearestRank(sorted, 0.5), 2.28);
  // Preserve the historical binary floating-point rounding at this boundary.
  assert.equal(roundTenth(medianOfSorted(sorted)), 2.8);
  assert.equal(nearestRank(sorted, 0.95), 4.56);
});

test("concurrency distribution preserves one-decimal rounding, empty and singleton cases", () => {
  const values = [4.56, 1.14, 3.42, 2.28];
  assert.deepEqual(distribution(values), {
    min: 1.1,
    median: 2.8,
    p95: 4.6,
    p99: 4.6,
    max: 4.6,
  });
  assert.deepEqual(values, [4.56, 1.14, 3.42, 2.28]);
  assert.equal(distribution([]), null);
  assert.deepEqual(distribution([5]), {
    min: 5,
    median: 5,
    p95: 5,
    p99: 5,
    max: 5,
  });
  assert.equal(legacyDistribution, distribution);
});

test("sequential published summary still returns unrounded p95", () => {
  const samples = [1.14, 4.56].map((value) => ({
    ttfbMs: value,
    totalMs: value,
    decodedHtmlBytes: value,
  }));
  assert.deepEqual(summarize(samples), {
    ttfbMs: { median: 2.8, p95: 4.56 },
    totalMs: { median: 2.8, p95: 4.56 },
    decodedHtmlBytes: { median: 2.8, p95: 4.56 },
  });
});
