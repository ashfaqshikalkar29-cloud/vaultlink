import { NextRequest, NextResponse } from "next/server";
import { getAuthenticatedUser } from "@/lib/auth";
import {
  AvighnaLinkUpstreamError,
  createConnectedSellerTopup,
  syncConnectedSeller,
} from "@/lib/avighnalink";
import { getSellerByUserId } from "@/lib/db";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const MIN_TOPUP_PAISE = 5000; // ₹50.00
const MAX_TOPUP_PAISE = 1000000; // ₹10,000.00

export async function POST(req: NextRequest) {
  try {
    const user = await getAuthenticatedUser();
    if (!user) {
      return NextResponse.json(
        { error: "Unauthorized", message: "Sign in to refill your gas wallet." },
        { status: 401, headers: { "Cache-Control": "no-store" } }
      );
    }

    const body = await req.json().catch(() => null);
    const amountPaise = Number(body?.amount_paise);

    if (
      !Number.isInteger(amountPaise) ||
      amountPaise < MIN_TOPUP_PAISE ||
      amountPaise > MAX_TOPUP_PAISE
    ) {
      return NextResponse.json(
        {
          error: "ValidationError",
          message: "Refill amount must be an integer between ₹50 (5000 paise) and ₹10,000.",
        },
        { status: 400, headers: { "Cache-Control": "no-store" } }
      );
    }

    try {
      const topup = await createConnectedSellerTopup(user.id, amountPaise);
      return NextResponse.json(topup, {
        status: 201,
        headers: { "Cache-Control": "no-store" },
      });
    } catch (err) {
      if (err instanceof AvighnaLinkUpstreamError && err.status === 404) {
        const seller = await getSellerByUserId(user.id);
        if (!seller || (!seller.upi_vpa && !seller.telegram_chat_id)) {
          return NextResponse.json(
            {
              error: "SellerSetupRequired",
              message:
                "Complete your UPI payout setup on /create before refilling gas.",
            },
            { status: 400, headers: { "Cache-Control": "no-store" } }
          );
        }

        await syncConnectedSeller({
          external_seller_id: user.id,
          display_name: seller.display_name,
          payee_vpa: seller.upi_vpa,
          telegram_chat_id: seller.telegram_chat_id,
        });

        const topup = await createConnectedSellerTopup(user.id, amountPaise);
        return NextResponse.json(topup, {
          status: 201,
          headers: { "Cache-Control": "no-store" },
        });
      }

      throw err;
    }
  } catch (err) {
    const status =
      err instanceof AvighnaLinkUpstreamError && err.status >= 400 && err.status < 500
        ? err.status
        : 502;
    const message =
      err instanceof Error
        ? err.message
        : "Failed to initiate gas refill checkout.";
    return NextResponse.json(
      { error: "TopupFailed", message },
      { status, headers: { "Cache-Control": "no-store" } }
    );
  }
}
