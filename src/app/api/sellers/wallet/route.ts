import { NextResponse } from "next/server";
import { getAuthenticatedUser } from "@/lib/auth";
import {
  AvighnaLinkUpstreamError,
  getConnectedSellerWallet,
  syncConnectedSeller,
} from "@/lib/avighnalink";
import { getSellerByUserId } from "@/lib/db";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET() {
  try {
    const user = await getAuthenticatedUser();
    if (!user) {
      return NextResponse.json(
        { error: "Unauthorized", message: "Sign in to view your gas wallet." },
        { status: 401, headers: { "Cache-Control": "no-store" } }
      );
    }

    try {
      const wallet = await getConnectedSellerWallet(user.id);
      return NextResponse.json(wallet, {
        status: 200,
        headers: { "Cache-Control": "no-store" },
      });
    } catch (err) {
      if (err instanceof AvighnaLinkUpstreamError && err.status === 404) {
        const seller = await getSellerByUserId(user.id);

        if (!seller || (!seller.upi_vpa && !seller.telegram_chat_id)) {
          return NextResponse.json(
            {
              exists: false,
              external_seller_id: user.id,
              balance_paise: 0,
              tier: 0,
              promo_status: "INCOMPLETE_IDENTITY",
              checkout_paused: false,
              overdraft_grace_expires_at: null,
              ledger: [],
            },
            { status: 200, headers: { "Cache-Control": "no-store" } }
          );
        }

        // Seamless one-time backfill for existing v1.1/v1.1.1 sellers
        await syncConnectedSeller({
          external_seller_id: user.id,
          display_name: seller.display_name,
          payee_vpa: seller.upi_vpa,
          telegram_chat_id: seller.telegram_chat_id,
        });

        const freshWallet = await getConnectedSellerWallet(user.id);
        return NextResponse.json(freshWallet, {
          status: 200,
          headers: { "Cache-Control": "no-store" },
        });
      }

      throw err;
    }
  } catch (err) {
    const message =
      err instanceof Error
        ? err.message
        : "Failed to fetch AvighnaLink gas wallet.";
    return NextResponse.json(
      { error: "WalletUnavailable", message },
      { status: 502, headers: { "Cache-Control": "no-store" } }
    );
  }
}
