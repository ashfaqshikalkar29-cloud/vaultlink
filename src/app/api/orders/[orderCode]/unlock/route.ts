import { NextRequest, NextResponse } from "next/server";
import { getAuthenticatedUser } from "@/lib/auth";
import { getOrderReceiptBundle } from "@/lib/db";
import type { UnlockedPayload } from "@/types/vaultlink";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

async function handleUnlock(orderCode: string) {
  const [bundle, user] = await Promise.all([
    getOrderReceiptBundle(orderCode),
    getAuthenticatedUser().catch(() => null),
  ]);

  if (!bundle) {
    return NextResponse.json(
      { error: "NotFound", message: "Order not found" },
      { status: 404, headers: { "Cache-Control": "no-store" } }
    );
  }

  if (bundle.order.status !== "PAID" || !bundle.target_url) {
    return NextResponse.json(
      {
        error: "PaymentRequired",
        status: bundle.order.status,
        message: "Payment has not been verified yet. Destination remains locked.",
      },
      { status: 403, headers: { "Cache-Control": "no-store" } }
    );
  }

  const buyerUserId = bundle.order.buyer_user_id ?? null;

  const payload: UnlockedPayload = {
    order_code: bundle.order.order_code,
    status: "PAID",
    target_url: bundle.target_url,
    destination_domain: bundle.link.destination_domain,
    utr: bundle.order.utr,
    amount_paise: bundle.order.amount_paise,
    buyer_fee_paise: bundle.order.buyer_fee_paise,
    total_paid_paise: bundle.order.total_paid_paise,
    paid_at: bundle.order.paid_at,
    receipt_path: `/r/${bundle.order.order_code}`,
    is_claimed: Boolean(buyerUserId),
    claimed_by_current_user: Boolean(user && buyerUserId === user.id),
    feedback_rating: bundle.order.feedback_rating ?? null,
    feedback_reason: bundle.order.feedback_reason ?? null,
    feedback_submitted_at: bundle.order.feedback_submitted_at ?? null,
  };

  return NextResponse.json(payload, {
    status: 200,
    headers: { "Cache-Control": "no-store" },
  });
}

export async function GET(
  _req: NextRequest,
  context: { params: Promise<{ orderCode: string }> }
) {
  const { orderCode } = await context.params;
  return handleUnlock(orderCode);
}

export async function POST(
  _req: NextRequest,
  context: { params: Promise<{ orderCode: string }> }
) {
  const { orderCode } = await context.params;
  return handleUnlock(orderCode);
}
