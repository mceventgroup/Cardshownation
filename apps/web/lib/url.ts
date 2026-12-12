const MAX_EXTERNAL_URL_LENGTH = 2048;

const ALLOWED_EXTERNAL_PROTOCOLS = new Set(["http:", "https:"]);

export function normalizeExternalUrl(value: string | null | undefined) {
  if (typeof value !== "string") {
    return null;
  }

  const trimmed = value.trim();
  if (!trimmed || trimmed.length > MAX_EXTERNAL_URL_LENGTH) {
    return null;
  }

  const candidate = /^[a-zA-Z][a-zA-Z\d+\-.]*:/.test(trimmed)
    ? trimmed
    : `https://${trimmed}`;

  try {
    const url = new URL(candidate);
    if (!ALLOWED_EXTERNAL_PROTOCOLS.has(url.protocol) || url.username || url.password) {
      return null;
    }

    return url.toString();
  } catch {
    return null;
  }
}

export function sanitizeLocalRedirectTarget(value: unknown, fallback = "/admin") {
  if (typeof value !== "string") {
    return fallback;
  }

  const trimmed = value.trim();
  if (!trimmed.startsWith("/") || trimmed.startsWith("//") || trimmed.includes("\\")) {
    return fallback;
  }

  // Validate the browser's normalized path before passing it to a redirect.
  if (Array.from(trimmed).some((char) => char.charCodeAt(0) < 32 || char.charCodeAt(0) === 127)) {
    return fallback;
  }
  const base = "https://local.invalid";
  try {
    const url = new URL(trimmed, base);
    if (url.origin !== base || url.pathname.startsWith("//") ||
        url.pathname.startsWith("/admin/login") || /%2f|%5c/i.test(url.pathname)) {
      return fallback;
    }
    return url.pathname + url.search + url.hash;
  } catch {
    return fallback;
  }
}
