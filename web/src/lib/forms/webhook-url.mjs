/** The same URL policy applies during configuration and immediately before delivery. */
export function parseFormWebhookUrl(value, { allowLocalHttp = false } = {}) {
  const raw = value.trim();
  if (
    !raw ||
    /[\\#]/.test(raw) ||
    Array.from(raw).some((character) => {
      const code = character.charCodeAt(0);
      return code <= 32 || code === 127;
    })
  )
    return null;

  let url;
  try {
    url = new URL(raw);
  } catch {
    return null;
  }

  const localDevelopment =
    allowLocalHttp &&
    url.protocol === "http:" &&
    ["localhost", "127.0.0.1"].includes(url.hostname);

  if (
    (url.protocol !== "https:" && !localDevelopment) ||
    !/^https?:\/\/[^/]/i.test(raw) ||
    url.username ||
    url.password
  ) {
    return null;
  }
  return url;
}
