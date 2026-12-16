import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { createSupabaseAdmin } from "@/lib/supabase";
import {
  DEFAULT_PLATFORM_FEE_BPS,
  extractDestinationDomain,
} from "@/lib/pricing";
import { generateOrderCode, generateSlug } from "@/lib/ids";
import type {
  ApprovalMode,
  FeedbackRating,
  FeedbackReason,
  OrderStatus,
  PublicVaultLink,
  VaultLinkRecord,
  VaultOrderRecord,
  VaultSellerRecord,
} from "@/types/vaultlink";

interface LocalDevStore {
  sellers: VaultSellerRecord[];
  links: VaultLinkRecord[];
  orders: VaultOrderRecord[];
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
      .eq("is_active", true)
      .maybeSingle();

    if (error || !data) return null;
    return data as PublicVaultLink;
  }

  const store = readLocalStore();
  const found = store.links.find(
    (l) => l.slug.toLowerCase() === cleanSlug && l.is_active
  );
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
        .neq("status", "PAID")
        .select("*")
        .maybeSingle();

      if (!transErr && transitioned) {
        await supabase.rpc("increment_vault_link_sales", {
          p_link_id: transitioned.link_id,
        });
        return transitioned as VaultOrderRecord;
      }

      if (params.utr && !existingOrder.utr) {
        const { data: updatedUtr } = await supabase
          .from("vault_orders")
          .update({ utr: params.utr })
          .eq("order_code", cleanCode)
          .select("*")
          .maybeSingle();
        if (updatedUtr) return updatedUtr as VaultOrderRecord;
      }

      return existingOrder as VaultOrderRecord;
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

  const linkIdx = store.links.findIndex((l) => l.id === prevOrder.link_id);
  const linkRecord = linkIdx >= 0 ? store.links[linkIdx] : null;

  store.orders[idx] = {
    ...prevOrder,
    status: params.status,
    utr: params.utr !== undefined ? params.utr : prevOrder.utr,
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
