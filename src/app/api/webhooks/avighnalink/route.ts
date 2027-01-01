import { NextRequest, NextResponse } from "next/server";
import {
  getVaultOrderByCode,
  getVaultOrderBySessionId,
  updateVaultOrderStatus,
} from "@/lib/db";
import {
  mapAvighnaStatus,
  verifyAvighnaLinkWebhookSignature,
} from "@/lib/avighnalink";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(req: NextRequest) {
  const rawBody = await req.text();
  const signatureHeader =
    req.headers.get("x-avighnalink-signature") ||
    req.headers.get("x-webhook-signature") ||
    req.headers.get("x-signature") ||
    req.headers.get("x-avighna-signature");

  const sigCheck = verifyAvighnaLinkWebhookSignature(rawBody, signatureHeader);
  if (!sigCheck.valid) {
    return NextResponse.json(
      {
        error: "InvalidSignature",
        message: sigCheck.reason || "Webhook signature invalid",
      },
      { status: 401 }
    );
  }

  let rawPayload: Record<string, unknown> = {};
  try {
    rawPayload = rawBody
      ? (JSON.parse(rawBody) as Record<string, unknown>)
      : {};
  } catch {
    return NextResponse.json(
      { error: "InvalidPayload", message: "Invalid JSON webhook payload" },
      { status: 400 }
    );
  }

  // Unwrap optional { order: ... } or { data: ... } envelope while checking top-level fields
  const inner =
    (rawPayload.order && typeof rawPayload.order === "object"
      ? (rawPayload.order as Record<string, unknown>)
      : rawPayload.data && typeof rawPayload.data === "object"
      ? (rawPayload.data as Record<string, unknown>)
      : null) || rawPayload;

  const metadata =
    ((inner.metadata || rawPayload.metadata) as Record<string, unknown> | undefined) ||
    {};

  const orderCodeFromMeta =
    typeof metadata.vault_order_code === "string"
      ? metadata.vault_order_code
      : typeof metadata.order_code === "string"
      ? metadata.order_code
      : null;

  const avighnaOrderId =
    typeof inner.order_id === "string"
      ? inner.order_id
      : typeof inner.id === "string"
      ? inner.id
      : typeof rawPayload.order_id === "string"
      ? rawPayload.order_id
      : null;

  let order = orderCodeFromMeta
    ? await getVaultOrderByCode(orderCodeFromMeta)
    : null;
  if (!order && avighnaOrderId) {
    order = await getVaultOrderBySessionId(avighnaOrderId);
  }

  if (!order) {
    return NextResponse.json(
      { ok: true, ignored: true, message: "Matching VaultLink order not found" },
      { status: 202 }
    );
  }

  const eventName = String(
    rawPayload.event || inner.event || ""
  ).toLowerCase();
  const rawStatus = String(inner.status || rawPayload.status || "");
  const mappedStatus = rawStatus ? mapAvighnaStatus(rawStatus) : null;
  const utr =
    (typeof inner.real_utr === "string" && inner.real_utr) ||
    (typeof inner.utr === "string" && inner.utr) ||
    (typeof rawPayload.real_utr === "string" && rawPayload.real_utr) ||
    (typeof rawPayload.utr === "string" && rawPayload.utr) ||
    order.utr;
  const rejectionReason =
    (typeof inner.rejection_reason === "string" &&
      inner.rejection_reason.trim()) ||
    (typeof rawPayload.rejection_reason === "string" &&
      rawPayload.rejection_reason.trim()) ||
    (typeof inner.reason === "string" && inner.reason.trim()) ||
    (typeof rawPayload.reason === "string" && rawPayload.reason.trim()) ||
    null;

  const isPaidWebhook =
    eventName === "payment.captured" ||
    eventName === "payment.completed" ||
    eventName === "payment.verified" ||
    eventName === "escrow.settled" ||
    eventName === "escrow.locked" ||
    mappedStatus?.status === "PAID";

  if (isPaidWebhook) {
    if (
      order.avighnalink_session_id &&
      avighnaOrderId &&
      order.avighnalink_session_id !== avighnaOrderId
    ) {
      return NextResponse.json(
        {
          error: "SessionMismatch",
          message: "Webhook order_id does not match this VaultLink order session",
        },
        { status: 409 }
      );
    }

    const rawAmount = inner.amount_paise ?? rawPayload.amount_paise;
    if (rawAmount !== undefined && rawAmount !== null) {
      const webhookAmountPaise = Number(rawAmount);
      if (
        !Number.isFinite(webhookAmountPaise) ||
        webhookAmountPaise < order.total_paid_paise
      ) {
        return NextResponse.json(
          {
            error: "AmountMismatch",
            message: "Webhook amount_paise is less than required order total",
          },
          { status: 400 }
        );
      }
    }

    const updated = await updateVaultOrderStatus({
      orderCode: order.order_code,
      status: "PAID",
      utr: utr || null,
      rawUpstreamStatus: rawStatus || eventName.toUpperCase(),
      rejectionReason: null,
    });
    return NextResponse.json({
      ok: true,
      order_code: order.order_code,
      status: updated?.status || "PAID",
      utr: updated?.utr || utr || null,
    });
  }

  const isRejectedWebhook =
    eventName === "payment.rejected" || mappedStatus?.status === "REJECTED";

  if (isRejectedWebhook) {
    const updated = await updateVaultOrderStatus({
      orderCode: order.order_code,
      status: "REJECTED",
      rawUpstreamStatus: rawStatus || "REJECTED",
      rejectionReason:
        rejectionReason ||
        "Seller could not verify this UTR in bank statements.",
    });
    return NextResponse.json({
      ok: true,
      order_code: order.order_code,
      status: updated?.status || "REJECTED",
      rejection_reason: updated?.rejection_reason ?? rejectionReason,
    });
  }

  const isExpiredWebhook =
    eventName === "payment.expired" ||
    eventName === "order.expired" ||
    mappedStatus?.status === "EXPIRED";

  if (isExpiredWebhook) {
    const updated = await updateVaultOrderStatus({
      orderCode: order.order_code,
      status: "EXPIRED",
      rawUpstreamStatus: rawStatus || "EXPIRED",
    });
    return NextResponse.json({
      ok: true,
      order_code: order.order_code,
      status: updated?.status || "EXPIRED",
    });
  }

  const isFailedWebhook =
    eventName === "payment.failed" || mappedStatus?.status === "FAILED";

  if (isFailedWebhook) {
    const updated = await updateVaultOrderStatus({
      orderCode: order.order_code,
      status: "FAILED",
      rawUpstreamStatus: rawStatus || "FAILED",
      rejectionReason,
    });
    return NextResponse.json({
      ok: true,
      order_code: order.order_code,
      status: updated?.status || "FAILED",
    });
  }

  if (utr || rawStatus) {
    await updateVaultOrderStatus({
      orderCode: order.order_code,
      status: order.status,
      utr: utr || undefined,
      rawUpstreamStatus: rawStatus || undefined,
    });
  }

  return NextResponse.json({
    ok: true,
    order_code: order.order_code,
    status: order.status,
  });
}
