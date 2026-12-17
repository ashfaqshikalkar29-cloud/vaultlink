/**
 * Strictly validates an internal post-auth redirect target to prevent open redirects.
 * Allows only relative paths starting with a single '/' and preserving nested query params
 * (e.g. '/r/VL-8F3K9A?claim=1'). Rejects '//', '\', protocols, control chars, and '/login'.
 */
export function sanitizeNextPath(
  rawNext: string | string[] | null | undefined,
  fallback = "/dashboard"
): string {
  const safeFallback =
    fallback.startsWith("/") && !fallback.startsWith("//")
      ? fallback
      : "/dashboard";

  const raw = Array.isArray(rawNext) ? rawNext[0] : rawNext;
  if (typeof raw !== "string") return safeFallback;

  const trimmed = raw.trim();
  if (!trimmed) return safeFallback;

  // Reject control characters, backslashes, or protocol-relative / non-root paths
  if (/[\u0000-\u001f\u007f\\]/.test(trimmed)) {
    return safeFallback;
  }
  if (!trimmed.startsWith("/") || trimmed.startsWith("//")) {
    return safeFallback;
  }

  try {
    const parsed = new URL(trimmed, "https://vaultlink.internal");
    if (parsed.origin !== "https://vaultlink.internal") {
      return safeFallback;
    }
    const normalizedPath = `${parsed.pathname}${parsed.search}${parsed.hash}`;
    const lowerPathname = parsed.pathname.toLowerCase();
    if (
      lowerPathname === "/login" ||
      lowerPathname.startsWith("/login/")
    ) {
      return safeFallback;
    }
    return normalizedPath;
  } catch {
    return safeFallback;
  }
}
