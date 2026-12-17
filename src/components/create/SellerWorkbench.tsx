"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import {
  AlertCircle,
  ArrowUpRight,
  Check,
  CheckCircle2,
  ChevronDown,
  ExternalLink,
  Globe,
  Link2,
  Loader2,
  Lock,
  MessageSquare,
  Plus,
  QrCode,
  Settings2,
  ShieldCheck,
  Smartphone,
  Wallet,
  Zap,
} from "lucide-react";
import { QRCodeSVG } from "qrcode.react";
import {
  calculateFeeBreakdown,
  DEFAULT_PLATFORM_FEE_BPS,
  formatInrFromPaise,
  formatRupeesCompact,
  getConfiguredAppOrigin,
  UPI_VPA_REGEX,
  validateHttpsTargetUrl,
} from "@/lib/pricing";
import { CopyButton } from "@/components/ui/CopyButton";
import type {
  ApprovalMode,
  PublicVaultLink,
  VaultSellerRecord,
} from "@/types/vaultlink";

const PRICE_PRESETS_RUPEES = [19, 49, 99, 199];
const TELEGRAM_CHAT_ID_REGEX = /^-?\d{5,20}$/;

interface SellerWorkbenchProps {
  initialSeller: VaultSellerRecord | null;
  userEmail: string;
}

export function SellerWorkbench({
  initialSeller,
  userEmail,
}: SellerWorkbenchProps) {
  const [seller, setSeller] = useState<VaultSellerRecord | null>(initialSeller);
  const [editingPayout, setEditingPayout] = useState(!initialSeller);

  // Payout setup state
  const [displayName, setDisplayName] = useState(
    initialSeller?.display_name || ""
  );
  const [upiVpa, setUpiVpa] = useState(initialSeller?.upi_vpa || "");
  const [defaultApprovalMode, setDefaultApprovalMode] = useState<ApprovalMode>(
    initialSeller?.default_approval_mode || "MANUAL"
  );
  const [telegramChatId, setTelegramChatId] = useState(
    initialSeller?.telegram_chat_id || ""
  );
  const [tgBindState, setTgBindState] = useState<
    "idle" | "starting" | "waiting" | "connected" | "error"
  >(initialSeller?.telegram_chat_id ? "connected" : "idle");
  const [tgBindSessionId, setTgBindSessionId] = useState<string | null>(null);
  const [tgConnectUrl, setTgConnectUrl] = useState<string | null>(null);
  const [tgChatHint, setTgChatHint] = useState<string | null>(
    initialSeller?.telegram_chat_id ? "Linked" : null
  );
  const [tgConnectError, setTgConnectError] = useState<string | null>(null);
  const [manualTgOpen, setManualTgOpen] = useState(false);

  const [avighnalinkAppId, setAvighnalinkAppId] = useState(
    initialSeller?.avighnalink_app_id || ""
  );
  const [showAdvancedAppId, setShowAdvancedAppId] = useState(
    Boolean(initialSeller?.avighnalink_app_id)
  );
  const [savingSeller, setSavingSeller] = useState(false);
  const [sellerError, setSellerError] = useState<string | null>(null);

  // Link creation state
  const [targetUrl, setTargetUrl] = useState("");
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [priceInput, setPriceInput] = useState("49");
  const [buyerFeeEnabled, setBuyerFeeEnabled] = useState(false);
  const [linkApprovalMode, setLinkApprovalMode] = useState<ApprovalMode>(
    initialSeller?.default_approval_mode || "MANUAL"
  );

  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [createdLink, setCreatedLink] = useState<PublicVaultLink | null>(null);
  const [origin, setOrigin] = useState("");

  useEffect(() => {
    if (typeof window !== "undefined") {
      setOrigin(
        window.location.origin.replace(/\/+$/, "") ||
          getConfiguredAppOrigin() ||
          "https://vaultlink.in"
      );
    }
  }, []);

  // Poll 1-Click Telegram bind session (2000ms interval, max ~3 minutes)
  useEffect(() => {
    if (tgBindState !== "waiting" || !tgBindSessionId) return;
    let active = true;
    const startedAt = Date.now();

    const interval = window.setInterval(async () => {
      if (!active) return;
      if (Date.now() - startedAt > 180_000) {
        setTgBindState("error");
        setTgConnectError(
          "Telegram connection timed out after 3 minutes. Click Connect Telegram to try again."
        );
        return;
      }

      try {
        const res = await fetch(
          `/api/sellers/telegram/connect/${encodeURIComponent(tgBindSessionId)}`,
          { cache: "no-store" }
        );
        if (!active) return;
        const data = await res.json().catch(() => ({}));
        if (!res.ok) {
          setTgBindState("error");
          setTgConnectError(
            data.message || "Failed to check Telegram connection status."
          );
          return;
        }

        if (data.status === "CONNECTED") {
          setTgBindState("connected");
          setTgChatHint(data.telegram_chat_id_hint || "Connected");
          setTgConnectError(null);
          setSellerError(null);
          setSeller((prev) =>
            prev
              ? {
                  ...prev,
                  telegram_chat_id:
                    data.telegram_chat_id_hint ||
                    prev.telegram_chat_id ||
                    "CONNECTED",
                }
              : prev
          );
          return;
        }

        if (data.status === "EXPIRED" || data.status === "FAILED") {
          setTgBindState("error");
          setTgConnectError(
            "Telegram connect link expired. Click Connect Telegram to generate a fresh link."
          );
        }
      } catch {
        // Silent retry on transient poll failure
      }
    }, 2000);

    return () => {
      active = false;
      window.clearInterval(interval);
    };
  }, [tgBindSessionId, tgBindState]);

  async function handleStartTelegramConnect() {
    setTgConnectError(null);
    setSellerError(null);
    setTgBindState("starting");
    setTgConnectUrl(null);
    setTgBindSessionId(null);

    try {
      const res = await fetch("/api/sellers/telegram/connect", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
      });
      const data = await res.json().catch(() => ({}));

      if (!res.ok || !data.session_id || !data.connect_url) {
        setTgBindState("error");
        setTgConnectError(
          data.message ||
            "1-Click Telegram connection is temporarily unavailable. Enter your Chat ID manually below."
        );
        setManualTgOpen(true);
        return;
      }

      setTgBindSessionId(data.session_id);
      setTgConnectUrl(data.connect_url);
      setTgBindState("waiting");

      // Open in new tab; fallback clickable link remains visible in UI if popup blocker intervenes
      if (typeof window !== "undefined") {
        window.open(data.connect_url, "_blank", "noopener,noreferrer");
      }
    } catch {
      setTgBindState("error");
      setTgConnectError(
        "Network error reaching Telegram connect service. Enter your Chat ID manually below."
      );
      setManualTgOpen(true);
    }
  }

  const urlValidation = useMemo(() => {
    if (!targetUrl.trim())
      return { valid: false, domain: undefined, error: undefined };
    return validateHttpsTargetUrl(targetUrl);
  }, [targetUrl]);

  const pricePaise = useMemo(() => {
    const parsed = Number.parseFloat(priceInput);
    if (!Number.isFinite(parsed) || parsed <= 0) return 0;
    return Math.round(parsed * 100);
  }, [priceInput]);

  const breakdown = useMemo(() => {
    return calculateFeeBreakdown(
      pricePaise,
      buyerFeeEnabled,
      DEFAULT_PLATFORM_FEE_BPS
    );
  }, [pricePaise, buyerFeeEnabled]);

  const previewTitle = title.trim() || "Untitled Digital Vault";
  const previewDesc = description.trim();
  const previewDomain = urlValidation.domain || "drive.google.com";
  const previewPayeeName = seller?.display_name || "Creator Vault";
  const previewPayeeVpa = seller?.upi_vpa || "creator@okaxis";
  const previewUpiUri = `upi://pay?pa=${previewPayeeVpa}&pn=${encodeURIComponent(
    previewPayeeName
  )}&am=${(breakdown.totalBuyerPaysPaise / 100).toFixed(2)}&cu=INR`;

  async function handleSavePayoutSettings(e: React.FormEvent) {
    e.preventDefault();
    setSellerError(null);

    const cleanName = displayName.trim();
    if (cleanName.length < 2 || cleanName.length > 80) {
      setSellerError("Enter a display name between 2 and 80 characters.");
      return;
    }

    const cleanVpa = upiVpa.trim();
    if (!cleanVpa || !UPI_VPA_REGEX.test(cleanVpa)) {
      setSellerError("Enter a valid UPI VPA in handle@bank format (e.g. name@okaxis).");
      return;
    }

    const cleanChatId = telegramChatId.trim();
    const hasConnectedTelegram =
      tgBindState === "connected" ||
      Boolean(cleanChatId) ||
      Boolean(seller?.telegram_chat_id);

    if (defaultApprovalMode === "MANUAL" && !hasConnectedTelegram) {
      setSellerError(
        "Connect Telegram (1-Click) or enter a numeric Chat ID for Manual 1-Tap approval mode."
      );
      return;
    }

    if (cleanChatId && !TELEGRAM_CHAT_ID_REGEX.test(cleanChatId)) {
      setSellerError(
        "Telegram Chat ID must be numeric (e.g. 584920192)."
      );
      return;
    }

    setSavingSeller(true);
    try {
      const res = await fetch("/api/sellers/me", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          display_name: cleanName,
          upi_vpa: cleanVpa,
          default_approval_mode: defaultApprovalMode,
          telegram_chat_id: cleanChatId || null,
          telegram_bind_session_id: tgBindSessionId || null,
          avighnalink_app_id: avighnalinkAppId.trim() || null,
        }),
      });

      const data = await res.json();
      if (!res.ok) {
        setSellerError(data.message || "Failed to save payout profile.");
        return;
      }

      const saved = data.seller as VaultSellerRecord;
      setSeller(saved);
      setLinkApprovalMode(saved.default_approval_mode);
      setEditingPayout(false);
    } catch {
      setSellerError("Network error saving payout settings. Please try again.");
    } finally {
      setSavingSeller(false);
    }
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setErrorMsg(null);

    if (!seller) {
      setEditingPayout(true);
      return;
    }

    const checkedUrl = validateHttpsTargetUrl(targetUrl);
    if (!checkedUrl.valid) {
      setErrorMsg(checkedUrl.error || "Target URL must start with https://");
      return;
    }

    if (title.trim().length < 2) {
      setErrorMsg("Enter a title (at least 2 characters).");
      return;
    }

    if (pricePaise < 100) {
      setErrorMsg("Minimum price is ₹1.00.");
      return;
    }

    if (linkApprovalMode === "MANUAL" && !seller.telegram_chat_id) {
      setErrorMsg(
        "Add your numeric Telegram Chat ID in Payout Settings before creating a Manual 1-Tap link."
      );
      return;
    }

    setSubmitting(true);
    try {
      const res = await fetch("/api/links", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          target_url: checkedUrl.normalized,
          title: title.trim(),
          description: description.trim() || null,
          price_paise: pricePaise,
          buyer_fee_enabled: buyerFeeEnabled,
          approval_mode: linkApprovalMode,
        }),
      });

      const data = await res.json();
      if (!res.ok) {
        setErrorMsg(data.message || "Failed to create Vault link.");
        return;
      }

      setCreatedLink(data.link as PublicVaultLink);
    } catch {
      setErrorMsg("Network error while creating link. Please try again.");
    } finally {
      setSubmitting(false);
    }
  }

  function handleReset() {
    setCreatedLink(null);
    setTargetUrl("");
    setTitle("");
    setDescription("");
    setPriceInput("49");
    setBuyerFeeEnabled(false);
    setLinkApprovalMode(seller?.default_approval_mode || "MANUAL");
    setErrorMsg(null);
  }

  // 1-Step Seller Payout & Telegram Onboarding Screen
  if (!seller || editingPayout) {
    return (
      <div className="mx-auto max-w-xl">
        <form
          onSubmit={handleSavePayoutSettings}
          className="vault-card relative overflow-hidden rounded-2xl p-6 sm:p-8"
          noValidate
        >
          <div className="vault-ambient pointer-events-none absolute inset-0" />
          <div className="relative space-y-6">
            <div className="space-y-2 border-b border-white/[0.08] pb-5">
              <div className="flex items-center justify-between gap-3">
                <span className="inline-flex items-center gap-1.5 rounded-full border border-emerald-500/30 bg-emerald-500/10 px-3 py-1 font-mono-tabular text-[11px] font-medium text-[#10B981]">
                  <Wallet className="h-3.5 w-3.5" strokeWidth={1.5} />
                  {seller ? "PAYOUT PROFILE" : "1-STEP PAYOUT SETUP"}
                </span>
                {userEmail && (
                  <span className="truncate font-mono-tabular text-[11px] text-[#71717A]">
                    {userEmail}
                  </span>
                )}
              </div>
              <h1 className="font-display text-2xl font-semibold tracking-[-0.03em] text-[#FAFAFA]">
                {seller
                  ? "Update UPI & Approval Settings"
                  : "Receive UPI Payments Directly"}
              </h1>
              <p className="text-sm text-[#A1A1AA]">
                Buyer pays straight to your UPI. Flat 8% fee is deducted from
                your AvighnaLink Gas wallet — get ₹25 free starter gas on UPI
                + Telegram bind · ₹0/month · No KYC.
              </p>
            </div>

            <div className="space-y-4">
              {/* Display Name */}
              <div>
                <label
                  htmlFor="seller-display-name"
                  className="mb-2 block text-xs font-medium text-[#A1A1AA]"
                >
                  Creator / Business Display Name
                </label>
                <input
                  id="seller-display-name"
                  type="text"
                  required
                  maxLength={80}
                  value={displayName}
                  onChange={(e) => setDisplayName(e.target.value)}
                  placeholder="Aarav Design Studio"
                  className="h-11 w-full rounded-xl border border-white/[0.08] bg-[#18181B] px-3.5 text-sm text-[#FAFAFA] placeholder-[#71717A] outline-none transition-colors focus:border-white/[0.16]"
                />
              </div>

              {/* UPI VPA */}
              <div>
                <label
                  htmlFor="seller-upi-vpa"
                  className="mb-2 flex items-center justify-between text-xs font-medium text-[#A1A1AA]"
                >
                  <span>UPI VPA (where buyers pay you)</span>
                  <span className="font-mono-tabular text-[11px] text-[#71717A]">
                    handle@bank
                  </span>
                </label>
                <input
                  id="seller-upi-vpa"
                  type="text"
                  required
                  value={upiVpa}
                  onChange={(e) => setUpiVpa(e.target.value)}
                  placeholder="creator@okaxis"
                  className="h-11 w-full rounded-xl border border-white/[0.08] bg-[#18181B] px-3.5 font-mono-tabular text-sm text-[#FAFAFA] placeholder-[#71717A] outline-none transition-colors focus:border-white/[0.16]"
                />
              </div>

              {/* Default Unlock Mode */}
              <div className="space-y-2">
                <span className="block text-xs font-medium text-[#A1A1AA]">
                  Default Unlock Mode
                </span>
                <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                  <button
                    type="button"
                    onClick={() => setDefaultApprovalMode("MANUAL")}
                    className={`rounded-xl border p-3.5 text-left transition-all duration-150 ${
                      defaultApprovalMode === "MANUAL"
                        ? "border-emerald-500/40 bg-emerald-500/10"
                        : "border-white/[0.08] bg-[#18181B] hover:border-white/[0.16]"
                    }`}
                  >
                    <div className="flex items-center justify-between">
                      <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#FAFAFA]">
                        <MessageSquare
                          className="h-3.5 w-3.5 text-[#10B981]"
                          strokeWidth={1.5}
                        />
                        Telegram 1-Tap
                      </span>
                      <span className="rounded-full border border-emerald-500/30 bg-emerald-500/10 px-2 py-0.5 font-mono-tabular text-[10px] text-[#10B981]">
                        DEFAULT
                      </span>
                    </div>
                    <p className="mt-1.5 text-[11px] leading-relaxed text-[#A1A1AA]">
                      APK-less: approve each buyer UTR with one tap on Telegram.
                    </p>
                  </button>

                  <button
                    type="button"
                    onClick={() => setDefaultApprovalMode("AUTO")}
                    className={`rounded-xl border p-3.5 text-left transition-all duration-150 ${
                      defaultApprovalMode === "AUTO"
                        ? "border-emerald-500/40 bg-emerald-500/10"
                        : "border-white/[0.08] bg-[#18181B] hover:border-white/[0.16]"
                    }`}
                  >
                    <div className="flex items-center justify-between">
                      <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#FAFAFA]">
                        <Zap
                          className="h-3.5 w-3.5 text-[#10B981]"
                          strokeWidth={1.5}
                        />
                        Bank Relay (Auto)
                      </span>
                    </div>
                    <p className="mt-1.5 text-[11px] leading-relaxed text-[#A1A1AA]">
                      Automated settlement match via your linked AvighnaLink
                      relay.
                    </p>
                  </button>
                </div>
              </div>

              {/* 1-Click Many-to-One Telegram Connect */}
              <div className="space-y-3 rounded-xl border border-white/[0.08] bg-[#18181B] p-4">
                <div className="flex items-center justify-between gap-2">
                  <div>
                    <span className="text-xs font-medium text-[#FAFAFA]">
                      Telegram 1-Tap Alerts{" "}
                      {defaultApprovalMode === "MANUAL"
                        ? "(Required)"
                        : "(Optional)"}
                    </span>
                    <p className="mt-0.5 text-[11px] text-[#71717A]">
                      Receive instant UTR approval cards in Telegram — works
                      across multiple vaults and accounts.
                    </p>
                  </div>

                  {tgBindState === "connected" && (
                    <span className="inline-flex shrink-0 items-center gap-1 rounded-full border border-emerald-500/30 bg-emerald-500/10 px-2.5 py-0.5 font-mono-tabular text-[11px] font-medium text-[#10B981]">
                      <Check className="h-3 w-3" strokeWidth={1.5} />
                      Telegram Connected
                    </span>
                  )}
                </div>

                <div className="flex flex-wrap items-center gap-2.5">
                  <button
                    type="button"
                    onClick={handleStartTelegramConnect}
                    disabled={tgBindState === "starting"}
                    className="inline-flex h-10 items-center justify-center gap-2 rounded-xl border border-emerald-500/35 bg-emerald-500/10 px-4 text-xs font-semibold text-[#10B981] transition-all duration-150 hover:bg-emerald-500/15 active:scale-[0.98] disabled:opacity-60"
                  >
                    {tgBindState === "starting" || tgBindState === "waiting" ? (
                      <>
                        <Loader2
                          className="h-3.5 w-3.5 animate-spin"
                          strokeWidth={1.5}
                        />
                        <span>
                          {tgBindState === "starting"
                            ? "Generating Bot Link..."
                            : "Waiting for Telegram Tap..."}
                        </span>
                      </>
                    ) : (
                      <>
                        <MessageSquare className="h-3.5 w-3.5" strokeWidth={1.5} />
                        <span>
                          {tgBindState === "connected"
                            ? "Reconnect Telegram (1-Click)"
                            : "Connect Telegram (1-Click)"}
                        </span>
                      </>
                    )}
                  </button>

                  {tgBindState === "connected" && tgChatHint && (
                    <span className="font-mono-tabular text-[11px] text-[#A1A1AA]">
                      ID {tgChatHint}
                    </span>
                  )}
                </div>

                {tgBindState === "waiting" && tgConnectUrl && (
                  <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-white/[0.08] bg-[#09090B] px-3 py-2.5 text-xs">
                    <span className="text-[#A1A1AA]">
                      Tap <strong className="text-[#FAFAFA]">Start</strong> in
                      Telegram if the tab didn&apos;t open automatically:
                    </span>
                    <a
                      href={tgConnectUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1 font-medium text-[#10B981] hover:underline"
                    >
                      <span>Open Telegram Bot</span>
                      <ExternalLink className="h-3 w-3" strokeWidth={1.5} />
                    </a>
                  </div>
                )}

                {tgConnectError && (
                  <p className="text-xs leading-relaxed text-amber-300">
                    {tgConnectError}
                  </p>
                )}

                <details
                  open={manualTgOpen}
                  onToggle={(e) =>
                    setManualTgOpen((e.currentTarget as HTMLDetailsElement).open)
                  }
                  className="border-t border-white/[0.08] pt-2.5"
                >
                  <summary className="flex cursor-pointer list-none items-center justify-between text-[11px] font-medium text-[#71717A] transition-colors hover:text-[#A1A1AA]">
                    <span>Enter Chat ID manually (advanced / group ID)</span>
                    <ChevronDown
                      className={`h-3.5 w-3.5 transition-transform ${
                        manualTgOpen ? "rotate-180" : ""
                      }`}
                      strokeWidth={1.5}
                    />
                  </summary>
                  <div className="mt-2.5 space-y-1.5">
                    <input
                      id="seller-telegram-chat-id"
                      type="text"
                      inputMode="numeric"
                      value={telegramChatId}
                      onChange={(e) => setTelegramChatId(e.target.value)}
                      placeholder="Numeric Chat ID (e.g. 584920192 or -100...)"
                      className="h-10 w-full rounded-xl border border-white/[0.08] bg-[#09090B] px-3.5 font-mono-tabular text-xs text-[#FAFAFA] placeholder-[#71717A] outline-none transition-colors focus:border-white/[0.16]"
                    />
                    <p className="text-[11px] text-[#71717A]">
                      Optional fallback for group channels or manual setup via{" "}
                      <span className="font-mono-tabular text-[#A1A1AA]">
                        @avighnalink_alerts_bot
                      </span>
                      .
                    </p>
                  </div>
                </details>
              </div>

              {/* Optional AvighnaLink App ID */}
              <div className="pt-1">
                {!showAdvancedAppId ? (
                  <button
                    type="button"
                    onClick={() => setShowAdvancedAppId(true)}
                    className="text-xs text-[#71717A] underline decoration-white/20 underline-offset-4 transition-colors hover:text-[#FAFAFA]"
                  >
                    Optional: connect existing AvighnaLink App ID
                  </button>
                ) : (
                  <div>
                    <label
                      htmlFor="seller-app-id"
                      className="mb-2 flex items-center justify-between text-xs font-medium text-[#A1A1AA]"
                    >
                      <span>AvighnaLink App ID (Optional)</span>
                      <span className="font-mono-tabular text-[11px] text-[#71717A]">
                        UUID
                      </span>
                    </label>
                    <input
                      id="seller-app-id"
                      type="text"
                      value={avighnalinkAppId}
                      onChange={(e) => setAvighnalinkAppId(e.target.value)}
                      placeholder="xxxxxxxx-xxxx-xxxx-xxxx-xxxxxxxxxxxx"
                      className="h-11 w-full rounded-xl border border-white/[0.08] bg-[#18181B] px-3.5 font-mono-tabular text-xs text-[#FAFAFA] placeholder-[#71717A] outline-none transition-colors focus:border-white/[0.16]"
                    />
                  </div>
                )}
              </div>
            </div>

            {sellerError && (
              <div className="flex items-start gap-2 rounded-xl border border-red-500/30 bg-red-500/10 px-3.5 py-2.5 text-xs text-red-300">
                <AlertCircle
                  className="mt-0.5 h-4 w-4 shrink-0"
                  strokeWidth={1.5}
                />
                <span>{sellerError}</span>
              </div>
            )}

            <div className="flex flex-col gap-2.5 sm:flex-row">
              <button
                type="submit"
                disabled={savingSeller}
                className="flex h-12 flex-1 items-center justify-center gap-2 rounded-xl bg-[#10B981] px-4 text-sm font-semibold text-[#09090B] transition-all duration-150 hover:bg-[#059669] active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-60"
              >
                {savingSeller ? (
                  <>
                    <Loader2
                      className="h-4 w-4 animate-spin"
                      strokeWidth={1.5}
                    />
                    <span>Saving Payout Profile...</span>
                  </>
                ) : (
                  <>
                    <ShieldCheck className="h-4 w-4" strokeWidth={1.5} />
                    <span>
                      {seller ? "Save Payout Settings" : "Save & Open Workbench"}
                    </span>
                  </>
                )}
              </button>

              {seller && (
                <button
                  type="button"
                  onClick={() => {
                    setDisplayName(seller.display_name);
                    setUpiVpa(seller.upi_vpa);
                    setDefaultApprovalMode(seller.default_approval_mode);
                    setTelegramChatId(seller.telegram_chat_id || "");
                    setTgBindState(seller.telegram_chat_id ? "connected" : "idle");
                    setTgBindSessionId(null);
                    setTgConnectUrl(null);
                    setTgConnectError(null);
                    setAvighnalinkAppId(seller.avighnalink_app_id || "");
                    setSellerError(null);
                    setEditingPayout(false);
                  }}
                  className="flex h-12 items-center justify-center rounded-xl border border-white/[0.08] bg-[#18181B] px-5 text-sm font-medium text-[#A1A1AA] transition-all duration-150 hover:border-white/[0.16] hover:text-[#FAFAFA] active:scale-[0.98]"
                >
                  Cancel
                </button>
              )}
            </div>
          </div>
        </form>
      </div>
    );
  }

  // Created Link Success Card
  if (createdLink) {
    const resolvedOrigin =
      origin || getConfiguredAppOrigin() || "https://vaultlink.in";
    const shareUrl = `${resolvedOrigin}/${createdLink.slug}`;
    const displayShortUrl = `${resolvedOrigin.replace(/^https?:\/\//i, "")}/${
      createdLink.slug
    }`;
    const finalFees = calculateFeeBreakdown(
      createdLink.price_paise,
      createdLink.buyer_fee_enabled,
      createdLink.platform_fee_bps
    );

    return (
      <div className="mx-auto max-w-xl">
        <div className="vault-card relative overflow-hidden rounded-2xl p-6 sm:p-8">
          <div className="vault-ambient pointer-events-none absolute inset-0" />
          <div className="relative space-y-6">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="inline-flex items-center gap-2 rounded-full border border-emerald-500/30 bg-emerald-500/10 px-3 py-1 font-mono-tabular text-xs font-medium text-[#10B981]">
                <CheckCircle2 className="h-3.5 w-3.5" strokeWidth={1.5} />
                VAULT CREATED ·{" "}
                {createdLink.approval_mode === "MANUAL"
                  ? "TELEGRAM 1-TAP"
                  : "AUTO RELAY"}
              </span>
              <span className="font-mono-tabular text-xs text-[#71717A]">
                {createdLink.destination_domain}
              </span>
            </div>

            <div className="space-y-1.5">
              <h2 className="font-display text-2xl font-semibold tracking-[-0.03em] text-[#FAFAFA]">
                {createdLink.title}
              </h2>
              {createdLink.description && (
                <p className="text-sm text-[#A1A1AA]">
                  {createdLink.description}
                </p>
              )}
            </div>

            {/* Generated Short Link Well */}
            <div className="rounded-xl border border-white/[0.08] bg-[#18181B] p-4">
              <div className="mb-2 flex items-center justify-between text-xs text-[#71717A]">
                <span>Shareable Vault Link</span>
                <span className="font-mono-tabular text-[#A1A1AA]">
                  {displayShortUrl}
                </span>
              </div>
              <p className="break-all font-mono-tabular text-sm font-medium text-[#FAFAFA]">
                {shareUrl}
              </p>
            </div>

            {/* Ledger Snapshot */}
            <div className="grid grid-cols-3 gap-3 rounded-xl border border-white/[0.08] bg-[#09090B] p-4">
              <div>
                <div className="text-[11px] text-[#71717A]">Buyer Pays</div>
                <div className="mt-1 font-mono-tabular text-sm font-medium text-[#FAFAFA]">
                  {formatInrFromPaise(finalFees.totalBuyerPaysPaise)}
                </div>
              </div>
              <div>
                <div className="text-[11px] text-[#71717A]">
                  Flat Gas Fee (8%)
                </div>
                <div className="mt-1 font-mono-tabular text-sm text-[#A1A1AA]">
                  -{formatInrFromPaise(finalFees.platformFeePaise)}
                </div>
              </div>
              <div>
                <div className="text-[11px] text-[#71717A]">Seller Net</div>
                <div className="mt-1 font-mono-tabular text-sm font-semibold text-[#10B981]">
                  {formatInrFromPaise(finalFees.sellerNetPaise)}
                </div>
              </div>
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <CopyButton
                value={shareUrl}
                label="Copy Short Link"
                copiedLabel="Copied"
                variant="primary"
                className="w-full"
              />
              <Link
                href={`/${createdLink.slug}`}
                className="inline-flex h-12 w-full items-center justify-center gap-2 rounded-xl border border-white/[0.08] bg-[#18181B] px-4 text-sm font-medium text-[#FAFAFA] transition-all duration-150 hover:border-white/[0.16] active:scale-[0.98]"
              >
                <span>Open Preview</span>
                <ArrowUpRight
                  className="h-4 w-4 text-[#10B981]"
                  strokeWidth={1.5}
                />
              </Link>
            </div>

            <div className="border-t border-white/[0.08] pt-4 text-center">
              <button
                type="button"
                onClick={handleReset}
                className="inline-flex items-center gap-1.5 text-xs font-medium text-[#A1A1AA] transition-colors hover:text-[#FAFAFA]"
              >
                <Plus className="h-3.5 w-3.5" strokeWidth={1.5} />
                Create Another Vault Link
              </button>
            </div>
          </div>
        </div>
      </div>
    );
  }

  // Split-Pane Seller Workbench
  return (
    <div className="grid grid-cols-1 gap-8 lg:grid-cols-12 lg:items-start">
      {/* Left Pane: Precision Seller Form */}
      <div className="space-y-4 lg:col-span-7">
        {/* Authenticated Payout Profile Strip */}
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-white/[0.08] bg-[#111113] px-5 py-3.5">
          <div className="min-w-0 space-y-0.5">
            <div className="flex flex-wrap items-center gap-2">
              <span className="truncate text-sm font-medium text-[#FAFAFA]">
                {seller.display_name}
              </span>
              <span className="rounded-full border border-emerald-500/30 bg-emerald-500/10 px-2 py-0.5 font-mono-tabular text-[10px] font-medium text-[#10B981]">
                FLAT 8% GAS FEE · ₹0/MO
              </span>
            </div>
            <div className="flex flex-wrap items-center gap-2 font-mono-tabular text-xs text-[#A1A1AA]">
              <span>{seller.upi_vpa}</span>
              <span className="text-[#71717A]">·</span>
              <span className="text-[#71717A]">
                {seller.default_approval_mode === "MANUAL"
                  ? seller.telegram_chat_id
                    ? "Telegram Connected"
                    : "Telegram Unset"
                  : "Bank Relay"}
              </span>
            </div>
          </div>

          <button
            type="button"
            onClick={() => setEditingPayout(true)}
            className="inline-flex h-9 shrink-0 items-center gap-1.5 rounded-lg border border-white/[0.08] bg-[#18181B] px-3 text-xs font-medium text-[#FAFAFA] transition-all duration-150 hover:border-white/[0.16] active:scale-[0.98]"
          >
            <Settings2 className="h-3.5 w-3.5 text-[#10B981]" strokeWidth={1.5} />
            <span>Payout Settings</span>
          </button>
        </div>

        <form
          onSubmit={handleSubmit}
          className="vault-card rounded-2xl p-6 sm:p-8"
          noValidate
        >
          <div className="mb-6 border-b border-white/[0.08] pb-5">
            <h1 className="font-display text-2xl font-semibold tracking-[-0.03em] text-[#FAFAFA]">
              Create Monetized Vault Link
            </h1>
            <p className="mt-1 text-sm text-[#A1A1AA]">
              Destination URL stays hidden server-side until UPI settlement is
              verified.
            </p>
          </div>

          <div className="space-y-5">
            {/* Target URL */}
            <div>
              <label
                htmlFor="target-url"
                className="mb-2 flex items-center justify-between text-xs font-medium text-[#A1A1AA]"
              >
                <span>Target URL (HTTPS only)</span>
                {urlValidation.valid && urlValidation.domain && (
                  <span className="inline-flex items-center gap-1 font-mono-tabular text-[11px] text-[#10B981]">
                    <Globe className="h-3 w-3" strokeWidth={1.5} />
                    {urlValidation.domain}
                  </span>
                )}
              </label>
              <div className="relative">
                <Link2
                  className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-[#71717A]"
                  strokeWidth={1.5}
                />
                <input
                  id="target-url"
                  type="url"
                  required
                  value={targetUrl}
                  onChange={(e) => setTargetUrl(e.target.value)}
                  placeholder="https://drive.google.com/file/d/..."
                  className="h-11 w-full rounded-xl border border-white/[0.08] bg-[#18181B] pl-10 pr-3.5 font-mono-tabular text-sm text-[#FAFAFA] placeholder-[#71717A] outline-none transition-colors focus:border-white/[0.16]"
                />
              </div>
              {targetUrl.trim().length > 0 &&
                !urlValidation.valid &&
                urlValidation.error && (
                  <p className="mt-1.5 text-xs text-red-400">
                    {urlValidation.error}
                  </p>
                )}
            </div>

            {/* Title */}
            <div>
              <label
                htmlFor="vault-title"
                className="mb-2 block text-xs font-medium text-[#A1A1AA]"
              >
                Title
              </label>
              <input
                id="vault-title"
                type="text"
                required
                maxLength={100}
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="System Design Playbook & Notion Pack"
                className="h-11 w-full rounded-xl border border-white/[0.08] bg-[#18181B] px-3.5 text-sm text-[#FAFAFA] placeholder-[#71717A] outline-none transition-colors focus:border-white/[0.16]"
              />
            </div>

            {/* Description */}
            <div>
              <label
                htmlFor="vault-description"
                className="mb-2 flex items-center justify-between text-xs font-medium text-[#A1A1AA]"
              >
                <span>One-line Description</span>
                <span className="text-[#71717A]">Optional</span>
              </label>
              <input
                id="vault-description"
                type="text"
                maxLength={160}
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                placeholder="Includes 48-page PDF guide + source templates."
                className="h-11 w-full rounded-xl border border-white/[0.08] bg-[#18181B] px-3.5 text-sm text-[#FAFAFA] placeholder-[#71717A] outline-none transition-colors focus:border-white/[0.16]"
              />
            </div>

            {/* Price + Quick Presets */}
            <div>
              <div className="mb-2 flex items-center justify-between">
                <label
                  htmlFor="vault-price"
                  className="text-xs font-medium text-[#A1A1AA]"
                >
                  Unlock Price (INR)
                </label>
                <div className="flex items-center gap-1.5">
                  {PRICE_PRESETS_RUPEES.map((preset) => {
                    const active = Number(priceInput) === preset;
                    return (
                      <button
                        key={preset}
                        type="button"
                        onClick={() => setPriceInput(String(preset))}
                        className={`rounded-lg border px-2.5 py-1 font-mono-tabular text-xs transition-all duration-150 active:scale-[0.98] ${
                          active
                            ? "border-emerald-500/40 bg-emerald-500/10 text-[#10B981]"
                            : "border-white/[0.08] bg-[#18181B] text-[#A1A1AA] hover:border-white/[0.16] hover:text-[#FAFAFA]"
                        }`}
                      >
                        ₹{preset}
                      </button>
                    );
                  })}
                </div>
              </div>
              <div className="relative">
                <span className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 font-mono-tabular text-sm text-[#71717A]">
                  ₹
                </span>
                <input
                  id="vault-price"
                  type="number"
                  min={1}
                  max={100000}
                  step="1"
                  required
                  value={priceInput}
                  onChange={(e) => setPriceInput(e.target.value)}
                  className="h-11 w-full rounded-xl border border-white/[0.08] bg-[#18181B] pl-8 pr-3.5 font-mono-tabular text-sm text-[#FAFAFA] placeholder-[#71717A] outline-none transition-colors focus:border-white/[0.16]"
                />
              </div>
            </div>

            {/* Per-Link Approval Mode Toggle */}
            <div className="rounded-xl border border-white/[0.08] bg-[#18181B] p-4">
              <div className="mb-2.5 flex items-center justify-between">
                <span className="text-xs font-medium text-[#A1A1AA]">
                  Link Approval Mode
                </span>
                <span className="font-mono-tabular text-[11px] text-[#71717A]">
                  {linkApprovalMode === "MANUAL"
                    ? "Telegram 1-Tap"
                    : "Automated Relay"}
                </span>
              </div>
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => setLinkApprovalMode("MANUAL")}
                  className={`flex h-10 items-center justify-center gap-1.5 rounded-lg border text-xs font-medium transition-all duration-150 ${
                    linkApprovalMode === "MANUAL"
                      ? "border-emerald-500/40 bg-emerald-500/10 text-[#10B981]"
                      : "border-white/[0.08] bg-[#111113] text-[#A1A1AA] hover:text-[#FAFAFA]"
                  }`}
                >
                  <MessageSquare className="h-3.5 w-3.5" strokeWidth={1.5} />
                  <span>Manual (Telegram)</span>
                </button>
                <button
                  type="button"
                  onClick={() => setLinkApprovalMode("AUTO")}
                  className={`flex h-10 items-center justify-center gap-1.5 rounded-lg border text-xs font-medium transition-all duration-150 ${
                    linkApprovalMode === "AUTO"
                      ? "border-emerald-500/40 bg-emerald-500/10 text-[#10B981]"
                      : "border-white/[0.08] bg-[#111113] text-[#A1A1AA] hover:text-[#FAFAFA]"
                  }`}
                >
                  <Zap className="h-3.5 w-3.5" strokeWidth={1.5} />
                  <span>Auto (Bank Relay)</span>
                </button>
              </div>
              {linkApprovalMode === "MANUAL" && !seller.telegram_chat_id && (
                <p className="mt-2.5 text-xs text-amber-400">
                  No Telegram Chat ID saved.{" "}
                  <button
                    type="button"
                    onClick={() => setEditingPayout(true)}
                    className="underline underline-offset-4 hover:text-amber-300"
                  >
                    Add it in Payout Settings
                  </button>{" "}
                  to activate Manual 1-Tap approvals.
                </p>
              )}
            </div>

            {/* Pass 3% buyer fee toggle + Flat 8% Gas Breakdown */}
            <div className="rounded-xl border border-white/[0.08] bg-[#18181B] p-4">
              <div className="flex items-center justify-between gap-4">
                <div>
                  <div className="text-sm font-medium text-[#FAFAFA]">
                    Pass 3% buyer fee to buyer
                  </div>
                  <p className="mt-0.5 text-xs text-[#71717A]">
                    Adds 3% buyer convenience fee at checkout, lifting your net
                    from 92% to 95%.
                  </p>
                </div>
                <button
                  type="button"
                  role="switch"
                  aria-checked={buyerFeeEnabled}
                  aria-label="Pass 3% buyer fee to buyer"
                  onClick={() => setBuyerFeeEnabled((prev) => !prev)}
                  className={`relative inline-flex h-6 w-11 shrink-0 cursor-pointer items-center rounded-full border transition-colors duration-150 ${
                    buyerFeeEnabled
                      ? "border-emerald-500/40 bg-[#10B981]"
                      : "border-white/[0.16] bg-[#09090B]"
                  }`}
                >
                  <span
                    className={`inline-block h-4 w-4 transform rounded-full transition-transform duration-150 ${
                      buyerFeeEnabled
                        ? "translate-x-6 bg-[#09090B]"
                        : "translate-x-1 bg-[#A1A1AA]"
                    }`}
                  />
                </button>
              </div>

              <div className="mt-4 space-y-2 border-t border-white/[0.08] pt-3.5 text-xs">
                <div className="flex items-center justify-between text-[#A1A1AA]">
                  <span>Listed Price</span>
                  <span className="font-mono-tabular">
                    {formatInrFromPaise(breakdown.basePricePaise)}
                  </span>
                </div>
                <div className="flex items-center justify-between text-[#A1A1AA]">
                  <span>Buyer Convenience Fee (3%)</span>
                  <span className="font-mono-tabular">
                    {buyerFeeEnabled
                      ? `+${formatInrFromPaise(breakdown.buyerFeePaise)}`
                      : "₹0.00"}
                  </span>
                </div>
                <div className="flex items-center justify-between text-[#FAFAFA]">
                  <span>Buyer Total Payable (Straight to your UPI)</span>
                  <span className="font-mono-tabular font-medium">
                    {formatInrFromPaise(breakdown.totalBuyerPaysPaise)}
                  </span>
                </div>
                <div className="flex items-center justify-between text-[#A1A1AA]">
                  <span>Flat 8% Gas Wallet Fee</span>
                  <span className="font-mono-tabular">
                    -{formatInrFromPaise(breakdown.platformFeePaise)}
                  </span>
                </div>
                <div className="flex items-center justify-between border-t border-white/[0.08] pt-2.5 text-sm font-medium">
                  <span className="text-[#FAFAFA]">
                    Seller Net ({buyerFeeEnabled ? "95%" : "92%"})
                  </span>
                  <span className="font-mono-tabular font-semibold text-[#10B981]">
                    {formatInrFromPaise(breakdown.sellerNetPaise)}
                  </span>
                </div>
                <p className="pt-1 text-[11px] leading-relaxed text-[#71717A]">
                  Flat 8% fee (plus tiny buyer verification paise) deducts from
                  your AvighnaLink Gas wallet · ₹25 free starter gas · ₹0/mo ·
                  No KYC.
                </p>
              </div>
            </div>

            {errorMsg && (
              <div className="flex items-center gap-2 rounded-xl border border-red-500/30 bg-red-500/10 px-3.5 py-2.5 text-xs text-red-300">
                <AlertCircle className="h-4 w-4 shrink-0" strokeWidth={1.5} />
                <span>{errorMsg}</span>
              </div>
            )}

            <button
              type="submit"
              disabled={submitting}
              className="flex h-12 w-full items-center justify-center gap-2 rounded-xl bg-[#10B981] text-sm font-semibold text-[#09090B] transition-all duration-150 hover:bg-[#059669] active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-60"
            >
              {submitting ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" strokeWidth={1.5} />
                  <span>Verifying Live URL &amp; Encrypting...</span>
                </>
              ) : (
                <>
                  <Lock className="h-4 w-4" strokeWidth={1.5} />
                  <span>
                    Create Vault Link ·{" "}
                    {formatRupeesCompact(breakdown.basePricePaise)}
                  </span>
                </>
              )}
            </button>
          </div>
        </form>
      </div>

      {/* Right Pane: Live Figma-Style Mobile Preview */}
      <div className="lg:col-span-5 lg:sticky lg:top-24">
        <div className="mb-3 flex items-center justify-between px-1">
          <span className="inline-flex items-center gap-1.5 text-xs font-medium text-[#A1A1AA]">
            <Smartphone
              className="h-3.5 w-3.5 text-[#10B981]"
              strokeWidth={1.5}
            />
            Live Buyer Preview
          </span>
          <span className="font-mono-tabular text-[11px] text-[#71717A]">
            375px Mobile Viewport
          </span>
        </div>

        {/* Minimal Phone Bezel */}
        <div className="mx-auto max-w-[380px] rounded-[28px] border border-white/[0.12] bg-[#09090B] p-3">
          {/* Simulated Phone URL Bar */}
          <div className="mb-3 flex items-center justify-between rounded-full border border-white/[0.08] bg-[#111113] px-3.5 py-1.5">
            <span className="inline-flex items-center gap-1.5 font-mono-tabular text-[11px] text-[#A1A1AA]">
              <Lock className="h-3 w-3 text-[#10B981]" strokeWidth={1.5} />
              vaultlink.in/preview
            </span>
            <span className="font-mono-tabular text-[10px] text-[#71717A]">
              HTTPS
            </span>
          </div>

          {/* Live Paywall Card */}
          <div className="vault-card relative overflow-hidden rounded-2xl p-5">
            <div className="vault-ambient pointer-events-none absolute inset-0" />
            <div className="relative space-y-4">
              {/* Header */}
              <div className="flex items-center justify-between">
                <span className="flex h-8 w-8 items-center justify-center rounded-lg border border-white/[0.08] bg-[#18181B]">
                  <Lock
                    className="h-4 w-4 text-[#A1A1AA]"
                    strokeWidth={1.5}
                  />
                </span>
                <span className="inline-flex items-center gap-1.5 rounded-full border border-white/[0.08] bg-[#18181B] px-2.5 py-0.5 font-mono-tabular text-[10px] uppercase tracking-wider text-[#A1A1AA]">
                  <span className="h-1.5 w-1.5 rounded-full bg-[#71717A]" />
                  Locked
                </span>
              </div>

              {/* Title + Seller Attribution + Description */}
              <div className="space-y-1">
                <div className="font-mono-tabular text-[11px] text-[#71717A]">
                  Seller · {seller.display_name}
                </div>
                <h3 className="font-display line-clamp-2 text-lg font-semibold tracking-[-0.03em] text-[#FAFAFA]">
                  {previewTitle}
                </h3>
                {previewDesc && (
                  <p className="line-clamp-2 text-xs text-[#A1A1AA]">
                    {previewDesc}
                  </p>
                )}
              </div>

              {/* Masked Domain Pill */}
              <div className="flex items-center gap-2 rounded-xl border border-white/[0.08] bg-[#18181B] px-3 py-2">
                <Globe
                  className="h-3.5 w-3.5 shrink-0 text-[#71717A]"
                  strokeWidth={1.5}
                />
                <span className="truncate font-mono-tabular text-xs text-[#A1A1AA]">
                  Locked · {previewDomain}
                </span>
              </div>

              {/* Monospace Price Breakdown */}
              <div className="space-y-1.5 border-t border-white/[0.08] pt-3.5 text-xs">
                <div className="flex items-center justify-between text-[#A1A1AA]">
                  <span>Item Price</span>
                  <span className="font-mono-tabular">
                    {formatInrFromPaise(breakdown.basePricePaise)}
                  </span>
                </div>
                {buyerFeeEnabled && (
                  <div className="flex items-center justify-between text-[#A1A1AA]">
                    <span>Convenience Fee (3%)</span>
                    <span className="font-mono-tabular">
                      +{formatInrFromPaise(breakdown.buyerFeePaise)}
                    </span>
                  </div>
                )}
                <div className="flex items-center justify-between pt-1 text-sm font-medium text-[#FAFAFA]">
                  <span>Total Payable</span>
                  <span className="font-mono-tabular font-semibold">
                    {formatInrFromPaise(breakdown.totalBuyerPaysPaise)}
                  </span>
                </div>
              </div>

              {/* Simulated QR Box */}
              <div className="flex flex-col items-center justify-center rounded-xl border border-white/[0.08] bg-[#18181B] p-4">
                <div className="rounded-lg bg-[#FAFAFA] p-2.5">
                  <QRCodeSVG
                    value={previewUpiUri}
                    size={120}
                    level="M"
                    bgColor="#FAFAFA"
                    fgColor="#09090B"
                  />
                </div>
                <span className="mt-2.5 inline-flex items-center gap-1.5 font-mono-tabular text-[11px] text-[#71717A]">
                  <QrCode className="h-3 w-3" strokeWidth={1.5} />
                  Scan with any UPI app
                </span>
              </div>

              {/* Simulated CTA */}
              <div className="flex h-11 w-full items-center justify-center gap-2 rounded-xl bg-[#10B981] text-xs font-semibold text-[#09090B]">
                <ShieldCheck className="h-4 w-4" strokeWidth={1.5} />
                <span>
                  Pay {formatInrFromPaise(breakdown.totalBuyerPaysPaise)} via
                  UPI App
                </span>
              </div>

              {/* Compact PLG Footer Preview */}
              <div className="border-t border-white/[0.08] pt-3 text-center font-mono-tabular text-[10px] text-[#71717A]">
                Flat 8% Fee · ₹0/month · No KYC · Powered by AvighnaLink
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
