import { NextRequest, NextResponse } from "next/server";
import { getAuthenticatedSellerContext } from "@/lib/auth";
import { createVaultLink } from "@/lib/db";
import {
  DEFAULT_PLATFORM_FEE_BPS,
  MAX_PRICE_PAISE,
  MIN_PRICE_PAISE,
  validateHttpsTargetUrl,
} from "@/lib/pricing";
import { verifyLiveDestinationUrl } from "@/lib/urlCheck";
import type { ApprovalMode } from "@/types/vaultlink";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(req: NextRequest) {
  try {
    const { user, seller } = await getAuthenticatedSellerContext();
    if (!user) {
      return NextResponse.json(
        {
          error: "Unauthorized",
          message: "Sign in before creating a VaultLink.",
        },
        { status: 401 }
      );
    }

    if (!seller) {
      return NextResponse.json(
        {
          error: "SellerSetupRequired",
          message:
            "Complete your UPI payout setup before creating a VaultLink.",
        },
        { status: 403 }
      );
    }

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

    const rawApprovalMode =
      body.approval_mode !== undefined && body.approval_mode !== null
        ? String(body.approval_mode).toUpperCase()
        : seller.default_approval_mode;

    if (rawApprovalMode !== "MANUAL" && rawApprovalMode !== "AUTO") {
      return NextResponse.json(
        {
          error: "ValidationError",
          field: "approval_mode",
          message: "Approval mode must be MANUAL or AUTO",
        },
        { status: 400 }
      );
    }
    const approvalMode = rawApprovalMode as ApprovalMode;

    if (approvalMode === "MANUAL" && !seller.telegram_chat_id) {
      return NextResponse.json(
        {
          error: "TelegramRequired",
          field: "approval_mode",
          message:
            "Add your numeric Telegram Chat ID in Payout Settings to use Manual 1-Tap approval.",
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
      seller_avighnalink_id: seller.upi_vpa,
      seller_id: seller.id,
      approval_mode: approvalMode,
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
