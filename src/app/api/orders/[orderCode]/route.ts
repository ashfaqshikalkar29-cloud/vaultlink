import { NextRequest, NextResponse } from "next/server";
import { getVaultOrderByCode, updateVaultOrderStatus } from "@/lib/db";
import { fetchAvighnaLinkSessionStatus } from "@/lib/avighnalink";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(
  _req: NextRequest,
  context: { params: Promise<{ orderCode: string }> }
) {
  const { orderCode } = await context.params;
  let order = await getVaultOrderByCode(orderCode);

  if (!order) {
    return NextResponse.json(
      { error: "NotFound", message: "Order not found" },
      { status: 404, headers: { "Cache-Control": "no-store" } }
    );
  }

  let verifying = false;

  if (
    order.status === "PENDING" &&
    order.avighnalink_session_id &&
    !order.avighnalink_session_id.startsWith("avl_sim_")
  ) {
    const synced = await fetchAvighnaLinkSessionStatus(
      order.avighnalink_session_id
    );
    if (synced) {
      verifying = synced.verifying;
      if (synced.status === "PAID") {
        const updated = await updateVaultOrderStatus({
          orderCode: order.order_code,
          status: "PAID",
          utr: synced.utr ?? order.utr,
        });
        if (updated) order = updated;
      } else if (synced.status === "FAILED") {
        const updated = await updateVaultOrderStatus({
          orderCode: order.order_code,
          status: "FAILED",
        });
        if (updated) order = updated;
      }
    }
  }

  const extraPaise = Math.max(
    0,
    order.total_paid_paise - (order.amount_paise + order.buyer_fee_paise)
  );

  return NextResponse.json(
    {
      order_code: order.order_code,
      status: order.status,
      verifying,
      utr: order.utr,
      amount_paise: order.amount_paise,
      buyer_fee_paise: order.buyer_fee_paise,
      total_paid_paise: order.total_paid_paise,
      payable_paise: order.total_paid_paise,
      extra_paise: extraPaise,
      paid_at: order.paid_at,
      unlocked: order.status === "PAID",
    },
    { status: 200, headers: { "Cache-Control": "no-store" } }
  );
}
