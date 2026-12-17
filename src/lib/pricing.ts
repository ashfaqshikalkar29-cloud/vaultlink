import type { FeeBreakdown } from "@/types/vaultlink";

// Flat 8% all-in fee deducted from seller AvighnaLink gas balance alongside buyer verification paise
// so sellers net an exact 92% of listed price directly in UPI (before optional 3% buyer fee).
export const DEFAULT_PLATFORM_FEE_BPS = 800;
export const BUYER_FEE_BPS = 300; // 3.0% optional buyer convenience fee
export const MIN_PRICE_PAISE = 100; // ₹1.00
export const MAX_PRICE_PAISE = 10000000; // ₹1,00,000.00
export const UPI_VPA_REGEX = /^[\w.\-]+@[\w.\-]+$/;

export function validateHttpsTargetUrl(rawUrl: string): {
  valid: boolean;
  normalized?: string;
  domain?: string;
  error?: string;
} {
  const trimmed = rawUrl.trim();
  if (!trimmed) {
    return { valid: false, error: "Target URL is required" };
  }

  if (!trimmed.toLowerCase().startsWith("https://")) {
    return { valid: false, error: "Target URL must begin with https://" };
  }

  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== "https:") {
      return { valid: false, error: "Only HTTPS links are permitted" };
    }
    if (!parsed.hostname || !parsed.hostname.includes(".")) {
      return { valid: false, error: "Enter a valid destination domain (e.g. drive.google.com)" };
    }
    const domain = parsed.hostname.replace(/^www\./i, "").toLowerCase();
    return {
      valid: true,
      normalized: parsed.toString(),
      domain,
    };
  } catch {
    return { valid: false, error: "Enter a valid https:// URL" };
  }
}

export function extractDestinationDomain(urlString: string): string {
  try {
    const parsed = new URL(urlString);
    return parsed.hostname.replace(/^www\./i, "").toLowerCase();
  } catch {
    return "external-link";
  }
}

export function calculateFeeBreakdown(
  basePricePaise: number,
  buyerFeeEnabled: boolean,
  platformFeeBps: number = DEFAULT_PLATFORM_FEE_BPS
): FeeBreakdown {
  const safeBase = Math.max(0, Math.round(basePricePaise));
  const buyerFeePaise = buyerFeeEnabled
    ? Math.round((safeBase * BUYER_FEE_BPS) / 10000)
    : 0;
  const totalBuyerPaysPaise = safeBase + buyerFeePaise;
  const platformFeePaise = Math.round((safeBase * platformFeeBps) / 10000);
  const avighnalinkFeePaise =
    platformFeePaise > 0 ? Math.min(platformFeePaise, Math.round((safeBase * 100) / 10000)) : 0;
  const vaultlinkFeePaise = Math.max(0, platformFeePaise - avighnalinkFeePaise);
  const sellerNetPaise = Math.max(0, totalBuyerPaysPaise - platformFeePaise);

  return {
    basePricePaise: safeBase,
    buyerFeePaise,
    totalBuyerPaysPaise,
    platformFeePaise,
    vaultlinkFeePaise,
    avighnalinkFeePaise,
    sellerNetPaise,
  };
}

export function formatInrFromPaise(paise: number): string {
  const rupees = paise / 100;
  return `₹${new Intl.NumberFormat("en-IN", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(rupees)}`;
}

export function formatRupeesCompact(paise: number): string {
  const rupees = paise / 100;
  const isWhole = paise % 100 === 0;
  return `₹${new Intl.NumberFormat("en-IN", {
    minimumFractionDigits: isWhole ? 0 : 2,
    maximumFractionDigits: 2,
  }).format(rupees)}`;
}

export function isValidUtr(utr: string): boolean {
  return /^\d{12}$/.test(utr.trim());
}

export function getConfiguredAppOrigin(): string {
  return (process.env.NEXT_PUBLIC_APP_URL || "").trim().replace(/\/+$/, "");
}
