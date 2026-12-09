import fs from "node:fs";
import path from "node:path";
import { Hono, type Context } from "hono";
import { cors } from "hono/cors";
import { serve } from "@hono/node-server";
import {
  createVaultLink,
  createVaultOrder,
  getOrderReceiptBundle,
  getPublicVaultLinkBySlug,
  getVaultOrderByCode,
  getVaultOrderBySessionId,
  isUtrAlreadyPaidElsewhere,
  updateOrderSessionId,
  updateVaultOrderStatus,
} from "../src/lib/db";
import {
  calculateFeeBreakdown,
  DEFAULT_PLATFORM_FEE_BPS,
  isValidUtr,
  MAX_PRICE_PAISE,
  MIN_PRICE_PAISE,
  validateHttpsTargetUrl,
} from "../src/lib/pricing";
import { isSupabaseConfigured } from "../src/lib/supabase";
import {
  AvighnaLinkUpstreamError,
  buildUPIIntentURIs,
  createAvighnaLinkSession,
  fetchAvighnaLinkSessionStatus,
  getAvighnaLinkBaseUrl,
  isDevFallbackAllowed,
  mapAvighnaStatus,
  submitUtrToAvighnaLink,
  verifyAvighnaLinkWebhookSignature,
} from "../src/lib/avighnalink";
import type { CheckoutSessionPayload, UnlockedPayload } from "../src/types/vaultlink";

const osEnvKeys = new Set(
  Object.entries(process.env)
    .filter(([, val]) => val !== undefined && val !== "")
    .map(([key]) => key)
);

function loadEnvFile(filePath: string, overrideEarlierFiles: boolean): void {
  if (!fs.existsSync(filePath)) return;
  const content = fs.readFileSync(filePath, "utf8");
  for (const rawLine of content.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith("#")) continue;
    const cleaned = line.startsWith("export ") ? line.slice(7).trim() : line;
    const eqIndex = cleaned.indexOf("=");
    if (eqIndex <= 0) continue;
    const key = cleaned.slice(0, eqIndex).trim();
    let value = cleaned.slice(eqIndex + 1).trim();
    if (
      (value.startsWith('"') && value.endsWith('"')) ||
      (value.startsWith("'") && value.endsWith("'"))
    ) {
      value = value.slice(1, -1);
    }
    if (osEnvKeys.has(key)) continue;
    if (overrideEarlierFiles || !process.env[key]) {
      process.env[key] = value;
    }
  }
}

loadEnvFile(path.join(process.cwd(), ".env"), false);
loadEnvFile(path.join(process.cwd(), ".env.local"), true);

const PORT = Number(process.env.PORT || 8001);

const app = new Hono();

const allowedOrigins = new Set<string>(
  [
    "http://localhost:3001",
    "http://127.0.0.1:3001",
    process.env.NEXT_PUBLIC_APP_URL?.trim().replace(/\/+$/, ""),
  ].filter((v): v is string => Boolean(v))
);

app.use(
  "/api/*",
  cors({
    origin: (origin) => {
      if (!origin) return "http://localhost:3001";
      return allowedOrigins.has(origin) ? origin : "";
    },
    allowMethods: ["GET", "POST", "OPTIONS"],
    allowHeaders: [
      "Content-Type",
      "Authorization",
      "X-Avighna-Signature",
      "x-avighnalink-signature",
      "x-avighna-signature",
    ],
  })
);

// 1. Health & Connectivity Probe
app.get("/api/health", async (c) => {
  const avighnaUrl = getAvighnaLinkBaseUrl();
  let reachable = false;
  let upstreamStatus: number | null = null;

  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 1500);
    const res = await fetch(avighnaUrl, {
      method: "GET",
      signal: controller.signal,
    });
    clearTimeout(timer);
    upstreamStatus = res.status;
    reachable = res.status < 500;
  } catch {
    reachable = false;
  }

  return c.json(
    {
      ok: true,
      service: "vaultlink-api",
      port: PORT,
      db_mode: isSupabaseConfigured() ? "supabase" : "local_fallback",
      avighnalink: {
        url: avighnaUrl,
        reachable,
        status: upstreamStatus,
        dev_fallback_allowed: isDevFallbackAllowed(),
      },
      timestamp: new Date().toISOString(),
    },
    200
  );
});

// 2. Create Monetized Vault Link
app.post("/api/links", async (c) => {
  try {
    const body = await c.req.json().catch(() => null);
    if (!body || typeof body !== "object") {
      return c.json(
        { error: "InvalidRequest", message: "Invalid JSON payload" },
        400
      );
    }

    const urlCheck = validateHttpsTargetUrl(String(body.target_url || ""));
    if (!urlCheck.valid || !urlCheck.normalized) {
      return c.json(
        {
          error: "ValidationError",
          field: "target_url",
          message: urlCheck.error || "Invalid HTTPS target URL",
        },
        400
      );
    }

    const title = String(body.title || "").trim();
    if (title.length < 2 || title.length > 100) {
      return c.json(
        {
          error: "ValidationError",
          field: "title",
          message: "Title must be between 2 and 100 characters",
        },
        400
      );
    }

    const rawDesc =
      typeof body.description === "string" ? body.description.trim() : "";
    if (rawDesc.length > 160) {
      return c.json(
        {
          error: "ValidationError",
          field: "description",
          message: "Description must be 160 characters or fewer",
        },
        400
      );
    }

    const pricePaise = Number(body.price_paise);
    if (
      !Number.isInteger(pricePaise) ||
      pricePaise < MIN_PRICE_PAISE ||
      pricePaise > MAX_PRICE_PAISE
    ) {
      return c.json(
        {
          error: "ValidationError",
          field: "price_paise",
          message: "Price must be between ₹1.00 and ₹1,00,000.00",
        },
        400
      );
    }

    const sellerId = String(body.seller_avighnalink_id || "").trim();
    if (sellerId.length < 3 || sellerId.length > 120) {
      return c.json(
        {
          error: "ValidationError",
          field: "seller_avighnalink_id",
          message: "Enter a valid Seller AvighnaLink ID or UPI handle",
        },
        400
      );
    }

    const link = await createVaultLink({
      title,
      description: rawDesc || null,
      target_url: urlCheck.normalized,
      price_paise: pricePaise,
      buyer_fee_enabled: Boolean(body.buyer_fee_enabled),
      seller_avighnalink_id: sellerId,
      platform_fee_bps: DEFAULT_PLATFORM_FEE_BPS,
    });

    return c.json({ link }, 201);
  } catch (err) {
    console.error("[POST /api/links] Error:", err);
    return c.json(
      {
        error: "ServerError",
        message: err instanceof Error ? err.message : "Failed to create vault link",
      },
      500
    );
  }
});

// 3. Initiate UPI Checkout Session for a Slug
app.post("/api/links/:slug/checkout", async (c) => {
  try {
    const slug = c.req.param("slug");
    const link = await getPublicVaultLinkBySlug(slug);

    if (!link) {
      return c.json(
        { error: "NotFound", message: "Vault link not found or inactive" },
        404
      );
    }

    const body = await c.req.json().catch(() => ({}));
    const forceFallback =
      Boolean(body?.force_fallback) && isDevFallbackAllowed();

    const fees = calculateFeeBreakdown(
      link.price_paise,
      link.buyer_fee_enabled,
      link.platform_fee_bps
    );

    const order = await createVaultOrder({
      link_id: link.id,
      amount_paise: fees.basePricePaise,
      buyer_fee_paise: fees.buyerFeePaise,
      total_paid_paise: fees.totalBuyerPaysPaise,
      avighnalink_session_id: null,
    });

    let session;
    if (forceFallback) {
      const cleanSeller = link.seller_avighnalink_id.trim();
      const payeeVpa = /^[\w.\-]+@[\w.\-]+$/.test(cleanSeller)
        ? cleanSeller.toLowerCase()
        : "vaultseller@okaxis";
      const intentUris = buildUPIIntentURIs({
        pa: payeeVpa,
        pn: "VaultLink Escrow",
        amPaise: fees.totalBuyerPaysPaise,
        orderId: order.order_code,
        note: `VaultLink_${link.slug}`,
      });
      session = {
        session_id: `avl_sim_${order.order_code.toLowerCase()}`,
        payable_paise: fees.totalBuyerPaysPaise,
        extra_paise: 0,
        payee_vpa: payeeVpa,
        payee_name: "VaultLink Escrow",
        upi_intent_uri: intentUris.standard,
        app_intent_uris: intentUris,
        expires_at: new Date(Date.now() + 5 * 60 * 1000).toISOString(),
        mode: "DEV_FALLBACK" as const,
        fallback_reason: "Dev Fallback Simulator manually enabled",
      };
    } else {
      try {
        session = await createAvighnaLinkSession({
          orderCode: order.order_code,
          slug: link.slug,
          title: link.title,
          totalPayablePaise: fees.totalBuyerPaysPaise,
          sellerAvighnaLinkId: link.seller_avighnalink_id,
        });
      } catch (upstreamErr) {
        const upstreamStatus =
          upstreamErr instanceof AvighnaLinkUpstreamError
            ? upstreamErr.status
            : 502;
        const details =
          upstreamErr instanceof Error
            ? upstreamErr.message
            : "AvighnaLink session creation failed";
        await updateVaultOrderStatus({
          orderCode: order.order_code,
          status: "FAILED",
        });
        c.header("Cache-Control", "no-store");
        return c.json(
          {
            error: "AvighnaLinkCheckoutFailed",
            upstream_status: upstreamStatus,
            message: details,
            details,
          },
          502
        );
      }
    }

    await updateOrderSessionId(
      order.order_code,
      session.session_id,
      session.payable_paise
    );

    const response: CheckoutSessionPayload = {
      order_code: order.order_code,
      link_slug: link.slug,
      amount_paise: order.amount_paise,
      buyer_fee_paise: order.buyer_fee_paise,
      total_paid_paise: session.payable_paise,
      payable_paise: session.payable_paise,
      extra_paise: session.extra_paise,
      avighnalink_session_id: session.session_id,
      upi_intent_uri: session.upi_intent_uri,
      app_intent_uris: session.app_intent_uris,
      payee_vpa: session.payee_vpa,
      payee_name: session.payee_name,
      status: order.status,
      expires_at: session.expires_at,
      mode: session.mode,
      dev_fallback_allowed: isDevFallbackAllowed(),
      fallback_reason: session.fallback_reason,
    };

    c.header("Cache-Control", "no-store");
    return c.json(response, 201);
  } catch (err) {
    console.error("[POST /api/links/:slug/checkout] Error:", err);
    return c.json(
      {
        error: "CheckoutError",
        message:
          err instanceof Error ? err.message : "Failed to initiate UPI checkout",
      },
      500
    );
  }
});

// 4. Order Status Polling (NEVER leaks target_url)
app.get("/api/orders/:orderCode", async (c) => {
  const orderCode = c.req.param("orderCode");
  let order = await getVaultOrderByCode(orderCode);

  c.header("Cache-Control", "no-store");

  if (!order) {
    return c.json({ error: "NotFound", message: "Order not found" }, 404);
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

  return c.json(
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
    200
  );
});

// 5. Submit 12-Digit UTR Fallback
app.post("/api/orders/:orderCode/verify-utr", async (c) => {
  const orderCode = c.req.param("orderCode");
  const body = await c.req.json().catch(() => null);
  const rawUtr = String(body?.utr || "").trim();

  if (!isValidUtr(rawUtr)) {
    return c.json(
      {
        error: "ValidationError",
        message: "UTR must be an exact 12-digit numeric reference",
      },
      400
    );
  }

  const order = await getVaultOrderByCode(orderCode);
  if (!order) {
    return c.json({ error: "NotFound", message: "Order not found" }, 404);
  }

  if (order.status === "PAID") {
    return c.json({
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
    return c.json(
      {
        error: "DuplicateUTR",
        message: "This 12-digit UTR has already been redeemed on another order",
      },
      409
    );
  }

  const submission = await submitUtrToAvighnaLink(
    order.avighnalink_session_id || "",
    rawUtr
  );

  if (!submission.ok) {
    return c.json(
      { error: "VerificationRejected", message: submission.message },
      400
    );
  }

  if (submission.status === "PAID") {
    const updated = await updateVaultOrderStatus({
      orderCode: order.order_code,
      status: "PAID",
      utr: rawUtr,
    });

    return c.json({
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

  return c.json({
    ok: true,
    order_code: order.order_code,
    status: "PENDING",
    verifying: submission.verifying,
    utr: rawUtr,
    message: submission.message,
  });
});

// 6. Dev Fallback Simulator Payment Settlement
app.post("/api/orders/:orderCode/simulate", async (c) => {
  const orderCode = c.req.param("orderCode");
  const order = await getVaultOrderByCode(orderCode);

  if (!order) {
    return c.json({ error: "NotFound", message: "Order not found" }, 404);
  }

  const isSimSession = Boolean(
    order.avighnalink_session_id?.startsWith("avl_sim_")
  );
  if (!isDevFallbackAllowed() && !isSimSession) {
    return c.json(
      {
        error: "Forbidden",
        message: "Dev Fallback Simulator is disabled in production mode",
      },
      403
    );
  }

  if (order.status === "PAID") {
    return c.json({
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
    return c.json(
      { error: "UpdateError", message: "Failed to mark simulated order as paid" },
      500
    );
  }

  return c.json({
    ok: true,
    order_code: updated.order_code,
    status: updated.status,
    utr: updated.utr,
    paid_at: updated.paid_at,
  });
});

// 7. Verified Unlock Endpoint (strictly checks status === 'PAID')
async function handleUnlock(c: Context) {
  const orderCode = c.req.param("orderCode") || "";
  const bundle = await getOrderReceiptBundle(orderCode);

  c.header("Cache-Control", "no-store");

  if (!bundle) {
    return c.json({ error: "NotFound", message: "Order not found" }, 404);
  }

  if (bundle.order.status !== "PAID" || !bundle.target_url) {
    return c.json(
      {
        error: "PaymentRequired",
        status: bundle.order.status,
        message:
          "Payment has not been verified yet. Destination remains locked.",
      },
      403
    );
  }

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
  };

  return c.json(payload, 200);
}

app.get("/api/orders/:orderCode/unlock", handleUnlock);
app.post("/api/orders/:orderCode/unlock", handleUnlock);

// 8. AvighnaLink Webhook Receiver
app.post("/api/webhooks/avighnalink", async (c) => {
  const rawBody = await c.req.text();
  const signature =
    c.req.header("x-avighnalink-signature") ||
    c.req.header("x-webhook-signature") ||
    c.req.header("x-signature") ||
    c.req.header("x-avighna-signature") ||
    c.req.header("X-Avighna-Signature");

  const sigCheck = verifyAvighnaLinkWebhookSignature(rawBody, signature);
  if (!sigCheck.valid) {
    return c.json(
      { error: "Unauthorized", message: sigCheck.reason || "Invalid signature" },
      401
    );
  }

  let payload: Record<string, any>;
  try {
    payload = JSON.parse(rawBody);
  } catch {
    return c.json({ error: "InvalidJSON", message: "Invalid JSON payload" }, 400);
  }

  const metadataOrderCode =
    typeof payload?.metadata?.order_code === "string"
      ? payload.metadata.order_code
      : null;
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
    return c.json(
      { error: "OrderNotFound", message: "Matching VaultLink order not found" },
      404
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
    return c.json({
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
    return c.json({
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

  return c.json({
    ok: true,
    order_code: order.order_code,
    status: order.status,
  });
});

serve(
  {
    fetch: app.fetch,
    port: PORT,
  },
  () => {
    console.log(
      `[VaultLink API] Listening on http://localhost:${PORT} (AvighnaLink: ${getAvighnaLinkBaseUrl()})`
    );
  }
);
