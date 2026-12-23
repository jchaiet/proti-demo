import { createServer, type Server } from "node:http";
import { expect, test } from "@playwright/test";

import { resolveCspMode } from "../src/lib/security/content-security-policy";
import { parseCspReports } from "../src/lib/security/csp-report";
import { getE2ERoutes } from "./helpers/routes";

const routes = getE2ERoutes();
const homePath = routes.find((route) => route.name === "home")?.path ?? "/";
// Smoke tests target a production build. Explicitly pass the same mode to
// the build and test commands when testing the report-only rollback.
const expectedMode = resolveCspMode({
  NODE_ENV: "production",
  PROTI_CSP_MODE: process.env.PROTI_CSP_MODE,
});
const enforce = expectedMode === "enforce";
const expectedDisposition = enforce ? "enforce" : "report";

function expectBaselineSecurityHeaders(headers: Record<string, string>) {
  expect(headers["x-content-type-options"]).toBe("nosniff");
  expect(headers["referrer-policy"]).toBe("strict-origin-when-cross-origin");
  expect(headers["permissions-policy"]).toBe(
    "camera=(), microphone=(), geolocation=()",
  );
  expect(headers["x-powered-by"]).toBeUndefined();
  const policy =
    headers[
      enforce
        ? "content-security-policy"
        : "content-security-policy-report-only"
    ];
  expect(
    headers[
      enforce
        ? "content-security-policy-report-only"
        : "content-security-policy"
    ],
  ).toBeUndefined();
  expect(policy).toContain("default-src 'self'");
  expect(policy).toContain("object-src 'none'");
  expect(policy).toContain("frame-ancestors 'self'");
  expect(policy).toContain("report-uri /api/csp-report");
  expect(policy).not.toContain("unsafe-eval");
}

test("baseline security headers are present on API success and method rejection", async ({
  request,
}) => {
  const health = await request.get("/api/health");
  expect(health.status()).toBe(200);
  expectBaselineSecurityHeaders(health.headers());

  const rejected = await request.get("/api/revalidate");
  expect(rejected.status()).toBe(405);
  expectBaselineSecurityHeaders(rejected.headers());
});

test("Draft Mode endpoints protect private preview responses", async ({
  request,
}) => {
  const enable = await request.get("/api/draft-mode/enable", {
    maxRedirects: 0,
  });
  // Without a preview secret, a configured SDK denies the request; an optional
  // unconfigured preview integration instead returns controlled unavailability.
  expect([401, 503]).toContain(enable.status());
  expect(enable.headers()["cache-control"]).toContain("no-store");
  expect(enable.headers()["referrer-policy"]).toBe("no-referrer");
  expect(enable.headers()["location"]).toBeUndefined();

  const locate = await request.get(
    "/api/draft-mode/locate?type=page&id=page-1",
    { maxRedirects: 0 },
  );
  expect(locate.status()).toBe(401);
  expect(locate.headers()["cache-control"]).toContain("no-store");
  expect(locate.headers()["referrer-policy"]).toBe("no-referrer");
  expect(locate.headers()["location"]).toBeUndefined();

  const disabled = await request.get(
    "/api/draft-mode/disable?redirect=https://example.invalid",
    { maxRedirects: 0 },
  );
  expect(disabled.status()).toBe(307);
  expect(disabled.headers()["cache-control"]).toContain("no-store");
  expect(disabled.headers()["referrer-policy"]).toBe("no-referrer");
  expect(new URL(disabled.headers()["location"], disabled.url()).href).toBe(
    new URL("/", disabled.url()).href,
  );
});

test("CSP receiver accepts browser-format reports and rejects invalid requests", async ({
  request,
}) => {
  for (const disposition of ["report", "enforce"]) {
    const accepted = await request.post("/api/csp-report", {
      headers: { "content-type": "application/csp-report" },
      data: JSON.stringify({
        "csp-report": {
          "effective-directive": "connect-src",
          "blocked-uri": "data",
          disposition,
        },
      }),
    });
    expect(accepted.status()).toBe(204);
    expect(accepted.headers()["cache-control"]).toBe("no-store");
  }
  const malformed = await request.post("/api/csp-report", {
    headers: { "content-type": "application/csp-report" },
    data: "{}",
  });
  expect(malformed.status()).toBe(400);
  expect((await request.get("/api/csp-report")).status()).toBe(405);
});

test("CSP detects a harmless violation and applies the configured mode", async ({
  page,
}) => {
  const response = await page.goto(homePath);
  expect(response?.ok()).toBe(true);
  if (response) expectBaselineSecurityHeaders(response.headers());
  // A data: fetch requires connect-src data:, deliberately absent in this
  // policy. No external network, real secrets or DOM injection involved.
  const result = await page.evaluate(async () => {
    const state = window as Window & { __protiCspProbeDisposition?: string };
    state.__protiCspProbeDisposition = undefined;
    document.addEventListener("securitypolicyviolation", (event) => {
      if (
        event.effectiveDirective === "connect-src" &&
        /^data(?::|$)/.test(event.blockedURI)
      ) {
        state.__protiCspProbeDisposition = event.disposition;
      }
    });
    try {
      return {
        blocked: false,
        body: await (await fetch("data:text/plain,proti-csp-probe")).text(),
      };
    } catch (error) {
      if (!(error instanceof TypeError)) throw error;
      return { blocked: true, body: null };
    }
  });
  expect(result).toEqual(
    enforce
      ? { blocked: true, body: null }
      : { blocked: false, body: "proti-csp-probe" },
  );
  await expect
    .poll(() =>
      page.evaluate(
        () =>
          (window as Window & { __protiCspProbeDisposition?: string })
            .__protiCspProbeDisposition,
      ),
    )
    .toBe(expectedDisposition);
});

/** Real loopback origins, isolated per worker; no browser routing or security overrides. */
async function listenOnLoopback(server: Server): Promise<string> {
  await new Promise<void>((resolve, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", () => {
      server.removeListener("error", reject);
      resolve();
    });
  });
  const address = server.address();
  if (!address || typeof address === "string") {
    throw new Error("CSP framing fixture did not receive a TCP port.");
  }
  return `http://127.0.0.1:${address.port}`;
}

async function closeFixtureServer(server: Server): Promise<void> {
  if (!server.listening) return;
  await new Promise<void>((resolve, reject) => {
    server.close((error) => (error ? reject(error) : resolve()));
    server.closeAllConnections();
  });
}

test("CSP permits same-origin framing and applies the policy to an unlisted ancestor", async ({
  page,
  request,
}) => {
  // Multiple separately bounded network/assertion stages need an overall budget.
  test.setTimeout(60_000);
  const response = await request.get(homePath);
  expect(response.ok()).toBe(true);
  const headers = response.headers();
  expectBaselineSecurityHeaders(headers);
  const target = new URL(response.url());
  const headerName = enforce
    ? "content-security-policy"
    : "content-security-policy-report-only";
  const policy = headers[headerName];
  const ancestors =
    policy
      .split(";")
      .map((part) => part.trim())
      .find((part) => part.startsWith("frame-ancestors "))
      ?.split(/\s+/)
      .slice(1) ?? [];
  expect(ancestors).toContain("'self'");

  // Check the actual application as both parent and child. Read its same-origin
  // DOM from the parent, rather than depending on frame-locator execution contexts.
  const iframeSelector = 'iframe[title="CSP frame"]';
  await test.step("same-origin parent loads the application", async () => {
    const parent = await page.goto(target.href, {
      waitUntil: "domcontentloaded",
      timeout: 10_000,
    });
    expect(parent?.ok()).toBe(true);
    expect(new URL(page.url()).origin).toBe(target.origin);
    await expect(page.locator("main")).toBeVisible();

    await page.evaluate((url) => {
      const iframe = document.createElement("iframe");
      iframe.title = "CSP frame";
      iframe.width = "1000";
      iframe.height = "800";
      iframe.src = url;
      document.body.append(iframe);
    }, target.href);

    await expect
      .poll(
        () =>
          page.locator(iframeSelector).evaluate((element) => {
            const frame = element as HTMLIFrameElement;
            const main = frame.contentDocument?.querySelector("main");
            return Boolean(main && main.getClientRects().length);
          }),
        { message: "Same-origin Proti iframe renders its main content" },
      )
      .toBe(true);
    await page.locator(iframeSelector).evaluate((element) => element.remove());
  });

  // A blocked iframe need not expose a normal navigation, execution context,
  // or load event in every browser. Replay the exact application's CSP header
  // on a minimal HTTP document and collect reports at its relative report-uri.
  // This isolates the policy from CMS requests, iframe lifecycle bookkeeping,
  // and production logging settings. No policy directive is changed.
  const observed = { documentRequests: 0, framingReports: 0 };
  const marker = "proti-csp-frame-loaded";
  let parentOrigin = "";
  const parentServer = createServer((_request, reply) => {
    reply.writeHead(200, {
      "content-type": "text/html; charset=utf-8",
      "cache-control": "no-store",
    });
    reply.end(
      "<!doctype html><title>CSP parent probe</title><main>Parent ready</main>",
    );
  });
  const childServer = createServer((incoming, reply) => {
    if (incoming.method === "POST" && incoming.url === "/api/csp-report") {
      // The fixture is loopback-only and keeps only a count, not report URLs.
      const chunks: Buffer[] = [];
      let size = 0;
      incoming.on("data", (chunk: Buffer) => {
        size += chunk.length;
        if (size <= 16 * 1024) chunks.push(chunk);
      });
      incoming.on("end", () => {
        if (size > 16 * 1024) {
          reply.writeHead(413).end();
          return;
        }
        try {
          const mediaType = (incoming.headers["content-type"] ?? "")
            .split(";")[0]
            .trim()
            .toLowerCase();
          const reports = parseCspReports(
            JSON.parse(Buffer.concat(chunks).toString("utf8")),
            mediaType,
          );
          if (!reports) {
            reply.writeHead(400).end();
            return;
          }
          observed.framingReports += reports.filter(
            (report) =>
              report.directive === "frame-ancestors" &&
              report.disposition === expectedDisposition,
          ).length;
          reply.writeHead(204, { "cache-control": "no-store" }).end();
        } catch {
          reply.writeHead(400).end();
        }
      });
      return;
    }
    if (incoming.method === "GET" && incoming.url === "/frame-probe") {
      observed.documentRequests++;
      reply.writeHead(200, {
        "content-type": "text/html; charset=utf-8",
        "cache-control": "no-store",
        [headerName]: policy,
      });
      reply.end(
        `<!doctype html><title>CSP child probe</title><main>Child ready</main><script src="/frame-probe.js"></script>`,
      );
      return;
    }
    if (incoming.method === "GET" && incoming.url === "/frame-probe.js") {
      reply.writeHead(200, {
        "content-type": "application/javascript; charset=utf-8",
        "cache-control": "no-store",
      });
      reply.end(
        `window.parent.postMessage(${JSON.stringify(marker)}, ${JSON.stringify(parentOrigin)});`,
      );
      return;
    }
    reply.writeHead(404).end();
  });

  try {
    parentOrigin = await listenOnLoopback(parentServer);
    const childOrigin = await listenOnLoopback(childServer);
    expect(parentOrigin).not.toBe(childOrigin);
    expect(ancestors).not.toContain(parentOrigin);
    const childUrl = `${childOrigin}/frame-probe`;

    await test.step(`unlisted parent applies ${expectedMode}`, async () => {
      // Finish navigating the parent before inserting the iframe, so a blocked
      // child cannot hold the parent's page.goto() open.
      const parent = await page.goto(`${parentOrigin}/`, {
        waitUntil: "domcontentloaded",
        timeout: 10_000,
      });
      expect(parent?.ok()).toBe(true);
      expect(new URL(page.url()).origin).toBe(parentOrigin);
      await page.evaluate(
        ({ childUrl, childOrigin, marker }) => {
          const iframe = document.createElement("iframe");
          iframe.title = "CSP frame";
          iframe.width = "1000";
          iframe.height = "800";
          document.body.dataset.cspFrameLoaded = "false";
          window.addEventListener("message", (event) => {
            if (
              event.origin === childOrigin &&
              event.source === iframe.contentWindow &&
              event.data === marker
            ) {
              document.body.dataset.cspFrameLoaded = "true";
            }
          });
          iframe.src = childUrl;
          document.body.append(iframe);
        },
        { childUrl, childOrigin, marker },
      );

      await expect
        .poll(() => observed.documentRequests, {
          message: "The browser requested the real HTTP child fixture",
        })
        .toBeGreaterThan(0);
      await expect
        .poll(() => observed.framingReports, {
          message: `Browser delivered a frame-ancestors report with disposition ${expectedDisposition}`,
          timeout: 10_000,
        })
        .toBeGreaterThan(0);
      await expect(page.locator("body")).toHaveAttribute(
        "data-csp-frame-loaded",
        enforce ? "false" : "true",
      );
      await page
        .locator(iframeSelector)
        .evaluate((element) => element.remove());
    });
  } finally {
    await Promise.all([
      closeFixtureServer(parentServer),
      closeFixtureServer(childServer),
    ]);
  }
});

for (const route of routes) {
  test(`${route.name} loads without a browser runtime error`, async ({
    page,
  }, testInfo) => {
    const pageErrors: string[] = [];

    // Record only browser-generated directive names and counts, never URLs,
    // source snippets, cookies or raw policy violation objects.
    await page.addInitScript(() => {
      const state = window as Window & {
        __protiCspCounts?: Record<string, number>;
      };
      const counts: Record<string, number> = Object.create(null);
      state.__protiCspCounts = counts;
      document.addEventListener("securitypolicyviolation", (event) => {
        if (
          (event.disposition === "report" || event.disposition === "enforce") &&
          /^[a-z-]{1,64}$/.test(event.effectiveDirective)
        ) {
          const directive = event.effectiveDirective;
          counts[directive] = (counts[directive] ?? 0) + 1;
        }
      });
    });

    page.on("pageerror", (error) => {
      pageErrors.push(error.message);
    });

    const response = await page.goto(route.path, {
      waitUntil: "load",
    });

    expect(
      response,
      `No document response was received for ${route.path}`,
    ).not.toBeNull();

    expect(
      response?.status(),
      `${route.path} returned HTTP ${response?.status()}`,
    ).toBeLessThan(400);

    if (response) {
      const headers = response.headers();
      expectBaselineSecurityHeaders(headers);
      // Presentation must be able to embed the frontend cross-origin.
      expect(headers["x-frame-options"]).toBeUndefined();
    }

    await expect(page.locator("main")).toBeVisible();

    await expect(page.locator("body")).not.toContainText(
      "Application error: a client-side exception has occurred",
    );

    const counts = await page.evaluate(() => {
      const state = window as Window & {
        __protiCspCounts?: Record<string, number>;
      };
      return state.__protiCspCounts ?? {};
    });
    await testInfo.attach("csp-violation-directives", {
      body: JSON.stringify(counts, null, 2),
      contentType: "application/json",
    });
    // Report-only remains observational; enforced violations during ordinary
    // document loads must be investigated before release.
    if (enforce)
      expect(counts, "Unexpected CSP violations during page load").toEqual({});

    expect(
      pageErrors,
      `Browser page errors were reported while loading ${route.path}`,
    ).toEqual([]);
  });
}
