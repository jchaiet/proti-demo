/** Test-only API substitution. Never forward a real credential to an override. */
export class SanityApiConfigurationError extends Error {}

export function getSanityApiBaseUrl(projectId, token, env = process.env) {
  const override = env.PROTI_SANITY_API_BASE_URL?.trim();
  if (!override) {
    if (typeof projectId !== "string" || !/^[a-z0-9]+$/i.test(projectId)) {
      throw new SanityApiConfigurationError("Invalid Sanity project ID.");
    }
    return `https://${projectId}.api.sanity.io`;
  }
  if (env.NODE_ENV !== "test") {
    throw new SanityApiConfigurationError(
      "PROTI_SANITY_API_BASE_URL is allowed only in test mode.",
    );
  }
  // Numeric loopback only, no DNS, paths, userinfo, query, or fragments.
  const match = /^http:\/\/127\.0\.0\.1:([1-9][0-9]{0,4})\/?$/.exec(override);
  if (!match || Number(match[1]) > 65535) {
    throw new SanityApiConfigurationError(
      "Test Sanity API override must be a loopback HTTP origin with an explicit port.",
    );
  }
  if (token && !/^proti-fixture-[a-z0-9-]+$/.test(token)) {
    throw new SanityApiConfigurationError(
      "Test Sanity API override requires a synthetic fixture credential or anonymous access.",
    );
  }
  return `http://127.0.0.1:${match[1]}`;
}
