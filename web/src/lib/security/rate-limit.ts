import "server-only";

import { createHmac, randomBytes } from "node:crypto";
import { isIP } from "node:net";

// Independent fixed windows per endpoint/method. These are local resource
// budgets, not global quotas or guarantees of unique users.
export const API_RATE_POLICIES = {
  formSubmit: { perClient: 10, perProcess: 120 },
  pollVote: { perClient: 20, perProcess: 240 },
  pollStatus: { perClient: 120, perProcess: 1200 },
  search: { perClient: 60, perProcess: 600 },
  cspReport: { perClient: 30, perProcess: 300 },
} as const;

export type ApiRatePolicy = keyof typeof API_RATE_POLICIES;
export const API_RATE_WINDOW_MS = 60_000;
const MAX_CLIENTS_PER_POLICY = 512;

type Window = {
  expiresAt: number;
  accepted: number;
  clients: Map<string, number>;
  key: Buffer;
};

/** Trust only the Vercel-managed ingress header on an actual Vercel deployment.
 * Elsewhere, a Request provides no authenticated peer address. No fallback to
 * user-controlled forwarding headers, cookies, or user agents is permitted.
 */
function clientAddress(headers: Headers): string | null {
  if (process.env.VERCEL !== "1") return null;
  const value = headers.get("x-vercel-forwarded-for");
  if (!value || value.length > 45 || value.includes("%")) return null;
  const family = isIP(value);
  if (family === 4) return value;
  if (family !== 6) return null;
  // Collapse alternate spellings of the same IPv6 address (including mapped IPv4).
  const canonical = new URL(`http://[${value}]/`).hostname.slice(1, -1);
  const mapped = /^::ffff:([0-9a-f]{1,4}):([0-9a-f]{1,4})$/.exec(canonical);
  if (mapped) {
    const high = parseInt(mapped[1], 16);
    const low = parseInt(mapped[2], 16);
    return [high >> 8, high & 255, low >> 8, low & 255].join(".");
  }
  return canonical;
}

function limited(expiresAt: number, now: number): Response {
  return Response.json(
    { error: "Too many requests. Please try again later." },
    {
      status: 429,
      headers: {
        "Cache-Control": "no-store",
        "Retry-After": String(Math.max(1, Math.ceil((expiresAt - now) / 1000))),
      },
    },
  );
}

/** Synchronous check-and-consume; no await between reads and writes. A fresh
 * window drops all old counters and rotates the ephemeral HMAC key. No timer,
 * network I/O, raw IP storage or configuration secrets are needed.
 */
export function createApiRateLimiter(nowMs = () => performance.now()) {
  const windows = new Map<ApiRatePolicy, Window>();

  return (policy: ApiRatePolicy, request: Request): Response | null => {
    const now = nowMs();
    const limits = API_RATE_POLICIES[policy];
    let window = windows.get(policy);
    if (!window || now >= window.expiresAt) {
      window = {
        expiresAt: now + API_RATE_WINDOW_MS,
        accepted: 0,
        clients: new Map(),
        key: randomBytes(32),
      };
      windows.set(policy, window);
    }

    if (window.accepted >= limits.perProcess) {
      return limited(window.expiresAt, now);
    }

    const address = clientAddress(request.headers);
    if (address) {
      const digest = createHmac("sha256", window.key)
        .update(address)
        .digest("hex");
      const count = window.clients.get(digest);
      // Never evict a live counter to make room for a new identity: that would
      // allow address churn to reset an existing client's quota.
      if (
        count === undefined &&
        window.clients.size >= MAX_CLIENTS_PER_POLICY
      ) {
        return limited(window.expiresAt, now);
      }
      if ((count ?? 0) >= limits.perClient) {
        return limited(window.expiresAt, now);
      }
      window.clients.set(digest, (count ?? 0) + 1);
    }

    // Missing/untrusted identity still consumes the aggregate budget. No shared
    // low per-IP quota for local dev or generic self-hosted deployments.
    window.accepted += 1;
    return null;
  };
}

export const limitApiRequest = createApiRateLimiter();
