import { NextResponse } from "next/server";
import { getAuthenticatedSellerContext } from "@/lib/auth";
import {
  AvighnaLinkUpstreamError,
  createTelegramBindSession,
} from "@/lib/avighnalink";
import { createTelegramBindSessionRecord } from "@/lib/db";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST() {
  try {
    const { user, seller } = await getAuthenticatedSellerContext();
    if (!user) {
      return NextResponse.json(
        {
          error: "Unauthorized",
          message: "Sign in before connecting Telegram alerts.",
        },
        { status: 401, headers: { "Cache-Control": "no-store" } }
      );
    }

    const upstream = await createTelegramBindSession({
      sellerUserId: user.id,
      sellerName:
        seller?.display_name || user.email?.split("@")[0] || "VaultLink Creator",
    });

    await createTelegramBindSessionRecord({
      session_id: upstream.session_id,
      seller_user_id: user.id,
    });

    return NextResponse.json(
      {
        session_id: upstream.session_id,
        connect_url: upstream.connect_url,
        expires_at: upstream.expires_at,
      },
      { status: 201, headers: { "Cache-Control": "no-store" } }
    );
  } catch (err) {
    const status =
      err instanceof AvighnaLinkUpstreamError ? 502 : 500;
    const message =
      err instanceof Error
        ? err.message
        : "Failed to initiate 1-click Telegram connection.";
    return NextResponse.json(
      {
        error: "TelegramConnectFailed",
        message,
      },
      { status, headers: { "Cache-Control": "no-store" } }
    );
  }
}
