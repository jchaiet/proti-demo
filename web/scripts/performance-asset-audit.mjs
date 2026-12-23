#!/usr/bin/env node
/** Initial-view asset delivery baseline. No application instrumentation or extra requests. */
import { writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { parseArgs as parseBundleArgs } from "./performance-bundle-audit.mjs";

const TYPES = ["image", "font", "stylesheet"];
const profiles = {
  desktop: { viewport: { width: 1440, height: 900 } },
  mobile: {
    viewport: { width: 390, height: 844 },
    deviceScaleFactor: 2,
    isMobile: true,
    hasTouch: true,
  },
};

export function parseArgs(args) {
  // Reuse route/origin/profile validation, but accept no build-directory option.
  for (let i = 0; i < args.length; i += 2) {
    if (
      ![
        "--base-url",
        "--path",
        "--profile",
        "--samples",
        "--settle-ms",
        "--json-out",
      ].includes(args[i])
    )
      throw new Error(`Unknown argument: ${args[i]}`);
  }
  const options = parseBundleArgs(args);
  if (!args.includes("--path"))
    throw new Error("Supply at least one explicit --path");
  if (!options.jsonOut)
    throw new Error("Supply --json-out to preserve the full report");
  return options;
}

// Omit arbitrary query values, fragments and credentials. Keep only safe numeric
// image transforms and known format tokens; report paths should be public assets.
export function assetUrl(value, base) {
  if (!value) return null;
  let url;
  try {
    url = new URL(value, base);
  } catch {
    return null;
  }
  if (!["http:", "https:"].includes(url.protocol))
    return `${url.protocol}(inline or non-HTTP)`;
  const params = new URLSearchParams();
  for (const key of ["w", "h", "q", "dpr"]) {
    const v = url.searchParams.get(key);
    if (v && /^\d{1,6}(?:\.\d{1,3})?$/.test(v)) params.set(key, v);
  }
  for (const key of ["fm", "auto"]) {
    const v = url.searchParams.get(key);
    if (v && /^(avif|webp|jpg|jpeg|png|gif|format)$/.test(v))
      params.set(key, v);
  }
  return url.origin + url.pathname + (params.size ? `?${params}` : "");
}

export function assetType(url, initiator, networkType) {
  if (TYPES.includes(networkType)) return networkType;
  if (["img", "image"].includes(initiator)) return "image";
  const path = new URL(url).pathname;
  if (/\.(woff2?|ttf|otf|eot)$/i.test(path)) return "font";
  if (/\.css$/i.test(path) || initiator === "css") {
    // A css-initiated resource may be a background image; don't guess.
    if (/\.css$/i.test(path)) return "stylesheet";
  }
  if (
    /\.(avif|webp|png|jpe?g|gif|svg|ico|bmp)$/i.test(path) ||
    path === "/_next/image"
  )
    return "image";
  return null;
}

export function summarizeResources(entries, network, origin) {
  const resources = [];
  const byType = Object.fromEntries(
    TYPES.map((type) => [
      type,
      {
        requests: 0,
        observedTransferBytes: 0,
        observedEncodedBytes: 0,
        zeroTransferRequests: 0,
        unavailableSizeRequests: 0,
        crossOriginRequests: 0,
      },
    ]),
  );
  for (const e of entries) {
    const url = new URL(e.name);
    if (!["http:", "https:"].includes(url.protocol)) continue;
    const metadata = network.get(e.name);
    const type = assetType(e.name, e.initiatorType, metadata?.type);
    if (!type) continue;
    const crossOrigin = url.origin !== origin;
    // Zero bytes on cross-origin entries may be TAO masking, not a free transfer.
    const unavailableSize =
      crossOrigin &&
      !e.transferSize &&
      !e.encodedBodySize &&
      !e.decodedBodySize;
    const row = {
      url: assetUrl(e.name),
      type,
      crossOrigin,
      initiator: e.initiatorType,
      transferBytes: unavailableSize ? null : e.transferSize,
      encodedBytes: unavailableSize ? null : e.encodedBodySize,
      decodedBytes: unavailableSize ? null : e.decodedBodySize,
      startMs: Math.round(e.startTime),
      durationMs: Math.round(e.duration),
      status: metadata?.status ?? null,
      contentType: metadata?.contentType ?? null,
      cacheControl: metadata?.cacheControl ?? null,
    };
    resources.push(row);
    const total = byType[type];
    total.requests++;
    total.observedTransferBytes += row.transferBytes ?? 0;
    total.observedEncodedBytes += row.encodedBytes ?? 0;
    if (unavailableSize) total.unavailableSizeRequests++;
    else if (!e.transferSize) total.zeroTransferRequests++;
    if (crossOrigin) total.crossOriginRequests++;
  }
  return { byType, resources };
}

export function summarizeImages(images, origin, dpr) {
  return images.map((img) => {
    let requestedWidth = null;
    try {
      const url = new URL(img.currentSrc, origin);
      const width = url.searchParams.get("w");
      if (width && /^\d{1,6}$/.test(width) && Number(width) > 0)
        requestedWidth = Number(width);
    } catch {
      /* absent source */
    }
    const { currentSrc, src, ...details } = img;
    return {
      ...details,
      src: assetUrl(src, origin),
      currentSrc: assetUrl(currentSrc, origin),
      requestedWidth,
      // Natural width may be density-corrected; compare only explicit URL width.
      requestedToDisplayRatio:
        requestedWidth && img.renderedWidth > 0
          ? +(requestedWidth / (img.renderedWidth * dpr)).toFixed(2)
          : null,
    };
  });
}

export function median(values) {
  if (!values.length) return null;
  const v = [...values].sort((a, b) => a - b),
    mid = Math.floor(v.length / 2);
  return v.length % 2 ? v[mid] : (v[mid - 1] + v[mid]) / 2;
}

/** Separate browser request accounting, independent of Resource Timing/TAO.
 * Count request identities (including redirects), not sanitized URLs. Only
 * requestfinished events qualify for sizes; pending/failed requests stay null.
 */
export async function summarizeNetworkBytes(
  requests,
  origin,
  timeoutMs = 5000,
) {
  const rows = await Promise.all(
    requests.map(async ({ request, state }) => {
      const type = request.resourceType();
      const row = {
        url: assetUrl(request.url()),
        type,
        state,
        crossOrigin: new URL(request.url()).origin !== origin,
        responseBodyBytes: null,
        responseHeaderBytes: null,
      };
      if (state !== "finished") return row;
      let timer;
      try {
        const sizes = await Promise.race([
          request.sizes(),
          new Promise((_, reject) => {
            timer = setTimeout(
              () => reject(new Error("sizes timeout")),
              timeoutMs,
            );
          }),
        ]);
        if (
          Number.isSafeInteger(sizes.responseBodySize) &&
          sizes.responseBodySize >= 0 &&
          Number.isSafeInteger(sizes.responseHeadersSize) &&
          sizes.responseHeadersSize >= 0
        ) {
          row.responseBodyBytes = sizes.responseBodySize;
          row.responseHeaderBytes = sizes.responseHeadersSize;
        }
      } catch {
        /* unavailable measurement, not a zero-byte response */
      } finally {
        clearTimeout(timer);
      }
      return row;
    }),
  );
  const byType = Object.fromEntries(
    TYPES.map((type) => [
      type,
      {
        requests: 0,
        measuredRequests: 0,
        unavailableRequests: 0,
        observedResponseBodyBytes: 0,
        observedResponseHeaderBytes: 0,
      },
    ]),
  );
  for (const row of rows) {
    const total = byType[row.type];
    total.requests++;
    if (row.responseBodyBytes === null) total.unavailableRequests++;
    else {
      total.measuredRequests++;
      total.observedResponseBodyBytes += row.responseBodyBytes;
      total.observedResponseHeaderBytes += row.responseHeaderBytes;
    }
  }
  return { byType, requests: rows };
}

export function summarizeAssetSamples(samples) {
  return {
    byType: Object.fromEntries(
      TYPES.map((type) => [
        type,
        Object.fromEntries(
          Object.keys(samples[0].byType[type]).map((key) => [
            key,
            median(samples.map((s) => s.byType[type][key])),
          ]),
        ),
      ]),
    ),
    ...(samples.every((s) => s.networkBytes)
      ? {
          networkBytes: Object.fromEntries(
            TYPES.map((type) => [
              type,
              Object.fromEntries(
                Object.keys(samples[0].networkBytes.byType[type]).map((key) => [
                  key,
                  median(samples.map((s) => s.networkBytes.byType[type][key])),
                ]),
              ),
            ]),
          ),
        }
      : {}),
    lcpMs: median(samples.map((s) => s.lcp?.timeMs).filter(Number.isFinite)),
    lcpSamples: samples.filter((s) => Number.isFinite(s.lcp?.timeMs)).length,
    assetFailureSamples: samples.filter((s) => s.failures.length).length,
  };
}

export async function captureRoute(browser, options, profile, path) {
  const context = await browser.newContext({
    ...profiles[profile],
    serviceWorkers: "block",
  });
  try {
    const page = await context.newPage();
    const network = new Map(),
      failures = [],
      assetRequests = new Map();
    const requestStates = new Map();
    page.on("request", (req) => {
      if (
        TYPES.includes(req.resourceType()) &&
        /^https?:\/\//i.test(req.url())
      ) {
        assetRequests.set(req.url(), req.resourceType());
        requestStates.set(req, "pending");
      }
    });
    page.on("requestfinished", (req) => {
      if (requestStates.has(req)) requestStates.set(req, "finished");
    });
    page.on("response", (res) => {
      const type = res.request().resourceType();
      if (!TYPES.includes(type)) return;
      const headers = res.headers();
      network.set(res.url(), {
        type,
        status: res.status(),
        contentType: headers["content-type"] ?? null,
        cacheControl: headers["cache-control"] ?? null,
      });
      if (res.status() >= 400)
        failures.push({ type, url: assetUrl(res.url()), status: res.status() });
    });
    page.on("requestfailed", (req) => {
      if (requestStates.has(req)) requestStates.set(req, "failed");
      if (TYPES.includes(req.resourceType()))
        failures.push({
          type: req.resourceType(),
          url: assetUrl(req.url()),
          error: req.failure()?.errorText ?? "request failed",
        });
    });
    await page.addInitScript(() => {
      performance.setResourceTimingBufferSize(10000);
      window.__protiAssetOverflow = false;
      window.__protiAssetLcp = null;
      performance.addEventListener("resourcetimingbufferfull", () => {
        window.__protiAssetOverflow = true;
      });
      if (
        PerformanceObserver.supportedEntryTypes.includes(
          "largest-contentful-paint",
        )
      ) {
        new PerformanceObserver((list) => {
          for (const e of list.getEntries())
            window.__protiAssetLcp = {
              timeMs: Math.round(e.startTime),
              size: e.size,
              url: e.url,
              tag: e.element?.tagName ?? null,
            };
        }).observe({ type: "largest-contentful-paint", buffered: true });
      }
    });
    const url = new URL(path, options.origin).href;
    const response = await page.goto(url, {
      waitUntil: "load",
      timeout: 60000,
    });
    if (
      !response ||
      response.status() !== 200 ||
      response.url() !== url ||
      page.url() !== url ||
      !(response.headers()["content-type"] ?? "").includes("text/html")
    )
      throw new Error(`Expected HTTP 200 HTML without redirect: ${path}`);
    await page.waitForTimeout(options.settleMs);
    if (page.url() !== url)
      throw new Error(`Page navigated during sample: ${path}`);
    const data = await page.evaluate(() => ({
      overflow: window.__protiAssetOverflow,
      lcp: window.__protiAssetLcp,
      viewport: {
        width: innerWidth,
        height: innerHeight,
        dpr: devicePixelRatio,
      },
      entries: performance
        .getEntriesByType("resource")
        .map((e) => ({
          name: e.name,
          initiatorType: e.initiatorType,
          transferSize: e.transferSize,
          encodedBodySize: e.encodedBodySize,
          decodedBodySize: e.decodedBodySize,
          startTime: e.startTime,
          duration: e.duration,
        })),
      images: Array.from(document.images, (img) => {
        const rect = img.getBoundingClientRect(),
          style = getComputedStyle(img);
        return {
          src: img.hasAttribute("src") ? img.src : null,
          currentSrc: img.currentSrc,
          loading: img.getAttribute("loading"),
          fetchPriority: img.getAttribute("fetchpriority"),
          decoding: img.getAttribute("decoding"),
          sizes: img.getAttribute("sizes"),
          hasSrcset: img.hasAttribute("srcset"),
          pictureSources:
            img.parentElement?.tagName === "PICTURE"
              ? img.parentElement.querySelectorAll("source").length
              : 0,
          widthAttribute: img.getAttribute("width"),
          heightAttribute: img.getAttribute("height"),
          naturalWidth: img.naturalWidth,
          naturalHeight: img.naturalHeight,
          renderedWidth: Math.round(rect.width),
          renderedHeight: Math.round(rect.height),
          complete: img.complete,
          loaded: img.complete && img.naturalWidth > 0,
          intersectsViewport:
            rect.width > 0 &&
            rect.height > 0 &&
            rect.top < innerHeight &&
            rect.bottom > 0 &&
            rect.left < innerWidth &&
            rect.right > 0 &&
            style.visibility !== "hidden" &&
            style.display !== "none",
        };
      }),
      fonts: {
        status: document.fonts.status,
        faces: Array.from(document.fonts, (f) => ({
          family: f.family,
          weight: f.weight,
          style: f.style,
          display: f.display,
          status: f.status,
        })),
      },
      stylesheets: Array.from(document.styleSheets, (s) => ({
        url: s.href,
        disabled: s.disabled,
        media: s.media.mediaText,
      })),
      preloads: Array.from(
        document.querySelectorAll('link[rel="preload"]'),
        (l) => ({
          url: l.href,
          as: l.as,
          hasImageSrcset: l.hasAttribute("imagesrcset"),
        }),
      ),
    }));
    if (data.overflow || data.entries.length >= 10000)
      throw new Error(`Resource timing buffer overflow: ${path}`);
    const result = summarizeResources(data.entries, network, options.origin);
    // Requests still in flight or not represented by Resource Timing are not zero bytes.
    const timed = new Set(data.entries.map((e) => e.name));
    const requestsWithoutTiming = [...assetRequests]
      .filter(([url]) => !timed.has(url))
      .map(([url, type]) => ({ url: assetUrl(url), type }));
    // Freeze observation at the end of the existing window. Reading sizes
    // does not fetch bodies again or extend the set of observed requests.
    const observedFailures = [...failures];
    const networkBytes = await summarizeNetworkBytes(
      [...requestStates].map(([request, state]) => ({ request, state })),
      options.origin,
    );
    return {
      status: 200,
      ...result,
      networkBytes,
      viewport: data.viewport,
      failures: observedFailures,
      requestsWithoutTiming,
      lcp: data.lcp
        ? { ...data.lcp, url: assetUrl(data.lcp.url, options.origin) }
        : null,
      images: summarizeImages(data.images, options.origin, data.viewport.dpr),
      fonts: data.fonts,
      stylesheets: data.stylesheets.map((s) => ({
        ...s,
        url: assetUrl(s.url, options.origin),
      })),
      preloads: data.preloads.map((p) => ({
        ...p,
        url: assetUrl(p.url, options.origin),
      })),
    };
  } finally {
    await context.close();
  }
}

export async function runAudit(options, chromium) {
  const browser = await chromium.launch();
  try {
    const cases = [];
    for (const profile of options.profiles)
      for (const path of options.paths) {
        const samples = [];
        for (let i = 0; i < options.samples; i++)
          samples.push(await captureRoute(browser, options, profile, path));
        cases.push({
          path,
          profile,
          samples,
          median: summarizeAssetSamples(samples),
        });
      }
    return {
      benchmark: "proti-asset-delivery-v2",
      capturedAt: new Date().toISOString(),
      nodeVersion: process.version,
      browserVersion: browser.version(),
      origin: options.origin,
      profiles: options.profiles,
      samplesPerCase: options.samples,
      settleMs: options.settleMs,
      note: "Fresh anonymous Chromium contexts; load plus fixed observation window; no scrolling, throttling, or additional asset fetches. LCP is the last observed candidate, not a Lighthouse or field metric. Resource Timing transfer includes headers; cross-origin all-zero sizes may be hidden by TAO; observed bytes are lower bounds. Separate networkBytes uses Playwright Request.sizes for completed requests, including cross-origin assets; encoded response body and header bytes are browser-reported, not TLS/wire totals or interchangeable with Resource Timing. Pending/failed/unavailable sizes stay null; totals are lower bounds. Network failures and requests without timing are advisory. URLs omit arbitrary query values; only public routes should be audited.",
      cases,
    };
  } finally {
    await browser.close();
  }
}

if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(resolve(process.argv[1])).href
) {
  try {
    const options = parseArgs(process.argv.slice(2));
    const { chromium } = await import("@playwright/test");
    const report = await runAudit(options, chromium);
    await writeFile(options.jsonOut, JSON.stringify(report, null, 2) + "\n", {
      flag: "wx",
    });
    console.table(
      report.cases.map((c) => ({
        path: c.path,
        profile: c.profile,
        imageKiB: +(c.median.byType.image.observedTransferBytes / 1024).toFixed(
          1,
        ),
        fontKiB: +(c.median.byType.font.observedTransferBytes / 1024).toFixed(
          1,
        ),
        cssKiB: +(
          c.median.byType.stylesheet.observedTransferBytes / 1024
        ).toFixed(1),
        imageResponseBodyKiB: +(
          c.median.networkBytes.image.observedResponseBodyBytes / 1024
        ).toFixed(1),
        missingImageNetworkSizes:
          c.median.networkBytes.image.unavailableRequests,
        hiddenSizes: TYPES.reduce(
          (n, t) => n + c.median.byType[t].unavailableSizeRequests,
          0,
        ),
        lcpMs: c.median.lcpMs,
        failureSamples: c.median.assetFailureSamples,
      })),
    );
    console.log(
      `Report: ${options.jsonOut} (observed bytes only; inspect missing/hidden sizes)`,
    );
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}
