#!/usr/bin/env node
/** Local-only production build + public response audit with synthetic credentials. */
import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createRequire } from "node:module";
import { spawn, spawnSync } from "node:child_process";
import net from "node:net";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const web = path.join(root, "web");
const prefix = "proti-secret-canary-";
// Fixed, conspicuously fake ASCII markers; not actual Sanity credentials.
export const syntheticCredentials = Object.freeze({
  SANITY_API_READ_TOKEN: `${prefix}preview-reader`,
  SANITY_API_WRITE_TOKEN: `${prefix}poll-writer`,
  SANITY_API_SEED_TOKEN: `${prefix}seed-writer`,
  SANITY_REVALIDATE_SECRET: `${prefix}revalidate`,
  FORM_WEBHOOK_URL: `https://${prefix}default-url.invalid/`,
  FORM_WEBHOOK_SECRET: `${prefix}default-form-secret`,
  FORM_WEBHOOK_DESTINATIONS: JSON.stringify({
    example: {
      url: `https://${prefix}named-url.invalid/`,
      secret: `${prefix}named-form-secret`,
    },
  }),
  POLL_VISITOR_SECRET: `${prefix}poll-visitor-0123456789`,
});

export function assertNoCanary(value, location) {
  const bytes = Buffer.isBuffer(value) ? value : Buffer.from(value);
  if (bytes.includes(Buffer.from(prefix))) {
    // Never print the matched contents, even if the fixture changes later.
    throw new Error(`Synthetic credential marker found in ${location}.`);
  }
}

async function scanDirectory(dir, include, optional = false) {
  let entries;
  try {
    entries = await fs.readdir(dir, { withFileTypes: true });
  } catch (error) {
    if (optional && error.code === "ENOENT") return 0;
    throw error;
  }
  let count = 0;
  for (const entry of entries) {
    const absolute = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      count += await scanDirectory(absolute, include);
    } else if (entry.isFile() && include(entry.name)) {
      assertNoCanary(await fs.readFile(absolute), "public build artifact");
      count++;
    } else if (entry.isSymbolicLink()) {
      // Do not silently skip a public symlink that might serve a secret.
      throw new Error("Unexpected symbolic link in public artifact scan.");
    }
  }
  return count;
}

export async function scanPublicArtifacts(webDirectory) {
  const staticCount = await scanDirectory(
    path.join(webDirectory, ".next/static"),
    () => true,
  );
  if (staticCount === 0)
    throw new Error("No Next.js public static artifacts found.");
  const publicCount = await scanDirectory(
    path.join(webDirectory, "public"),
    () => true,
    true,
  );
  const prerenderCount = await scanDirectory(
    path.join(webDirectory, ".next/server/app"),
    (name) => /\.(?:html|rsc|body|meta)$/.test(name),
    true,
  );
  return { staticCount, publicCount, prerenderCount };
}

// Next validates the RSC cache key independently of the RSC header. The
// header-only probe has an empty key; permit one narrowly scoped correction
// if a future framework version computes a different key.
function rscRedirectTarget(response, current) {
  if (response.status !== 307) return null;
  const location = response.headers.get("location");
  if (!location) return null;
  let target;
  try {
    target = new URL(location, current);
  } catch {
    return null;
  }
  const params = [...target.searchParams];
  if (
    target.origin !== current.origin ||
    target.pathname !== current.pathname ||
    target.username ||
    target.password ||
    target.hash ||
    target.href === current.href ||
    params.length !== 1 ||
    params[0][0] !== "_rsc" ||
    !/^[A-Za-z0-9_-]{0,128}$/.test(params[0][1])
  )
    return null;
  return target;
}

function transportFailure(kind, error) {
  const code = error?.cause?.code ?? error?.code;
  const knownCodes = [
    "ECONNREFUSED",
    "ECONNRESET",
    "ENOTFOUND",
    "EAI_AGAIN",
    "ETIMEDOUT",
    "UND_ERR_SOCKET",
    "UND_ERR_CONNECT_TIMEOUT",
    "UND_ERR_HEADERS_TIMEOUT",
    "UND_ERR_BODY_TIMEOUT",
  ];
  const reason =
    error?.name === "TimeoutError" || error?.name === "AbortError"
      ? "request timed out"
      : knownCodes.includes(code)
        ? code
        : "network or stream error";
  return new Error(
    `Published ${kind} request failed (${reason}). Check the local audit server and CMS connectivity.`,
  );
}

export async function checkPublicResponses(baseUrl, routes, request = fetch) {
  for (const route of routes) {
    if (!/^\/(?!\/)[^\\?#\s]*$/.test(route)) {
      throw new Error("Provide local pathnames beginning with a single slash.");
    }
    for (const rsc of [false, true]) {
      const kind = rsc ? "RSC" : "HTML";
      let url = new URL(route, baseUrl);
      if (rsc) url.searchParams.set("_rsc", "");
      const signal = AbortSignal.timeout(20_000);
      for (let attempt = 0; ; attempt++) {
        let response;
        try {
          response = await request(url, {
            headers: rsc ? { RSC: "1" } : { Accept: "text/html" },
            redirect: "manual",
            signal,
          });
        } catch (error) {
          throw transportFailure(kind, error);
        }
        for (const [name, value] of response.headers) {
          assertNoCanary(name, "public response header");
          assertNoCanary(value, "public response header");
        }
        let bytes;
        try {
          bytes = Buffer.from(await response.arrayBuffer());
        } catch (error) {
          throw transportFailure(kind, error);
        }
        assertNoCanary(
          bytes,
          rsc ? "published RSC response" : "published HTML response",
        );
        if (response.status >= 300 && response.status < 400) {
          const target =
            rsc && attempt === 0 ? rscRedirectTarget(response, url) : null;
          if (!target)
            throw new Error(
              `Unexpected published ${kind} redirect (HTTP ${response.status}); audit stopped without following it.`,
            );
          url = target;
          continue;
        }
        const expectedType = rsc ? "text/x-component" : "text/html";
        if (
          response.status !== 200 ||
          !response.headers.get("content-type")?.includes(expectedType) ||
          bytes.length === 0
        ) {
          throw new Error(
            `Expected a successful published ${kind} response (HTTP ${response.status}); check the configured local Site and route.`,
          );
        }
        break;
      }
    }
  }
}

async function freePort() {
  const server = net.createServer();
  await new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(0, "localhost", resolve);
  });
  const port = server.address().port;
  await new Promise((resolve, reject) =>
    server.close((error) => (error ? reject(error) : resolve())),
  );
  return port;
}

async function run(routes) {
  // Reject malformed routes before building or starting anything.
  for (const route of routes) {
    if (!/^\/(?!\/)[^\\?#\s]*$/.test(route))
      throw new Error("Provide local pathnames beginning with a single slash.");
  }
  const env = {
    ...process.env,
    ...syntheticCredentials,
    NODE_ENV: "production",
    PROTI_VISUAL_FIXTURES: "0",
    PROTI_CSP_MODE: "enforce",
  };
  const require = createRequire(path.join(web, "package.json"));
  const next = require.resolve("next/dist/bin/next");
  console.log(
    "Building locally with synthetic credentials. This replaces web/.next; never deploy this build.",
  );
  const build = spawnSync(process.execPath, [next, "build"], {
    cwd: web,
    env,
    stdio: "inherit",
  });
  if (build.error || build.status !== 0)
    throw new Error("Synthetic credential build failed.");
  const counts = await scanPublicArtifacts(web);
  console.log(
    `Public artifact scan passed (${counts.staticCount} static, ${counts.publicCount} public, ${counts.prerenderCount} prerendered files).`,
  );
  const port = await freePort();
  const baseUrl = `http://localhost:${port}`;
  const child = spawn(
    process.execPath,
    [next, "start", "--hostname", "localhost", "--port", String(port)],
    { cwd: web, env, stdio: "inherit" },
  );
  let spawnFailed = false;
  child.on("error", () => {
    spawnFailed = true;
  });
  try {
    let ready = false;
    for (let i = 0; i < 60; i++) {
      if (spawnFailed || child.exitCode !== null || child.signalCode !== null)
        throw new Error("Synthetic credential server failed to start.");
      try {
        const response = await fetch(`${baseUrl}/api/health`, {
          signal: AbortSignal.timeout(1000),
          redirect: "error",
        });
        await response.body?.cancel();
        if (response.ok) {
          ready = true;
          break;
        }
      } catch {
        /* wait for server */
      }
      await new Promise((resolve) => setTimeout(resolve, 500));
    }
    if (!ready)
      throw new Error("Synthetic credential server did not become ready.");
    console.log(
      "Local audit server ready; checking published HTML and RSC responses.",
    );
    await checkPublicResponses(baseUrl, routes);
    console.log(
      `Published HTML and RSC scan passed (${routes.length} route(s)).`,
    );
  } finally {
    child.kill();
  }
  console.log(
    "Rebuild Web with normal configuration before further testing or deployment.",
  );
}

if (
  process.argv[1] &&
  path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)
) {
  try {
    const args = process.argv.slice(2);
    if (args.includes("--help")) {
      console.log(
        "Usage: node scripts/proti-secret-exposure.mjs [local pathname ...]\nBuilds and tests locally with synthetic credentials; replaces web/.next. Default route: /.",
      );
    } else {
      await run(args.length ? args : ["/"]);
    }
  } catch (error) {
    console.error(
      error instanceof Error ? error.message : "Secret exposure audit failed.",
    );
    console.error(
      "If a synthetic build was started, rebuild Web with normal configuration before further testing or deployment.",
    );
    process.exitCode = 1;
  }
}
