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
  try {
    const { orderCode } = await context.params;
    const body = await req.json().catch(() => null);
    const rawUtr = String(body?.utr || "").trim();

    if (!isValidUtr(rawUtr)) {
      return NextResponse.json(
        {
          error: "InvalidUTR",
          message: "Enter a valid 12-digit numeric UPI UTR / reference number",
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

    if (order.status === "EXPIRED") {
      return NextResponse.json(
        {
          error: "OrderExpired",
          message:
            "This payment session has expired. Generate a fresh QR code to pay.",
        },
        { status: 410 }
      );
    }

    if (order.status === "FAILED") {
      return NextResponse.json(
        {
          error: "OrderFailed",
          message:
            "This payment session is closed. Generate a fresh QR code to continue.",
        },
        { status: 400 }
      );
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
        rawUpstreamStatus: "CAPTURED",
        rejectionReason: null,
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

    if (submission.status === "EXPIRED") {
      await updateVaultOrderStatus({
        orderCode: order.order_code,
        status: "EXPIRED",
        rawUpstreamStatus: "EXPIRED",
      });
      return NextResponse.json(
        {
          error: "OrderExpired",
          message:
            "This payment session expired before UTR submission. Generate a new QR code.",
        },
        { status: 410 }
      );
    }

    if (submission.status === "REJECTED") {
      await updateVaultOrderStatus({
        orderCode: order.order_code,
        status: "REJECTED",
        utr: rawUtr,
        rawUpstreamStatus: "REJECTED",
        rejectionReason: submission.message,
      });
      return NextResponse.json(
        {
          error: "VerificationRejected",
          message: submission.message,
        },
        { status: 400 }
      );
    }

    // PENDING / VERIFICATION_PENDING -> enter verifying state cleanly & clear old rejection_reason
    await updateVaultOrderStatus({
      orderCode: order.order_code,
      status: "PENDING",
      utr: rawUtr,
      rawUpstreamStatus: "VERIFICATION_PENDING",
      rejectionReason: null,
    });

    return NextResponse.json({
      ok: true,
      order_code: order.order_code,
      status: "PENDING",
      verifying: true,
      utr: rawUtr,
      message: submission.message,
    });
  } catch (err) {
    console.error("[POST /api/orders/[orderCode]/verify-utr] Error:", err);
    return NextResponse.json(
      { error: "ServerError", message: "Failed to verify UTR" },
      { status: 500 }
    );
  }
}
