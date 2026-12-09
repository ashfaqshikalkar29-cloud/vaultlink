import dns from "node:dns/promises";
import net from "node:net";

const BLOCKED_SHORTENER_DOMAINS = new Set([
  "bit.ly",
  "tinyurl.com",
  "short.io",
  "t.ly",
  "rb.gy",
  "cutt.ly",
  "is.gd",
  "rebrand.ly",
  "ow.ly",
]);

const BROWSER_USER_AGENT =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";

const PROBE_TIMEOUT_MS = 6000;
const MAX_REDIRECTS = 3;

export interface LiveUrlCheckResult {
  ok: boolean;
  normalizedUrl?: string;
  domain?: string;
  statusCode?: number;
  verifiedAt?: string;
  error?: string;
  httpStatus?: 400 | 422;
}

function normalizeHostname(hostname: string): string {
  return hostname.replace(/^\[|\]$/g, "").replace(/^www\./i, "").toLowerCase();
}

function isBlockedShortener(domain: string): boolean {
  for (const shortener of BLOCKED_SHORTENER_DOMAINS) {
    if (domain === shortener || domain.endsWith(`.${shortener}`)) {
      return true;
    }
  }
  return false;
}

function isPrivateOrLoopbackIp(ip: string): boolean {
  const normalized = ip.toLowerCase();

  // Unwrap IPv4-mapped IPv6 addresses like ::ffff:127.0.0.1
  if (normalized.startsWith("::ffff:")) {
    const mappedV4 = normalized.slice(7);
    if (net.isIPv4(mappedV4)) {
      return isPrivateOrLoopbackIp(mappedV4);
    }
  }

  if (net.isIPv4(normalized)) {
    const parts = normalized.split(".").map((p) => Number.parseInt(p, 10));
    if (parts.length !== 4 || parts.some((p) => !Number.isFinite(p))) {
      return true;
    }
    const [a, b] = parts;
    if (a === 0) return true; // 0.0.0.0/8
    if (a === 10) return true; // 10.0.0.0/8
    if (a === 127) return true; // 127.0.0.0/8
    if (a === 169 && b === 254) return true; // 169.254.0.0/16
    if (a === 172 && b >= 16 && b <= 31) return true; // 172.16.0.0/12
    if (a === 192 && b === 168) return true; // 192.168.0.0/16
    if (a === 100 && b >= 64 && b <= 127) return true; // CGNAT 100.64.0.0/10
    return false;
  }

  if (net.isIPv6(normalized)) {
    if (normalized === "::1" || normalized === "::") return true;
    if (normalized.startsWith("fe80:")) return true; // Link-local
    if (normalized.startsWith("fc") || normalized.startsWith("fd")) return true; // ULA fc00::/7
    return false;
  }

  return true;
}

async function validateSingleHopUrl(
  rawUrl: string
): Promise<{
  ok: boolean;
  parsed?: URL;
  domain?: string;
  error?: string;
  httpStatus?: 400 | 422;
}> {
  const trimmed = rawUrl.trim();
  if (!trimmed.toLowerCase().startsWith("https://")) {
    return {
      ok: false,
      error: "Target URL must begin with https://",
      httpStatus: 400,
    };
  }

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return {
      ok: false,
      error: "Enter a valid https:// URL",
      httpStatus: 400,
    };
  }

  if (parsed.protocol !== "https:") {
    return {
      ok: false,
      error: "Only HTTPS destination links are permitted",
      httpStatus: 400,
    };
  }

  const rawHost = parsed.hostname.replace(/^\[|\]$/g, "").toLowerCase();
  const domain = normalizeHostname(parsed.hostname);

  if (
    !rawHost ||
    rawHost === "localhost" ||
    rawHost.endsWith(".localhost") ||
    rawHost.endsWith(".local") ||
    rawHost.endsWith(".internal")
  ) {
    return {
      ok: false,
      error: "Local or private network URLs are not permitted.",
      httpStatus: 422,
    };
  }

  if (net.isIP(rawHost) !== 0) {
    if (isPrivateOrLoopbackIp(rawHost)) {
      return {
        ok: false,
        error: "Private or loopback IP targets are not permitted.",
        httpStatus: 422,
      };
    }
  } else {
    if (!rawHost.includes(".")) {
      return {
        ok: false,
        error: "Enter a valid public domain name.",
        httpStatus: 400,
      };
    }

    if (isBlockedShortener(domain)) {
      return {
        ok: false,
        error:
          "Direct destination URLs only — nested link shorteners are not allowed.",
        httpStatus: 422,
      };
    }

    try {
      const records = await dns.lookup(rawHost, { all: true });
      if (!records || records.length === 0) {
        return {
          ok: false,
          error: "Destination domain could not be resolved via DNS.",
          httpStatus: 422,
        };
      }
      for (const rec of records) {
        if (isPrivateOrLoopbackIp(rec.address)) {
          return {
            ok: false,
            error: "Destination resolves to a restricted private IP address.",
            httpStatus: 422,
          };
        }
      }
    } catch {
      return {
        ok: false,
        error: "Destination domain failed DNS resolution.",
        httpStatus: 422,
      };
    }
  }

  return { ok: true, parsed, domain };
}

async function fetchWithTimeout(
  url: string,
  method: "HEAD" | "GET",
  extraHeaders?: Record<string, string>
): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), PROBE_TIMEOUT_MS);
  try {
    return await fetch(url, {
      method,
      redirect: "manual",
      headers: {
        "User-Agent": BROWSER_USER_AGENT,
        Accept: "*/*",
        ...extraHeaders,
      },
      signal: controller.signal,
    });
  } finally {
    clearTimeout(timer);
  }
}

async function probeHopChain(
  startUrl: string,
  method: "HEAD" | "GET",
  extraHeaders?: Record<string, string>
): Promise<{ ok: boolean; statusCode?: number; error?: string }> {
  let currentUrl = startUrl;

  for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
    const hopValidation = await validateSingleHopUrl(currentUrl);
    if (!hopValidation.ok) {
      return { ok: false, error: hopValidation.error };
    }

    const res = await fetchWithTimeout(currentUrl, method, extraHeaders);
    const status = res.status;

    if (status >= 300 && status < 400) {
      const location = res.headers.get("location");
      await res.body?.cancel().catch(() => undefined);

      if (!location) {
        return {
          ok: false,
          statusCode: status,
          error: `Destination returned incomplete redirect (${status}).`,
        };
      }
      if (hop === MAX_REDIRECTS) {
        return {
          ok: false,
          statusCode: status,
          error: "Destination exceeded maximum redirect limit (3).",
        };
      }
      try {
        currentUrl = new URL(location, currentUrl).toString();
      } catch {
        return {
          ok: false,
          statusCode: status,
          error: "Destination returned an invalid redirect location.",
        };
      }
      continue;
    }

    await res.body?.cancel().catch(() => undefined);
    return { ok: true, statusCode: status };
  }

  return { ok: false, error: "Destination exceeded maximum redirect limit." };
}

export async function verifyLiveDestinationUrl(
  rawUrl: string
): Promise<LiveUrlCheckResult> {
  const initial = await validateSingleHopUrl(rawUrl);
  if (!initial.ok || !initial.parsed || !initial.domain) {
    return {
      ok: false,
      error: initial.error || "Invalid destination URL.",
      httpStatus: initial.httpStatus || 422,
    };
  }

  const normalizedUrl = initial.parsed.toString();

  try {
    let probe = await probeHopChain(normalizedUrl, "HEAD");
    if (!probe.ok) {
      return {
        ok: false,
        error: probe.error || "Destination link could not be reached.",
        httpStatus: 422,
      };
    }

    let finalStatus = probe.statusCode ?? 0;

    if (finalStatus === 405 || finalStatus === 403) {
      const getProbe = await probeHopChain(normalizedUrl, "GET", {
        Range: "bytes=0-0",
      });
      if (!getProbe.ok) {
        return {
          ok: false,
          error: getProbe.error || "Destination link could not be verified.",
          httpStatus: 422,
        };
      }
      finalStatus = getProbe.statusCode ?? finalStatus;
    }

    if (
      finalStatus === 404 ||
      finalStatus === 410 ||
      finalStatus === 400 ||
      finalStatus >= 500
    ) {
      return {
        ok: false,
        statusCode: finalStatus,
        error: `Destination URL returned HTTP ${finalStatus} and appears unreachable.`,
        httpStatus: 422,
      };
    }

    return {
      ok: true,
      normalizedUrl,
      domain: initial.domain,
      statusCode: finalStatus,
      verifiedAt: new Date().toISOString(),
    };
  } catch (err) {
    const isTimeout = err instanceof Error && err.name === "AbortError";
    return {
      ok: false,
      error: isTimeout
        ? "Destination URL timed out after 6 seconds."
        : "Destination URL could not be reached.",
      httpStatus: 422,
    };
  }
}
