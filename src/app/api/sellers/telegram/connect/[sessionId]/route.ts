import { NextRequest, NextResponse } from "next/server";
import { getAuthenticatedUser } from "@/lib/auth";
import {
  AvighnaLinkUpstreamError,
  pollTelegramBindSession,
  syncConnectedSeller,
} from "@/lib/avighnalink";
import {
  getSellerByUserId,
  getTelegramBindSessionForUser,
  markTelegramBindSessionStatus,
} from "@/lib/db";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function maskChatId(chatId: string): string {
  const clean = chatId.trim();
  if (clean.length <= 4) return clean;
  return `${clean.slice(0, 2)}••••${clean.slice(-2)}`;
}

export async function GET(
  _req: NextRequest,
  context: { params: Promise<{ sessionId: string }> }
) {
  try {
    const user = await getAuthenticatedUser();
    if (!user) {
      return NextResponse.json(
        { error: "Unauthorized", message: "Authentication required" },
        { status: 401, headers: { "Cache-Control": "no-store" } }
      );
    }

    const { sessionId } = await context.params;
    const cleanId = sessionId.trim();
    if (!cleanId) {
      return NextResponse.json(
        { error: "ValidationError", message: "Missing session ID" },
        { status: 400, headers: { "Cache-Control": "no-store" } }
      );
    }

    const ownership = await getTelegramBindSessionForUser(cleanId, user.id);
    if (ownership.forbidden) {
      return NextResponse.json(
        {
          error: "Forbidden",
          message: "You do not have permission to poll this bind session.",
        },
        { status: 403, headers: { "Cache-Control": "no-store" } }
      );
    }
    if (!ownership.found || !ownership.session) {
      return NextResponse.json(
        { error: "NotFound", message: "Telegram bind session not found." },
        { status: 404, headers: { "Cache-Control": "no-store" } }
      );
    }

    if (
      ownership.session.status === "CONNECTED" &&
      ownership.session.telegram_chat_id
    ) {
      return NextResponse.json(
        {
          session_id: ownership.session.session_id,
          status: "CONNECTED",
          telegram_chat_id_hint: maskChatId(ownership.session.telegram_chat_id),
        },
        { status: 200, headers: { "Cache-Control": "no-store" } }
      );
    }

    const upstream = await pollTelegramBindSession(ownership.session.session_id);

    if (upstream.status === "CONNECTED" && upstream.telegram_chat_id) {
      await markTelegramBindSessionStatus({
        sessionId: ownership.session.session_id,
        sellerUserId: user.id,
        status: "CONNECTED",
        telegramChatId: upstream.telegram_chat_id,
      });

      try {
        const existingSeller = await getSellerByUserId(user.id);
        await syncConnectedSeller({
          external_seller_id: user.id,
          display_name:
            existingSeller?.display_name ||
            user.email?.split("@")[0] ||
            "VaultLink Creator",
          payee_vpa: existingSeller?.upi_vpa || null,
          telegram_chat_id: upstream.telegram_chat_id,
        });
      } catch (syncErr) {
        console.warn(
          "[GET /api/sellers/telegram/connect/[sessionId]] Non-fatal sync error:",
          syncErr instanceof Error ? syncErr.message : syncErr
        );
      }

      return NextResponse.json(
        {
          session_id: ownership.session.session_id,
          status: "CONNECTED",
          telegram_chat_id_hint: maskChatId(upstream.telegram_chat_id),
        },
        { status: 200, headers: { "Cache-Control": "no-store" } }
      );
    }

    if (upstream.status === "EXPIRED" || upstream.status === "FAILED") {
      await markTelegramBindSessionStatus({
        sessionId: ownership.session.session_id,
        sellerUserId: user.id,
        status: upstream.status,
      });
    }

    return NextResponse.json(
      {
        session_id: ownership.session.session_id,
        status: upstream.status,
      },
      { status: 200, headers: { "Cache-Control": "no-store" } }
    );
  } catch (err) {
    console.error("[GET /api/sellers/telegram/connect/[sessionId]] Error:", err);
    const status = err instanceof AvighnaLinkUpstreamError ? 502 : 500;
    return NextResponse.json(
      { error: "TelegramPollFailed", message: "Failed to poll Telegram connection status." },
      { status, headers: { "Cache-Control": "no-store" } }
    );
  }
}
