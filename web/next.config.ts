import type { NextConfig } from "next";

import { getCspHeader } from "./src/lib/security/content-security-policy";

/** Baseline headers; CSP permits only configured Studio framing origins.
 * HSTS is managed by the HTTPS ingress; CSP mode is selected at build time.
 */
const securityHeaders = [
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  {
    key: "Permissions-Policy",
    value: "camera=(), microphone=(), geolocation=()",
  },
];

const nextConfig: NextConfig = {
  devIndicators: false,
  poweredByHeader: false,

  async headers() {
    return [
      {
        source: "/:path*",
        headers: [...securityHeaders, getCspHeader(process.env)],
      },
      {
        source: "/api/draft-mode/:path*",
        headers: [
          { key: "Cache-Control", value: "private, no-store" },
          { key: "Referrer-Policy", value: "no-referrer" },
        ],
      },
    ];
  },
};

export default nextConfig;
