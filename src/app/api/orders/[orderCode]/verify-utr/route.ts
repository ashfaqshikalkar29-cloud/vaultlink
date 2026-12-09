import { NextRequest, NextResponse } from "next/server";
import {
  getVaultOrderByCode,
  isUtrAlreadyPaidElsewhere,
  updateVaultOrderStatus,
} from "@/lib/db";
import { isValidUtr } from "@/lib/pricing";
import { submitUtrToAvighnaLink } from "@/lib/avighnalink";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(
  req: NextRequest,
  context: { params: Promise<{ orderCode: string }> }
) {
  const { orderCode } = await context.params;
  const body = await req.json().catch(() => null);
  const rawUtr = String(body?.utr || "").trim();

  if (!isValidUtr(rawUtr)) {
    return NextResponse.json(
      {
        error: "ValidationError",
        message: "UTR must be an exact 12-digit numeric reference",
      },
      { status: 400 }
    );
  }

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
      verifying: false,
      utr: order.utr,
      message: "Order is already verified and paid",
    });
  }

  const duplicate = await isUtrAlreadyPaidElsewhere(rawUtr, order.order_code);
  if (duplicate) {
    return NextResponse.json(
      {
        error: "DuplicateUTR",
        message: "This 12-digit UTR has already been redeemed on another order",
      },
      { status: 409 }
    );
  }

  const submission = await submitUtrToAvighnaLink(
    order.avighnalink_session_id || "",
    rawUtr
  );

  if (!submission.ok) {
    return NextResponse.json(
      { error: "VerificationRejected", message: submission.message },
      { status: 400 }
    );
  }

  if (submission.status === "PAID") {
    const updated = await updateVaultOrderStatus({
      orderCode: order.order_code,
      status: "PAID",
      utr: rawUtr,
    });

    return NextResponse.json({
      ok: true,
      order_code: order.order_code,
      status: "PAID",
      verifying: false,
      utr: updated?.utr || rawUtr,
      paid_at: updated?.paid_at || new Date().toISOString(),
      message: submission.message,
    });
  }

  await updateVaultOrderStatus({
    orderCode: order.order_code,
    status: "PENDING",
    utr: rawUtr,
  });

  return NextResponse.json({
    ok: true,
    order_code: order.order_code,
    status: "PENDING",
    verifying: submission.verifying,
    utr: rawUtr,
    message: submission.message,
  });
}
