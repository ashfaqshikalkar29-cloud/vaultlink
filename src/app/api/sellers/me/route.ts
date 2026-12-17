import { NextRequest, NextResponse } from "next/server";
import { getAuthenticatedSellerContext, getAuthenticatedUser } from "@/lib/auth";
import {
  getSellerByUserId,
  getTelegramBindSessionForUser,
  upsertSellerProfile,
} from "@/lib/db";
import { syncConnectedSeller } from "@/lib/avighnalink";
import { UPI_VPA_REGEX } from "@/lib/pricing";
import type { ApprovalMode } from "@/types/vaultlink";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const TELEGRAM_CHAT_ID_REGEX = /^-?\d{5,20}$/;
const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function GET() {
  try {
    const { user, seller } = await getAuthenticatedSellerContext();
    if (!user) {
      return NextResponse.json(
        { error: "Unauthorized", message: "Authentication required" },
        { status: 401, headers: { "Cache-Control": "no-store" } }
      );
    }

    return NextResponse.json(
      {
        user: {
          id: user.id,
          email: user.email ?? null,
        },
        seller,
      },
      { status: 200, headers: { "Cache-Control": "no-store" } }
    );
  } catch (err) {
    console.error("[GET /api/sellers/me] Error:", err);
    return NextResponse.json(
      {
        error: "ServerError",
        message: err instanceof Error ? err.message : "Failed to load seller profile",
      },
      { status: 500, headers: { "Cache-Control": "no-store" } }
    );
  }
}

export async function PUT(request: NextRequest) {
  try {
    const user = await getAuthenticatedUser();
    if (!user) {
      return NextResponse.json(
        { error: "Unauthorized", message: "Sign in to configure seller payouts" },
        { status: 401 }
      );
    }

    const body = await request.json().catch(() => null);
    if (!body || typeof body !== "object") {
      return NextResponse.json(
        { error: "InvalidRequest", message: "Invalid JSON payload" },
        { status: 400 }
      );
    }

    const displayName = String(body.display_name || "").trim();
    if (displayName.length < 2 || displayName.length > 80) {
      return NextResponse.json(
        {
          error: "ValidationError",
          field: "display_name",
          message: "Display name must be between 2 and 80 characters",
        },
        { status: 400 }
      );
    }

    const upiVpa = String(body.upi_vpa || "").trim();
    if (!upiVpa || upiVpa.length > 120 || !UPI_VPA_REGEX.test(upiVpa)) {
      return NextResponse.json(
        {
          error: "ValidationError",
          field: "upi_vpa",
          message: "Enter a valid UPI VPA in handle@bank format (e.g. name@okaxis)",
        },
        { status: 400 }
      );
    }

    const rawMode = String(body.default_approval_mode || "MANUAL").toUpperCase();
    if (rawMode !== "MANUAL" && rawMode !== "AUTO") {
      return NextResponse.json(
        {
          error: "ValidationError",
          field: "default_approval_mode",
          message: "Approval mode must be MANUAL or AUTO",
        },
        { status: 400 }
      );
    }
    const defaultApprovalMode = rawMode as ApprovalMode;

    const existingSeller = await getSellerByUserId(user.id);

    const bindSessionId =
      typeof body.telegram_bind_session_id === "string"
        ? body.telegram_bind_session_id.trim()
        : "";

    let telegramChatId: string | null = null;

    if (bindSessionId) {
      const bindLookup = await getTelegramBindSessionForUser(
        bindSessionId,
        user.id
      );
      if (
        bindLookup.found &&
        !bindLookup.forbidden &&
        bindLookup.session?.status === "CONNECTED" &&
        bindLookup.session.telegram_chat_id
      ) {
        telegramChatId = bindLookup.session.telegram_chat_id;
      }
    }

    const rawChatId =
      typeof body.telegram_chat_id === "string"
        ? body.telegram_chat_id.trim()
        : body.telegram_chat_id !== null && body.telegram_chat_id !== undefined
        ? String(body.telegram_chat_id).trim()
        : "";

    if (!telegramChatId && rawChatId) {
      if (!TELEGRAM_CHAT_ID_REGEX.test(rawChatId)) {
        return NextResponse.json(
          {
            error: "ValidationError",
            field: "telegram_chat_id",
            message:
              "Telegram Chat ID must be numeric (e.g. 584920192). Use 1-Click Connect or message @avighnalink_alerts_bot.",
          },
          { status: 400 }
        );
      }
      telegramChatId = rawChatId;
    }

    if (!telegramChatId && !body.clear_telegram && existingSeller?.telegram_chat_id) {
      telegramChatId = existingSeller.telegram_chat_id;
    }

    if (defaultApprovalMode === "MANUAL" && !telegramChatId) {
      return NextResponse.json(
        {
          error: "ValidationError",
          field: "telegram_chat_id",
          message:
            "Connect Telegram (or enter a manual Chat ID) for Manual 1-Tap approval mode.",
        },
        { status: 400 }
      );
    }

    const rawAppId =
      typeof body.avighnalink_app_id === "string"
        ? body.avighnalink_app_id.trim()
        : "";
    const avighnalinkAppId = rawAppId ? rawAppId : null;

    if (avighnalinkAppId && !UUID_REGEX.test(avighnalinkAppId)) {
      return NextResponse.json(
        {
          error: "ValidationError",
          field: "avighnalink_app_id",
          message: "AvighnaLink App ID must be a valid UUID when provided",
        },
        { status: 400 }
      );
    }

    const seller = await upsertSellerProfile({
      user_id: user.id,
      email: user.email ?? null,
      display_name: displayName,
      upi_vpa: upiVpa,
      telegram_chat_id: telegramChatId,
      default_approval_mode: defaultApprovalMode,
      avighnalink_app_id: avighnalinkAppId,
    });

    try {
      await syncConnectedSeller({
        external_seller_id: user.id,
        display_name: seller.display_name,
        payee_vpa: seller.upi_vpa,
        telegram_chat_id: seller.telegram_chat_id,
      });
    } catch (syncErr) {
      console.warn(
        "[PUT /api/sellers/me] Non-fatal AvighnaLink seller sync failed:",
        syncErr instanceof Error ? syncErr.message : syncErr
      );
    }

    return NextResponse.json({ seller }, { status: 200 });
  } catch (err) {
    console.error("[PUT /api/sellers/me] Error:", err);
    return NextResponse.json(
      {
        error: "ServerError",
        message: err instanceof Error ? err.message : "Failed to save seller profile",
      },
      { status: 500 }
    );
  }
}
