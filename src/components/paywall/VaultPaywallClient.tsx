"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import {
  AlertCircle,
  AlertTriangle,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Clock,
  Download,
  ExternalLink,
  Globe,
  Loader2,
  Lock,
  PauseCircle,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
  Smartphone,
  Terminal,
  Unlock,
} from "lucide-react";
import { QRCodeSVG } from "qrcode.react";
import {
  calculateFeeBreakdown,
  formatInrFromPaise,
  getConfiguredAppOrigin,
  isValidUtr,
} from "@/lib/pricing";
import { CopyButton } from "@/components/ui/CopyButton";
import { PlgFooter } from "@/components/ui/PlgFooter";
import { DeliveryFeedbackCard } from "@/components/feedback/DeliveryFeedbackCard";
import { SaveReceiptButton } from "@/components/receipt/SaveReceiptButton";
import type {
  CheckoutSessionPayload,
  PublicVaultLink,
  UnlockedPayload,
} from "@/types/vaultlink";

interface VaultPaywallClientProps {
  link: PublicVaultLink;
}

type PaywallPhase =
  | "INITIALIZING"
  | "LOCKED"
  | "VERIFYING"
  | "REJECTED"
  | "EXPIRED"
  | "PAUSED"
  | "UNLOCKED"
  | "FAILED";

function formatCountdown(seconds: number): string {
  const safe = Math.max(0, seconds);
  const mins = Math.floor(safe / 60);
  const secs = safe % 60;
  return `${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")}`;
}

class CheckoutRequestError extends Error {
  public readonly httpStatus: number;
  public readonly errorCode?: string;

  constructor(httpStatus: number, message: string, errorCode?: string) {
    super(message);
    this.name = "CheckoutRequestError";
    this.httpStatus = httpStatus;
    this.errorCode = errorCode;
  }
}

const inflightCheckouts = new Map<string, Promise<CheckoutSessionPayload>>();

async function requestCheckoutSession(
  slug: string,
  forceFallback: boolean
): Promise<CheckoutSessionPayload> {
  const key = `${slug}:${forceFallback ? "sim" : "live"}`;
  const existing = inflightCheckouts.get(key);
  if (existing) return existing;

  const promise = (async () => {
    const res = await fetch(`/api/links/${encodeURIComponent(slug)}/checkout`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ force_fallback: forceFallback }),
      cache: "no-store",
    });

    const rawText = await res.text();
    let data: Record<string, unknown> = {};
    try {
      data = rawText ? (JSON.parse(rawText) as Record<string, unknown>) : {};
    } catch {
      data = {};
    }

    if (!res.ok) {
      const upstreamStatus = Number(data.upstream_status);
      const httpStatus =
        Number.isFinite(upstreamStatus) && upstreamStatus >= 100
          ? upstreamStatus
          : res.status;
      const detailMsg = String(
        data.details ||
          data.message ||
          data.error ||
          `Checkout initialization failed (HTTP ${httpStatus})`
      );
      const errorCode =
        typeof data.error === "string" ? data.error.trim() : undefined;
      throw new CheckoutRequestError(httpStatus, detailMsg, errorCode);
    }

    return data as unknown as CheckoutSessionPayload;
  })().finally(() => {
    window.setTimeout(() => inflightCheckouts.delete(key), 1500);
  });

  inflightCheckouts.set(key, promise);
  return promise;
}

export function VaultPaywallClient({ link }: VaultPaywallClientProps) {
  const [phase, setPhase] = useState<PaywallPhase>("INITIALIZING");
  const [session, setSession] = useState<CheckoutSessionPayload | null>(null);
  const [unlocked, setUnlocked] = useState<UnlockedPayload | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [errorStatus, setErrorStatus] = useState<number | null>(null);
  const [secondsLeft, setSecondsLeft] = useState<number>(300);

  // UTR submission & rejection state
  const [utrOpen, setUtrOpen] = useState(false);
  const [utrInput, setUtrInput] = useState("");
  const [submittedUtr, setSubmittedUtr] = useState<string | null>(null);
  const [rejectionReason, setRejectionReason] = useState<string | null>(null);
  const [utrSubmitting, setUtrSubmitting] = useState(false);
  const [utrFeedback, setUtrFeedback] = useState<{
    type: "error" | "info";
    text: string;
  } | null>(null);

  // Dev Fallback Simulator controls
  const [simulating, setSimulating] = useState(false);
  const [simulatorEnabled, setSimulatorEnabled] = useState(false);
  const [origin, setOrigin] = useState("");
  const [qrSaved, setQrSaved] = useState(false);
  const qrContainerRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (typeof window !== "undefined") {
      setOrigin(
        window.location.origin.replace(/\/+$/, "") || getConfiguredAppOrigin()
      );
    }
  }, []);

  const fees = useMemo(
    () =>
      calculateFeeBreakdown(
        link.price_paise,
        link.buyer_fee_enabled,
        link.platform_fee_bps
      ),
    [link.price_paise, link.buyer_fee_enabled, link.platform_fee_bps]
  );

  const storageKey = `vaultlink_session_${link.slug}`;

  const fetchUnlockPayload = useCallback(async (orderCode: string) => {
    const res = await fetch(
      `/api/orders/${encodeURIComponent(orderCode)}/unlock`,
      {
        method: "POST",
        cache: "no-store",
      }
    );
    if (!res.ok) {
      return false;
    }
    const data = (await res.json()) as UnlockedPayload;
    setUnlocked(data);
    setPhase("UNLOCKED");
    return true;
  }, []);

  const startFreshCheckout = useCallback(
    async (forceFallback = false) => {
      setPhase("INITIALIZING");
      setSession(null);
      setErrorMsg(null);
      setErrorStatus(null);
      setUtrFeedback(null);
      setSubmittedUtr(null);
      setRejectionReason(null);
      setUtrInput("");
      setUtrOpen(false);

      try {
        const payload = await requestCheckoutSession(link.slug, forceFallback);
        setSession(payload);
        setSimulatorEnabled(payload.mode === "DEV_FALLBACK");
        setPhase("LOCKED");

        if (typeof window !== "undefined") {
          window.sessionStorage.setItem(storageKey, JSON.stringify(payload));
        }
      } catch (err) {
        if (typeof window !== "undefined") {
          window.sessionStorage.removeItem(storageKey);
        }
        setSession(null);
        if (
          err instanceof CheckoutRequestError &&
          (err.httpStatus === 402 ||
            err.errorCode === "SellerGasPaused" ||
            err.errorCode === "VaultPaused")
        ) {
          setErrorStatus(402);
          setErrorMsg(null);
          setPhase("PAUSED");
          return;
        }
        setErrorStatus(
          err instanceof CheckoutRequestError ? err.httpStatus : null
        );
        setErrorMsg(
          err instanceof Error
            ? err.message
            : "Could not initialize UPI checkout."
        );
        setPhase("FAILED");
      }
    },
    [link.slug, storageKey]
  );

  // Resume stored session on mount or initialize fresh checkout
  useEffect(() => {
    if (link.is_frozen || !link.is_active) return;
    let cancelled = false;

    async function boot() {
      if (typeof window !== "undefined") {
        const raw = window.sessionStorage.getItem(storageKey);
        if (raw) {
          try {
            const saved = JSON.parse(raw) as CheckoutSessionPayload;
            const notExpired =
              saved.expires_at &&
              new Date(saved.expires_at).getTime() > Date.now() + 10000;

            if (saved.order_code) {
              const statusRes = await fetch(
                `/api/orders/${encodeURIComponent(saved.order_code)}`,
                { cache: "no-store" }
              );
              if (statusRes.ok) {
                const statusData = await statusRes.json();
                if (cancelled) return;

                if (statusData.status === "PAID") {
                  setSession(saved);
                  const ok = await fetchUnlockPayload(saved.order_code);
                  if (ok || cancelled) return;
                } else if (
                  statusData.status === "PENDING" &&
                  statusData.verifying
                ) {
                  setSession(saved);
                  setSimulatorEnabled(saved.mode === "DEV_FALLBACK");
                  setSubmittedUtr(
                    typeof statusData.utr === "string" ? statusData.utr : null
                  );
                  setPhase("VERIFYING");
                  return;
                } else if (statusData.status === "REJECTED" && notExpired) {
                  setSession(saved);
                  setSimulatorEnabled(saved.mode === "DEV_FALLBACK");
                  setSubmittedUtr(
                    typeof statusData.utr === "string" ? statusData.utr : null
                  );
                  setRejectionReason(
                    typeof statusData.rejection_reason === "string"
                      ? statusData.rejection_reason
                      : null
                  );
                  setUtrOpen(true);
                  setPhase("REJECTED");
                  return;
                } else if (
                  statusData.status === "PENDING" &&
                  notExpired &&
                  saved.mode === "AVIGHNALINK_LIVE"
                ) {
                  setSession(saved);
                  setSimulatorEnabled(false);
                  setPhase("LOCKED");
                  return;
                }
              }
            }
          } catch {
            // Fall through to fresh checkout
          }
        }
      }

      if (!cancelled) {
        await startFreshCheckout(false);
      }
    }

    boot();
    return () => {
      cancelled = true;
    };
  }, [fetchUnlockPayload, link.is_active, link.is_frozen, startFreshCheckout, storageKey]);

  // Countdown timer synced to session.expires_at
  useEffect(() => {
    if (
      !session?.expires_at ||
      phase === "UNLOCKED" ||
      phase === "EXPIRED" ||
      phase === "PAUSED" ||
      phase === "FAILED"
    ) {
      return;
    }

    function updateTimer() {
      const ms = new Date(session!.expires_at).getTime() - Date.now();
      if (!Number.isFinite(ms)) return;
      const secs = Math.max(0, Math.floor(ms / 1000));
      setSecondsLeft(secs);
      if (secs === 0 && (phase === "LOCKED" || phase === "REJECTED")) {
        setPhase("EXPIRED");
      }
    }

    updateTimer();
    const timer = window.setInterval(updateTimer, 1000);
    return () => window.clearInterval(timer);
  }, [phase, session]);

  // Live status poller while LOCKED, VERIFYING, or REJECTED
  useEffect(() => {
    if (
      !session?.order_code ||
      (phase !== "LOCKED" && phase !== "VERIFYING" && phase !== "REJECTED")
    ) {
      return;
    }

    let active = true;
    const poller = window.setInterval(async () => {
      try {
        const res = await fetch(
          `/api/orders/${encodeURIComponent(session.order_code)}`,
          { cache: "no-store" }
        );
        if (!res.ok || !active) return;
        const data = await res.json();

        if (data.status === "PAID") {
          await fetchUnlockPayload(session.order_code);
        } else if (data.status === "EXPIRED") {
          setPhase("EXPIRED");
        } else if (data.status === "FAILED") {
          setErrorMsg(
            typeof data.rejection_reason === "string"
              ? data.rejection_reason
              : "This payment session could not be verified."
          );
          setPhase("FAILED");
        } else if (data.status === "REJECTED") {
          setRejectionReason(
            typeof data.rejection_reason === "string"
              ? data.rejection_reason
              : null
          );
          if (typeof data.utr === "string" && data.utr) {
            setSubmittedUtr(data.utr);
          }
          setUtrOpen(true);
          setPhase("REJECTED");
        } else if (data.verifying) {
          if (typeof data.utr === "string" && data.utr) {
            setSubmittedUtr(data.utr);
          }
          setRejectionReason(null);
          setPhase("VERIFYING");
        }
      } catch {
        // Silent retry on transient poll error
      }
    }, 2500);

    return () => {
      active = false;
      window.clearInterval(poller);
    };
  }, [fetchUnlockPayload, phase, session?.order_code]);

  async function handleSubmitUtr(e: React.FormEvent) {
    e.preventDefault();
    if (!session) return;
    setUtrFeedback(null);

    const cleaned = utrInput.replace(/\s+/g, "").trim();
    if (!isValidUtr(cleaned)) {
      setUtrFeedback({
        type: "error",
        text: "Enter an exact 12-digit numeric UPI UTR reference.",
      });
      return;
    }

    setUtrSubmitting(true);
    try {
      const res = await fetch(
        `/api/orders/${encodeURIComponent(session.order_code)}/verify-utr`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ utr: cleaned }),
        }
      );

      const data = await res.json();
      if (!res.ok) {
        if (res.status === 410) {
          setPhase("EXPIRED");
          return;
        }
        setUtrFeedback({
          type: "error",
          text: data.message || "Could not verify UTR.",
        });
        return;
      }

      setSubmittedUtr(cleaned);
      setRejectionReason(null);

      if (data.status === "PAID") {
        setPhase("VERIFYING");
        await fetchUnlockPayload(session.order_code);
      } else {
        setPhase("VERIFYING");
        setUtrFeedback({
          type: "info",
          text:
            data.message ||
            "UTR submitted. Waiting for seller confirmation...",
        });
      }
    } catch {
      setUtrFeedback({
        type: "error",
        text: "Network error submitting UTR. Please retry.",
      });
    } finally {
      setUtrSubmitting(false);
    }
  }

  async function handleSimulatePayment() {
    if (!session) return;
    setSimulating(true);
    setErrorMsg(null);
    try {
      setPhase("VERIFYING");
      const res = await fetch(
        `/api/orders/${encodeURIComponent(session.order_code)}/simulate`,
        { method: "POST" }
      );
      const data = await res.json();
      if (!res.ok) {
        setErrorMsg(data.message || "Simulator request rejected.");
        setPhase("LOCKED");
        return;
      }
      await fetchUnlockPayload(session.order_code);
    } catch {
      setErrorMsg("Failed to trigger simulator.");
      setPhase("LOCKED");
    } finally {
      setSimulating(false);
    }
  }

  async function handleToggleDevSimulator() {
    const next = !simulatorEnabled;
    setSimulatorEnabled(next);
    if (next && session?.mode !== "DEV_FALLBACK") {
      await startFreshCheckout(true);
    } else if (!next && session?.mode === "DEV_FALLBACK") {
      await startFreshCheckout(false);
    }
  }

  const displayPayablePaise = session?.payable_paise ?? fees.totalBuyerPaysPaise;
  const exactDecimalAmount = (displayPayablePaise / 100).toFixed(2);
  const resolvedOrigin = origin || getConfiguredAppOrigin();
  const displayHost = resolvedOrigin
    ? resolvedOrigin.replace(/^https?:\/\//i, "")
    : "vaultlink.in";
  const receiptFullUrl = unlocked
    ? resolvedOrigin
      ? `${resolvedOrigin}${unlocked.receipt_path}`
      : unlocked.receipt_path
    : "";

  async function handleSaveQrPng() {
    const svgEl = qrContainerRef.current?.querySelector("svg");
    if (!svgEl || !session) return;

    const svgData = new XMLSerializer().serializeToString(svgEl);
    const svgBlob = new Blob([svgData], {
      type: "image/svg+xml;charset=utf-8",
    });
    const svgUrl = URL.createObjectURL(svgBlob);

    try {
      const img = new Image();
      await new Promise<void>((resolve, reject) => {
        img.onload = () => resolve();
        img.onerror = () => reject(new Error("Failed to load QR image"));
        img.src = svgUrl;
      });

      const canvas = document.createElement("canvas");
      canvas.width = 520;
      canvas.height = 600;
      const ctx = canvas.getContext("2d");
      if (!ctx) return;

      ctx.fillStyle = "#FFFFFF";
      ctx.fillRect(0, 0, canvas.width, canvas.height);

      ctx.drawImage(img, 70, 52, 380, 380);

      ctx.fillStyle = "#09090B";
      ctx.textAlign = "center";
      ctx.font = "600 24px ui-monospace, SFMono-Regular, Menlo, monospace";
      ctx.fillText(
        `Pay exact ${formatInrFromPaise(displayPayablePaise)}`,
        canvas.width / 2,
        488
      );

      ctx.fillStyle = "#52525B";
      ctx.font = "500 18px ui-monospace, SFMono-Regular, Menlo, monospace";
      ctx.fillText(`to ${session.payee_vpa}`, canvas.width / 2, 524);

      const pngUrl = canvas.toDataURL("image/png");
      const anchor = document.createElement("a");
      anchor.href = pngUrl;
      anchor.download = `vaultlink-${link.slug}.png`;
      document.body.appendChild(anchor);
      anchor.click();
      document.body.removeChild(anchor);

      setQrSaved(true);
      window.setTimeout(() => setQrSaved(false), 2000);
    } finally {
      URL.revokeObjectURL(svgUrl);
    }
  }

  if (link.is_frozen) {
    return (
      <div className="relative mx-auto w-full max-w-[440px]">
        <div className="vault-card relative overflow-hidden rounded-2xl border-red-500/30 p-6 sm:p-8">
          <div className="space-y-5">
            <div className="flex items-center justify-between border-b border-white/[0.08] pb-4">
              <div className="flex items-center gap-2.5">
                <span className="flex h-8 w-8 items-center justify-center rounded-lg border border-red-500/30 bg-red-500/10 text-red-400">
                  <ShieldAlert className="h-4 w-4" strokeWidth={1.5} />
                </span>
                <span className="font-mono-tabular text-xs text-[#71717A]">
                  {displayHost}/{link.slug}
                </span>
              </div>
              <span className="inline-flex items-center gap-1.5 rounded-full border border-red-500/35 bg-red-500/10 px-2.5 py-0.5 font-mono-tabular text-[11px] font-medium uppercase tracking-wider text-red-400">
                FROZEN
              </span>
            </div>

            <div className="space-y-2">
              <h1 className="font-display text-xl font-semibold tracking-[-0.03em] text-[#FAFAFA]">
                Vault Frozen
              </h1>
              <p className="text-sm text-[#A1A1AA]">{link.title}</p>
            </div>

            <div className="rounded-xl border border-red-500/25 bg-red-500/10 p-4 text-xs leading-relaxed text-red-200">
              {link.freeze_reason ||
                "This vault link has been automatically frozen due to verified buyer safety reports."}
            </div>

            <div className="flex items-center gap-2 rounded-xl border border-white/[0.08] bg-[#18181B] px-3.5 py-2.5 text-xs text-[#71717A]">
              <Globe className="h-3.5 w-3.5" strokeWidth={1.5} />
              <span className="font-mono-tabular">
                {link.destination_domain}
              </span>
            </div>
          </div>
        </div>

        <PlgFooter />
      </div>
    );
  }

  if (!link.is_active || phase === "PAUSED") {
    return (
      <div className="relative mx-auto w-full max-w-[440px]">
        <div className="vault-card relative overflow-hidden rounded-2xl p-6 sm:p-8">
          <div className="space-y-5">
            <div className="flex items-center justify-between border-b border-white/[0.08] pb-4">
              <div className="flex items-center gap-2.5">
                <span className="flex h-8 w-8 items-center justify-center rounded-lg border border-white/[0.12] bg-[#18181B] text-[#A1A1AA]">
                  <PauseCircle className="h-4 w-4" strokeWidth={1.5} />
                </span>
                <span className="font-mono-tabular text-xs text-[#71717A]">
                  {displayHost}/{link.slug}
                </span>
              </div>
              <span className="inline-flex items-center gap-1.5 rounded-full border border-white/[0.12] bg-[#18181B] px-2.5 py-0.5 font-mono-tabular text-[11px] font-medium uppercase tracking-wider text-[#A1A1AA]">
                PAUSED
              </span>
            </div>

            <div className="space-y-2">
              <h1 className="font-display text-xl font-semibold tracking-[-0.03em] text-[#FAFAFA]">
                Vault Temporarily Paused
              </h1>
              <p className="text-sm text-[#A1A1AA]">{link.title}</p>
            </div>

            <div className="rounded-xl border border-white/[0.08] bg-[#18181B] p-4 text-xs leading-relaxed text-[#A1A1AA]">
              This vault&apos;s checkout is temporarily paused by the seller.
              Please check back shortly. If you already unlocked this vault
              earlier, your permanent receipt link continues to work normally.
            </div>

            <div className="flex items-center gap-2 rounded-xl border border-white/[0.08] bg-[#18181B] px-3.5 py-2.5 text-xs text-[#71717A]">
              <Globe className="h-3.5 w-3.5" strokeWidth={1.5} />
              <span className="font-mono-tabular">
                {link.destination_domain}
              </span>
            </div>
          </div>
        </div>

        <PlgFooter />
      </div>
    );
  }

  const trustTierClasses =
    link.trust_score >= 75
      ? "border-emerald-500/25 bg-emerald-500/10 text-[#10B981]"
      : link.trust_score >= 45
      ? "border-amber-500/25 bg-amber-500/10 text-[#F59E0B]"
      : "border-red-500/30 bg-red-500/10 text-red-400";

  const isSessionExpired =
    phase === "EXPIRED" ||
    (secondsLeft === 0 && (phase === "LOCKED" || phase === "REJECTED"));

  return (
    <>
      <div className="relative mx-auto w-full max-w-[440px]">
        <div className="vault-card relative overflow-hidden rounded-2xl">
          <div className="vault-ambient pointer-events-none absolute inset-0" />

          <div className="relative">
            {/* Top Lock Header */}
            <div className="flex items-center justify-between border-b border-white/[0.08] px-6 py-4">
              <div className="flex items-center gap-2.5">
                <span
                  className={`flex h-8 w-8 items-center justify-center rounded-lg border ${
                    phase === "UNLOCKED"
                      ? "border-emerald-500/30 bg-emerald-500/10 text-[#10B981]"
                      : phase === "REJECTED"
                      ? "border-amber-500/30 bg-amber-500/10 text-[#F59E0B]"
                      : isSessionExpired || phase === "FAILED"
                      ? "border-red-500/30 bg-red-500/10 text-red-400"
                      : "border-white/[0.08] bg-[#18181B] text-[#A1A1AA]"
                  }`}
                >
                  {phase === "UNLOCKED" ? (
                    <Unlock className="h-4 w-4" strokeWidth={1.5} />
                  ) : phase === "VERIFYING" || phase === "INITIALIZING" ? (
                    <Loader2
                      className="h-4 w-4 animate-spin text-[#10B981]"
                      strokeWidth={1.5}
                    />
                  ) : phase === "REJECTED" ? (
                    <AlertTriangle className="h-4 w-4" strokeWidth={1.5} />
                  ) : isSessionExpired || phase === "FAILED" ? (
                    <Clock className="h-4 w-4" strokeWidth={1.5} />
                  ) : (
                    <Lock className="h-4 w-4" strokeWidth={1.5} />
                  )}
                </span>
                <div>
                  <div className="font-mono-tabular text-xs font-medium text-[#FAFAFA]">
                    {session?.order_code || "VL-••••••"}
                  </div>
                  <div className="font-mono-tabular text-[11px] text-[#71717A]">
                    {displayHost}/{link.slug}
                  </div>
                </div>
              </div>

              <span
                className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 font-mono-tabular text-[11px] font-medium uppercase tracking-wider ${
                  phase === "UNLOCKED"
                    ? "border-emerald-500/30 bg-emerald-500/10 text-[#10B981]"
                    : phase === "VERIFYING"
                    ? "border-emerald-500/25 bg-emerald-500/10 text-[#FAFAFA]"
                    : phase === "REJECTED"
                    ? "border-amber-500/30 bg-amber-500/10 text-[#F59E0B]"
                    : isSessionExpired || phase === "FAILED"
                    ? "border-red-500/30 bg-red-500/10 text-red-400"
                    : "border-white/[0.08] bg-[#18181B] text-[#A1A1AA]"
                }`}
              >
                <span
                  className={`h-1.5 w-1.5 rounded-full ${
                    phase === "UNLOCKED"
                      ? "bg-[#10B981]"
                      : phase === "VERIFYING"
                      ? "animate-pulse bg-[#10B981]"
                      : phase === "REJECTED"
                      ? "bg-[#F59E0B]"
                      : isSessionExpired || phase === "FAILED"
                      ? "bg-red-400"
                      : "bg-[#71717A]"
                  }`}
                />
                {phase === "INITIALIZING"
                  ? "INIT"
                  : phase === "UNLOCKED"
                  ? "PAID"
                  : isSessionExpired
                  ? "EXPIRED"
                  : phase}
              </span>
            </div>

            {/* Main Card Content */}
            <div className="space-y-5 p-6">
              {/* Title + Description */}
              <div className="space-y-1.5">
                {session?.payee_name && (
                  <div className="font-mono-tabular text-[11px] text-[#71717A]">
                    Seller · {session.payee_name}
                  </div>
                )}
                <h1 className="font-display text-xl font-semibold tracking-[-0.03em] text-[#FAFAFA]">
                  {link.title}
                </h1>
                {link.description && (
                  <p className="text-sm leading-relaxed text-[#A1A1AA]">
                    {link.description}
                  </p>
                )}
              </div>

              {/* Masked Destination Pill */}
              <div className="flex items-center justify-between rounded-xl border border-white/[0.08] bg-[#18181B] px-3.5 py-2.5">
                <div className="flex items-center gap-2 text-xs text-[#A1A1AA]">
                  <Globe
                    className="h-3.5 w-3.5 text-[#71717A]"
                    strokeWidth={1.5}
                  />
                  <span className="font-mono-tabular">
                    {phase === "UNLOCKED" ? "Unlocked" : "Locked"} ·{" "}
                    {link.destination_domain}
                  </span>
                </div>
                {phase !== "UNLOCKED" && !isSessionExpired && (
                  <span className="inline-flex items-center gap-1 font-mono-tabular text-[11px] text-[#71717A]">
                    <Clock className="h-3 w-3" strokeWidth={1.5} />
                    {formatCountdown(secondsLeft)}
                  </span>
                )}
              </div>

              {/* Compact Trust & Safety Strip */}
              <div className="flex flex-wrap items-center gap-2">
                <span
                  className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 font-mono-tabular text-[11px] font-medium ${trustTierClasses}`}
                >
                  <ShieldCheck className="h-3 w-3" strokeWidth={1.5} />
                  Trust {link.trust_score}/100
                </span>

                {link.url_verified_at && (
                  <span className="inline-flex items-center gap-1 rounded-full border border-white/[0.08] bg-[#18181B] px-2.5 py-0.5 font-mono-tabular text-[11px] text-[#A1A1AA]">
                    <CheckCircle2
                      className="h-3 w-3 text-[#10B981]"
                      strokeWidth={1.5}
                    />
                    Live URL Verified
                  </span>
                )}

                {link.verified_sales_count > 0 && (
                  <span className="inline-flex items-center gap-1 rounded-full border border-white/[0.08] bg-[#18181B] px-2.5 py-0.5 font-mono-tabular text-[11px] text-[#A1A1AA]">
                    {link.verified_sales_count} Verified{" "}
                    {link.verified_sales_count === 1 ? "Unlock" : "Unlocks"}
                  </span>
                )}
              </div>

              {/* Monospace Price Breakdown */}
              <div className="space-y-2 border-t border-white/[0.08] pt-4 text-xs">
                <div className="flex items-center justify-between text-[#A1A1AA]">
                  <span>Item Price</span>
                  <span className="font-mono-tabular">
                    {formatInrFromPaise(fees.basePricePaise)}
                  </span>
                </div>
                {link.buyer_fee_enabled && (
                  <div className="flex items-center justify-between text-[#A1A1AA]">
                    <span>Convenience Fee (3%)</span>
                    <span className="font-mono-tabular">
                      +{formatInrFromPaise(fees.buyerFeePaise)}
                    </span>
                  </div>
                )}
                {session && session.extra_paise > 0 && (
                  <div className="flex items-center justify-between text-[#71717A]">
                    <span>Unique verification paise</span>
                    <span className="font-mono-tabular">
                      +{formatInrFromPaise(session.extra_paise)}
                    </span>
                  </div>
                )}
                <div className="flex items-center justify-between border-t border-white/[0.08] pt-2.5 text-sm font-medium text-[#FAFAFA]">
                  <span>Total Payable</span>
                  <span className="font-mono-tabular text-base font-semibold text-[#FAFAFA]">
                    {formatInrFromPaise(displayPayablePaise)}
                  </span>
                </div>
              </div>

              {/* Error Banner (non-FAILED transient errors) */}
              {errorMsg && phase !== "FAILED" && (
                <div className="flex items-center gap-2 rounded-xl border border-red-500/30 bg-red-500/10 px-3.5 py-2.5 text-xs text-red-300">
                  <AlertCircle className="h-4 w-4 shrink-0" strokeWidth={1.5} />
                  <span>{errorMsg}</span>
                </div>
              )}

              {/* Phase: INITIALIZING */}
              {phase === "INITIALIZING" && (
                <div className="flex flex-col items-center justify-center gap-3 rounded-xl border border-white/[0.08] bg-[#18181B] py-10">
                  <Loader2
                    className="h-6 w-6 animate-spin text-[#10B981]"
                    strokeWidth={1.5}
                  />
                  <p className="text-xs text-[#A1A1AA]">
                    Preparing single-scan UPI checkout...
                  </p>
                </div>
              )}

              {/* Phase: EXPIRED (QR and UPI Pay buttons hidden completely) */}
              {isSessionExpired && (
                <div className="space-y-4 rounded-xl border border-white/[0.08] bg-[#18181B] p-5 text-center">
                  <div className="mx-auto flex h-10 w-10 items-center justify-center rounded-full border border-red-500/30 bg-red-500/10 text-red-400">
                    <Clock className="h-5 w-5" strokeWidth={1.5} />
                  </div>
                  <div className="space-y-1">
                    <h2 className="font-display text-base font-semibold tracking-[-0.02em] text-[#FAFAFA]">
                      Payment Session Expired
                    </h2>
                    <p className="text-xs leading-relaxed text-[#A1A1AA]">
                      For your safety, QR and UPI links are disabled once the
                      timer reaches 00:00. Generate a new QR code to continue.
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => startFreshCheckout(simulatorEnabled)}
                    className="flex h-11 w-full items-center justify-center gap-2 rounded-xl bg-[#10B981] text-sm font-semibold text-[#09090B] transition-all duration-150 hover:bg-[#059669] active:scale-[0.98]"
                  >
                    <RefreshCw className="h-4 w-4" strokeWidth={1.5} />
                    <span>Session Expired — Generate New QR</span>
                  </button>
                </div>
              )}

              {/* Phase: VERIFYING (Replaces QR and UPI Pay buttons with waiting card) */}
              {!isSessionExpired && phase === "VERIFYING" && session && (
                <div className="space-y-4 rounded-xl border border-emerald-500/25 bg-[#18181B] p-5">
                  <div className="flex items-start gap-3">
                    <span className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-emerald-500/30 bg-emerald-500/10 text-[#10B981]">
                      <Loader2
                        className="h-4 w-4 animate-spin"
                        strokeWidth={1.5}
                      />
                    </span>
                    <div className="space-y-1">
                      <h2 className="font-display text-sm font-semibold tracking-[-0.02em] text-[#FAFAFA]">
                        Waiting for seller 1-tap approval — unlocks
                        automatically
                      </h2>
                      <p className="text-xs leading-relaxed text-[#A1A1AA]">
                        Live status sync checks every 2.5 seconds. Keep this tab
                        open to reveal your destination link immediately.
                      </p>
                    </div>
                  </div>

                  <div className="space-y-2 rounded-xl border border-white/[0.08] bg-[#09090B] p-3.5 text-xs">
                    <div className="flex items-center justify-between">
                      <span className="text-[#71717A]">Submitted UTR</span>
                      <span className="font-mono-tabular font-medium text-[#FAFAFA]">
                        {submittedUtr || utrInput || "PENDING MATCH"}
                      </span>
                    </div>
                    <div className="flex items-center justify-between">
                      <span className="text-[#71717A]">Payable Amount</span>
                      <span className="font-mono-tabular text-[#10B981]">
                        {formatInrFromPaise(displayPayablePaise)}
                      </span>
                    </div>
                    <div className="flex items-center justify-between">
                      <span className="text-[#71717A]">Order Reference</span>
                      <span className="font-mono-tabular text-[#A1A1AA]">
                        {session.order_code}
                      </span>
                    </div>
                  </div>

                  {utrFeedback && (
                    <p
                      className={`text-xs ${
                        utrFeedback.type === "error"
                          ? "text-red-400"
                          : "text-[#10B981]"
                      }`}
                    >
                      {utrFeedback.text}
                    </p>
                  )}
                </div>
              )}

              {/* Phase: REJECTED (Clear retry banner + re-enabled 12-digit UTR resubmission) */}
              {!isSessionExpired && phase === "REJECTED" && session && (
                <div className="space-y-4">
                  <div className="space-y-2 rounded-xl border border-amber-500/35 bg-amber-500/10 p-4">
                    <div className="flex items-start gap-2.5">
                      <AlertTriangle
                        className="mt-0.5 h-4 w-4 shrink-0 text-[#F59E0B]"
                        strokeWidth={1.5}
                      />
                      <div className="space-y-1">
                        <div className="text-xs font-semibold text-amber-200">
                          UTR Verification Rejected
                        </div>
                        <p className="text-xs leading-relaxed text-amber-200/90">
                          {rejectionReason ||
                            "Seller couldn't match that UTR — verify in your UPI app and try again."}
                        </p>
                        {submittedUtr && (
                          <div className="pt-1 font-mono-tabular text-[11px] text-amber-300/80">
                            Previous UTR: {submittedUtr}
                          </div>
                        )}
                      </div>
                    </div>
                  </div>

                  <form onSubmit={handleSubmitUtr} className="space-y-2.5">
                    <label
                      htmlFor="retry-utr-input"
                      className="block text-xs font-medium text-[#A1A1AA]"
                    >
                      Re-enter 12-digit UPI UTR / Reference Number
                    </label>
                    <div className="flex gap-2">
                      <input
                        id="retry-utr-input"
                        type="text"
                        inputMode="numeric"
                        maxLength={12}
                        value={utrInput}
                        onChange={(e) =>
                          setUtrInput(e.target.value.replace(/\D/g, ""))
                        }
                        placeholder="12-digit UTR (e.g. 412345678901)"
                        className="h-11 min-w-0 flex-1 rounded-xl border border-white/[0.12] bg-[#18181B] px-3 font-mono-tabular text-xs text-[#FAFAFA] placeholder-[#71717A] outline-none focus:border-[#10B981]/60"
                      />
                      <button
                        type="submit"
                        disabled={utrSubmitting}
                        className="inline-flex h-11 shrink-0 items-center justify-center rounded-xl bg-[#10B981] px-4 text-xs font-semibold text-[#09090B] transition-all hover:bg-[#059669] active:scale-[0.98] disabled:opacity-50"
                      >
                        {utrSubmitting ? (
                          <Loader2
                            className="h-4 w-4 animate-spin"
                            strokeWidth={1.5}
                          />
                        ) : (
                          "Retry UTR"
                        )}
                      </button>
                    </div>

                    {utrFeedback && (
                      <p
                        className={`text-xs ${
                          utrFeedback.type === "error"
                            ? "text-red-400"
                            : "text-[#10B981]"
                        }`}
                      >
                        {utrFeedback.text}
                      </p>
                    )}
                  </form>

                  <button
                    type="button"
                    onClick={() => startFreshCheckout(simulatorEnabled)}
                    className="flex h-10 w-full items-center justify-center gap-2 rounded-xl border border-white/[0.08] bg-[#18181B] text-xs font-medium text-[#A1A1AA] transition-all hover:border-white/[0.16] hover:text-[#FAFAFA] active:scale-[0.98]"
                  >
                    <RefreshCw className="h-3.5 w-3.5" strokeWidth={1.5} />
                    <span>Generate New QR Session</span>
                  </button>
                </div>
              )}

              {/* Phase: LOCKED */}
              {!isSessionExpired && phase === "LOCKED" && session && (
                <div className="space-y-4">
                  {/* Seller-Verified Mode Expectation Strip */}
                  {(session.approval_mode === "MANUAL" ||
                    link.approval_mode === "MANUAL") && (
                    <div className="rounded-xl border border-amber-500/25 bg-amber-500/[0.08] px-3.5 py-2.5">
                      <div className="flex items-center gap-1.5 text-xs font-medium text-amber-200">
                        <Clock
                          className="h-3.5 w-3.5 shrink-0 text-[#F59E0B]"
                          strokeWidth={1.5}
                        />
                        <span>
                          Seller-Verified UPI • Usually unlocks in 1–5 mins
                        </span>
                      </div>
                      <p className="mt-1 text-[11px] leading-relaxed text-amber-200/80">
                        1. Pay exact amount via UPI QR · 2. Submit 12-digit UTR ·
                        3. Instant unlock once seller taps Confirm
                      </p>
                    </div>
                  )}

                  {/* QR Well */}
                  <div className="flex flex-col items-center rounded-xl border border-white/[0.08] bg-[#18181B] p-5">
                    <div
                      ref={qrContainerRef}
                      className="rounded-xl bg-[#FAFAFA] p-3"
                    >
                      <QRCodeSVG
                        value={session.upi_intent_uri}
                        size={176}
                        level="M"
                        bgColor="#FAFAFA"
                        fgColor="#09090B"
                      />
                    </div>
                    <div className="mt-3 flex items-center gap-2 text-xs text-[#A1A1AA]">
                      <span className="h-2 w-2 animate-pulse rounded-full bg-[#10B981]" />
                      <span>
                        Scan &amp; pay exact{" "}
                        <strong className="font-mono-tabular font-semibold text-[#FAFAFA]">
                          {formatInrFromPaise(displayPayablePaise)}
                        </strong>
                      </span>
                    </div>
                    <div className="mt-1 font-mono-tabular text-[11px] text-[#71717A]">
                      VPA: {session.payee_vpa}
                    </div>
                  </div>

                  {/* Mobile-First Primary UPI App Button */}
                  <a
                    href={session.upi_intent_uri}
                    className="flex h-12 w-full items-center justify-center gap-2 rounded-xl bg-[#10B981] text-sm font-semibold text-[#09090B] transition-all duration-150 hover:bg-[#059669] active:scale-[0.98]"
                  >
                    <Smartphone className="h-4 w-4" strokeWidth={1.5} />
                    <span>
                      Pay {formatInrFromPaise(displayPayablePaise)} via UPI App
                    </span>
                  </a>

                  {/* Compact App Deep Links */}
                  <div className="grid grid-cols-3 gap-2">
                    <a
                      href={session.app_intent_uris.gpay}
                      className="flex h-9 items-center justify-center rounded-lg border border-white/[0.08] bg-[#18181B] text-xs font-medium text-[#A1A1AA] transition-all duration-150 hover:border-white/[0.16] hover:text-[#FAFAFA] active:scale-[0.98]"
                    >
                      GPay
                    </a>
                    <a
                      href={session.app_intent_uris.phonepe}
                      className="flex h-9 items-center justify-center rounded-lg border border-white/[0.08] bg-[#18181B] text-xs font-medium text-[#A1A1AA] transition-all duration-150 hover:border-white/[0.16] hover:text-[#FAFAFA] active:scale-[0.98]"
                    >
                      PhonePe
                    </a>
                    <a
                      href={session.app_intent_uris.paytm}
                      className="flex h-9 items-center justify-center rounded-lg border border-white/[0.08] bg-[#18181B] text-xs font-medium text-[#A1A1AA] transition-all duration-150 hover:border-white/[0.16] hover:text-[#FAFAFA] active:scale-[0.98]"
                    >
                      Paytm
                    </a>
                  </div>

                  {/* Mobile Gallery QR & Exact Copy Fallback Controls */}
                  <div className="grid grid-cols-3 gap-2">
                    <button
                      type="button"
                      onClick={handleSaveQrPng}
                      className={`inline-flex h-8 items-center justify-center gap-1.5 rounded-lg border px-2 text-xs font-medium transition-all duration-150 active:scale-[0.98] ${
                        qrSaved
                          ? "border-emerald-500/30 bg-emerald-500/10 text-emerald-400"
                          : "border-white/[0.08] bg-[#18181B] text-[#A1A1AA] hover:border-white/[0.16] hover:text-[#FAFAFA]"
                      }`}
                    >
                      {qrSaved ? (
                        <>
                          <Check
                            className="h-3.5 w-3.5 text-[#10B981]"
                            strokeWidth={1.5}
                          />
                          <span>Saved</span>
                        </>
                      ) : (
                        <>
                          <Download
                            className="h-3.5 w-3.5 opacity-80"
                            strokeWidth={1.5}
                          />
                          <span>Save QR</span>
                        </>
                      )}
                    </button>
                    <CopyButton
                      value={exactDecimalAmount}
                      label="Copy Amount"
                      copiedLabel="Copied!"
                      variant="compact"
                      className="w-full"
                    />
                    <CopyButton
                      value={session.payee_vpa}
                      label="Copy UPI ID"
                      copiedLabel="Copied!"
                      variant="compact"
                      className="w-full"
                    />
                  </div>

                  {/* Collapsible 12-Digit UTR Fallback */}
                  <div className="border-t border-white/[0.08] pt-3">
                    <button
                      type="button"
                      onClick={() => setUtrOpen((prev) => !prev)}
                      className="flex w-full items-center justify-between py-1 text-xs font-medium text-[#A1A1AA] transition-colors hover:text-[#FAFAFA]"
                    >
                      <span>Already paid? Submit 12-digit UTR</span>
                      {utrOpen ? (
                        <ChevronUp className="h-4 w-4" strokeWidth={1.5} />
                      ) : (
                        <ChevronDown className="h-4 w-4" strokeWidth={1.5} />
                      )}
                    </button>

                    {utrOpen && (
                      <form
                        onSubmit={handleSubmitUtr}
                        className="mt-3 space-y-2.5"
                      >
                        <div className="flex gap-2">
                          <input
                            type="text"
                            inputMode="numeric"
                            maxLength={12}
                            value={utrInput}
                            onChange={(e) =>
                              setUtrInput(e.target.value.replace(/\D/g, ""))
                            }
                            placeholder="12-digit UTR (e.g. 412345678901)"
                            className="h-10 min-w-0 flex-1 rounded-xl border border-white/[0.08] bg-[#18181B] px-3 font-mono-tabular text-xs text-[#FAFAFA] placeholder-[#71717A] outline-none focus:border-white/[0.16]"
                          />
                          <button
                            type="submit"
                            disabled={utrSubmitting}
                            className="inline-flex h-10 shrink-0 items-center justify-center rounded-xl border border-white/[0.16] bg-[#18181B] px-4 text-xs font-medium text-[#FAFAFA] transition-all hover:border-emerald-500/40 hover:text-[#10B981] active:scale-[0.98] disabled:opacity-50"
                          >
                            {utrSubmitting ? (
                              <Loader2
                                className="h-3.5 w-3.5 animate-spin"
                                strokeWidth={1.5}
                              />
                            ) : (
                              "Verify UTR"
                            )}
                          </button>
                        </div>

                        {utrFeedback && (
                          <p
                            className={`text-xs ${
                              utrFeedback.type === "error"
                                ? "text-red-400"
                                : "text-[#10B981]"
                            }`}
                          >
                            {utrFeedback.text}
                          </p>
                        )}
                      </form>
                    )}
                  </div>
                </div>
              )}

              {/* Phase: FAILED (NEVER render a static/fallback QR code when live rail fails) */}
              {phase === "FAILED" && (
                <div className="space-y-3 rounded-xl border border-red-500/30 bg-red-500/10 p-4 text-center">
                  <div className="flex items-center justify-center gap-2 font-mono-tabular text-[11px] font-medium text-red-300">
                    <AlertCircle
                      className="h-3.5 w-3.5 shrink-0"
                      strokeWidth={1.5}
                    />
                    <span>
                      {errorStatus
                        ? `AvighnaLink Live Error (HTTP ${errorStatus})`
                        : "AvighnaLink Live Checkout Failed"}
                    </span>
                  </div>
                  <p className="break-words font-mono-tabular text-xs leading-relaxed text-red-200/90">
                    {errorMsg ||
                      "This payment session could not be initialized."}
                  </p>
                  <button
                    type="button"
                    onClick={() => startFreshCheckout(false)}
                    className="inline-flex h-10 items-center justify-center gap-2 rounded-xl border border-white/[0.16] bg-[#18181B] px-4 text-xs font-medium text-[#FAFAFA] transition-all hover:border-white/30 active:scale-[0.98]"
                  >
                    <RefreshCw className="h-3.5 w-3.5" strokeWidth={1.5} />
                    <span>Retry</span>
                  </button>
                </div>
              )}

              {/* Phase: UNLOCKED inline summary (in addition to modal) */}
              {phase === "UNLOCKED" && unlocked && (
                <div className="space-y-3 border-t border-white/[0.08] pt-4">
                  <div className="flex items-center justify-between text-xs text-[#10B981]">
                    <span className="inline-flex items-center gap-1.5 font-medium">
                      <CheckCircle2 className="h-4 w-4" strokeWidth={1.5} />
                      Payment Verified
                    </span>
                    <span className="font-mono-tabular text-[#71717A]">
                      UTR {unlocked.utr || "CONFIRMED"}
                    </span>
                  </div>
                  <div className="rounded-xl border border-white/[0.08] bg-[#18181B] p-3">
                    <p className="break-all font-mono-tabular text-xs text-[#FAFAFA]">
                      {unlocked.target_url}
                    </p>
                  </div>
                  <div className="grid grid-cols-2 gap-2.5">
                    <CopyButton
                      value={unlocked.target_url}
                      label="Copy Target Link"
                      copiedLabel="Copied"
                      variant="primary"
                      className="h-10 w-full rounded-xl text-xs"
                    />
                    <Link
                      href={unlocked.receipt_path}
                      className="inline-flex h-10 w-full items-center justify-center gap-1.5 rounded-xl border border-white/[0.08] bg-[#18181B] text-xs font-medium text-[#FAFAFA] transition-all hover:border-white/[0.16] active:scale-[0.98]"
                    >
                      <span>Receipt Pass</span>
                      <ExternalLink className="h-3.5 w-3.5" strokeWidth={1.5} />
                    </Link>
                  </div>
                </div>
              )}
            </div>

            {/* Subtle Monospace Rail Status Pill in Paywall Card Footer */}
            {session && (
              <div className="flex items-center justify-between gap-2 border-t border-white/[0.06] bg-[#0B0B0E]/80 px-6 py-2.5 font-mono-tabular text-[11px]">
                {session.mode === "AVIGHNALINK_LIVE" ? (
                  <span className="inline-flex min-w-0 items-center gap-2 text-[#A1A1AA]">
                    <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-[#10B981]" />
                    <span className="truncate">
                      LIVE · {session.avighnalink_session_id}
                    </span>
                  </span>
                ) : (
                  <span className="inline-flex min-w-0 items-center gap-2 text-[#F59E0B]">
                    <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-[#F59E0B]" />
                    <span className="truncate">
                      SIMULATOR · DO NOT PAY REAL UPI
                    </span>
                  </span>
                )}
              </div>
            )}
          </div>
        </div>

        {/* Dev Fallback Simulator Toggle & Bar */}
        {phase !== "UNLOCKED" &&
          session &&
          (session.mode === "DEV_FALLBACK" || session.dev_fallback_allowed) && (
            <div className="mt-4 rounded-xl border border-white/[0.08] bg-[#111113] px-4 py-3">
              <div className="flex items-center justify-between gap-3">
                <div className="flex items-center gap-2 text-xs text-[#A1A1AA]">
                  <Terminal
                    className="h-3.5 w-3.5 text-[#71717A]"
                    strokeWidth={1.5}
                  />
                  <span>
                    {session.mode === "DEV_FALLBACK"
                      ? "Dev Fallback Simulator"
                      : "AvighnaLink Live"}
                  </span>
                </div>
                <button
                  type="button"
                  onClick={handleToggleDevSimulator}
                  className="font-mono-tabular text-[11px] text-[#71717A] underline decoration-white/20 underline-offset-4 hover:text-[#FAFAFA]"
                >
                  {simulatorEnabled ? "Use Live Rail" : "Enable Dev Simulator"}
                </button>
              </div>

              {session.fallback_reason && (
                <p className="mt-1.5 text-[11px] text-[#71717A]">
                  {session.fallback_reason}
                </p>
              )}

              {(session.mode === "DEV_FALLBACK" || simulatorEnabled) && (
                <button
                  type="button"
                  disabled={simulating}
                  onClick={handleSimulatePayment}
                  className="mt-3 flex h-9 w-full items-center justify-center gap-2 rounded-lg border border-emerald-500/30 bg-emerald-500/10 text-xs font-medium text-[#10B981] transition-all duration-150 hover:bg-emerald-500/15 active:scale-[0.98] disabled:opacity-50"
                >
                  {simulating ? (
                    <>
                      <Loader2
                        className="h-3.5 w-3.5 animate-spin"
                        strokeWidth={1.5}
                      />
                      <span>Simulating Bank Credit...</span>
                    </>
                  ) : (
                    <>
                      <ShieldCheck className="h-3.5 w-3.5" strokeWidth={1.5} />
                      <span>Simulate Instant UPI Payment</span>
                    </>
                  )}
                </button>
              )}
            </div>
          )}

        <PlgFooter />
      </div>

      {/* CRITICAL: Copy-and-Redirect Precaution Modal upon PAID */}
      {phase === "UNLOCKED" && unlocked && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="unlock-modal-title"
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4 backdrop-blur-sm"
        >
          <div className="vault-card relative max-h-[90vh] w-full max-w-[460px] overflow-y-auto rounded-2xl p-6 shadow-none">
            <div className="vault-ambient pointer-events-none absolute inset-0" />
            <div className="relative space-y-5">
              {/* Modal Header */}
              <div className="flex items-center justify-between">
                <span className="inline-flex items-center gap-1.5 rounded-full border border-emerald-500/30 bg-emerald-500/10 px-3 py-1 font-mono-tabular text-xs font-medium text-[#10B981]">
                  <CheckCircle2 className="h-3.5 w-3.5" strokeWidth={1.5} />
                  VERIFIED PAID
                </span>
                <span className="font-mono-tabular text-xs text-[#71717A]">
                  {unlocked.order_code}
                </span>
              </div>

              <div className="space-y-1">
                <h2
                  id="unlock-modal-title"
                  className="font-display text-xl font-semibold tracking-[-0.03em] text-[#FAFAFA]"
                >
                  Vault Unlocked
                </h2>
                <p className="text-xs text-[#A1A1AA]">
                  {link.title} ·{" "}
                  {formatInrFromPaise(unlocked.total_paid_paise)}
                </p>
              </div>

              {/* 1. Prominent Warm Amber Precaution Banner */}
              <div className="flex items-start gap-3 rounded-xl border border-amber-500/35 bg-amber-500/10 p-3.5">
                <AlertTriangle
                  className="mt-0.5 h-4 w-4 shrink-0 text-[#F59E0B]"
                  strokeWidth={1.5}
                />
                <p className="text-xs leading-relaxed text-amber-200">
                  Copy this link before opening — some apps open links in
                  temporary in-app browsers. Bookmark your permanent receipt
                  below so you never lose access.
                </p>
              </div>

              {/* 2. Monospace Revealed Target URL + Primary Copy & Open */}
              <div className="space-y-3">
                <div className="rounded-xl border border-white/[0.08] bg-[#18181B] p-3.5">
                  <div className="mb-1.5 flex items-center justify-between text-[11px] text-[#71717A]">
                    <span>Revealed Destination</span>
                    <span className="font-mono-tabular">
                      {unlocked.destination_domain}
                    </span>
                  </div>
                  <p className="break-all font-mono-tabular text-xs text-[#FAFAFA] sm:text-sm">
                    {unlocked.target_url}
                  </p>
                </div>

                <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                  <CopyButton
                    value={unlocked.target_url}
                    label="Copy Target Link"
                    copiedLabel="Copied"
                    variant="primary"
                    className="w-full"
                  />
                  <a
                    href={unlocked.target_url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex h-12 w-full items-center justify-center gap-2 rounded-xl border border-white/[0.16] bg-[#18181B] px-4 text-sm font-medium text-[#FAFAFA] transition-all duration-150 hover:border-white/30 active:scale-[0.98]"
                  >
                    <span>Open Link in New Tab</span>
                    <ExternalLink className="h-4 w-4" strokeWidth={1.5} />
                  </a>
                </div>
              </div>

              {/* 3. Permanent Receipt Vault Link */}
              <div className="rounded-xl border border-white/[0.08] bg-[#09090B] p-3.5">
                <div className="mb-2 flex items-center justify-between">
                  <span className="text-[11px] font-medium text-[#A1A1AA]">
                    Permanent Receipt Vault
                  </span>
                  <Link
                    href={unlocked.receipt_path}
                    className="inline-flex items-center gap-1 text-[11px] font-medium text-[#10B981] hover:underline"
                  >
                    Open Receipt
                    <ExternalLink className="h-3 w-3" strokeWidth={1.5} />
                  </Link>
                </div>
                <div className="flex items-center justify-between gap-2">
                  <span className="truncate font-mono-tabular text-xs text-[#FAFAFA]">
                    {receiptFullUrl || unlocked.receipt_path}
                  </span>
                  <CopyButton
                    value={receiptFullUrl || unlocked.receipt_path}
                    label="Copy Receipt Link"
                    copiedLabel="Copied"
                    variant="compact"
                    className="shrink-0"
                  />
                </div>
              </div>

              <SaveReceiptButton
                orderCode={unlocked.order_code}
                initialIsClaimed={unlocked.is_claimed}
                initialClaimedByCurrentUser={unlocked.claimed_by_current_user}
              />

              {/* 4. Post-PAID Delivery Verification & Trust Feedback */}
              <DeliveryFeedbackCard
                orderCode={unlocked.order_code}
                initialRating={unlocked.feedback_rating}
                initialReason={unlocked.feedback_reason}
                initialSubmittedAt={unlocked.feedback_submitted_at}
                compact={true}
              />

              {/* 5. Compact PLG Footer */}
              <PlgFooter compact />
            </div>
          </div>
        </div>
      )}
    </>
  );
}
