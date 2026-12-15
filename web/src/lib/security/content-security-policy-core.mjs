import { normalizeRequestHost } from "./request-host-core.mjs";

export const CSP_REPORT_PATH = "/api/csp-report";
export const CSP_ENFORCED_HEADER = "Content-Security-Policy";
export const CSP_REPORT_ONLY_HEADER = "Content-Security-Policy-Report-Only";

const EXTENDABLE_DIRECTIVES = [
  "script-src",
  "style-src",
  "img-src",
  "font-src",
  "connect-src",
  "frame-src",
  "frame-ancestors",
  "media-src",
  "worker-src",
];

/** Only exact HTTP(S) origins, not arbitrary CSP source expressions. */
function parseOrigin(value, allowLocalHttp) {
  if (
    typeof value !== "string" ||
    value.length > 512 ||
    /[^\x20-\x7e]/.test(value)
  )
    return null;
  const match = /^(https?):\/\/([a-zA-Z0-9.-]+(?::[0-9]{1,5})?)\/?$/.exec(
    value.trim(),
  );
  if (!match) return null;
  const [, scheme, authority] = match;
  const normalized = normalizeRequestHost(authority);
  if (!normalized) return null;
  const local =
    normalized.hostname === "localhost" || normalized.hostname === "127.0.0.1";
  if (scheme !== "https" && !(allowLocalHttp && local)) return null;
  return new URL(`${scheme}://${normalized.host}`).origin;
}

function readOrigins(raw, development) {
  if (!raw?.trim()) return {};
  const invalid = () =>
    new Error(
      "Invalid PROTI_CSP_ALLOWED_ORIGINS: expected a JSON object of supported directives and exact origins.",
    );
  if (raw.length > 4096) throw invalid();
  let parsed;
  try {
    parsed = JSON.parse(raw);
  } catch {
    throw invalid();
  }
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed))
    throw invalid();
  const result = {};
  for (const [key, values] of Object.entries(parsed)) {
    if (!EXTENDABLE_DIRECTIVES.includes(key) || !Array.isArray(values)) {
      throw invalid();
    }
    const directive = key;
    const origins = [];
    for (const value of values) {
      // An explicitly configured local Studio also supports local next start builds.
      const origin = parseOrigin(
        value,
        development || directive === "frame-ancestors",
      );
      if (!origin) throw invalid();
      origins.push(origin);
    }
    result[directive] = origins;
  }
  return result;
}

/** Static, compatibility-oriented policy. Never accepts request/CMS input. */
export function buildContentSecurityPolicy(options = {}) {
  const development = options.development === true;
  const projectId = options.projectId?.trim();
  if (projectId && !/^[a-z0-9]{1,63}$/.test(projectId)) {
    throw new Error("Invalid NEXT_SANITY_PROJECT_ID for CSP.");
  }
  const studioUrl =
    options.studioUrl?.trim() ||
    (development ? "http://localhost:3333" : undefined);
  const studioOrigin = studioUrl ? parseOrigin(studioUrl, true) : null;
  if (studioUrl && !studioOrigin)
    throw new Error(
      "Invalid NEXT_SANITY_STUDIO_URL for CSP: expected an exact HTTPS or local HTTP origin.",
    );

  const extras = readOrigins(options.allowedOrigins, development);
  const sanityConnections = projectId
    ? [
        `https://${projectId}.api.sanity.io`,
        `https://${projectId}.apicdn.sanity.io`,
      ]
    : [];
  const directives = {
    "default-src": ["'self'"],
    "script-src": [
      "'self'",
      "'unsafe-inline'",
      ...(development ? ["'unsafe-eval'"] : []),
    ],
    "style-src": ["'self'", "'unsafe-inline'"],
    "img-src": ["'self'", "data:", "blob:", "https://cdn.sanity.io"],
    "font-src": ["'self'"],
    "connect-src": [
      "'self'",
      ...sanityConnections,
      ...(development ? ["ws://localhost:*", "ws://127.0.0.1:*"] : []),
    ],
    "frame-src": ["'self'"],
    "frame-ancestors": ["'self'", ...(studioOrigin ? [studioOrigin] : [])],
    "media-src": ["'self'", "blob:", "https://cdn.sanity.io"],
    "worker-src": ["'self'", "blob:"],
    "object-src": ["'none'"],
    "base-uri": ["'self'"],
    "form-action": ["'self'"],
    "report-uri": [CSP_REPORT_PATH],
  };
  for (const directive of EXTENDABLE_DIRECTIVES) {
    directives[directive].push(...(extras[directive] ?? []));
  }
  const policy = Object.entries(directives)
    .map(
      ([directive, sources]) =>
        `${directive} ${[...new Set(sources)].join(" ")}`,
    )
    .join("; ");
  if (policy.length > 6000)
    throw new Error("CSP exceeds the 6000-character policy limit.");
  return policy;
}

/** Unset or blank is safe for development and tests; production builds enforce. */
export function resolveCspMode(env) {
  const mode = env.PROTI_CSP_MODE;
  if (!mode?.trim())
    return env.NODE_ENV === "production" ? "enforce" : "report-only";
  if (mode === "report-only" || mode === "enforce") return mode;
  throw new Error("Invalid PROTI_CSP_MODE: expected report-only or enforce.");
}

/** Select one header at build time. Both modes use the same policy and receiver. */
export function getCspHeader(env) {
  const mode = resolveCspMode(env);
  return {
    key: mode === "enforce" ? CSP_ENFORCED_HEADER : CSP_REPORT_ONLY_HEADER,
    value: buildContentSecurityPolicy({
      development: env.NODE_ENV === "development",
      projectId: env.NEXT_SANITY_PROJECT_ID,
      studioUrl: env.NEXT_SANITY_STUDIO_URL,
      allowedOrigins: env.PROTI_CSP_ALLOWED_ORIGINS,
    }),
  };
}
