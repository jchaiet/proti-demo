// Shared implementation is also used by the offline Node preflight.
export {
  CSP_REPORT_PATH,
  CSP_ENFORCED_HEADER,
  CSP_REPORT_ONLY_HEADER,
  buildContentSecurityPolicy,
  resolveCspMode,
  getCspHeader,
} from "./content-security-policy-core.mjs";
export type { CspMode } from "./content-security-policy-core.mjs";
