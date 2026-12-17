import type { Metadata } from "next";
import Link from "next/link";
import {
  ArrowLeft,
  Clock,
  Globe,
  Lock,
  Receipt,
  ShieldAlert,
  ShieldCheck,
} from "lucide-react";
import { getAuthenticatedUser } from "@/lib/auth";
import { getOrderReceiptBundle } from "@/lib/db";
import { formatInrFromPaise } from "@/lib/pricing";
import { Navbar } from "@/components/ui/Navbar";
import { ReceiptCopyActions } from "@/components/receipt/ReceiptCopyActions";
import { SaveReceiptButton } from "@/components/receipt/SaveReceiptButton";
import { DeliveryFeedbackCard } from "@/components/feedback/DeliveryFeedbackCard";
import { PlgFooter } from "@/components/ui/PlgFooter";

export const dynamic = "force-dynamic";

export async function generateMetadata(context: {
  params: Promise<{ order_code: string }>;
}): Promise<Metadata> {
  const { order_code } = await context.params;
  return {
    title: `Receipt ${order_code.toUpperCase()} — VaultLink`,
    description: "Permanent digital receipt and verified link vault.",
  };
}

function formatReceiptTimestamp(isoString: string | null): string {
  if (!isoString) return "Pending";
  try {
    return new Intl.DateTimeFormat("en-IN", {
      dateStyle: "medium",
      timeStyle: "short",
      timeZone: "Asia/Kolkata",
    }).format(new Date(isoString));
  } catch {
    return isoString;
  }
}

export default async function ReceiptPage(context: {
  params: Promise<{ order_code: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const [{ order_code }, params, user] = await Promise.all([
    context.params,
    context.searchParams,
    getAuthenticatedUser().catch(() => null),
  ]);
  const bundle = await getOrderReceiptBundle(order_code);
  const rawClaim = Array.isArray(params.claim) ? params.claim[0] : params.claim;
  const autoClaim = rawClaim === "1";

  if (!bundle) {
    return (
      <div className="min-h-screen bg-[#09090B] text-[#FAFAFA]">
        <Navbar showCreateCta={true} />
        <main className="mx-auto max-w-[460px] px-4 py-20">
          <div className="vault-card rounded-2xl p-8 text-center">
            <div className="mx-auto mb-4 flex h-11 w-11 items-center justify-center rounded-xl border border-white/[0.08] bg-[#18181B]">
              <ShieldAlert className="h-5 w-5 text-[#A1A1AA]" strokeWidth={1.5} />
            </div>
            <h1 className="font-display text-xl font-semibold tracking-[-0.03em] text-[#FAFAFA]">
              Receipt Not Found
            </h1>
            <p className="mt-2 text-sm text-[#A1A1AA]">
              No payment record matched order code{" "}
              <span className="font-mono-tabular text-[#FAFAFA]">
                {order_code.toUpperCase()}
              </span>
              .
            </p>
            <Link
              href="/"
              className="mt-6 inline-flex h-11 items-center justify-center gap-2 rounded-xl border border-white/[0.08] bg-[#18181B] px-5 text-sm font-medium text-[#FAFAFA] transition-all hover:border-white/[0.16] active:scale-[0.98]"
            >
              <ArrowLeft className="h-4 w-4" strokeWidth={1.5} />
              <span>Return Home</span>
            </Link>
          </div>
        </main>
      </div>
    );
  }

  const { order, link, target_url } = bundle;
  const isPaid = order.status === "PAID" && Boolean(target_url);
  const extraPaise = Math.max(
    0,
    order.total_paid_paise - (order.amount_paise + order.buyer_fee_paise)
  );

  if (!isPaid || !target_url) {
    return (
      <div className="min-h-screen bg-[#09090B] text-[#FAFAFA]">
        <Navbar showCreateCta={true} />
        <main className="mx-auto max-w-[460px] px-4 py-14">
          <div className="vault-card rounded-2xl p-6 sm:p-8">
            <div className="flex items-center justify-between border-b border-white/[0.08] pb-4">
              <span className="inline-flex items-center gap-1.5 rounded-full border border-white/[0.08] bg-[#18181B] px-3 py-1 font-mono-tabular text-xs text-[#A1A1AA]">
                <Clock className="h-3.5 w-3.5" strokeWidth={1.5} />
                {order.status}
              </span>
              <span className="font-mono-tabular text-xs text-[#71717A]">
                {order.order_code}
              </span>
            </div>

            <div className="mt-5 space-y-2">
              <h1 className="font-display text-xl font-semibold tracking-[-0.03em] text-[#FAFAFA]">
                Payment Verification Required
              </h1>
              <p className="text-sm text-[#A1A1AA]">
                Destination link for{" "}
                <span className="text-[#FAFAFA]">{link.title}</span> remains
                sealed until UPI settlement is confirmed.
              </p>
            </div>

            <div className="mt-5 flex items-center gap-2 rounded-xl border border-white/[0.08] bg-[#18181B] px-3.5 py-2.5 text-xs text-[#A1A1AA]">
              <Lock className="h-3.5 w-3.5 text-[#71717A]" strokeWidth={1.5} />
              <span className="font-mono-tabular">
                Locked · {link.destination_domain}
              </span>
            </div>

            <Link
              href={`/${link.slug}`}
              className="mt-6 flex h-12 w-full items-center justify-center gap-2 rounded-xl bg-[#10B981] text-sm font-semibold text-[#09090B] transition-all duration-150 hover:bg-[#059669] active:scale-[0.98]"
            >
              <span>Complete Payment to Unlock</span>
            </Link>
          </div>
        </main>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-[#09090B] text-[#FAFAFA]">
      <Navbar showCreateCta={true} />

      <main className="relative px-4 py-8 sm:py-14">
        <div className="mx-auto max-w-[460px]">
          <div className="vault-card relative overflow-hidden rounded-2xl">
            <div className="vault-ambient pointer-events-none absolute inset-0" />

            <div className="relative">
              {/* Pass Header */}
              <div className="flex items-center justify-between border-b border-white/[0.08] px-6 py-5">
                <div className="flex items-center gap-2.5">
                  <span className="flex h-8 w-8 items-center justify-center rounded-lg border border-emerald-500/30 bg-emerald-500/10 text-[#10B981]">
                    <Receipt className="h-4 w-4" strokeWidth={1.5} />
                  </span>
                  <div>
                    <div className="text-xs font-medium text-[#A1A1AA]">
                      Digital Receipt Pass
                    </div>
                    <div className="font-mono-tabular text-sm font-semibold text-[#FAFAFA]">
                      {order.order_code}
                    </div>
                  </div>
                </div>

                <span className="inline-flex items-center gap-1.5 rounded-full border border-emerald-500/30 bg-emerald-500/10 px-3 py-1 font-mono-tabular text-[11px] font-medium text-[#10B981]">
                  <ShieldCheck className="h-3.5 w-3.5" strokeWidth={1.5} />
                  VERIFIED PAID
                </span>
              </div>

              {/* Asset Summary */}
              <div className="space-y-5 p-6">
                <div className="space-y-1">
                  <h1 className="font-display text-xl font-semibold tracking-[-0.03em] text-[#FAFAFA]">
                    {link.title}
                  </h1>
                  {link.description && (
                    <p className="text-sm text-[#A1A1AA]">{link.description}</p>
                  )}
                </div>

                {/* Security Ledger Rows */}
                <div className="space-y-3 rounded-xl border border-white/[0.08] bg-[#18181B] p-4 text-xs">
                  <div className="flex items-center justify-between">
                    <span className="text-[#71717A]">Order Code</span>
                    <span className="font-mono-tabular font-medium text-[#FAFAFA]">
                      {order.order_code}
                    </span>
                  </div>
                  <div className="flex items-center justify-between">
                    <span className="text-[#71717A]">Verified Timestamp</span>
                    <span className="font-mono-tabular text-[#A1A1AA]">
                      {formatReceiptTimestamp(order.paid_at || order.created_at)}
                    </span>
                  </div>
                  <div className="flex items-center justify-between">
                    <span className="text-[#71717A]">UTR Reference</span>
                    <span className="font-mono-tabular text-[#FAFAFA]">
                      {order.utr || "INSTANT_UPI"}
                    </span>
                  </div>
                  <div className="flex items-center justify-between">
                    <span className="text-[#71717A]">Destination Domain</span>
                    <span className="inline-flex items-center gap-1.5 font-mono-tabular text-[#A1A1AA]">
                      <Globe className="h-3 w-3 text-[#71717A]" strokeWidth={1.5} />
                      {link.destination_domain}
                    </span>
                  </div>

                  <div className="space-y-1.5 border-t border-white/[0.08] pt-3">
                    <div className="flex items-center justify-between text-[#A1A1AA]">
                      <span>Item Price</span>
                      <span className="font-mono-tabular">
                        {formatInrFromPaise(order.amount_paise)}
                      </span>
                    </div>
                    {order.buyer_fee_paise > 0 && (
                      <div className="flex items-center justify-between text-[#A1A1AA]">
                        <span>Convenience Fee (3%)</span>
                        <span className="font-mono-tabular">
                          +{formatInrFromPaise(order.buyer_fee_paise)}
                        </span>
                      </div>
                    )}
                    {extraPaise > 0 && (
                      <div className="flex items-center justify-between text-[#71717A]">
                        <span>Unique verification paise</span>
                        <span className="font-mono-tabular">
                          +{formatInrFromPaise(extraPaise)}
                        </span>
                      </div>
                    )}
                    <div className="flex items-center justify-between pt-1 text-sm font-medium text-[#FAFAFA]">
                      <span>Total Paid</span>
                      <span className="font-mono-tabular font-semibold text-[#10B981]">
                        {formatInrFromPaise(order.total_paid_paise)}
                      </span>
                    </div>
                  </div>
                </div>

                {/* Revealed Permanent Target URL */}
                <div className="rounded-xl border border-white/[0.08] bg-[#18181B] p-4">
                  <div className="mb-1.5 text-[11px] font-medium uppercase tracking-wider text-[#71717A]">
                    Unlocked Destination URL
                  </div>
                  <p className="break-all font-mono-tabular text-xs sm:text-sm text-[#FAFAFA]">
                    {target_url}
                  </p>
                </div>

                <ReceiptCopyActions
                  targetUrl={target_url}
                  orderCode={order.order_code}
                />

                <SaveReceiptButton
                  orderCode={order.order_code}
                  initialIsClaimed={Boolean(order.buyer_user_id)}
                  initialClaimedByCurrentUser={Boolean(
                    user && order.buyer_user_id === user.id
                  )}
                  isLoggedIn={Boolean(user)}
                  autoClaim={autoClaim}
                />

                <DeliveryFeedbackCard
                  orderCode={order.order_code}
                  initialRating={order.feedback_rating}
                  initialReason={order.feedback_reason}
                  initialSubmittedAt={order.feedback_submitted_at}
                />
              </div>
            </div>
          </div>

          <PlgFooter />
        </div>
      </main>
    </div>
  );
}
