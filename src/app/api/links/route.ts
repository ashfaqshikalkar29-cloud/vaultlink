import { NextRequest, NextResponse } from "next/server";
import { createVaultLink } from "@/lib/db";
import {
  DEFAULT_PLATFORM_FEE_BPS,
  MAX_PRICE_PAISE,
  MIN_PRICE_PAISE,
  validateHttpsTargetUrl,
} from "@/lib/pricing";
import { verifyLiveDestinationUrl } from "@/lib/urlCheck";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(req: NextRequest) {
  try {
    const body = await req.json().catch(() => null);
    if (!body || typeof body !== "object") {
      return NextResponse.json(
        { error: "InvalidRequest", message: "Invalid JSON payload" },
        { status: 400 }
      );
    }

    const rawTargetUrl = String(body.target_url || "");
    const syntaxCheck = validateHttpsTargetUrl(rawTargetUrl);
    if (!syntaxCheck.valid || !syntaxCheck.normalized) {
      return NextResponse.json(
        {
          error: "ValidationError",
          field: "target_url",
          message: syntaxCheck.error || "Invalid HTTPS target URL",
        },
        { status: 400 }
      );
    }

    const title = String(body.title || "").trim();
    if (title.length < 2 || title.length > 100) {
      return NextResponse.json(
        {
          error: "ValidationError",
          field: "title",
          message: "Title must be between 2 and 100 characters",
        },
        { status: 400 }
      );
    }

    const rawDesc =
      typeof body.description === "string" ? body.description.trim() : "";
    if (rawDesc.length > 160) {
      return NextResponse.json(
        {
          error: "ValidationError",
          field: "description",
          message: "Description must be 160 characters or fewer",
        },
        { status: 400 }
      );
    }

    const pricePaise = Number(body.price_paise);
    if (
      !Number.isInteger(pricePaise) ||
      pricePaise < MIN_PRICE_PAISE ||
      pricePaise > MAX_PRICE_PAISE
    ) {
      return NextResponse.json(
        {
          error: "ValidationError",
          field: "price_paise",
          message: "Price must be between ₹1.00 and ₹1,00,000.00",
        },
        { status: 400 }
      );
    }

    const sellerId = String(body.seller_avighnalink_id || "").trim();
    if (sellerId.length < 3 || sellerId.length > 120) {
      return NextResponse.json(
        {
          error: "ValidationError",
          field: "seller_avighnalink_id",
          message: "Enter a valid Seller AvighnaLink ID or UPI handle",
        },
        { status: 400 }
      );
    }

    const liveUrlCheck = await verifyLiveDestinationUrl(syntaxCheck.normalized);
    if (!liveUrlCheck.ok || !liveUrlCheck.normalizedUrl) {
      return NextResponse.json(
        {
          error: "UnverifiedTargetUrl",
          field: "target_url",
          message:
            liveUrlCheck.error ||
            "Destination URL could not be verified as live.",
        },
        { status: liveUrlCheck.httpStatus || 422 }
      );
    }

    const link = await createVaultLink({
      title,
      description: rawDesc || null,
      target_url: liveUrlCheck.normalizedUrl,
      price_paise: pricePaise,
      buyer_fee_enabled: Boolean(body.buyer_fee_enabled),
      seller_avighnalink_id: sellerId,
      platform_fee_bps: DEFAULT_PLATFORM_FEE_BPS,
      url_status_code: liveUrlCheck.statusCode ?? 200,
      url_verified_at: liveUrlCheck.verifiedAt ?? new Date().toISOString(),
    });

    return NextResponse.json({ link }, { status: 201 });
  } catch (err) {
    console.error("[POST /api/links] Error:", err);
    return NextResponse.json(
      {
        error: "ServerError",
        message: err instanceof Error ? err.message : "Failed to create vault link",
      },
      { status: 500 }
    );
  }
}
