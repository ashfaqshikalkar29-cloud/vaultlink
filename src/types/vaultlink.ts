export type OrderStatus = "PENDING" | "PAID" | "FAILED";
export type FeedbackRating = "WORKED" | "REPORTED";
export type FeedbackReason =
  | "DEAD_LINK"
  | "FAKE_OR_WRONG_ASSET"
  | "ACCESS_DENIED"
  | "OTHER";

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
 * Safe public projection for `/[slug]` prior to payment.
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

export interface VaultOrderRecord {
  id: string;
  order_code: string;
  link_id: string;
  amount_paise: number;
  buyer_fee_paise: number;
  total_paid_paise: number;
  avighnalink_session_id: string | null;
  utr: string | null;
  status: OrderStatus;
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
  status: OrderStatus;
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
  feedback_rating: FeedbackRating | null;
  feedback_reason: FeedbackReason | null;
  feedback_submitted_at: string | null;
}
