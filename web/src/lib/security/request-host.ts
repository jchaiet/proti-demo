/**
 * The validated HTTP authority and its port-free hostname. Keep explicit
 * ports for legacy Site domain entries, even when they are default ports.
 */
export interface RequestHost {
  host: string;
  hostname: string;
}

import { normalizeRequestHost } from "./request-host-core.mjs";
export { normalizeRequestHost } from "./request-host-core.mjs";

/**
 * Use Host exclusively. Vercel documents X-Forwarded-Host as identical to Host;
 * other ingress proxies must preserve/validate the external Host before
 * forwarding. Never select a different Site from a caller-supplied forwarded
 * header, nor fall back to it if Host is missing or invalid.
 */
export function getRequestHost(headers: Pick<Headers, "get">): string | null {
  return normalizeRequestHost(headers.get("host"))?.host ?? null;
}
