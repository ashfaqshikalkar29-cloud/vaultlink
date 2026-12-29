import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { createSupabaseAdmin } from "@/lib/supabase";
import {
  calculateFeeBreakdown,
  DEFAULT_PLATFORM_FEE_BPS,
  extractDestinationDomain,
} from "@/lib/pricing";
import { generateOrderCode, generateSlug } from "@/lib/ids";
import type {
  ApprovalMode,
  DashboardReceiptItem,
  DashboardVaultItem,
  FeedbackRating,
  FeedbackReason,
  OrderStatus,
  PublicVaultLink,
  TelegramBindSessionRecord,
  TelegramBindSessionStatus,
  VaultLinkRecord,
  VaultOrderRecord,
  VaultSellerRecord,
} from "@/types/vaultlink";

interface LocalDevStore {
  sellers: VaultSellerRecord[];
  links: VaultLinkRecord[];
  orders: VaultOrderRecord[];
  telegram_bind_sessions: TelegramBindSessionRecord[];
}

const DEV_STORE_PATH = path.join(process.cwd(), ".vaultlink-dev.json");

const PUBLIC_LINK_COLUMNS =
  "id, slug, title, description, destination_domain, price_paise, buyer_fee_enabled, seller_avighnalink_id, seller_id, approval_mode, platform_fee_bps, is_active, is_frozen, freeze_reason, verified_sales_count, positive_feedback_count, report_count, trust_score, url_verified_at, created_at";

function computeTrustScore(positiveCount: number, reportCount: number): number {
  return Math.max(0, Math.min(100, 75 + positiveCount * 3 - reportCount * 20));
}

function seedDefaultStore(): LocalDevStore {
  const now = new Date().toISOString();
  return {
    sellers: [],
    links: [
      {
        id: "00000000-0000-4000-8000-000000000001",
        slug: "demo-kit",
        title: "Obsidian Fintech UI Kit & Notion Architecture",
        description: "48-page Figma token system + production Supabase SQL blueprints.",
        target_url: "https://drive.google.com/drive/folders/vaultlink-obsidian-ui-kit",
        destination_domain: "drive.google.com",
        price_paise: 4900,
        buyer_fee_enabled: false,
        seller_avighnalink_id: "vaultdemo@okaxis",
        seller_id: null,
        approval_mode: "AUTO",
        platform_fee_bps: DEFAULT_PLATFORM_FEE_BPS,
        is_active: true,
        is_frozen: false,
        freeze_reason: null,
        verified_sales_count: 0,
        positive_feedback_count: 0,
        report_count: 0,
        trust_score: 75,
        url_status_code: 200,
        url_verified_at: now,
        created_at: now,
      },
    ],
    orders: [],
    telegram_bind_sessions: [],
  };
}

function readLocalStore(): LocalDevStore {
  try {
    if (fs.existsSync(DEV_STORE_PATH)) {
      const raw = fs.readFileSync(DEV_STORE_PATH, "utf8");
      const parsed = JSON.parse(raw) as Partial<LocalDevStore>;
      if (Array.isArray(parsed.links) && Array.isArray(parsed.orders)) {
        return {
          sellers: Array.isArray(parsed.sellers) ? parsed.sellers : [],
          links: parsed.links,
          orders: parsed.orders,
          telegram_bind_sessions: Array.isArray(parsed.telegram_bind_sessions)
            ? parsed.telegram_bind_sessions
            : [],
        };
      }
    }
  } catch (err) {
    console.warn("[VaultLinkStore] Failed to read local dev store, re-seeding:", err);
  }
  const initial = seedDefaultStore();
  writeLocalStore(initial);
  return initial;
}

function writeLocalStore(store: LocalDevStore): void {
  try {
    fs.writeFileSync(DEV_STORE_PATH, JSON.stringify(store, null, 2), "utf8");
  } catch (err) {
    console.warn("[VaultLinkStore] Failed to persist local dev store:", err);
  }
}

function toPublicVaultLink(link: VaultLinkRecord): PublicVaultLink {
  return {
    id: link.id,
    slug: link.slug,
    title: link.title,
    description: link.description,
    destination_domain: link.destination_domain,
    price_paise: link.price_paise,
    buyer_fee_enabled: link.buyer_fee_enabled,
    seller_avighnalink_id: link.seller_avighnalink_id,
    seller_id: link.seller_id ?? null,
    approval_mode: link.approval_mode === "AUTO" ? "AUTO" : "MANUAL",
    platform_fee_bps: link.platform_fee_bps,
    is_active: link.is_active,
    is_frozen: Boolean(link.is_frozen),
    freeze_reason: link.freeze_reason ?? null,
    verified_sales_count: Number(link.verified_sales_count ?? 0),
    positive_feedback_count: Number(link.positive_feedback_count ?? 0),
    report_count: Number(link.report_count ?? 0),
    trust_score: Number(link.trust_score ?? 75),
    url_verified_at: link.url_verified_at ?? null,
    created_at: link.created_at,
  };
}

export async function getSellerByUserId(
  userId: string
): Promise<VaultSellerRecord | null> {
  const supabase = createSupabaseAdmin();
  if (supabase) {
    const { data, error } = await supabase
      .from("vault_sellers")
      .select("*")
      .eq("user_id", userId)
      .maybeSingle();

    if (error || !data) return null;
    return data as VaultSellerRecord;
  }

  const store = readLocalStore();
  return store.sellers.find((s) => s.user_id === userId) || null;
}

export interface UpsertSellerProfileInput {
  user_id: string;
  email: string | null;
  display_name: string;
  upi_vpa: string;
  telegram_chat_id: string | null;
  default_approval_mode: ApprovalMode;
  avighnalink_app_id: string | null;
}

export async function upsertSellerProfile(
  input: UpsertSellerProfileInput
): Promise<VaultSellerRecord> {
  const now = new Date().toISOString();
  const supabase = createSupabaseAdmin();

  if (supabase) {
    const { data, error } = await supabase
      .from("vault_sellers")
      .upsert(
        {
          user_id: input.user_id,
          email: input.email,
          display_name: input.display_name,
          upi_vpa: input.upi_vpa,
          telegram_chat_id: input.telegram_chat_id,
          default_approval_mode: input.default_approval_mode,
          avighnalink_app_id: input.avighnalink_app_id,
          updated_at: now,
        },
        { onConflict: "user_id" }
      )
      .select("*")
      .single();

    if (error || !data) {
      throw new Error(error?.message || "Failed to save seller profile.");
    }
    return data as VaultSellerRecord;
  }

  const store = readLocalStore();
  const idx = store.sellers.findIndex((s) => s.user_id === input.user_id);
  const record: VaultSellerRecord = {
    id: idx >= 0 ? store.sellers[idx].id : crypto.randomUUID(),
    user_id: input.user_id,
    email: input.email,
    display_name: input.display_name,
    upi_vpa: input.upi_vpa,
    telegram_chat_id: input.telegram_chat_id,
    default_approval_mode: input.default_approval_mode,
    avighnalink_app_id: input.avighnalink_app_id,
    created_at: idx >= 0 ? store.sellers[idx].created_at : now,
    updated_at: now,
  };

  if (idx >= 0) {
    store.sellers[idx] = record;
  } else {
    store.sellers.unshift(record);
  }
  writeLocalStore(store);
  return record;
}

export interface CreateVaultLinkInput {
  title: string;
  description: string | null;
  target_url: string;
  price_paise: number;
  buyer_fee_enabled: boolean;
  seller_avighnalink_id: string;
  seller_id?: string | null;
  approval_mode?: ApprovalMode;
  platform_fee_bps?: number;
  url_status_code?: number | null;
  url_verified_at?: string | null;
}

export async function createVaultLink(
  input: CreateVaultLinkInput
): Promise<PublicVaultLink> {
  const destination_domain = extractDestinationDomain(input.target_url);
  const platform_fee_bps = input.platform_fee_bps ?? DEFAULT_PLATFORM_FEE_BPS;
  const approval_mode: ApprovalMode = input.approval_mode ?? "MANUAL";
  const supabase = createSupabaseAdmin();

  if (supabase) {
    for (let attempt = 0; attempt < 5; attempt++) {
      const slug = generateSlug();
      const { data, error } = await supabase
        .from("vault_links")
        .insert({
          slug,
          title: input.title,
          description: input.description,
          target_url: input.target_url,
          destination_domain,
          price_paise: input.price_paise,
          buyer_fee_enabled: input.buyer_fee_enabled,
          seller_avighnalink_id: input.seller_avighnalink_id,
          seller_id: input.seller_id ?? null,
          approval_mode,
          platform_fee_bps,
          is_active: true,
          url_status_code: input.url_status_code ?? null,
          url_verified_at: input.url_verified_at ?? null,
        })
        .select(PUBLIC_LINK_COLUMNS)
        .single();

      if (!error && data) {
        return data as PublicVaultLink;
      }

      if (error && error.code !== "23505") {
        throw new Error(error.message);
      }
    }
    throw new Error("Could not allocate a unique short link slug");
  }

  // Local dev fallback store
  const store = readLocalStore();
  let slug = generateSlug();
  while (store.links.some((l) => l.slug === slug)) {
    slug = generateSlug();
  }

  const record: VaultLinkRecord = {
    id: crypto.randomUUID(),
    slug,
    title: input.title,
    description: input.description,
    target_url: input.target_url,
    destination_domain,
    price_paise: input.price_paise,
    buyer_fee_enabled: input.buyer_fee_enabled,
    seller_avighnalink_id: input.seller_avighnalink_id,
    seller_id: input.seller_id ?? null,
    approval_mode,
    platform_fee_bps,
    is_active: true,
    is_frozen: false,
    freeze_reason: null,
    verified_sales_count: 0,
    positive_feedback_count: 0,
    report_count: 0,
    trust_score: 75,
    url_status_code: input.url_status_code ?? null,
    url_verified_at: input.url_verified_at ?? null,
    created_at: new Date().toISOString(),
  };

  store.links.unshift(record);
  writeLocalStore(store);
  return toPublicVaultLink(record);
}

/**
 * Safe public lookup by slug — NEVER returns target_url or telegram_chat_id.
 */
export async function getPublicVaultLinkBySlug(
  slug: string
): Promise<PublicVaultLink | null> {
  const cleanSlug = slug.trim().toLowerCase();
  const supabase = createSupabaseAdmin();

  if (supabase) {
    const { data, error } = await supabase
      .from("vault_links")
      .select(PUBLIC_LINK_COLUMNS)
      .eq("slug", cleanSlug)
      .maybeSingle();

    if (error || !data) return null;
    return data as PublicVaultLink;
  }

  const store = readLocalStore();
  const found = store.links.find((l) => l.slug.toLowerCase() === cleanSlug);
  return found ? toPublicVaultLink(found) : null;
}

/**
 * Server-internal lookup for checkout initiation (loads seller routing details).
 * NEVER expose seller telegram_chat_id or target_url to clients.
 */
export async function getVaultLinkWithSellerForCheckout(slug: string): Promise<{
  link: PublicVaultLink;
  seller: VaultSellerRecord | null;
} | null> {
  const link = await getPublicVaultLinkBySlug(slug);
  if (!link) return null;

  if (!link.seller_id) {
    return { link, seller: null };
  }

  const supabase = createSupabaseAdmin();
  if (supabase) {
    const { data } = await supabase
      .from("vault_sellers")
      .select("*")
      .eq("id", link.seller_id)
      .maybeSingle();
    return { link, seller: (data as VaultSellerRecord) || null };
  }

  const store = readLocalStore();
  const seller = store.sellers.find((s) => s.id === link.seller_id) || null;
  return { link, seller };
}

export interface CreateVaultOrderInput {
  link_id: string;
  buyer_user_id?: string | null;
  amount_paise: number;
  buyer_fee_paise: number;
  total_paid_paise: number;
  avighnalink_session_id: string | null;
}

export async function createVaultOrder(
  input: CreateVaultOrderInput
): Promise<VaultOrderRecord> {
  const supabase = createSupabaseAdmin();

  if (supabase) {
    for (let attempt = 0; attempt < 5; attempt++) {
      const order_code = generateOrderCode();
      const { data, error } = await supabase
        .from("vault_orders")
        .insert({
          order_code,
          link_id: input.link_id,
          buyer_user_id: input.buyer_user_id ?? null,
          amount_paise: input.amount_paise,
          buyer_fee_paise: input.buyer_fee_paise,
          total_paid_paise: input.total_paid_paise,
          avighnalink_session_id: input.avighnalink_session_id,
          status: "PENDING",
        })
        .select("*")
        .single();

      if (!error && data) {
        return data as VaultOrderRecord;
      }

      if (error && error.code !== "23505") {
        throw new Error(error.message);
      }
    }
    throw new Error("Failed to allocate unique order code");
  }

  const store = readLocalStore();
  let order_code = generateOrderCode();
  while (store.orders.some((o) => o.order_code === order_code)) {
    order_code = generateOrderCode();
  }

  const record: VaultOrderRecord = {
    id: crypto.randomUUID(),
    order_code,
    link_id: input.link_id,
    buyer_user_id: input.buyer_user_id ?? null,
    amount_paise: input.amount_paise,
    buyer_fee_paise: input.buyer_fee_paise,
    total_paid_paise: input.total_paid_paise,
    avighnalink_session_id: input.avighnalink_session_id,
    utr: null,
    status: "PENDING",
    raw_upstream_status: null,
    rejection_reason: null,
    paid_at: null,
    delivered_target_url: null,
    feedback_rating: null,
    feedback_reason: null,
    feedback_submitted_at: null,
    created_at: new Date().toISOString(),
  };

  store.orders.unshift(record);
  writeLocalStore(store);
  return record;
}

export async function updateOrderSessionId(
  orderCode: string,
  sessionId: string,
  totalPaidPaise?: number
): Promise<void> {
  const supabase = createSupabaseAdmin();
  const payload: Record<string, unknown> = {
    avighnalink_session_id: sessionId,
  };
  if (
    typeof totalPaidPaise === "number" &&
    Number.isInteger(totalPaidPaise) &&
    totalPaidPaise > 0
  ) {
    payload.total_paid_paise = totalPaidPaise;
  }

  if (supabase) {
    await supabase
      .from("vault_orders")
      .update(payload)
      .eq("order_code", orderCode);
    return;
  }

  const store = readLocalStore();
  const idx = store.orders.findIndex((o) => o.order_code === orderCode);
  if (idx >= 0) {
    store.orders[idx].avighnalink_session_id = sessionId;
    if (typeof totalPaidPaise === "number" && totalPaidPaise > 0) {
      store.orders[idx].total_paid_paise = totalPaidPaise;
    }
    writeLocalStore(store);
  }
}

export async function getVaultOrderByCode(
  orderCode: string
): Promise<VaultOrderRecord | null> {
  const cleanCode = orderCode.trim().toUpperCase();
  const supabase = createSupabaseAdmin();

  if (supabase) {
    const { data, error } = await supabase
      .from("vault_orders")
      .select("*")
      .eq("order_code", cleanCode)
      .maybeSingle();

    if (error || !data) return null;
    return data as VaultOrderRecord;
  }

  const store = readLocalStore();
  return store.orders.find((o) => o.order_code.toUpperCase() === cleanCode) || null;
}

export async function getVaultOrderBySessionId(
  sessionId: string
): Promise<VaultOrderRecord | null> {
  const cleanSession = sessionId.trim();
  if (!cleanSession) return null;
  const supabase = createSupabaseAdmin();

  if (supabase) {
    const { data, error } = await supabase
      .from("vault_orders")
      .select("*")
      .eq("avighnalink_session_id", cleanSession)
      .maybeSingle();

    if (error || !data) return null;
    return data as VaultOrderRecord;
  }

  const store = readLocalStore();
  return (
    store.orders.find((o) => o.avighnalink_session_id === cleanSession) || null
  );
}

export async function isUtrAlreadyPaidElsewhere(
  utr: string,
  excludeOrderCode: string
): Promise<boolean> {
  const cleanUtr = utr.trim();
  const supabase = createSupabaseAdmin();

  if (supabase) {
    const { data } = await supabase
      .from("vault_orders")
      .select("order_code")
      .eq("utr", cleanUtr)
      .eq("status", "PAID")
      .neq("order_code", excludeOrderCode)
      .limit(1);

    return Boolean(data && data.length > 0);
  }

  const store = readLocalStore();
  return store.orders.some(
    (o) =>
      o.utr === cleanUtr &&
      o.status === "PAID" &&
      o.order_code !== excludeOrderCode
  );
}

export async function updateVaultOrderStatus(params: {
  orderCode: string;
  status: OrderStatus;
  utr?: string | null;
  paidAt?: string | null;
  rawUpstreamStatus?: string | null;
  rejectionReason?: string | null;
}): Promise<VaultOrderRecord | null> {
  const cleanCode = params.orderCode.trim().toUpperCase();
  const paidAtValue =
    params.status === "PAID" ? params.paidAt || new Date().toISOString() : null;
  const supabase = createSupabaseAdmin();

  if (supabase) {
    if (params.status === "PAID") {
      const { data: existingOrder } = await supabase
        .from("vault_orders")
        .select("*")
        .eq("order_code", cleanCode)
        .maybeSingle();

      if (!existingOrder) return null;

      // Never re-unlock EXPIRED, REJECTED, or FAILED orders
      if (
        existingOrder.status === "EXPIRED" ||
        existingOrder.status === "REJECTED" ||
        existingOrder.status === "FAILED"
      ) {
        return existingOrder as VaultOrderRecord;
      }

      if (existingOrder.status === "PAID") {
        // Idempotent replay: do not increment sales again or overwrite an existing UTR
        if (params.utr && !existingOrder.utr) {
          const { data: updatedUtr, error: utrErr } = await supabase
            .from("vault_orders")
            .update({ utr: params.utr })
            .eq("order_code", cleanCode)
            .is("utr", null)
            .select("*")
            .maybeSingle();
          if (!utrErr && updatedUtr) return updatedUtr as VaultOrderRecord;
        }
        return existingOrder as VaultOrderRecord;
      }

      const { data: parentLink } = await supabase
        .from("vault_links")
        .select("target_url")
        .eq("id", existingOrder.link_id)
        .maybeSingle();

      const snapshotUrl =
        existingOrder.delivered_target_url || parentLink?.target_url || null;

      const transitionPayload: Record<string, unknown> = {
        status: "PAID",
        paid_at: existingOrder.paid_at || paidAtValue,
        delivered_target_url: snapshotUrl,
        rejection_reason: null,
      };
      if (params.utr !== undefined) {
        transitionPayload.utr = params.utr;
      }
      if (params.rawUpstreamStatus !== undefined) {
        transitionPayload.raw_upstream_status = params.rawUpstreamStatus;
      }

      const { data: transitioned, error: transErr } = await supabase
        .from("vault_orders")
        .update(transitionPayload)
        .eq("order_code", cleanCode)
        .eq("status", "PENDING")
        .select("*")
        .maybeSingle();

      if (transErr) {
        if (transErr.code === "23505") {
          // Duplicate UTR constraint violation — refuse to mark paid
          return existingOrder as VaultOrderRecord;
        }
        throw new Error(transErr.message);
      }

      if (transitioned) {
        await supabase.rpc("increment_vault_link_sales", {
          p_link_id: transitioned.link_id,
        });
        return transitioned as VaultOrderRecord;
      }

      return getVaultOrderByCode(cleanCode);
    }

    const updatePayload: Record<string, unknown> = {
      status: params.status,
    };
    if (params.utr !== undefined) {
      updatePayload.utr = params.utr;
    }
    if (params.rawUpstreamStatus !== undefined) {
      updatePayload.raw_upstream_status = params.rawUpstreamStatus;
    }
    if (params.rejectionReason !== undefined) {
      updatePayload.rejection_reason = params.rejectionReason;
    }

    // Never downgrade an already-PAID order
    const { data, error } = await supabase
      .from("vault_orders")
      .update(updatePayload)
      .eq("order_code", cleanCode)
      .neq("status", "PAID")
      .select("*")
      .maybeSingle();

    if (error) return null;
    if (!data) {
      return getVaultOrderByCode(cleanCode);
    }
    return data as VaultOrderRecord;
  }

  const store = readLocalStore();
  const idx = store.orders.findIndex(
    (o) => o.order_code.toUpperCase() === cleanCode
  );
  if (idx < 0) return null;

  const prevOrder = store.orders[idx];
  const wasPaid = prevOrder.status === "PAID";
  if (wasPaid && params.status !== "PAID") {
    return prevOrder;
  }

  // Never re-unlock EXPIRED, REJECTED, or FAILED orders
  if (
    params.status === "PAID" &&
    (prevOrder.status === "EXPIRED" ||
      prevOrder.status === "REJECTED" ||
      prevOrder.status === "FAILED")
  ) {
    return prevOrder;
  }

  // Enforce unique UTR across PAID orders in local store too
  if (params.status === "PAID" && !wasPaid && params.utr) {
    const cleanUtr = params.utr.trim();
    const dupUtr = store.orders.some(
      (o) =>
        o.order_code.toUpperCase() !== cleanCode &&
        o.status === "PAID" &&
        o.utr === cleanUtr
    );
    if (dupUtr) {
      return prevOrder;
    }
  }

  const linkIdx = store.links.findIndex((l) => l.id === prevOrder.link_id);
  const linkRecord = linkIdx >= 0 ? store.links[linkIdx] : null;

  store.orders[idx] = {
    ...prevOrder,
    status: params.status,
    utr: params.utr !== undefined ? (wasPaid && prevOrder.utr ? prevOrder.utr : params.utr) : prevOrder.utr,
    raw_upstream_status:
      params.rawUpstreamStatus !== undefined
        ? params.rawUpstreamStatus
        : prevOrder.raw_upstream_status,
    rejection_reason:
      params.status === "PAID"
        ? null
        : params.rejectionReason !== undefined
        ? params.rejectionReason
        : prevOrder.rejection_reason,
    paid_at:
      params.status === "PAID"
        ? prevOrder.paid_at || paidAtValue
        : prevOrder.paid_at,
    delivered_target_url:
      params.status === "PAID"
        ? prevOrder.delivered_target_url || linkRecord?.target_url || null
        : prevOrder.delivered_target_url,
  };

  if (params.status === "PAID" && !wasPaid && linkIdx >= 0) {
    store.links[linkIdx] = {
      ...store.links[linkIdx],
      verified_sales_count:
        Number(store.links[linkIdx].verified_sales_count || 0) + 1,
    };
  }

  writeLocalStore(store);
  return store.orders[idx];
}

export interface SubmitFeedbackResult {
  ok: boolean;
  code?: "NOT_FOUND" | "NOT_PAID" | "ALREADY_SUBMITTED" | "SERVER_ERROR";
  message?: string;
  order?: VaultOrderRecord;
  linkTrust?: {
    trust_score: number;
    positive_feedback_count: number;
    report_count: number;
    is_frozen: boolean;
    freeze_reason: string | null;
  };
}

export async function submitOrderFeedback(params: {
  orderCode: string;
  rating: FeedbackRating;
  reason?: FeedbackReason | null;
}): Promise<SubmitFeedbackResult> {
  const cleanCode = params.orderCode.trim().toUpperCase();
  const submittedAt = new Date().toISOString();
  const cleanReason =
    params.rating === "REPORTED" ? params.reason || "OTHER" : null;
  const supabase = createSupabaseAdmin();

  if (supabase) {
    const { data: order, error: orderErr } = await supabase
      .from("vault_orders")
      .select("*")
      .eq("order_code", cleanCode)
      .maybeSingle();

    if (orderErr || !order) {
      return { ok: false, code: "NOT_FOUND", message: "Order not found." };
    }
    if (order.status !== "PAID") {
      return {
        ok: false,
        code: "NOT_PAID",
        message: "Feedback is only allowed on paid orders.",
      };
    }
    if (order.feedback_submitted_at) {
      return {
        ok: false,
        code: "ALREADY_SUBMITTED",
        message: "Feedback has already been submitted for this order.",
      };
    }

    const { data: updatedOrder, error: updOrderErr } = await supabase
      .from("vault_orders")
      .update({
        feedback_rating: params.rating,
        feedback_reason: cleanReason,
        feedback_submitted_at: submittedAt,
      })
      .eq("order_code", cleanCode)
      .eq("status", "PAID")
      .is("feedback_submitted_at", null)
      .select("*")
      .maybeSingle();

    if (updOrderErr) {
      return { ok: false, code: "SERVER_ERROR", message: updOrderErr.message };
    }
    if (!updatedOrder) {
      return {
        ok: false,
        code: "ALREADY_SUBMITTED",
        message: "Feedback has already been submitted for this order.",
      };
    }

    const { data: link } = await supabase
      .from("vault_links")
      .select(
        "id, positive_feedback_count, report_count, is_frozen, freeze_reason"
      )
      .eq("id", updatedOrder.link_id)
      .single();

    const nextPositive =
      Number(link?.positive_feedback_count ?? 0) +
      (params.rating === "WORKED" ? 1 : 0);
    const nextReports =
      Number(link?.report_count ?? 0) + (params.rating === "REPORTED" ? 1 : 0);
    const nextTrustScore = computeTrustScore(nextPositive, nextReports);
    const shouldFreeze = Boolean(link?.is_frozen) || nextReports >= 3;
    const nextFreezeReason = shouldFreeze
      ? link?.freeze_reason || "Auto-frozen after 3 verified buyer reports"
      : null;

    await supabase
      .from("vault_links")
      .update({
        positive_feedback_count: nextPositive,
        report_count: nextReports,
        trust_score: nextTrustScore,
        is_frozen: shouldFreeze,
        freeze_reason: nextFreezeReason,
      })
      .eq("id", updatedOrder.link_id);

    return {
      ok: true,
      order: updatedOrder as VaultOrderRecord,
      linkTrust: {
        trust_score: nextTrustScore,
        positive_feedback_count: nextPositive,
        report_count: nextReports,
        is_frozen: shouldFreeze,
        freeze_reason: nextFreezeReason,
      },
    };
  }

  // Local dev fallback store
  const store = readLocalStore();
  const orderIdx = store.orders.findIndex(
    (o) => o.order_code.toUpperCase() === cleanCode
  );
  if (orderIdx < 0) {
    return { ok: false, code: "NOT_FOUND", message: "Order not found." };
  }
  const order = store.orders[orderIdx];
  if (order.status !== "PAID") {
    return {
      ok: false,
      code: "NOT_PAID",
      message: "Feedback is only allowed on paid orders.",
    };
  }
  if (order.feedback_submitted_at) {
    return {
      ok: false,
      code: "ALREADY_SUBMITTED",
      message: "Feedback has already been submitted for this order.",
    };
  }

  const updatedOrder: VaultOrderRecord = {
    ...order,
    feedback_rating: params.rating,
    feedback_reason: cleanReason,
    feedback_submitted_at: submittedAt,
  };
  store.orders[orderIdx] = updatedOrder;

  const linkIdx = store.links.findIndex((l) => l.id === order.link_id);
  const link = linkIdx >= 0 ? store.links[linkIdx] : null;
  const nextPositive =
    Number(link?.positive_feedback_count ?? 0) +
    (params.rating === "WORKED" ? 1 : 0);
  const nextReports =
    Number(link?.report_count ?? 0) + (params.rating === "REPORTED" ? 1 : 0);
  const nextTrustScore = computeTrustScore(nextPositive, nextReports);
  const shouldFreeze = Boolean(link?.is_frozen) || nextReports >= 3;
  const nextFreezeReason = shouldFreeze
    ? link?.freeze_reason || "Auto-frozen after 3 verified buyer reports"
    : null;

  if (linkIdx >= 0) {
    store.links[linkIdx] = {
      ...store.links[linkIdx],
      positive_feedback_count: nextPositive,
      report_count: nextReports,
      trust_score: nextTrustScore,
      is_frozen: shouldFreeze,
      freeze_reason: nextFreezeReason,
    };
  }

  writeLocalStore(store);
  return {
    ok: true,
    order: updatedOrder,
    linkTrust: {
      trust_score: nextTrustScore,
      positive_feedback_count: nextPositive,
      report_count: nextReports,
      is_frozen: shouldFreeze,
      freeze_reason: nextFreezeReason,
    },
  };
}

export interface VerifiedReceiptBundle {
  order: VaultOrderRecord;
  link: PublicVaultLink;
  target_url: string | null;
}

/**
 * Server-side security rule:
 * target_url is ONLY returned when order.status === 'PAID'.
 */
export async function getOrderReceiptBundle(
  orderCode: string
): Promise<VerifiedReceiptBundle | null> {
  const cleanCode = orderCode.trim().toUpperCase();
  const supabase = createSupabaseAdmin();

  if (supabase) {
    const { data: order, error: orderErr } = await supabase
      .from("vault_orders")
      .select("*")
      .eq("order_code", cleanCode)
      .maybeSingle();

    if (orderErr || !order) return null;

    const { data: link, error: linkErr } = await supabase
      .from("vault_links")
      .select(order.status === "PAID" ? "*" : PUBLIC_LINK_COLUMNS)
      .eq("id", order.link_id)
      .maybeSingle();

    if (linkErr || !link) return null;

    const typedOrder = order as VaultOrderRecord;
    const typedLink = link as unknown as VaultLinkRecord;

    return {
      order: typedOrder,
      link: toPublicVaultLink(typedLink),
      target_url:
        typedOrder.status === "PAID"
          ? typedOrder.delivered_target_url || typedLink.target_url
          : null,
    };
  }

  const store = readLocalStore();
  const order = store.orders.find(
    (o) => o.order_code.toUpperCase() === cleanCode
  );
  if (!order) return null;

  const link = store.links.find((l) => l.id === order.link_id);
  if (!link) return null;

  return {
    order,
    link: toPublicVaultLink(link),
    target_url:
      order.status === "PAID"
        ? order.delivered_target_url || link.target_url
        : null,
  };
}

// ---------------------------------------------------------------------------
// v1.1.1 Telegram Bind Session Ownership Tracking
// ---------------------------------------------------------------------------

export async function createTelegramBindSessionRecord(params: {
  session_id: string;
  seller_user_id: string;
}): Promise<TelegramBindSessionRecord> {
  const now = new Date().toISOString();
  const supabase = createSupabaseAdmin();

  if (supabase) {
    const { data, error } = await supabase
      .from("telegram_bind_sessions")
      .upsert(
        {
          session_id: params.session_id,
          seller_user_id: params.seller_user_id,
          status: "PENDING",
          telegram_chat_id: null,
          updated_at: now,
        },
        { onConflict: "session_id" }
      )
      .select("*")
      .single();

    if (error || !data) {
      throw new Error(
        error?.message || "Failed to record Telegram bind session."
      );
    }
    return data as TelegramBindSessionRecord;
  }

  const store = readLocalStore();
  const record: TelegramBindSessionRecord = {
    session_id: params.session_id,
    seller_user_id: params.seller_user_id,
    status: "PENDING",
    telegram_chat_id: null,
    created_at: now,
    updated_at: now,
  };
  store.telegram_bind_sessions.unshift(record);
  writeLocalStore(store);
  return record;
}

export async function getTelegramBindSessionForUser(
  sessionId: string,
  sellerUserId: string
): Promise<{
  found: boolean;
  forbidden: boolean;
  session: TelegramBindSessionRecord | null;
}> {
  const cleanId = sessionId.trim();
  const supabase = createSupabaseAdmin();

  if (supabase) {
    const { data, error } = await supabase
      .from("telegram_bind_sessions")
      .select("*")
      .eq("session_id", cleanId)
      .maybeSingle();

    if (error || !data) {
      return { found: false, forbidden: false, session: null };
    }
    const row = data as TelegramBindSessionRecord;
    if (row.seller_user_id !== sellerUserId) {
      return { found: true, forbidden: true, session: null };
    }
    return { found: true, forbidden: false, session: row };
  }

  const store = readLocalStore();
  const found =
    store.telegram_bind_sessions.find((s) => s.session_id === cleanId) || null;
  if (!found) {
    return { found: false, forbidden: false, session: null };
  }
  if (found.seller_user_id !== sellerUserId) {
    return { found: true, forbidden: true, session: null };
  }
  return { found: true, forbidden: false, session: found };
}

export async function markTelegramBindSessionStatus(params: {
  sessionId: string;
  sellerUserId: string;
  status: TelegramBindSessionStatus;
  telegramChatId?: string | null;
}): Promise<TelegramBindSessionRecord | null> {
  const cleanId = params.sessionId.trim();
  const now = new Date().toISOString();
  const supabase = createSupabaseAdmin();

  if (supabase) {
    const payload: Record<string, unknown> = {
      status: params.status,
      updated_at: now,
    };
    if (params.telegramChatId !== undefined) {
      payload.telegram_chat_id = params.telegramChatId;
    }

    const { data, error } = await supabase
      .from("telegram_bind_sessions")
      .update(payload)
      .eq("session_id", cleanId)
      .eq("seller_user_id", params.sellerUserId)
      .select("*")
      .maybeSingle();

    if (params.status === "CONNECTED" && params.telegramChatId) {
      await supabase
        .from("vault_sellers")
        .update({
          telegram_chat_id: params.telegramChatId,
          updated_at: now,
        })
        .eq("user_id", params.sellerUserId);
    }

    if (error || !data) return null;
    return data as TelegramBindSessionRecord;
  }

  const store = readLocalStore();
  const idx = store.telegram_bind_sessions.findIndex(
    (s) => s.session_id === cleanId && s.seller_user_id === params.sellerUserId
  );
  if (idx < 0) return null;

  store.telegram_bind_sessions[idx] = {
    ...store.telegram_bind_sessions[idx],
    status: params.status,
    telegram_chat_id:
      params.telegramChatId !== undefined
        ? params.telegramChatId
        : store.telegram_bind_sessions[idx].telegram_chat_id,
    updated_at: now,
  };

  if (params.status === "CONNECTED" && params.telegramChatId) {
    const sellerIdx = store.sellers.findIndex(
      (s) => s.user_id === params.sellerUserId
    );
    if (sellerIdx >= 0) {
      store.sellers[sellerIdx] = {
        ...store.sellers[sellerIdx],
        telegram_chat_id: params.telegramChatId,
        updated_at: now,
      };
    }
  }

  writeLocalStore(store);
  return store.telegram_bind_sessions[idx];
}

// ---------------------------------------------------------------------------
// v1.1.1 Account Hub: Seller Owned Vaults, Safe Edit & Buyer Receipt Claiming
// ---------------------------------------------------------------------------

export async function getOwnedVaultsSummary(userId: string): Promise<{
  seller: VaultSellerRecord | null;
  vaults: DashboardVaultItem[];
  stats: {
    totalVaults: number;
    totalPaidUnlocks: number;
    totalEarnedPaise: number;
  };
}> {
  const seller = await getSellerByUserId(userId);
  if (!seller) {
    return {
      seller: null,
      vaults: [],
      stats: { totalVaults: 0, totalPaidUnlocks: 0, totalEarnedPaise: 0 },
    };
  }

  const supabase = createSupabaseAdmin();
  if (supabase) {
    const { data: linkRows, error } = await supabase
      .from("vault_links")
      .select(PUBLIC_LINK_COLUMNS)
      .eq("seller_id", seller.id)
      .order("created_at", { ascending: false });

    if (error || !linkRows || linkRows.length === 0) {
      return {
        seller,
        vaults: [],
        stats: { totalVaults: 0, totalPaidUnlocks: 0, totalEarnedPaise: 0 },
      };
    }

    const publicLinks = linkRows as PublicVaultLink[];
    const linkIds = publicLinks.map((l) => l.id);

    const { data: paidOrders } = await supabase
      .from("vault_orders")
      .select("link_id, amount_paise, buyer_fee_paise")
      .in("link_id", linkIds)
      .eq("status", "PAID");

    const orderAgg = new Map<string, { count: number; earnedPaise: number }>();
    const linkMap = new Map(publicLinks.map((l) => [l.id, l]));

    for (const o of paidOrders || []) {
      const parent = linkMap.get(o.link_id);
      if (!parent) continue;
      const fees = calculateFeeBreakdown(
        Number(o.amount_paise),
        Number(o.buyer_fee_paise) > 0,
        parent.platform_fee_bps
      );
      const prev = orderAgg.get(o.link_id) || { count: 0, earnedPaise: 0 };
      orderAgg.set(o.link_id, {
        count: prev.count + 1,
        earnedPaise: prev.earnedPaise + fees.sellerNetPaise,
      });
    }

    let totalPaidUnlocks = 0;
    let totalEarnedPaise = 0;

    const vaults: DashboardVaultItem[] = publicLinks.map((l) => {
      const agg = orderAgg.get(l.id);
      const paidUnlocksCount = agg
        ? agg.count
        : Number(l.verified_sales_count || 0);
      const earnedPaise = agg ? agg.earnedPaise : 0;
      totalPaidUnlocks += paidUnlocksCount;
      totalEarnedPaise += earnedPaise;
      return {
        ...l,
        paid_unlocks_count: paidUnlocksCount,
        earned_paise: earnedPaise,
      };
    });

    return {
      seller,
      vaults,
      stats: {
        totalVaults: vaults.length,
        totalPaidUnlocks,
        totalEarnedPaise,
      },
    };
  }

  const store = readLocalStore();
  const owned = store.links
    .filter((l) => l.seller_id === seller.id)
    .sort(
      (a, b) =>
        new Date(b.created_at).getTime() - new Date(a.created_at).getTime()
    );

  let totalPaidUnlocks = 0;
  let totalEarnedPaise = 0;

  const vaults: DashboardVaultItem[] = owned.map((l) => {
    const paid = store.orders.filter(
      (o) => o.link_id === l.id && o.status === "PAID"
    );
    const earnedPaise = paid.reduce(
      (sum, o) =>
        sum +
        calculateFeeBreakdown(
          o.amount_paise,
          o.buyer_fee_paise > 0,
          l.platform_fee_bps
        ).sellerNetPaise,
      0
    );
    const paidCount = paid.length || l.verified_sales_count;
    totalPaidUnlocks += paidCount;
    totalEarnedPaise += earnedPaise;
    return {
      ...toPublicVaultLink(l),
      paid_unlocks_count: paidCount,
      earned_paise: earnedPaise,
    };
  });

  return {
    seller,
    vaults,
    stats: {
      totalVaults: vaults.length,
      totalPaidUnlocks,
      totalEarnedPaise,
    },
  };
}

export async function updateOwnedVaultLink(params: {
  slug: string;
  userId: string;
  title?: string;
  price_paise?: number;
  is_active?: boolean;
  target_url?: string;
  url_status_code?: number;
  url_verified_at?: string;
}): Promise<{
  ok: boolean;
  code?: "NOT_FOUND" | "FORBIDDEN" | "FROZEN_LOCKED" | "SERVER_ERROR";
  message?: string;
  link?: PublicVaultLink;
}> {
  const cleanSlug = params.slug.trim().toLowerCase();
  const seller = await getSellerByUserId(params.userId);
  const supabase = createSupabaseAdmin();

  if (supabase) {
    const { data: existing, error: fetchErr } = await supabase
      .from("vault_links")
      .select("id, seller_id, is_frozen")
      .eq("slug", cleanSlug)
      .maybeSingle();

    if (fetchErr || !existing) {
      return { ok: false, code: "NOT_FOUND", message: "Vault link not found." };
    }

    if (!seller || existing.seller_id !== seller.id) {
      return {
        ok: false,
        code: "FORBIDDEN",
        message: "You do not have permission to edit this vault link.",
      };
    }

    if (existing.is_frozen && params.is_active === true) {
      return {
        ok: false,
        code: "FROZEN_LOCKED",
        message:
          "Frozen vaults cannot be resumed by the seller due to buyer safety reports.",
      };
    }

    const updateFields: Record<string, unknown> = {};
    if (params.title !== undefined) updateFields.title = params.title;
    if (params.price_paise !== undefined)
      updateFields.price_paise = params.price_paise;
    if (params.is_active !== undefined) updateFields.is_active = params.is_active;
    if (params.target_url !== undefined) {
      updateFields.target_url = params.target_url;
      updateFields.destination_domain = extractDestinationDomain(
        params.target_url
      );
      if (params.url_status_code !== undefined) {
        updateFields.url_status_code = params.url_status_code;
      }
      if (params.url_verified_at !== undefined) {
        updateFields.url_verified_at = params.url_verified_at;
      }
    }

    const { data: updated, error: updErr } = await supabase
      .from("vault_links")
      .update(updateFields)
      .eq("id", existing.id)
      .eq("seller_id", seller.id)
      .select(PUBLIC_LINK_COLUMNS)
      .single();

    if (updErr || !updated) {
      return {
        ok: false,
        code: "SERVER_ERROR",
        message: updErr?.message || "Failed to update vault link.",
      };
    }

    return { ok: true, link: updated as PublicVaultLink };
  }

  const store = readLocalStore();
  const idx = store.links.findIndex((l) => l.slug.toLowerCase() === cleanSlug);
  if (idx < 0) {
    return { ok: false, code: "NOT_FOUND", message: "Vault link not found." };
  }
  const existing = store.links[idx];
  if (!seller || existing.seller_id !== seller.id) {
    return {
      ok: false,
      code: "FORBIDDEN",
      message: "You do not have permission to edit this vault link.",
    };
  }
  if (existing.is_frozen && params.is_active === true) {
    return {
      ok: false,
      code: "FROZEN_LOCKED",
      message:
        "Frozen vaults cannot be resumed by the seller due to buyer safety reports.",
    };
  }

  store.links[idx] = {
    ...existing,
    ...(params.title !== undefined ? { title: params.title } : {}),
    ...(params.price_paise !== undefined
      ? { price_paise: params.price_paise }
      : {}),
    ...(params.is_active !== undefined ? { is_active: params.is_active } : {}),
    ...(params.target_url !== undefined
      ? {
          target_url: params.target_url,
          destination_domain: extractDestinationDomain(params.target_url),
          url_status_code: params.url_status_code ?? existing.url_status_code,
          url_verified_at: params.url_verified_at ?? existing.url_verified_at,
        }
      : {}),
  };
  writeLocalStore(store);
  return { ok: true, link: toPublicVaultLink(store.links[idx]) };
}

export async function getClaimedReceiptsForBuyer(
  userId: string
): Promise<DashboardReceiptItem[]> {
  const supabase = createSupabaseAdmin();

  if (supabase) {
    const { data: orders, error } = await supabase
      .from("vault_orders")
      .select(
        "order_code, link_id, amount_paise, buyer_fee_paise, total_paid_paise, utr, paid_at, created_at, delivered_target_url"
      )
      .eq("buyer_user_id", userId)
      .eq("status", "PAID")
      .order("paid_at", { ascending: false })
      .order("created_at", { ascending: false });

    if (error || !orders || orders.length === 0) {
      return [];
    }

    const linkIds = Array.from(new Set(orders.map((o) => o.link_id)));
    const { data: links } = await supabase
      .from("vault_links")
      .select("id, slug, title, destination_domain, target_url")
      .in("id", linkIds);

    const linkMap = new Map(
      (links || []).map((l) => [
        l.id,
        l as {
          id: string;
          slug: string;
          title: string;
          destination_domain: string;
          target_url: string;
        },
      ])
    );

    const items: DashboardReceiptItem[] = [];
    for (const o of orders) {
      const parent = linkMap.get(o.link_id);
      const targetUrl = o.delivered_target_url || parent?.target_url || "";
      if (!parent || !targetUrl) continue;
      items.push({
        order_code: o.order_code,
        link_slug: parent.slug,
        link_title: parent.title,
        destination_domain: parent.destination_domain,
        amount_paise: o.amount_paise,
        buyer_fee_paise: o.buyer_fee_paise,
        total_paid_paise: o.total_paid_paise,
        utr: o.utr,
        paid_at: o.paid_at,
        created_at: o.created_at,
        target_url: targetUrl,
      });
    }
    return items;
  }

  const store = readLocalStore();
  return store.orders
    .filter((o) => o.buyer_user_id === userId && o.status === "PAID")
    .sort(
      (a, b) =>
        new Date(b.paid_at || b.created_at).getTime() -
        new Date(a.paid_at || a.created_at).getTime()
    )
    .map((o) => {
      const parent = store.links.find((l) => l.id === o.link_id);
      return {
        order_code: o.order_code,
        link_slug: parent?.slug || "",
        link_title: parent?.title || "Unlocked Vault",
        destination_domain: parent?.destination_domain || "external-link",
        amount_paise: o.amount_paise,
        buyer_fee_paise: o.buyer_fee_paise,
        total_paid_paise: o.total_paid_paise,
        utr: o.utr,
        paid_at: o.paid_at,
        created_at: o.created_at,
        target_url: o.delivered_target_url || parent?.target_url || "",
      };
    })
    .filter((item) => Boolean(item.target_url));
}

export async function claimPaidReceipt(params: {
  orderCode: string;
  userId: string;
}): Promise<{
  ok: boolean;
  code?:
    | "INVALID_FORMAT"
    | "NOT_FOUND"
    | "NOT_PAID"
    | "ALREADY_CLAIMED"
    | "SERVER_ERROR";
  alreadyClaimedByYou?: boolean;
  orderCode?: string;
  message?: string;
}> {
  const cleanCode = params.orderCode.trim().toUpperCase();
  if (!/^VL-[A-Z0-9]{4,12}$/.test(cleanCode)) {
    return {
      ok: false,
      code: "INVALID_FORMAT",
      message: "Enter a valid VaultLink order code (e.g. VL-8F3K9A).",
    };
  }

  const supabase = createSupabaseAdmin();
  if (supabase) {
    const { data: order, error: fetchErr } = await supabase
      .from("vault_orders")
      .select("order_code, status, buyer_user_id")
      .eq("order_code", cleanCode)
      .maybeSingle();

    if (fetchErr || !order) {
      return {
        ok: false,
        code: "NOT_FOUND",
        message: `Receipt ${cleanCode} was not found.`,
      };
    }

    if (order.status !== "PAID") {
      return {
        ok: false,
        code: "NOT_PAID",
        message: "Only verified paid receipts can be claimed.",
      };
    }

    if (order.buyer_user_id === params.userId) {
      return {
        ok: true,
        alreadyClaimedByYou: true,
        orderCode: order.order_code,
      };
    }

    if (order.buyer_user_id && order.buyer_user_id !== params.userId) {
      return {
        ok: false,
        code: "ALREADY_CLAIMED",
        message: "This receipt is already linked to another account.",
      };
    }

    // Atomic conditional claim guard prevents two simultaneous requests claiming same receipt
    const { data: claimedRow, error: updErr } = await supabase
      .from("vault_orders")
      .update({ buyer_user_id: params.userId })
      .eq("order_code", cleanCode)
      .eq("status", "PAID")
      .is("buyer_user_id", null)
      .select("order_code, buyer_user_id")
      .maybeSingle();

    if (updErr) {
      return {
        ok: false,
        code: "SERVER_ERROR",
        message: updErr.message,
      };
    }

    if (claimedRow) {
      return {
        ok: true,
        alreadyClaimedByYou: false,
        orderCode: claimedRow.order_code,
      };
    }

    // Re-read after race condition
    const { data: reread } = await supabase
      .from("vault_orders")
      .select("order_code, buyer_user_id")
      .eq("order_code", cleanCode)
      .maybeSingle();

    if (reread?.buyer_user_id === params.userId) {
      return {
        ok: true,
        alreadyClaimedByYou: true,
        orderCode: reread.order_code,
      };
    }

    return {
      ok: false,
      code: "ALREADY_CLAIMED",
      message: "This receipt is already linked to another account.",
    };
  }

  const store = readLocalStore();
  const idx = store.orders.findIndex(
    (o) => o.order_code.toUpperCase() === cleanCode
  );
  if (idx < 0) {
    return {
      ok: false,
      code: "NOT_FOUND",
      message: `Receipt ${cleanCode} was not found.`,
    };
  }
  const order = store.orders[idx];
  if (order.status !== "PAID") {
    return {
      ok: false,
      code: "NOT_PAID",
      message: "Only verified paid receipts can be claimed.",
    };
  }
  if (order.buyer_user_id === params.userId) {
    return {
      ok: true,
      alreadyClaimedByYou: true,
      orderCode: order.order_code,
    };
  }
  if (order.buyer_user_id && order.buyer_user_id !== params.userId) {
    return {
      ok: false,
      code: "ALREADY_CLAIMED",
      message: "This receipt is already linked to another account.",
    };
  }

  store.orders[idx] = { ...order, buyer_user_id: params.userId };
  writeLocalStore(store);
  return {
    ok: true,
    alreadyClaimedByYou: false,
    orderCode: order.order_code,
  };
}
