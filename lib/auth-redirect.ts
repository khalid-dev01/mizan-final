/**
 * Open-redirect protection for the OAuth / recovery callback.
 * Only same-origin, relative paths that start with a single "/" are accepted.
 */
export const DEFAULT_NEXT_PATH = "/hub";

export function sanitizeNextPath(
  raw: string | null | undefined,
  fallback: string = DEFAULT_NEXT_PATH,
): string {
  if (typeof raw !== "string") return fallback;
  const value = raw.trim();
  if (!value.startsWith("/")) return fallback;
  if (value.startsWith("//")) return fallback;
  if (value.includes("\\")) return fallback;
  if (/[\u0000-\u001f\u007f]/.test(value)) return fallback;
  if (/^\/auth\/callback/i.test(value)) return fallback;

  let decoded = value;
  try {
    decoded = decodeURIComponent(value);
  } catch {
    return fallback;
  }
  if (!decoded.startsWith("/") || decoded.startsWith("//")) return fallback;
  if (decoded.includes("\\")) return fallback;
  if (/^[a-z][a-z0-9+.-]*:/i.test(decoded)) return fallback;
  if (decoded.startsWith("//")) return fallback;
  if (/^\/auth\/callback/i.test(decoded)) return fallback;

  try {
    const base = "https://mizan.local";
    const resolved = new URL(value, base);
    if (resolved.origin !== base) return fallback;
  } catch {
    return fallback;
  }

  return value;
}
