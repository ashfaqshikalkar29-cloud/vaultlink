import { NextRequest, NextResponse } from "next/server";
import { getVaultOrderByCode, updateVaultOrderStatus } from "@/lib/db";
import { fetchAvighnaLinkSessionStatus } from "@/lib/avighnalink";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(
  _req: NextRequest,
  context: { params: Promise<{ orderCode: string }> }
) {
  try {
    const { orderCode } = await context.params;
    let order = await getVaultOrderByCode(orderCode);

    if (!order) {
      return NextResponse.json(
        { error: "NotFound", message: "Order not found" },
        { status: 404, headers: { "Cache-Control": "no-store" } }
      );
    }

    let verifying = order.status === "PENDING" && Boolean(order.utr);

    if (
      (order.status === "PENDING" || order.status === "REJECTED") &&
      order.avighnalink_session_id &&
      !order.avighnalink_session_id.startsWith("avl_sim_")
    ) {
      const synced = await fetchAvighnaLinkSessionStatus(
        order.avighnalink_session_id
      );
      if (synced) {
        if (synced.status === "PAID") {
          const updated = await updateVaultOrderStatus({
            orderCode: order.order_code,
            status: "PAID",
            utr: synced.utr ?? order.utr,
            rawUpstreamStatus: synced.raw_status,
            rejectionReason: null,
          });
          if (updated) order = updated;
          verifying = false;
        } else if (synced.status === "REJECTED") {
          if (
            order.status !== "REJECTED" ||
            order.raw_upstream_status !== synced.raw_status ||
            order.rejection_reason !== synced.rejection_reason
          ) {
            const updated = await updateVaultOrderStatus({
              orderCode: order.order_code,
              status: "REJECTED",
              rawUpstreamStatus: synced.raw_status,
              rejectionReason: synced.rejection_reason,
            });
            if (updated) order = updated;
          }
          verifying = false;
        } else if (synced.status === "EXPIRED") {
          const updated = await updateVaultOrderStatus({
            orderCode: order.order_code,
            status: "EXPIRED",
            rawUpstreamStatus: synced.raw_status,
          });
          if (updated) order = updated;
          verifying = false;
        } else if (synced.status === "FAILED") {
          const updated = await updateVaultOrderStatus({
            orderCode: order.order_code,
            status: "FAILED",
            rawUpstreamStatus: synced.raw_status,
            rejectionReason: synced.rejection_reason,
          });
          if (updated) order = updated;
          verifying = false;
        } else {
          // Upstream reports PENDING / VERIFICATION_PENDING / MANUAL_VERIFICATION
          verifying = synced.verifying || Boolean(order.utr);
          if (
            order.status === "REJECTED" ||
            order.raw_upstream_status !== synced.raw_status
          ) {
            const updated = await updateVaultOrderStatus({
              orderCode: order.order_code,
              status: "PENDING",
              utr: synced.utr ?? order.utr,
              rawUpstreamStatus: synced.raw_status,
              rejectionReason: null,
            });
            if (updated) order = updated;
          }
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
        raw_upstream_status: order.raw_upstream_status,
        rejection_reason: order.rejection_reason,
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
  } catch (err) {
    console.error("[GET /api/orders/[orderCode]] Error:", err);
    return NextResponse.json(
      { error: "ServerError", message: "Failed to check order status" },
      { status: 500, headers: { "Cache-Control": "no-store" } }
    );
  }
}
