import { NextRequest, NextResponse } from "next/server";
import { getVaultOrderByCode, updateVaultOrderStatus } from "@/lib/db";
import { isDevFallbackAllowed } from "@/lib/avighnalink";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(
  _req: NextRequest,
  context: { params: Promise<{ orderCode: string }> }
) {
  if (process.env.NODE_ENV === "production" || !isDevFallbackAllowed()) {
    return NextResponse.json(
      {
        error: "Forbidden",
        message: "Dev Fallback Simulator is disabled",
      },
      { status: 403 }
    );
  }

  const { orderCode } = await context.params;
  const order = await getVaultOrderByCode(orderCode);

  if (!order) {
    return NextResponse.json(
      { error: "NotFound", message: "Order not found" },
      { status: 404 }
    );
  }

  if (order.status === "PAID") {
    return NextResponse.json({
      ok: true,
      order_code: order.order_code,
      status: "PAID",
      utr: order.utr,
      paid_at: order.paid_at,
    });
  }

  const simulatedUtr =
    order.utr && /^\d{12}$/.test(order.utr)
      ? order.utr
      : `4${String(Date.now()).slice(-11)}`;

  const updated = await updateVaultOrderStatus({
    orderCode: order.order_code,
    status: "PAID",
    utr: simulatedUtr,
  });

  if (!updated) {
    return NextResponse.json(
      { error: "UpdateError", message: "Failed to mark simulated order as paid" },
      { status: 500 }
    );
  }

  return NextResponse.json({
    ok: true,
    order_code: updated.order_code,
    status: updated.status,
    utr: updated.utr,
    paid_at: updated.paid_at,
  });
}
