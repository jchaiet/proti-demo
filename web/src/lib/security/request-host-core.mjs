/**
 * Accept a single HTTP Host authority, not a URL or a forwarded-host list.
 * A valid authority is NOT proof that a Site owns it: Site lookup must still
 * match an explicitly configured domain.
 */
export function normalizeRequestHost(value) {
  if (!value || value.length > 512 || /[^\x20-\x7e]/.test(value)) {
    return null;
  }

  const raw = value.trim().toLowerCase();
  const match = /^(\[[0-9a-f:.]+\]|[a-z0-9.-]+)(?::([0-9]{1,5}))?$/.exec(raw);
  if (!match) return null;

  const [, authority, port] = match;
  if (port !== undefined && (Number(port) < 1 || Number(port) > 65535)) {
    return null;
  }

  let hostname;
  if (authority.startsWith("[")) {
    // URL validates IPv6 and returns the canonical, bracketed hostname.
    try {
      hostname = new URL(`http://${authority}`).hostname;
    } catch {
      return null;
    }
  } else {
    // A single terminal DNS dot is equivalent to the unqualified spelling.
    hostname = authority.replace(/\.$/, "");
    if (
      !hostname ||
      hostname.length > 253 ||
      hostname
        .split(".")
        .some((label) => !/^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(label))
    ) {
      return null;
    }

    // Reject ambiguous numeric aliases (e.g. shortened or hexadecimal IPv4)
    // instead of letting different URL parsers select different hosts.
    try {
      if (new URL(`http://${hostname}`).hostname !== hostname) return null;
    } catch {
      return null;
    }
  }

  return {
    host: port === undefined ? hostname : `${hostname}:${Number(port)}`,
    hostname,
  };
}
