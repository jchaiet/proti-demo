/** Browser reports are untrusted telemetry, never evidence of an attack. */
export const MAX_CSP_REPORT_BYTES = 16 * 1024;
export const MAX_CSP_REPORTS = 16;

const directives = new Set([
  "default-src",
  "script-src",
  "script-src-elem",
  "script-src-attr",
  "style-src",
  "style-src-elem",
  "style-src-attr",
  "img-src",
  "font-src",
  "connect-src",
  "frame-src",
  "frame-ancestors",
  "media-src",
  "worker-src",
  "object-src",
  "base-uri",
  "form-action",
  "child-src",
  "manifest-src",
  "sandbox",
  "require-trusted-types-for",
  "trusted-types",
]);

export interface CspViolation {
  directive: string;
  blockedOrigin: string;
  disposition: "report" | "enforce" | "unknown";
}

function record(value: unknown): Record<string, unknown> | null {
  return value !== null && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

function blockedOrigin(value: unknown): string {
  if (typeof value !== "string" || value.length > 2048) return "unknown";
  if (["inline", "eval", "wasm-eval", "self"].includes(value)) return value;
  if (["data", "blob", "about", "file"].includes(value)) return `${value}:`;
  // Never retain data/blob contents, extension identifiers, or file paths.
  if (/^(data|blob|about|file|moz-extension|chrome-extension):/i.test(value)) {
    const scheme = value.slice(0, value.indexOf(":")).toLowerCase();
    return scheme === "moz-extension" || scheme === "chrome-extension"
      ? "extension:"
      : `${scheme}:`;
  }
  try {
    const url = new URL(value);
    if (
      (url.protocol === "https:" || url.protocol === "http:") &&
      !url.username &&
      !url.password &&
      url.origin.length <= 300
    ) {
      return url.origin;
    }
  } catch {
    // A missing or opaque blocked URI is valid browser behavior.
  }
  return "unknown";
}

function violation(body: unknown, modern: boolean): CspViolation | null {
  const value = record(body);
  if (!value) return null;
  // Older report-uri implementations may only supply violated-directive.
  const rawDirective = modern
    ? value.effectiveDirective
    : (value["effective-directive"] ??
      (typeof value["violated-directive"] === "string"
        ? value["violated-directive"].split(/\s+/)[0]
        : undefined));
  if (typeof rawDirective !== "string" || !/^[a-z-]{1,64}$/.test(rawDirective))
    return null;
  const disposition = value.disposition;
  if (
    disposition !== undefined &&
    disposition !== "report" &&
    disposition !== "enforce"
  )
    return null;
  const blocked = modern ? value.blockedURL : value["blocked-uri"];
  if (blocked !== undefined && typeof blocked !== "string") return null;
  return {
    directive: directives.has(rawDirective) ? rawDirective : "other",
    blockedOrigin: blockedOrigin(blocked),
    disposition: disposition ?? "unknown",
  };
}

/** Accept the legacy envelope or a bounded Reporting API CSP-only batch. */
export function parseCspReports(
  payload: unknown,
  mediaType: string,
): CspViolation[] | null {
  if (mediaType === "application/csp-report") {
    const parsed = violation(record(payload)?.["csp-report"], false);
    return parsed ? [parsed] : null;
  }
  if (
    mediaType !== "application/reports+json" ||
    !Array.isArray(payload) ||
    payload.length === 0 ||
    payload.length > MAX_CSP_REPORTS
  )
    return null;
  const violations: CspViolation[] = [];
  for (const report of payload) {
    const envelope = record(report);
    if (envelope?.type !== "csp-violation") return null;
    const parsed = violation(envelope.body, true);
    if (!parsed) return null;
    violations.push(parsed);
  }
  return violations;
}

// A local logging budget, not a distributed request rate limit. No unbounded
// IP/origin map, no per-rejection logging, and no persistent report storage.
const LOG_WINDOW_MS = 60_000;
const MAX_LOGS_PER_WINDOW = 10;
let windowStart = 0;
let logCount = 0;

export function logCspViolations(violations: CspViolation[]): void {
  if (process.env.PROTI_CSP_REPORT_LOGGING !== "1") return;
  const now = Date.now();
  if (now < windowStart || now - windowStart >= LOG_WINDOW_MS) {
    windowStart = now;
    logCount = 0;
  }
  if (logCount >= MAX_LOGS_PER_WINDOW) return;
  logCount++;
  // Explicitly select fields; never serialize the original request or headers.
  console.info(
    JSON.stringify({
      source: "proti.csp",
      event: "violation",
      violations: violations.map(
        ({ directive, blockedOrigin, disposition }) => ({
          directive,
          blockedOrigin,
          disposition,
        }),
      ),
    }),
  );
}
