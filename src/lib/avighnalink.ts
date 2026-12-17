import crypto from "node:crypto";
import type {
  ApprovalMode,
  OrderStatus,
  TelegramBindSessionStatus,
} from "@/types/vaultlink";

const VPA_REGEX = /^[\w.\-]+@[\w.\-]+$/;
const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const CREATE_ORDER_TIMEOUT_MS = 15000;
const STATUS_POLL_TIMEOUT_MS = 8000;
const VERIFY_UTR_TIMEOUT_MS = 12000;

export class AvighnaLinkUpstreamError extends Error {
  public readonly status: number;
  public readonly rawBody: string;

  constructor(status: number, message: string, rawBody = "") {
    super(message);
    this.name = "AvighnaLinkUpstreamError";
    this.status = status;
    this.rawBody = rawBody;
  }
}

export function getAvighnaLinkBaseUrl(): string {
  return (
    process.env.AVIGHNALINK_URL?.trim().replace(/\/+$/, "") ||
    process.env.NEXT_PUBLIC_AVIGHNALINK_URL?.trim().replace(/\/+$/, "") ||
    "http://localhost:2500"
  );
}

export function isDevFallbackAllowed(): boolean {
  const flag = process.env.AVIGHNALINK_DEV_FALLBACK?.trim().toLowerCase();
  return flag !== "false";
}

export function verifyAvighnaLinkWebhookSignature(
  rawBody: string,
  signatureHeader: string | null | undefined
): { valid: boolean; reason?: string } {
  const secret = process.env.AVIGHNALINK_WEBHOOK_SECRET?.trim() || "";
  if (!secret) {
    if (isDevFallbackAllowed()) {
      return { valid: true };
    }
    return { valid: false, reason: "AVIGHNALINK_WEBHOOK_SECRET is not configured" };
  }

  const provided = (signatureHeader || "")
    .trim()
    .replace(/^sha256=/i, "")
    .toLowerCase();
  if (!provided) {
    return { valid: false, reason: "Missing webhook signature header" };
  }

  const expected = crypto
    .createHmac("sha256", secret)
    .update(rawBody, "utf8")
    .digest("hex")
    .toLowerCase();

  const expectedBuf = Buffer.from(expected, "utf8");
  const providedBuf = Buffer.from(provided, "utf8");
  if (expectedBuf.length !== providedBuf.length) {
    return { valid: false, reason: "Invalid webhook signature length" };
  }

  const matches = crypto.timingSafeEqual(expectedBuf, providedBuf);
  return matches
    ? { valid: true }
    : { valid: false, reason: "Webhook signature mismatch" };
}

export interface UPIIntentResult {
  standard: string;
  gpay: string;
  phonepe: string;
  paytm: string;
  bhim: string;
}

export function buildUPIIntentURIs(params: {
  pa: string;
  pn: string;
  amPaise: number;
  orderId?: string;
  note?: string;
}): UPIIntentResult {
  const cleanPa = params.pa.trim();
  const cleanPn = params.pn.trim() || "VaultLink";
  const amountInRupees = (params.amPaise / 100).toFixed(2);
  const transactionNote =
    (params.note || `VaultLink ${params.orderId || ""}`).trim() || "VaultLink";

  // Build manually: keep raw '@' in `pa`, '%20' via encodeURIComponent, and omit
  // unsigned `mode=02` / `tr=` params that break personal-VPA Android UPI apps.
  const queryPart = [
    `pa=${cleanPa}`,
    `pn=${encodeURIComponent(cleanPn)}`,
    `am=${amountInRupees}`,
    `cu=INR`,
    `tn=${encodeURIComponent(transactionNote)}`,
  ].join("&");

  const standard = `upi://pay?${queryPart}`;

  return {
    standard,
    gpay: `tez://upi/pay?${queryPart}`,
    phonepe: `phonepe://pay?${queryPart}`,
    paytm: `paytmmp://pay?${queryPart}`,
    bhim: standard,
  };
}

export function deriveAppIntentURIsFromStandard(
  standardUri: string,
  fallback?: { pa?: string; pn?: string; amPaise?: number; note?: string }
): UPIIntentResult {
  const trimmed = standardUri.trim();
  const qIndex = trimmed.indexOf("?");
  const rawQuery = qIndex >= 0 ? trimmed.slice(qIndex + 1) : "";

  const parsedMap = new Map<string, string>();
  for (const pair of rawQuery.split("&")) {
    if (!pair) continue;
    const eqIdx = pair.indexOf("=");
    if (eqIdx <= 0) continue;
    const k = pair.slice(0, eqIdx).trim().toLowerCase();
    const rawVal = pair.slice(eqIdx + 1);
    try {
      parsedMap.set(k, decodeURIComponent(rawVal.replace(/\+/g, " ")));
    } catch {
      parsedMap.set(k, rawVal);
    }
  }

  const cleanPa = (parsedMap.get("pa") || fallback?.pa || "").trim();
  const cleanPn = (parsedMap.get("pn") || fallback?.pn || "VaultLink").trim();
  const amountStr =
    typeof fallback?.amPaise === "number" && Number.isFinite(fallback.amPaise)
      ? (fallback.amPaise / 100).toFixed(2)
      : (parsedMap.get("am") || "0.00").trim();
  const cleanTn = (
    parsedMap.get("tn") ||
    fallback?.note ||
    "VaultLink"
  ).trim();

  if (!cleanPa) {
    return {
      standard: trimmed,
      gpay: trimmed,
      phonepe: trimmed,
      paytm: trimmed,
      bhim: trimmed,
    };
  }

  const cleanQuery = [
    `pa=${cleanPa}`,
    `pn=${encodeURIComponent(cleanPn)}`,
    `am=${amountStr}`,
    `cu=INR`,
    `tn=${encodeURIComponent(cleanTn)}`,
  ].join("&");

  const standard = `upi://pay?${cleanQuery}`;

  return {
    standard,
    gpay: `tez://upi/pay?${cleanQuery}`,
    phonepe: `phonepe://pay?${cleanQuery}`,
    paytm: `paytmmp://pay?${cleanQuery}`,
    bhim: standard,
  };
}

export interface CreateAvighnaLinkSessionParams {
  orderCode: string;
  slug: string;
  title: string;
  totalPayablePaise: number;
  sellerAvighnaLinkId: string;
  payeeName?: string;
  payeeVpa?: string;
  approvalMode?: ApprovalMode;
  onBehalfOf?: string | null;
  telegramChatId?: string | null;
  itemTitle?: string;
}

export interface AvighnaLinkSessionResult {
  session_id: string;
  payable_paise: number;
  extra_paise: number;
  payee_vpa: string;
  payee_name: string;
  upi_intent_uri: string;
  app_intent_uris: UPIIntentResult;
  expires_at: string;
  mode: "AVIGHNALINK_LIVE" | "DEV_FALLBACK";
  fallback_reason?: string;
}

function buildFallbackSession(
  params: CreateAvighnaLinkSessionParams,
  reason: string
): AvighnaLinkSessionResult {
  const sessionId = `avl_sim_${crypto.randomBytes(6).toString("hex")}`;
  const rawPayee = (params.payeeVpa || params.sellerAvighnaLinkId).trim();
  const payeeVpa = VPA_REGEX.test(rawPayee)
    ? rawPayee.toLowerCase()
    : `${rawPayee.replace(/[^a-zA-Z0-9._-]/g, "").toLowerCase() || "vaultseller"}@okaxis`;
  const payeeName =
    params.payeeName?.trim() || params.title.trim().slice(0, 32) || "VaultLink";
  const expiresAt = new Date(Date.now() + 5 * 60 * 1000).toISOString();
  const intentUris = buildUPIIntentURIs({
    pa: payeeVpa,
    pn: payeeName,
    amPaise: params.totalPayablePaise,
    orderId: params.orderCode,
    note: `VaultLink_${params.slug}`,
  });

  return {
    session_id: sessionId,
    payable_paise: params.totalPayablePaise,
    extra_paise: 0,
    payee_vpa: payeeVpa,
    payee_name: payeeName,
    upi_intent_uri: intentUris.standard,
    app_intent_uris: intentUris,
    expires_at: expiresAt,
    mode: "DEV_FALLBACK",
    fallback_reason: reason,
  };
}

function unwrapOrderPayload(raw: unknown): Record<string, unknown> {
  if (!raw || typeof raw !== "object") return {};
  const obj = raw as Record<string, unknown>;
  if (obj.order && typeof obj.order === "object") {
    return obj.order as Record<string, unknown>;
  }
  if (obj.data && typeof obj.data === "object") {
    return obj.data as Record<string, unknown>;
  }
  return obj;
}

async function postCreateOrder(
  endpoint: string,
  apiKey: string,
  payload: Record<string, unknown>
): Promise<{ res: Response; rawText: string }> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), CREATE_ORDER_TIMEOUT_MS);
  try {
    const res = await fetch(endpoint, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${apiKey}`,
      },
      body: JSON.stringify(payload),
      signal: controller.signal,
    });
    const rawText = await res.text().catch(() => "");
    return { res, rawText };
  } finally {
    clearTimeout(timer);
  }
}

export async function createAvighnaLinkSession(
  params: CreateAvighnaLinkSessionParams
): Promise<AvighnaLinkSessionResult> {
  const baseUrl = getAvighnaLinkBaseUrl();
  const apiKey = process.env.AVIGHNALINK_API_KEY?.trim() || "";

  if (!apiKey || apiKey.includes("your_api_key")) {
    const reason = "AVIGHNALINK_API_KEY is not configured";
    if (!isDevFallbackAllowed()) {
      throw new Error(reason);
    }
    console.warn(`[AvighnaLink] ${reason}; using Dev Fallback Simulator`);
    return buildFallbackSession(params, `Dev Fallback Simulator active (${reason})`);
  }

  const sellerId = params.sellerAvighnaLinkId.trim();
  const endpoint = `${baseUrl}/api/v1/orders`;
  const resolvedPayeeName =
    params.payeeName?.trim() || params.title.trim().slice(0, 32) || "VaultLink";
  const resolvedApprovalMode =
    params.approvalMode === "MANUAL" ? "merchant" : "gateway";

  // Verified against AvighnaLink CreateOrderSchema: `mode: "DIRECT"` produces `order_kind: "STANDARD"`.
  // Automatic retry with `mode: "STANDARD"` is included if an upstream instance expects `"STANDARD"`.
  const basePayload: Record<string, unknown> = {
    amount_paise: params.totalPayablePaise,
    payee_name: resolvedPayeeName,
    mode: "DIRECT",
    approval_mode: resolvedApprovalMode,
    expires_in_seconds: 300,
    metadata: {
      source: "vaultlink_v111",
      order_code: params.orderCode,
      vault_order_code: params.orderCode,
      slug: params.slug,
      vault_slug: params.slug,
      seller_avighnalink_id: sellerId,
      seller_name: resolvedPayeeName,
      item_title: params.itemTitle?.trim() || params.title.trim(),
      ...(params.telegramChatId?.trim()
        ? { telegram_chat_id: params.telegramChatId.trim() }
        : {}),
    },
  };

  const candidateVpa = (params.payeeVpa || "").trim();
  if (candidateVpa && VPA_REGEX.test(candidateVpa)) {
    basePayload.payee_vpa = candidateVpa.toLowerCase();
  } else if (VPA_REGEX.test(sellerId)) {
    basePayload.payee_vpa = sellerId.toLowerCase();
  } else if (UUID_REGEX.test(sellerId)) {
    basePayload.on_behalf_of = sellerId;
  } else {
    basePayload.vault_account_id = sellerId;
  }

  if (params.onBehalfOf && UUID_REGEX.test(params.onBehalfOf.trim())) {
    basePayload.on_behalf_of = params.onBehalfOf.trim();
  }

  try {
    console.log(
      `[AvighnaLink] POST ${endpoint} order=${params.orderCode} amount_paise=${params.totalPayablePaise} mode=${String(
        basePayload.mode
      )}`
    );

    let { res, rawText } = await postCreateOrder(endpoint, apiKey, basePayload);

    if (
      res.status === 400 &&
      rawText.includes("STANDARD") &&
      rawText.toLowerCase().includes("mode")
    ) {
      const retryPayload = { ...basePayload, mode: "STANDARD" };
      console.log(
        `[AvighnaLink] Retrying POST ${endpoint} order=${params.orderCode} with mode=STANDARD`
      );
      const retried = await postCreateOrder(endpoint, apiKey, retryPayload);
      res = retried.res;
      rawText = retried.rawText;
    }

    console.log(
      `[AvighnaLink] POST ${endpoint} status=${res.status} order=${params.orderCode}`
    );

    if (!res.ok) {
      console.error(
        `[AvighnaLink] Non-2xx from ${endpoint} (${res.status}): ${rawText.slice(0, 600)}`
      );
      if (isDevFallbackAllowed()) {
        return buildFallbackSession(
          params,
          `AvighnaLink returned ${res.status}; using Dev Fallback Simulator`
        );
      }
      let detail = rawText.slice(0, 400) || res.statusText || "Upstream error";
      try {
        const errJson = JSON.parse(rawText) as Record<string, unknown>;
        const msg = errJson.message || errJson.details || errJson.error;
        if (typeof msg === "string" && msg.trim()) {
          const codePrefix =
            typeof errJson.error === "string" &&
            errJson.error.trim() &&
            errJson.error.trim() !== msg.trim()
              ? `${errJson.error.trim()}: `
              : "";
          detail = `${codePrefix}${msg.trim()}`;
        }
      } catch {
        // Keep rawText slice
      }
      throw new AvighnaLinkUpstreamError(
        res.status,
        `AvighnaLink HTTP ${res.status} — ${detail}`,
        rawText
      );
    }

    let parsedJson: unknown;
    try {
      parsedJson = JSON.parse(rawText);
    } catch {
      throw new Error("AvighnaLink returned non-JSON response");
    }

    const order = unwrapOrderPayload(parsedJson);
    const rawOrderId = order.order_id ?? order.id;
    const sessionId =
      rawOrderId !== undefined && rawOrderId !== null ? String(rawOrderId).trim() : "";

    if (!sessionId || sessionId === "undefined" || sessionId === "null") {
      throw new Error("AvighnaLink response missing order_id");
    }

    const rawPayable =
      order.payable_amount_paise ??
      order.unique_match_amount_paise ??
      order.payable_paise ??
      order.amount_paise;
    const payablePaise =
      rawPayable !== undefined &&
      rawPayable !== null &&
      Number.isFinite(Number(rawPayable))
        ? Number(rawPayable)
        : params.totalPayablePaise;

    const rawExtra = order.extra_paise ?? order.collision_paise_offset;
    const extraPaise =
      rawExtra !== undefined && rawExtra !== null && Number.isFinite(Number(rawExtra))
        ? Number(rawExtra)
        : Math.max(0, payablePaise - params.totalPayablePaise);

    const payeeObj =
      order.payee && typeof order.payee === "object"
        ? (order.payee as Record<string, unknown>)
        : {};
    const payeeVpa = String(
      order.payee_vpa || payeeObj.vpa || (basePayload.payee_vpa as string) || "merchant@okaxis"
    );
    const payeeName = String(
      order.payee_name || payeeObj.name || resolvedPayeeName
    );

    const rawIntent =
      order.upi_intent_uri ?? order.upi_uri ?? order.upi_intent ?? null;
    const intentUris =
      typeof rawIntent === "string" && rawIntent.trim().length > 0
        ? deriveAppIntentURIsFromStandard(rawIntent, {
            pa: payeeVpa,
            pn: payeeName,
            amPaise: payablePaise,
            note: `VaultLink_${params.slug}`,
          })
        : buildUPIIntentURIs({
            pa: payeeVpa,
            pn: payeeName,
            amPaise: payablePaise,
            orderId: sessionId,
            note: `VaultLink_${params.slug}`,
          });

    console.log(
      `[AvighnaLink] Session ready session_id=${sessionId} payable_paise=${payablePaise} extra_paise=${extraPaise} payee_vpa=${payeeVpa}`
    );

    return {
      session_id: sessionId,
      payable_paise: payablePaise,
      extra_paise: extraPaise,
      payee_vpa: payeeVpa,
      payee_name: payeeName,
      upi_intent_uri: intentUris.standard,
      app_intent_uris: intentUris,
      expires_at: String(
        order.expires_at || new Date(Date.now() + 5 * 60 * 1000).toISOString()
      ),
      mode: "AVIGHNALINK_LIVE",
    };
  } catch (err) {
    if (err instanceof AvighnaLinkUpstreamError && !isDevFallbackAllowed()) {
      throw err;
    }
    const message = err instanceof Error ? err.message : "AvighnaLink unreachable";
    console.error(`[AvighnaLink] createAvighnaLinkSession failed: ${message}`);
    if (isDevFallbackAllowed()) {
      return buildFallbackSession(
        params,
        `AvighnaLink error (${message}); Dev Fallback Simulator active`
      );
    }
    throw err instanceof Error
      ? new AvighnaLinkUpstreamError(502, `AvighnaLink unreachable — ${message}`)
      : new AvighnaLinkUpstreamError(502, message);
  }
}

export interface AvighnaLinkStatusResult {
  status: OrderStatus;
  raw_status: string;
  utr: string | null;
  verifying: boolean;
  rejection_reason: string | null;
}

export function mapAvighnaStatus(raw: string): {
  status: OrderStatus;
  verifying: boolean;
} {
  const normalized = raw.trim().toUpperCase();
  if (
    normalized === "PAID" ||
    normalized === "CAPTURED" ||
    normalized === "COMPLETED" ||
    normalized === "VERIFIED" ||
    normalized === "SUCCESS" ||
    normalized === "SETTLED" ||
    normalized === "ESCROW_LOCKED"
  ) {
    return { status: "PAID", verifying: false };
  }
  if (
    normalized === "VERIFICATION_PENDING" ||
    normalized === "MANUAL_VERIFICATION"
  ) {
    return { status: "PENDING", verifying: true };
  }
  if (normalized === "REJECTED") {
    return { status: "REJECTED", verifying: false };
  }
  if (normalized === "EXPIRED") {
    return { status: "EXPIRED", verifying: false };
  }
  if (normalized === "FAILED") {
    return { status: "FAILED", verifying: false };
  }
  return { status: "PENDING", verifying: false };
}

export async function fetchAvighnaLinkSessionStatus(
  sessionId: string
): Promise<AvighnaLinkStatusResult | null> {
  if (!sessionId || sessionId.startsWith("avl_sim_")) {
    return null;
  }

  const baseUrl = getAvighnaLinkBaseUrl();
  const apiKey = process.env.AVIGHNALINK_API_KEY?.trim() || "";
  const headers: Record<string, string> = {};
  if (apiKey && !apiKey.includes("your_api_key")) {
    headers.Authorization = `Bearer ${apiKey}`;
  }

  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), STATUS_POLL_TIMEOUT_MS);
    const endpoint = `${baseUrl}/api/v1/orders/${encodeURIComponent(sessionId)}`;
    const res = await fetch(endpoint, {
      method: "GET",
      headers,
      cache: "no-store",
      signal: controller.signal,
    });
    clearTimeout(timer);

    if (!res.ok) {
      const errText = await res.text().catch(() => "");
      console.warn(
        `[AvighnaLink] Poll ${endpoint} returned ${res.status}: ${errText.slice(0, 200)}`
      );
      return null;
    }

    const rawJson = await res.json();
    const order = unwrapOrderPayload(rawJson);
    const rawStatus = String(order.status || "PENDING");
    const mapped = mapAvighnaStatus(rawStatus);
    const utr = (order.real_utr || order.utr || order.utr_number || null) as
      | string
      | null;
    const rejectionReason = (order.rejection_reason ||
      order.reason ||
      null) as string | null;

    return {
      status: mapped.status,
      raw_status: rawStatus,
      utr,
      verifying: mapped.verifying,
      rejection_reason: rejectionReason,
    };
  } catch (err) {
    console.warn(
      `[AvighnaLink] Poll failed for ${sessionId}:`,
      err instanceof Error ? err.message : err
    );
    return null;
  }
}

export interface AvighnaUtrSubmitResult {
  ok: boolean;
  status: OrderStatus;
  verifying: boolean;
  message: string;
}

export async function submitUtrToAvighnaLink(
  sessionId: string,
  utr: string
): Promise<AvighnaUtrSubmitResult> {
  if (!sessionId || sessionId.startsWith("avl_sim_")) {
    return {
      ok: true,
      status: "PAID",
      verifying: false,
      message: "12-digit UTR verified via Dev Fallback Simulator.",
    };
  }

  const baseUrl = getAvighnaLinkBaseUrl();
  const apiKey = process.env.AVIGHNALINK_API_KEY?.trim() || "";
  const headers: Record<string, string> = {
    "Content-Type": "application/json",
  };
  if (apiKey && !apiKey.includes("your_api_key")) {
    headers.Authorization = `Bearer ${apiKey}`;
  }

  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), VERIFY_UTR_TIMEOUT_MS);
    const endpoint = `${baseUrl}/api/v1/orders/${encodeURIComponent(
      sessionId
    )}/verify-utr`;
    const res = await fetch(endpoint, {
      method: "POST",
      headers,
      body: JSON.stringify({ utr }),
      signal: controller.signal,
    });
    clearTimeout(timer);

    const rawText = await res.text().catch(() => "");
    let data: Record<string, unknown> = {};
    try {
      data = rawText ? (JSON.parse(rawText) as Record<string, unknown>) : {};
    } catch {
      data = {};
    }

    if (!res.ok) {
      console.error(
        `[AvighnaLink] verify-utr ${endpoint} failed (${res.status}): ${rawText.slice(0, 300)}`
      );
      return {
        ok: false,
        status: "PENDING",
        verifying: false,
        message: String(data.message || data.error || "UTR verification failed"),
      };
    }

    const unwrapped = unwrapOrderPayload(data);
    const mapped = mapAvighnaStatus(
      String(unwrapped.status || data.status || "VERIFICATION_PENDING")
    );
    return {
      ok: true,
      status: mapped.status,
      verifying: mapped.verifying,
      message: String(
        data.message ||
          "UTR submitted. Waiting for instant bank credit confirmation."
      ),
    };
  } catch (err) {
    if (isDevFallbackAllowed()) {
      return {
        ok: true,
        status: "PAID",
        verifying: false,
        message: "AvighnaLink offline; UTR confirmed via Dev Fallback Simulator.",
      };
    }
    return {
      ok: false,
      status: "PENDING",
      verifying: false,
      message:
        err instanceof Error ? err.message : "Could not reach AvighnaLink",
    };
  }
}

export interface AvighnaTelegramBindResult {
  session_id: string;
  connect_url: string;
  expires_at: string;
}

export async function createTelegramBindSession(params: {
  sellerUserId: string;
  sellerName?: string | null;
}): Promise<AvighnaTelegramBindResult> {
  const baseUrl = getAvighnaLinkBaseUrl();
  const apiKey = process.env.AVIGHNALINK_API_KEY?.trim() || "";

  if (!apiKey || apiKey.includes("your_api_key")) {
    throw new AvighnaLinkUpstreamError(
      502,
      "AVIGHNALINK_API_KEY is not configured on the server"
    );
  }

  const endpoint = `${baseUrl}/api/v1/telegram/bind-session`;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 10000);

  try {
    const res = await fetch(endpoint, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${apiKey}`,
      },
      body: JSON.stringify({
        prefix: "vl_",
        seller_user_id: params.sellerUserId,
        seller_name: params.sellerName?.trim() || undefined,
        metadata: {
          source: "vaultlink_v111",
          seller_user_id: params.sellerUserId,
          seller_name: params.sellerName?.trim() || undefined,
        },
      }),
      signal: controller.signal,
    });

    const rawText = await res.text().catch(() => "");
    let parsed: Record<string, unknown> = {};
    try {
      parsed = rawText ? (JSON.parse(rawText) as Record<string, unknown>) : {};
    } catch {
      parsed = {};
    }

    if (!res.ok) {
      const upstreamMsg =
        parsed.message || parsed.error || `HTTP ${res.status} from AvighnaLink`;
      throw new AvighnaLinkUpstreamError(
        502,
        `AvighnaLink 1-Click Telegram bind unavailable (${res.status}): ${String(upstreamMsg)}`,
        rawText
      );
    }

    const inner = unwrapOrderPayload(parsed);
    const sessionId = String(inner.session_id ?? inner.id ?? "").trim();
    const startToken = String(
      inner.start_token ?? inner.token ?? sessionId
    ).trim();
    const rawConnectUrl =
      inner.connect_url ||
      inner.bot_url ||
      inner.deep_link ||
      inner.url ||
      (startToken
        ? `https://t.me/avighnalink_alerts_bot?start=${encodeURIComponent(
            startToken.startsWith("vl_") ? startToken : `vl_${startToken}`
          )}`
        : "");
    const connectUrl = String(rawConnectUrl || "").trim();

    if (!sessionId || !connectUrl) {
      throw new AvighnaLinkUpstreamError(
        502,
        "AvighnaLink returned an incomplete Telegram bind session response"
      );
    }

    return {
      session_id: sessionId,
      connect_url: connectUrl,
      expires_at: String(
        inner.expires_at || new Date(Date.now() + 5 * 60 * 1000).toISOString()
      ),
    };
  } catch (err) {
    if (err instanceof AvighnaLinkUpstreamError) throw err;
    const msg =
      err instanceof Error ? err.message : "Could not reach AvighnaLink";
    throw new AvighnaLinkUpstreamError(
      502,
      `AvighnaLink Telegram bind request failed: ${msg}`
    );
  } finally {
    clearTimeout(timer);
  }
}

export interface AvighnaTelegramPollResult {
  status: TelegramBindSessionStatus;
  telegram_chat_id: string | null;
}

export async function pollTelegramBindSession(
  sessionId: string
): Promise<AvighnaTelegramPollResult> {
  const baseUrl = getAvighnaLinkBaseUrl();
  const apiKey = process.env.AVIGHNALINK_API_KEY?.trim() || "";

  if (!apiKey || apiKey.includes("your_api_key")) {
    throw new AvighnaLinkUpstreamError(
      502,
      "AVIGHNALINK_API_KEY is not configured on the server"
    );
  }

  const endpoint = `${baseUrl}/api/v1/telegram/bind-session/${encodeURIComponent(
    sessionId
  )}`;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 8000);

  try {
    const res = await fetch(endpoint, {
      method: "GET",
      headers: {
        Authorization: `Bearer ${apiKey}`,
      },
      cache: "no-store",
      signal: controller.signal,
    });

    const rawText = await res.text().catch(() => "");
    let parsed: Record<string, unknown> = {};
    try {
      parsed = rawText ? (JSON.parse(rawText) as Record<string, unknown>) : {};
    } catch {
      parsed = {};
    }

    if (!res.ok) {
      const upstreamMsg =
        parsed.message || parsed.error || `HTTP ${res.status}`;
      throw new AvighnaLinkUpstreamError(
        502,
        `AvighnaLink Telegram session poll failed (${res.status}): ${String(upstreamMsg)}`,
        rawText
      );
    }

    const inner = unwrapOrderPayload(parsed);
    const rawStatus = String(inner.status || "PENDING")
      .trim()
      .toUpperCase();
    const rawChatId = inner.telegram_chat_id ?? inner.chat_id ?? null;
    const chatId =
      rawChatId !== null && rawChatId !== undefined && String(rawChatId).trim()
        ? String(rawChatId).trim()
        : null;

    if (
      rawStatus === "CONNECTED" ||
      rawStatus === "BOUND" ||
      rawStatus === "COMPLETED" ||
      rawStatus === "VERIFIED"
    ) {
      return {
        status: chatId ? "CONNECTED" : "PENDING",
        telegram_chat_id: chatId,
      };
    }

    if (rawStatus === "EXPIRED") {
      return { status: "EXPIRED", telegram_chat_id: null };
    }

    if (rawStatus === "FAILED") {
      return { status: "FAILED", telegram_chat_id: null };
    }

    return { status: "PENDING", telegram_chat_id: null };
  } catch (err) {
    if (err instanceof AvighnaLinkUpstreamError) throw err;
    const msg =
      err instanceof Error ? err.message : "Could not reach AvighnaLink";
    throw new AvighnaLinkUpstreamError(
      502,
      `AvighnaLink Telegram bind poll failed: ${msg}`
    );
  } finally {
    clearTimeout(timer);
  }
}
