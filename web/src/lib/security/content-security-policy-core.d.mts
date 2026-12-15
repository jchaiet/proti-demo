export const CSP_REPORT_PATH: "/api/csp-report";
export const CSP_ENFORCED_HEADER: "Content-Security-Policy";
export const CSP_REPORT_ONLY_HEADER: "Content-Security-Policy-Report-Only";
export type CspMode = "report-only" | "enforce";
export interface CspOptions {
  development?: boolean;
  projectId?: string;
  studioUrl?: string;
  allowedOrigins?: string;
}
export function buildContentSecurityPolicy(options?: CspOptions): string;
export function resolveCspMode(
  env: Record<string, string | undefined>,
): CspMode;
export function getCspHeader(env: Record<string, string | undefined>): {
  key: typeof CSP_ENFORCED_HEADER | typeof CSP_REPORT_ONLY_HEADER;
  value: string;
};
