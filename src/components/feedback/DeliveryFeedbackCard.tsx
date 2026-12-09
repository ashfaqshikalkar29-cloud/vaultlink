"use client";

import { useState } from "react";
import { CheckCircle2, Flag, Loader2, ShieldCheck, ThumbsUp } from "lucide-react";
import type { FeedbackRating, FeedbackReason } from "@/types/vaultlink";

interface DeliveryFeedbackCardProps {
  orderCode: string;
  initialRating?: FeedbackRating | null;
  initialReason?: FeedbackReason | null;
  initialSubmittedAt?: string | null;
  compact?: boolean;
}

const REPORT_REASONS: Array<{ value: FeedbackReason; label: string }> = [
  { value: "DEAD_LINK", label: "Dead Link" },
  { value: "FAKE_OR_WRONG_ASSET", label: "Fake / Wrong Asset" },
  { value: "ACCESS_DENIED", label: "Access Denied" },
  { value: "OTHER", label: "Other" },
];

function formatReasonLabel(reason?: FeedbackReason | null): string {
  const match = REPORT_REASONS.find((r) => r.value === reason);
  return match ? match.label : "Reported";
}

export function DeliveryFeedbackCard({
  orderCode,
  initialRating = null,
  initialReason = null,
  initialSubmittedAt = null,
  compact = false,
}: DeliveryFeedbackCardProps) {
  const [submittedRating, setSubmittedRating] = useState<FeedbackRating | null>(
    initialRating
  );
  const [submittedReason, setSubmittedReason] = useState<FeedbackReason | null>(
    initialReason
  );
  const [submittedAt, setSubmittedAt] = useState<string | null>(
    initialSubmittedAt
  );

  const [reportOpen, setReportOpen] = useState(false);
  const [selectedReason, setSelectedReason] =
    useState<FeedbackReason>("DEAD_LINK");
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  async function submitFeedback(
    rating: FeedbackRating,
    reason?: FeedbackReason
  ) {
    setSubmitting(true);
    setErrorMsg(null);
    try {
      const res = await fetch(
        `/api/orders/${encodeURIComponent(orderCode)}/feedback`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(
            rating === "REPORTED" ? { rating, reason } : { rating }
          ),
        }
      );

      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setErrorMsg(
          String(data.message || data.error || "Could not save feedback.")
        );
        return;
      }

      setSubmittedRating(rating);
      setSubmittedReason(rating === "REPORTED" ? reason || "OTHER" : null);
      setSubmittedAt(
        String(data.feedback_submitted_at || new Date().toISOString())
      );
      setReportOpen(false);
    } catch {
      setErrorMsg("Network error submitting feedback.");
    } finally {
      setSubmitting(false);
    }
  }

  if (submittedAt && submittedRating) {
    return (
      <div
        className={`rounded-xl border p-3.5 ${
          submittedRating === "WORKED"
            ? "border-emerald-500/30 bg-emerald-500/10"
            : "border-rose-500/25 bg-rose-500/5"
        }`}
      >
        <div className="flex items-center gap-2 text-xs font-medium">
          {submittedRating === "WORKED" ? (
            <>
              <CheckCircle2
                className="h-4 w-4 shrink-0 text-[#10B981]"
                strokeWidth={1.5}
              />
              <span className="text-emerald-200">
                Delivery confirmed — thank you for verifying this vault.
              </span>
            </>
          ) : (
            <>
              <Flag
                className="h-4 w-4 shrink-0 text-rose-400"
                strokeWidth={1.5}
              />
              <span className="text-rose-200">
                Issue reported ({formatReasonLabel(submittedReason)}) — logged
                for VaultLink trust protection.
              </span>
            </>
          )}
        </div>
      </div>
    );
  }

  return (
    <div
      className={`rounded-xl border border-white/[0.08] bg-[#18181B] ${
        compact ? "p-3.5 space-y-2.5" : "p-4 space-y-3"
      }`}
    >
      <div className="flex items-center justify-between gap-2">
        <div className="inline-flex items-center gap-1.5 text-xs font-medium text-[#FAFAFA]">
          <ShieldCheck
            className="h-3.5 w-3.5 text-[#10B981]"
            strokeWidth={1.5}
          />
          <span>Verify Delivery (15 sec)</span>
        </div>
        <span className="font-mono-tabular text-[11px] text-[#71717A]">
          {orderCode}
        </span>
      </div>

      <div className="grid grid-cols-2 gap-2">
        <button
          type="button"
          disabled={submitting}
          onClick={() => submitFeedback("WORKED")}
          className="inline-flex h-9 items-center justify-center gap-1.5 rounded-lg border border-emerald-500/30 bg-emerald-500/10 px-3 text-xs font-medium text-[#10B981] transition-all duration-150 hover:bg-emerald-500/15 active:scale-[0.98] disabled:opacity-50"
        >
          {submitting && !reportOpen ? (
            <Loader2 className="h-3.5 w-3.5 animate-spin" strokeWidth={1.5} />
          ) : (
            <ThumbsUp className="h-3.5 w-3.5" strokeWidth={1.5} />
          )}
          <span>Worked Great</span>
        </button>

        <button
          type="button"
          disabled={submitting}
          onClick={() => setReportOpen((prev) => !prev)}
          className={`inline-flex h-9 items-center justify-center gap-1.5 rounded-lg border px-3 text-xs font-medium transition-all duration-150 active:scale-[0.98] disabled:opacity-50 ${
            reportOpen
              ? "border-rose-500/40 bg-rose-500/15 text-rose-200"
              : "border-rose-500/25 bg-rose-500/5 text-rose-300 hover:border-rose-500/40"
          }`}
        >
          <Flag className="h-3.5 w-3.5" strokeWidth={1.5} />
          <span>Report Issue</span>
        </button>
      </div>

      {reportOpen && (
        <div className="space-y-2.5 border-t border-white/[0.08] pt-2.5">
          <div className="flex flex-wrap gap-1.5">
            {REPORT_REASONS.map((item) => {
              const active = selectedReason === item.value;
              return (
                <button
                  key={item.value}
                  type="button"
                  onClick={() => setSelectedReason(item.value)}
                  className={`rounded-lg border px-2.5 py-1 text-[11px] font-medium transition-all active:scale-[0.98] ${
                    active
                      ? "border-rose-500/45 bg-rose-500/15 text-rose-200"
                      : "border-white/[0.08] bg-[#09090B] text-[#A1A1AA] hover:border-white/[0.16] hover:text-[#FAFAFA]"
                  }`}
                >
                  {item.label}
                </button>
              );
            })}
          </div>
          <button
            type="button"
            disabled={submitting}
            onClick={() => submitFeedback("REPORTED", selectedReason)}
            className="flex h-9 w-full items-center justify-center gap-1.5 rounded-lg border border-rose-500/35 bg-rose-500/15 text-xs font-medium text-rose-200 transition-all hover:bg-rose-500/20 active:scale-[0.98] disabled:opacity-50"
          >
            {submitting ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" strokeWidth={1.5} />
            ) : (
              <Flag className="h-3.5 w-3.5" strokeWidth={1.5} />
            )}
            <span>Submit Report</span>
          </button>
        </div>
      )}

      {errorMsg && <p className="text-[11px] text-rose-400">{errorMsg}</p>}
    </div>
  );
}
