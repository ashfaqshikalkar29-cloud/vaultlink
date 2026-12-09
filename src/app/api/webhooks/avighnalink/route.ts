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

export async function POST(request: NextRequest) {
  // Read raw body BEFORE parsing JSON so HMAC verification matches byte-for-byte
  const rawBody = await request.text();
  const signature =
    request.headers.get("x-avighnalink-signature") ||
    request.headers.get("x-webhook-signature") ||
    request.headers.get("x-signature") ||
    request.headers.get("x-avighna-signature");

  const sigCheck = verifyAvighnaLinkWebhookSignature(rawBody, signature);
  if (!sigCheck.valid) {
    return NextResponse.json(
      { error: "Unauthorized", message: sigCheck.reason || "Invalid signature" },
      { status: 401 }
    );
  }

  let payload: Record<string, unknown>;
  try {
    payload = JSON.parse(rawBody) as Record<string, unknown>;
  } catch {
    return NextResponse.json(
      { error: "InvalidJSON", message: "Invalid JSON payload" },
      { status: 400 }
    );
  }

  const metadata =
    payload?.metadata && typeof payload.metadata === "object"
      ? (payload.metadata as Record<string, unknown>)
      : null;

  const metadataOrderCode =
    typeof metadata?.order_code === "string" ? metadata.order_code : null;
  const sessionId =
    typeof payload?.order_id === "string"
      ? payload.order_id
      : typeof payload?.id === "string"
      ? payload.id
      : null;

  let order = metadataOrderCode
    ? await getVaultOrderByCode(metadataOrderCode)
    : null;
  if (!order && sessionId) {
    order = await getVaultOrderBySessionId(sessionId);
  }

  if (!order) {
    return NextResponse.json(
      { error: "OrderNotFound", message: "Matching VaultLink order not found" },
      { status: 404 }
    );
  }

  const eventName = String(payload?.event || "").toLowerCase();
  const rawStatus = String(payload?.status || "");
  const mappedStatus = rawStatus ? mapAvighnaStatus(rawStatus) : null;
  const utr =
    (typeof payload?.real_utr === "string" && payload.real_utr) ||
    (typeof payload?.utr === "string" && payload.utr) ||
    order.utr;

  const isPaidWebhook =
    eventName === "payment.captured" ||
    eventName === "payment.completed" ||
    eventName === "payment.verified" ||
    eventName === "escrow.settled" ||
    eventName === "escrow.locked" ||
    mappedStatus?.status === "PAID";

  if (isPaidWebhook) {
    const updated = await updateVaultOrderStatus({
      orderCode: order.order_code,
      status: "PAID",
      utr: utr || null,
    });
    return NextResponse.json({
      ok: true,
      order_code: order.order_code,
      status: updated?.status || "PAID",
      utr: updated?.utr || utr || null,
    });
  }

  if (mappedStatus?.status === "FAILED") {
    await updateVaultOrderStatus({
      orderCode: order.order_code,
      status: "FAILED",
    });
    return NextResponse.json({
      ok: true,
      order_code: order.order_code,
      status: "FAILED",
    });
  }

  if (utr && !order.utr) {
    await updateVaultOrderStatus({
      orderCode: order.order_code,
      status: order.status,
      utr,
    });
  }

  return NextResponse.json({
    ok: true,
    order_code: order.order_code,
    status: order.status,
  });
}
