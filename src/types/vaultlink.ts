export type OrderStatus =
  | "PENDING"
  | "PAID"
  | "REJECTED"
  | "EXPIRED"
  | "FAILED";

export type ApprovalMode = "MANUAL" | "AUTO";
export type FeedbackRating = "WORKED" | "REPORTED";
export type FeedbackReason =
  | "DEAD_LINK"
  | "FAKE_OR_WRONG_ASSET"
  | "ACCESS_DENIED"
  | "OTHER";

export type TelegramBindSessionStatus =
  | "PENDING"
  | "CONNECTED"
  | "EXPIRED"
  | "FAILED";

export interface VaultSellerRecord {
  id: string;
  user_id: string;
  email: string | null;
  display_name: string;
  upi_vpa: string;
  telegram_chat_id: string | null;
  default_approval_mode: ApprovalMode;
  avighnalink_app_id: string | null;
  created_at: string;
  updated_at: string;
}

export interface TelegramBindSessionRecord {
  session_id: string;
  seller_user_id: string;
  status: TelegramBindSessionStatus;
  telegram_chat_id: string | null;
  created_at: string;
  updated_at: string;
}

/**
 * Full database record for `vault_links`.
 * Server-only: NEVER serialize `target_url` to `/[slug]` client props before payment.
 */
export interface VaultLinkRecord {
  id: string;
  slug: string;
  title: string;
  description: string | null;
  target_url: string;
  destination_domain: string;
  price_paise: number;
  buyer_fee_enabled: boolean;
  seller_avighnalink_id: string;
  seller_id: string | null;
  approval_mode: ApprovalMode;
  platform_fee_bps: number;
  is_active: boolean;
  is_frozen: boolean;
  freeze_reason: string | null;
  verified_sales_count: number;
  positive_feedback_count: number;
  report_count: number;
  trust_score: number;
  url_status_code: number | null;
  url_verified_at: string | null;
  created_at: string;
}

/**
 * Safe public projection for `/[slug]` and seller dashboard lists.
 * Strictly omits `target_url` and `telegram_chat_id`.
 */
export interface PublicVaultLink {
  id: string;
  slug: string;
  title: string;
  description: string | null;
  destination_domain: string;
  price_paise: number;
  buyer_fee_enabled: boolean;
  seller_avighnalink_id: string;
  seller_id: string | null;
  approval_mode: ApprovalMode;
  platform_fee_bps: number;
  is_active: boolean;
  is_frozen: boolean;
  freeze_reason: string | null;
  verified_sales_count: number;
  positive_feedback_count: number;
  report_count: number;
  trust_score: number;
  url_verified_at: string | null;
  created_at: string;
}

export interface DashboardVaultItem extends PublicVaultLink {
  paid_unlocks_count: number;
  earned_paise: number;
}

export interface DashboardReceiptItem {
  order_code: string;
  link_slug: string;
  link_title: string;
  destination_domain: string;
  amount_paise: number;
  buyer_fee_paise: number;
  total_paid_paise: number;
  utr: string | null;
  paid_at: string | null;
  created_at: string;
  target_url: string;
}

export interface VaultOrderRecord {
  id: string;
  order_code: string;
  link_id: string;
  buyer_user_id?: string | null;
  amount_paise: number;
  buyer_fee_paise: number;
  total_paid_paise: number;
  avighnalink_session_id: string | null;
  utr: string | null;
  status: OrderStatus;
  raw_upstream_status: string | null;
  rejection_reason: string | null;
  paid_at: string | null;
  delivered_target_url: string | null;
  feedback_rating: FeedbackRating | null;
  feedback_reason: FeedbackReason | null;
  feedback_submitted_at: string | null;
  created_at: string;
}

export interface FeeBreakdown {
  basePricePaise: number;
  buyerFeePaise: number;
  totalBuyerPaysPaise: number;
  platformFeePaise: number;
  vaultlinkFeePaise: number;
  avighnalinkFeePaise: number;
  sellerNetPaise: number;
}

export interface CheckoutSessionPayload {
  order_code: string;
  link_slug: string;
  amount_paise: number;
  buyer_fee_paise: number;
  total_paid_paise: number;
  payable_paise: number;
  extra_paise: number;
  avighnalink_session_id: string;
  upi_intent_uri: string;
  app_intent_uris: {
    standard: string;
    gpay: string;
    phonepe: string;
    paytm: string;
    bhim: string;
  };
  payee_vpa: string;
  payee_name: string;
  approval_mode: ApprovalMode;
  status: OrderStatus;
  raw_upstream_status?: string | null;
  rejection_reason?: string | null;
  expires_at: string;
  mode: "AVIGHNALINK_LIVE" | "DEV_FALLBACK";
  dev_fallback_allowed?: boolean;
  fallback_reason?: string;
}

export interface UnlockedPayload {
  order_code: string;
  status: "PAID";
  target_url: string;
  destination_domain: string;
  utr: string | null;
  amount_paise: number;
  buyer_fee_paise: number;
  total_paid_paise: number;
  paid_at: string | null;
  receipt_path: string;
  is_claimed?: boolean;
  claimed_by_current_user?: boolean;
  feedback_rating: FeedbackRating | null;
  feedback_reason: FeedbackReason | null;
  feedback_submitted_at: string | null;
}

export interface GasLedgerEntry {
  id: string;
  amount_paise: number;
  balance_after_paise: number | null;
  entry_type: string;
  description: string;
  created_at: string;
}

export interface ConnectedSellerWallet {
  exists?: boolean;
  external_seller_id?: string;
  balance_paise: number;
  tier: number | string;
  tier_label?: string;
  promo_status: string | null;
  checkout_paused: boolean;
  overdraft_grace_expires_at: string | null;
  overdraft_overdue?: boolean;
  ledger: GasLedgerEntry[];
}

export interface SellerTopupSession {
  order_id: string;
  checkout_url: string;
  base_amount_paise: number;
  exact_payable_paise: number;
  surge_paise: number;
  expires_at: string;
}
