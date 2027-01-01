"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import {
  AlertCircle,
  ArrowUpRight,
  Bookmark,
  CheckCircle2,
  ChevronDown,
  Download,
  ExternalLink,
  Flame,
  Globe,
  Loader2,
  Pause,
  Pencil,
  Play,
  Plus,
  QrCode,
  Receipt,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
  Wallet,
  X,
} from "lucide-react";
import { QRCodeSVG } from "qrcode.react";
import {
  formatInrFromPaise,
  formatRupeesCompact,
  getConfiguredAppOrigin,
} from "@/lib/pricing";
import { CopyButton } from "@/components/ui/CopyButton";
import type {
  ConnectedSellerWallet,
  DashboardReceiptItem,
  DashboardVaultItem,
  SellerTopupSession,
  VaultSellerRecord,
} from "@/types/vaultlink";

interface DashboardStats {
  totalVaults: number;
  totalPaidUnlocks: number;
  totalEarnedPaise: number;
}

interface DashboardHubClientProps {
  initialTab: "vaults" | "receipts";
  userEmail: string;
  initialSeller: VaultSellerRecord | null;
  initialVaults: DashboardVaultItem[];
  initialReceipts: DashboardReceiptItem[];
  initialStats: DashboardStats;
}

function formatDateIst(isoString: string | null): string {
  if (!isoString) return "Confirmed";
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

export function DashboardHubClient({
  initialTab,
  userEmail,
  initialSeller,
  initialVaults,
  initialReceipts,
  initialStats,
}: DashboardHubClientProps) {
  const [tab, setTab] = useState<"vaults" | "receipts">(initialTab);
  const [seller, setSeller] = useState<VaultSellerRecord | null>(initialSeller);
  const [vaults, setVaults] = useState<DashboardVaultItem[]>(initialVaults);
  const [receipts, setReceipts] =
    useState<DashboardReceiptItem[]>(initialReceipts);
  const [stats, setStats] = useState<DashboardStats>(initialStats);
  const [origin, setOrigin] = useState("");

  // Toggle Pause/Resume loading state
  const [togglingSlug, setTogglingSlug] = useState<string | null>(null);
  const [vaultActionError, setVaultActionError] = useState<string | null>(null);

  // Quick Edit modal state (never prefills or reveals existing target_url)
  const [editingVault, setEditingVault] = useState<DashboardVaultItem | null>(
    null
  );
  const [editTitle, setEditTitle] = useState("");
  const [editPriceRupees, setEditPriceRupees] = useState("");
  const [editTargetUrl, setEditTargetUrl] = useState("");
  const [savingEdit, setSavingEdit] = useState(false);
  const [editError, setEditError] = useState<string | null>(null);

  // Offscreen high-res QR PNG export state
  const [qrExportVault, setQrExportVault] = useState<DashboardVaultItem | null>(
    null
  );
  const [downloadingQrSlug, setDownloadingQrSlug] = useState<string | null>(
    null
  );
  const qrExportRef = useRef<HTMLDivElement | null>(null);

  // Claim receipt bar state
  const [claimCode, setClaimCode] = useState("");
  const [claimingReceipt, setClaimingReceipt] = useState(false);
  const [claimSuccessMsg, setClaimSuccessMsg] = useState<string | null>(null);
  const [claimErrorMsg, setClaimErrorMsg] = useState<string | null>(null);

  // AvighnaLink Gas Wallet & Refill state (read-through proxy; zero local wallet math)
  const [wallet, setWallet] = useState<ConnectedSellerWallet | null>(null);
  const [walletLoading, setWalletLoading] = useState(true);
  const [walletError, setWalletError] = useState<string | null>(null);
  const [refillOpen, setRefillOpen] = useState(false);
  const [refillRupees, setRefillRupees] = useState("50");
  const [creatingTopup, setCreatingTopup] = useState(false);
  const [topupError, setTopupError] = useState<string | null>(null);
  const [topupSession, setTopupSession] = useState<SellerTopupSession | null>(
    null
  );

  async function fetchGasWallet() {
    setWalletLoading(true);
    setWalletError(null);
    try {
      const res = await fetch("/api/sellers/wallet", { cache: "no-store" });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setWalletError(data.message || "Could not load AvighnaLink gas wallet.");
        return;
      }
      setWallet(data as ConnectedSellerWallet);
    } catch {
      setWalletError("Network error loading AvighnaLink gas wallet.");
    } finally {
      setWalletLoading(false);
    }
  }

  useEffect(() => {
    if (typeof window !== "undefined") {
      setOrigin(
        window.location.origin.replace(/\/+$/, "") ||
          getConfiguredAppOrigin() ||
          "https://vaultlink-pay.vercel.app"
      );
    }
    fetchGasWallet();
  }, []);

  function openRefillModal() {
    const suggestedRupees =
      wallet && wallet.balance_paise < -5000
        ? Math.max(50, Math.ceil(Math.abs(wallet.balance_paise) / 100))
        : 50;
    setRefillRupees(String(suggestedRupees));
    setTopupError(null);
    setTopupSession(null);
    setRefillOpen(true);
  }

  async function handleStartTopup(e: React.FormEvent) {
    e.preventDefault();
    setTopupError(null);

    const parsedRupees = Number.parseFloat(refillRupees);
    const amountPaise = Math.round(parsedRupees * 100);
    if (
      !Number.isFinite(parsedRupees) ||
      amountPaise < 5000 ||
      amountPaise > 1000000
    ) {
      setTopupError("Enter a refill amount between ₹50 and ₹10,000.");
      return;
    }

    setCreatingTopup(true);
    try {
      const res = await fetch("/api/sellers/wallet/topup", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ amount_paise: amountPaise }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.checkout_url) {
        setTopupError(data.message || "Failed to generate gas refill checkout.");
        return;
      }

      const sessionData = data as SellerTopupSession;
      setTopupSession(sessionData);
      if (typeof window !== "undefined") {
        window.open(sessionData.checkout_url, "_blank", "noopener,noreferrer");
      }
    } catch {
      setTopupError("Network error creating refill session.");
    } finally {
      setCreatingTopup(false);
    }
  }

  const resolvedOrigin =
    origin || getConfiguredAppOrigin() || "https://vaultlink-pay.vercel.app";
  const displayHost = resolvedOrigin.replace(/^https?:\/\//i, "");

  async function refreshDashboardData() {
    const res = await fetch("/api/dashboard", { cache: "no-store" });
    if (!res.ok) return;
    const data = await res.json();
    if (data.seller !== undefined) setSeller(data.seller);
    if (Array.isArray(data.vaults)) setVaults(data.vaults);
    if (Array.isArray(data.receipts)) setReceipts(data.receipts);
    if (data.stats) setStats(data.stats);
  }

  async function handleTogglePause(vault: DashboardVaultItem) {
    if (vault.is_frozen) return;
    setVaultActionError(null);
    setTogglingSlug(vault.slug);
    try {
      const res = await fetch(`/api/links/${encodeURIComponent(vault.slug)}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ is_active: !vault.is_active }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setVaultActionError(
          data.message || "Could not update vault status."
        );
        return;
      }
      setVaults((prev) =>
        prev.map((item) =>
          item.slug === vault.slug
            ? { ...item, is_active: Boolean(data.link?.is_active) }
            : item
        )
      );
    } catch {
      setVaultActionError("Network error while toggling vault status.");
    } finally {
      setTogglingSlug(null);
    }
  }

  function openEditModal(vault: DashboardVaultItem) {
    setEditingVault(vault);
    setEditTitle(vault.title);
    setEditPriceRupees(String(vault.price_paise / 100));
    setEditTargetUrl("");
    setEditError(null);
  }

  async function handleSaveEdit(e: React.FormEvent) {
    e.preventDefault();
    if (!editingVault) return;
    setEditError(null);

    const cleanTitle = editTitle.trim();
    if (cleanTitle.length < 2 || cleanTitle.length > 100) {
      setEditError("Title must be between 2 and 100 characters.");
      return;
    }

    const parsedRupees = Number.parseFloat(editPriceRupees);
    const nextPricePaise = Math.round(parsedRupees * 100);
    if (!Number.isFinite(parsedRupees) || nextPricePaise < 100) {
      setEditError("Minimum vault price is ₹1.00.");
      return;
    }

    const payload: Record<string, unknown> = {
      title: cleanTitle,
      price_paise: nextPricePaise,
    };
    if (editTargetUrl.trim()) {
      payload.target_url = editTargetUrl.trim();
    }

    setSavingEdit(true);
    try {
      const res = await fetch(
        `/api/links/${encodeURIComponent(editingVault.slug)}`,
        {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(payload),
        }
      );
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setEditError(data.message || "Failed to save changes.");
        return;
      }

      const updatedLink = data.link;
      setVaults((prev) =>
        prev.map((item) =>
          item.slug === editingVault.slug
            ? {
                ...item,
                title: updatedLink.title,
                price_paise: updatedLink.price_paise,
                destination_domain: updatedLink.destination_domain,
                url_verified_at: updatedLink.url_verified_at,
              }
            : item
        )
      );
      setEditingVault(null);
    } catch {
      setEditError("Network error updating vault.");
    } finally {
      setSavingEdit(false);
    }
  }

  // Export clean white-padded Creator Story / Status QR PNG
  useEffect(() => {
    if (!qrExportVault) return;
    let active = true;

    const frame = window.requestAnimationFrame(async () => {
      try {
        const svgEl = qrExportRef.current?.querySelector("svg");
        if (!svgEl || !active) return;

        const svgData = new XMLSerializer().serializeToString(svgEl);
        const svgBlob = new Blob([svgData], {
          type: "image/svg+xml;charset=utf-8",
        });
        const svgUrl = URL.createObjectURL(svgBlob);

        try {
          const img = new Image();
          await new Promise<void>((resolve, reject) => {
            img.onload = () => resolve();
            img.onerror = () => reject(new Error("QR render error"));
            img.src = svgUrl;
          });

          const canvas = document.createElement("canvas");
          canvas.width = 640;
          canvas.height = 780;
          const ctx = canvas.getContext("2d");
          if (!ctx) return;

          // Pure white quiet-zone canvas for Stories / WhatsApp Status
          ctx.fillStyle = "#FFFFFF";
          ctx.fillRect(0, 0, canvas.width, canvas.height);

          // Caption header: Title
          ctx.fillStyle = "#09090B";
          ctx.textAlign = "center";
          ctx.font = "600 26px system-ui, -apple-system, sans-serif";
          const safeTitle =
            qrExportVault.title.length > 34
              ? `${qrExportVault.title.slice(0, 31)}...`
              : qrExportVault.title;
          ctx.fillText(safeTitle, canvas.width / 2, 68);

          // QR Code inside padded region
          ctx.drawImage(img, 120, 108, 400, 400);

          // Price & instant UPI caption
          ctx.fillStyle = "#059669";
          ctx.font = "700 32px ui-monospace, SFMono-Regular, Menlo, monospace";
          ctx.fillText(
            `${formatRupeesCompact(qrExportVault.price_paise)} · Instant UPI Unlock`,
            canvas.width / 2,
            580
          );

          // Short link
          ctx.fillStyle = "#52525B";
          ctx.font = "500 20px ui-monospace, SFMono-Regular, Menlo, monospace";
          ctx.fillText(
            `${displayHost}/${qrExportVault.slug}`,
            canvas.width / 2,
            630
          );

          const pngUrl = canvas.toDataURL("image/png");
          const a = document.createElement("a");
          a.href = pngUrl;
          a.download = `vaultlink-${qrExportVault.slug}.png`;
          document.body.appendChild(a);
          a.click();
          document.body.removeChild(a);
        } finally {
          URL.revokeObjectURL(svgUrl);
        }
      } finally {
        if (active) {
          setDownloadingQrSlug(null);
          setQrExportVault(null);
        }
      }
    });

    return () => {
      active = false;
      window.cancelAnimationFrame(frame);
    };
  }, [displayHost, qrExportVault]);

  function handleDownloadQr(vault: DashboardVaultItem) {
    setDownloadingQrSlug(vault.slug);
    setQrExportVault(vault);
  }

  async function handleClaimSubmit(e: React.FormEvent) {
    e.preventDefault();
    setClaimErrorMsg(null);
    setClaimSuccessMsg(null);

    const cleaned = claimCode.trim().toUpperCase();
    if (!cleaned) {
      setClaimErrorMsg("Enter an Order Code such as VL-8F3K9A.");
      return;
    }

    setClaimingReceipt(true);
    try {
      const res = await fetch("/api/receipts/claim", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ order_code: cleaned }),
      });
      const data = await res.json().catch(() => ({}));

      if (!res.ok) {
        setClaimErrorMsg(data.message || "Could not claim receipt.");
        return;
      }

      setClaimCode("");
      setClaimSuccessMsg(
        data.already_claimed_by_you
          ? `Receipt ${data.order_code} is already in your account.`
          : `Saved receipt ${data.order_code} to My Receipts.`
      );
      await refreshDashboardData();
    } catch {
      setClaimErrorMsg("Network error claiming receipt. Please retry.");
    } finally {
      setClaimingReceipt(false);
    }
  }

  return (
    <div className="space-y-8">
      {/* Offscreen QR renderer for white-padded PNG export */}
      {qrExportVault && (
        <div ref={qrExportRef} className="sr-only" aria-hidden="true">
          <QRCodeSVG
            value={`${resolvedOrigin}/${qrExportVault.slug}`}
            size={400}
            level="M"
            bgColor="#FFFFFF"
            fgColor="#09090B"
          />
        </div>
      )}

      {/* Account Header & 2-Tab Switcher */}
      <div className="flex flex-col gap-4 border-b border-white/[0.08] pb-6 sm:flex-row sm:items-end sm:justify-between">
        <div className="space-y-1.5">
          <div className="inline-flex items-center gap-2 rounded-full border border-white/[0.08] bg-[#111113] px-3 py-1 font-mono-tabular text-[11px] text-[#A1A1AA]">
            <span className="h-1.5 w-1.5 rounded-full bg-[#10B981]" />
            <span>{userEmail || "Authenticated Account"}</span>
          </div>
          <h1 className="font-display text-2xl font-semibold tracking-[-0.03em] text-[#FAFAFA] sm:text-3xl">
            Account Hub
          </h1>
          <p className="text-sm text-[#A1A1AA]">
            Manage your monetized UPI vaults and access your saved digital
            receipts from any device.
          </p>
        </div>

        <div className="flex items-center gap-2">
          <div className="grid grid-cols-2 gap-1 rounded-xl border border-white/[0.08] bg-[#18181B] p-1">
            <button
              type="button"
              onClick={() => setTab("vaults")}
              className={`inline-flex h-9 items-center justify-center gap-1.5 rounded-lg px-3.5 text-xs font-medium transition-all duration-150 ${
                tab === "vaults"
                  ? "bg-[#111113] text-[#FAFAFA] ring-1 ring-white/[0.12]"
                  : "text-[#A1A1AA] hover:text-[#FAFAFA]"
              }`}
            >
              <QrCode className="h-3.5 w-3.5 text-[#10B981]" strokeWidth={1.5} />
              <span>My Vaults ({vaults.length})</span>
            </button>
            <button
              type="button"
              onClick={() => setTab("receipts")}
              className={`inline-flex h-9 items-center justify-center gap-1.5 rounded-lg px-3.5 text-xs font-medium transition-all duration-150 ${
                tab === "receipts"
                  ? "bg-[#111113] text-[#FAFAFA] ring-1 ring-white/[0.12]"
                  : "text-[#A1A1AA] hover:text-[#FAFAFA]"
              }`}
            >
              <Receipt className="h-3.5 w-3.5 text-[#10B981]" strokeWidth={1.5} />
              <span>My Receipts ({receipts.length})</span>
            </button>
          </div>
        </div>
      </div>

      {/* TAB 1: MY VAULTS */}
      {tab === "vaults" && (
        <div className="space-y-6">
          {/* Summary Stats Row */}
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
            <div className="vault-card rounded-2xl p-5">
              <div className="text-xs font-medium text-[#71717A]">
                Total Vaults
              </div>
              <div className="mt-2 font-mono-tabular text-2xl font-semibold text-[#FAFAFA]">
                {stats.totalVaults}
              </div>
            </div>
            <div className="vault-card rounded-2xl p-5">
              <div className="text-xs font-medium text-[#71717A]">
                Paid Unlocks
              </div>
              <div className="mt-2 font-mono-tabular text-2xl font-semibold text-[#FAFAFA]">
                {stats.totalPaidUnlocks}
              </div>
            </div>
            <div className="vault-card rounded-2xl p-5">
              <div className="text-xs font-medium text-[#71717A]">
                Total Earned · Flat 8% Gas Fee
              </div>
              <div className="mt-2 font-mono-tabular text-2xl font-semibold text-[#10B981]">
                {formatInrFromPaise(stats.totalEarnedPaise)}
              </div>
            </div>
          </div>

          {/* AvighnaLink Connected Seller Gas Wallet Card */}
          <div className="vault-card rounded-2xl p-5 sm:p-6">
            <div className="flex flex-wrap items-start justify-between gap-4">
              <div className="space-y-2">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="inline-flex items-center gap-1.5 text-xs font-medium text-[#A1A1AA]">
                    <Flame className="h-4 w-4 text-[#10B981]" strokeWidth={1.5} />
                    <span>AvighnaLink Gas / Verification Credits</span>
                  </span>

                  {wallet && (
                    <span className="rounded-full border border-white/[0.08] bg-[#18181B] px-2.5 py-0.5 font-mono-tabular text-[11px] text-[#A1A1AA]">
                      {wallet.tier_label ||
                        (wallet.tier === 1 ||
                        String(wallet.tier).includes("1") ||
                        String(wallet.tier).toUpperCase().includes("VERIFIED")
                          ? "Tier 1 · Verified (72h Grace)"
                          : "Tier 0 · Starter")}
                    </span>
                  )}

                  {wallet?.checkout_paused && (
                    <span className="rounded-full border border-red-500/35 bg-red-500/10 px-2.5 py-0.5 font-mono-tabular text-[10px] font-medium uppercase tracking-wider text-red-400">
                      CHECKOUT PAUSED
                    </span>
                  )}
                </div>

                {walletLoading ? (
                  <div className="h-8 w-36 animate-pulse rounded-lg bg-[#18181B]" />
                ) : walletError ? (
                  <p className="text-xs text-red-300">{walletError}</p>
                ) : wallet ? (
                  <div
                    className={`font-mono-tabular text-2xl font-semibold ${
                      wallet.balance_paise <= 0
                        ? "text-red-400"
                        : "text-[#10B981]"
                    }`}
                  >
                    {formatInrFromPaise(wallet.balance_paise)}
                  </div>
                ) : null}
              </div>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={fetchGasWallet}
                  disabled={walletLoading}
                  className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-white/[0.08] bg-[#18181B] px-3 text-xs font-medium text-[#A1A1AA] transition-all duration-150 hover:border-white/[0.16] hover:text-[#FAFAFA] active:scale-[0.98] disabled:opacity-60"
                >
                  <RefreshCw
                    className={`h-3.5 w-3.5 ${walletLoading ? "animate-spin" : ""}`}
                    strokeWidth={1.5}
                  />
                  <span>Refresh</span>
                </button>

                <button
                  type="button"
                  onClick={openRefillModal}
                  className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-[#10B981] px-3.5 text-xs font-semibold text-[#041E14] transition-all duration-150 hover:bg-[#059669] active:scale-[0.98]"
                >
                  <Plus className="h-3.5 w-3.5" strokeWidth={1.5} />
                  <span>Refill Gas</span>
                </button>
              </div>
            </div>

            {/* Dynamic Wallet Status Notices */}
            {!walletLoading && wallet && (
              <div className="mt-4 space-y-2.5">
                {wallet.promo_status === "INCOMPLETE_IDENTITY" && (
                  <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-amber-500/30 bg-amber-500/[0.08] px-3.5 py-2.5 text-xs text-amber-200">
                    <span>
                      Add UPI VPA + Connect Telegram to unlock ₹25.00 Starter Gas.
                    </span>
                    <Link
                      href="/create"
                      className="font-medium text-[#10B981] hover:underline"
                    >
                      Complete Setup →
                    </Link>
                  </div>
                )}

                {wallet.checkout_paused && (
                  <div className="flex items-center gap-2 rounded-xl border border-red-500/30 bg-red-500/10 px-3.5 py-2.5 text-xs text-red-200">
                    <AlertCircle className="h-4 w-4 shrink-0 text-red-400" strokeWidth={1.5} />
                    <span>
                      New checkouts paused — refill gas to resume instantly.
                    </span>
                  </div>
                )}

                {!wallet.checkout_paused && wallet.overdraft_grace_expires_at && (
                  <div className="flex items-center gap-2 rounded-xl border border-amber-500/30 bg-amber-500/[0.08] px-3.5 py-2.5 text-xs text-amber-200">
                    <AlertCircle className="h-4 w-4 shrink-0 text-[#F59E0B]" strokeWidth={1.5} />
                    <span>
                      72h verified grace active — refill before expiry to avoid
                      1.3x overdue penalty.
                    </span>
                  </div>
                )}

                {wallet.ledger && wallet.ledger.length > 0 && (
                  <details className="rounded-xl border border-white/[0.08] bg-[#18181B] px-3.5 py-2.5">
                    <summary className="flex cursor-pointer list-none items-center justify-between text-xs font-medium text-[#A1A1AA] hover:text-[#FAFAFA]">
                      <span>Recent Gas Activity ({Math.min(5, wallet.ledger.length)})</span>
                      <ChevronDown className="h-3.5 w-3.5" strokeWidth={1.5} />
                    </summary>
                    <div className="mt-3 divide-y divide-white/[0.06] border-t border-white/[0.06] pt-2">
                      {wallet.ledger.slice(0, 5).map((entry) => {
                        const isCredit = entry.amount_paise >= 0;
                        return (
                          <div
                            key={entry.id}
                            className="flex items-center justify-between gap-3 py-2 text-xs"
                          >
                            <div className="min-w-0">
                              <div className="truncate font-medium text-[#FAFAFA]">
                                {entry.description}
                              </div>
                              <div className="font-mono-tabular text-[11px] text-[#71717A]">
                                {formatDateIst(entry.created_at)}
                              </div>
                            </div>
                            <div className="shrink-0 text-right font-mono-tabular">
                              <div
                                className={
                                  isCredit
                                    ? "font-medium text-[#10B981]"
                                    : "text-[#A1A1AA]"
                                }
                              >
                                {isCredit ? "+" : ""}
                                {formatInrFromPaise(entry.amount_paise)}
                              </div>
                              {entry.balance_after_paise !== null && (
                                <div className="text-[10px] text-[#71717A]">
                                  Bal {formatInrFromPaise(entry.balance_after_paise)}
                                </div>
                              )}
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </details>
                )}
              </div>
            )}
          </div>

          {/* Action Toolbar + Payout Identity Strip */}
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-white/[0.08] bg-[#111113] px-5 py-3.5">
            <div className="flex items-center gap-2.5 text-xs text-[#A1A1AA]">
              <Wallet className="h-4 w-4 text-[#10B981]" strokeWidth={1.5} />
              {seller ? (
                <span>
                  Payouts routed to{" "}
                  <span className="font-mono-tabular text-[#FAFAFA]">
                    {seller.upi_vpa}
                  </span>{" "}
                  ({seller.display_name})
                </span>
              ) : (
                <span>
                  Set up your UPI VPA and Telegram alerts to launch your first
                  vault.
                </span>
              )}
            </div>

            <div className="flex items-center gap-2.5">
              <Link
                href="/create"
                className="inline-flex h-10 items-center justify-center gap-2 rounded-xl bg-[#10B981] px-4 text-xs font-semibold text-[#041E14] transition-all duration-150 hover:bg-[#059669] active:scale-[0.98]"
              >
                <Plus className="h-3.5 w-3.5" strokeWidth={1.5} />
                <span>New Vault</span>
              </Link>
            </div>
          </div>

          {vaultActionError && (
            <div className="flex items-center gap-2 rounded-xl border border-red-500/30 bg-red-500/10 px-4 py-3 text-xs text-red-300">
              <AlertCircle className="h-4 w-4 shrink-0" strokeWidth={1.5} />
              <span>{vaultActionError}</span>
            </div>
          )}

          {vaults.length === 0 ? (
            <div className="vault-card rounded-2xl p-10 text-center">
              <div className="mx-auto mb-3 flex h-11 w-11 items-center justify-center rounded-xl border border-white/[0.08] bg-[#18181B]">
                <QrCode className="h-5 w-5 text-[#10B981]" strokeWidth={1.5} />
              </div>
              <h2 className="font-display text-lg font-semibold tracking-[-0.02em] text-[#FAFAFA]">
                No Vaults Launched Yet
              </h2>
              <p className="mx-auto mt-1.5 max-w-md text-sm text-[#A1A1AA]">
                Wrap any Drive folder, Notion template, Figma file, or private
                URL behind an instant UPI paywall with a flat 8% gas fee and
                ₹0/month.
              </p>
              <Link
                href="/create"
                className="mt-5 inline-flex h-11 items-center justify-center gap-2 rounded-xl bg-[#10B981] px-5 text-sm font-semibold text-[#041E14] transition-all duration-150 hover:bg-[#059669] active:scale-[0.98]"
              >
                <Plus className="h-4 w-4" strokeWidth={1.5} />
                <span>Create First Vault</span>
              </Link>
            </div>
          ) : (
            <div className="grid grid-cols-1 gap-4">
              {vaults.map((vault) => {
                const shareUrl = `${resolvedOrigin}/${vault.slug}`;
                const pitchText = `${vault.title} — unlock instant access for ${formatRupeesCompact(
                  vault.price_paise
                )} via UPI: ${shareUrl}`;

                const statusBadge = vault.is_frozen
                  ? {
                      label: "Frozen",
                      classes:
                        "border-red-500/35 bg-red-500/10 text-red-400",
                    }
                  : !vault.is_active
                  ? {
                      label: "Paused",
                      classes:
                        "border-white/[0.12] bg-[#18181B] text-[#A1A1AA]",
                    }
                  : {
                      label: "Active",
                      classes:
                        "border-emerald-500/30 bg-emerald-500/10 text-[#10B981]",
                    };

                const trustClasses =
                  vault.trust_score >= 75
                    ? "border-emerald-500/25 bg-emerald-500/10 text-[#10B981]"
                    : vault.trust_score >= 45
                    ? "border-amber-500/25 bg-amber-500/10 text-[#F59E0B]"
                    : "border-red-500/30 bg-red-500/10 text-red-400";

                return (
                  <div
                    key={vault.id}
                    className="vault-card rounded-2xl p-5 sm:p-6"
                  >
                    <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
                      <div className="min-w-0 space-y-2">
                        <div className="flex flex-wrap items-center gap-2">
                          <span
                            className={`inline-flex items-center rounded-full border px-2.5 py-0.5 font-mono-tabular text-[11px] font-medium uppercase tracking-wider ${statusBadge.classes}`}
                          >
                            {statusBadge.label}
                          </span>
                          <span
                            className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 font-mono-tabular text-[11px] font-medium ${trustClasses}`}
                          >
                            <ShieldCheck className="h-3 w-3" strokeWidth={1.5} />
                            Trust {vault.trust_score}/100
                          </span>
                          <span className="inline-flex items-center gap-1 rounded-full border border-white/[0.08] bg-[#18181B] px-2.5 py-0.5 font-mono-tabular text-[11px] text-[#71717A]">
                            <Globe className="h-3 w-3" strokeWidth={1.5} />
                            {vault.destination_domain}
                          </span>
                        </div>

                        <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
                          <h2 className="font-display text-lg font-semibold tracking-[-0.02em] text-[#FAFAFA]">
                            {vault.title}
                          </h2>
                          <Link
                            href={`/${vault.slug}`}
                            target="_blank"
                            className="inline-flex items-center gap-1 font-mono-tabular text-xs text-[#10B981] hover:underline"
                          >
                            <span>
                              {displayHost}/{vault.slug}
                            </span>
                            <ArrowUpRight className="h-3 w-3" strokeWidth={1.5} />
                          </Link>
                        </div>

                        <div className="flex flex-wrap items-center gap-4 font-mono-tabular text-xs text-[#A1A1AA]">
                          <span>
                            Price:{" "}
                            <strong className="text-[#FAFAFA]">
                              {formatRupeesCompact(vault.price_paise)}
                            </strong>
                          </span>
                          <span>
                            Unlocks:{" "}
                            <strong className="text-[#FAFAFA]">
                              {vault.paid_unlocks_count}
                            </strong>
                          </span>
                          <span>
                            Mode:{" "}
                            <strong className="text-[#A1A1AA]">
                              {vault.approval_mode === "MANUAL"
                                ? "Telegram 1-Tap"
                                : "Bank Relay"}
                            </strong>
                          </span>
                        </div>
                      </div>

                      {/* Creator Action Buttons */}
                      <div className="flex flex-wrap items-center gap-2">
                        <CopyButton
                          value={shareUrl}
                          label="Copy Link"
                          copiedLabel="Copied"
                          variant="compact"
                        />

                        <button
                          type="button"
                          onClick={() => handleDownloadQr(vault)}
                          disabled={downloadingQrSlug === vault.slug}
                          className="inline-flex h-8 items-center justify-center gap-1.5 rounded-lg border border-white/[0.08] bg-[#18181B] px-2.5 text-xs font-medium text-[#A1A1AA] transition-all duration-150 hover:border-white/[0.16] hover:text-[#FAFAFA] active:scale-[0.98] disabled:opacity-60"
                        >
                          {downloadingQrSlug === vault.slug ? (
                            <Loader2
                              className="h-3.5 w-3.5 animate-spin"
                              strokeWidth={1.5}
                            />
                          ) : (
                            <Download className="h-3.5 w-3.5" strokeWidth={1.5} />
                          )}
                          <span>Download QR</span>
                        </button>

                        <CopyButton
                          value={pitchText}
                          label="Copy Share Pitch"
                          copiedLabel="Pitch Copied"
                          variant="compact"
                        />

                        <button
                          type="button"
                          onClick={() => handleTogglePause(vault)}
                          disabled={
                            vault.is_frozen || togglingSlug === vault.slug
                          }
                          title={
                            vault.is_frozen
                              ? "Frozen links cannot be resumed"
                              : vault.is_active
                              ? "Pause checkout for this vault"
                              : "Resume checkout for this vault"
                          }
                          className="inline-flex h-8 items-center justify-center gap-1.5 rounded-lg border border-white/[0.08] bg-[#18181B] px-2.5 text-xs font-medium text-[#A1A1AA] transition-all duration-150 hover:border-white/[0.16] hover:text-[#FAFAFA] active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-50"
                        >
                          {togglingSlug === vault.slug ? (
                            <Loader2
                              className="h-3.5 w-3.5 animate-spin"
                              strokeWidth={1.5}
                            />
                          ) : vault.is_active ? (
                            <>
                              <Pause className="h-3.5 w-3.5" strokeWidth={1.5} />
                              <span>Pause</span>
                            </>
                          ) : (
                            <>
                              <Play
                                className="h-3.5 w-3.5 text-[#10B981]"
                                strokeWidth={1.5}
                              />
                              <span>Resume</span>
                            </>
                          )}
                        </button>

                        <button
                          type="button"
                          onClick={() => openEditModal(vault)}
                          className="inline-flex h-8 items-center justify-center gap-1.5 rounded-lg border border-white/[0.08] bg-[#18181B] px-2.5 text-xs font-medium text-[#FAFAFA] transition-all duration-150 hover:border-white/[0.16] active:scale-[0.98]"
                        >
                          <Pencil className="h-3.5 w-3.5" strokeWidth={1.5} />
                          <span>Edit</span>
                        </button>
                      </div>
                    </div>

                    {vault.is_frozen && vault.freeze_reason && (
                      <div className="mt-3 flex items-center gap-2 rounded-xl border border-red-500/25 bg-red-500/10 px-3 py-2 text-xs text-red-200">
                        <ShieldAlert
                          className="h-3.5 w-3.5 shrink-0 text-red-400"
                          strokeWidth={1.5}
                        />
                        <span>{vault.freeze_reason}</span>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* TAB 2: MY RECEIPTS */}
      {tab === "receipts" && (
        <div className="space-y-6">
          {/* Compact Claim a Receipt Bar */}
          <form
            onSubmit={handleClaimSubmit}
            className="vault-card rounded-2xl p-5"
          >
            <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
              <div className="flex-1 space-y-1.5">
                <label
                  htmlFor="claim-order-code"
                  className="block text-xs font-medium text-[#FAFAFA]"
                >
                  Claim a Paid Receipt to Your Account
                </label>
                <p className="text-xs text-[#71717A]">
                  Paid anonymously earlier? Enter your Order Code (e.g.{" "}
                  <span className="font-mono-tabular text-[#A1A1AA]">
                    VL-8F3K9A
                  </span>
                  ) to access that unlocked link across all your devices.
                </p>
              </div>

              <div className="flex gap-2 sm:w-[340px]">
                <input
                  id="claim-order-code"
                  type="text"
                  value={claimCode}
                  onChange={(e) => setClaimCode(e.target.value.toUpperCase())}
                  placeholder="VL-8F3K9A"
                  className="h-10 min-w-0 flex-1 rounded-xl border border-white/[0.08] bg-[#18181B] px-3 font-mono-tabular text-xs text-[#FAFAFA] placeholder-[#71717A] outline-none focus:border-[#10B981]/60"
                />
                <button
                  type="submit"
                  disabled={claimingReceipt}
                  className="inline-flex h-10 shrink-0 items-center justify-center gap-1.5 rounded-xl bg-[#10B981] px-4 text-xs font-semibold text-[#041E14] transition-all duration-150 hover:bg-[#059669] active:scale-[0.98] disabled:opacity-60"
                >
                  {claimingReceipt ? (
                    <Loader2
                      className="h-3.5 w-3.5 animate-spin"
                      strokeWidth={1.5}
                    />
                  ) : (
                    <Bookmark className="h-3.5 w-3.5" strokeWidth={1.5} />
                  )}
                  <span>Claim</span>
                </button>
              </div>
            </div>

            {claimSuccessMsg && (
              <div className="mt-3 flex items-center gap-2 rounded-xl border border-emerald-500/30 bg-emerald-500/10 px-3 py-2 text-xs text-emerald-300">
                <CheckCircle2 className="h-3.5 w-3.5 shrink-0" strokeWidth={1.5} />
                <span>{claimSuccessMsg}</span>
              </div>
            )}

            {claimErrorMsg && (
              <div className="mt-3 flex items-center gap-2 rounded-xl border border-red-500/30 bg-red-500/10 px-3 py-2 text-xs text-red-300">
                <AlertCircle className="h-3.5 w-3.5 shrink-0" strokeWidth={1.5} />
                <span>{claimErrorMsg}</span>
              </div>
            )}
          </form>

          {receipts.length === 0 ? (
            <div className="vault-card rounded-2xl p-10 text-center">
              <div className="mx-auto mb-3 flex h-11 w-11 items-center justify-center rounded-xl border border-white/[0.08] bg-[#18181B]">
                <Receipt className="h-5 w-5 text-[#A1A1AA]" strokeWidth={1.5} />
              </div>
              <h2 className="font-display text-lg font-semibold tracking-[-0.02em] text-[#FAFAFA]">
                No Saved Receipts Yet
              </h2>
              <p className="mx-auto mt-1.5 max-w-md text-sm text-[#A1A1AA]">
                Anonymous UPI purchases stay private until you claim them above
                by Order Code or click{" "}
                <span className="text-[#FAFAFA]">
                  Save Receipt to My Account
                </span>{" "}
                on your receipt page.
              </p>
            </div>
          ) : (
            <div className="grid grid-cols-1 gap-4">
              {receipts.map((receipt) => (
                <div
                  key={receipt.order_code}
                  className="vault-card rounded-2xl p-5 sm:p-6"
                >
                  <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
                    <div className="min-w-0 space-y-1.5">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="inline-flex items-center gap-1 rounded-full border border-emerald-500/30 bg-emerald-500/10 px-2.5 py-0.5 font-mono-tabular text-[11px] font-medium text-[#10B981]">
                          <CheckCircle2 className="h-3 w-3" strokeWidth={1.5} />
                          VERIFIED PAID
                        </span>
                        <span className="rounded-full border border-white/[0.08] bg-[#18181B] px-2.5 py-0.5 font-mono-tabular text-[11px] text-[#FAFAFA]">
                          {receipt.order_code}
                        </span>
                        <span className="font-mono-tabular text-[11px] text-[#71717A]">
                          {receipt.destination_domain}
                        </span>
                      </div>

                      <h3 className="font-display text-lg font-semibold tracking-[-0.02em] text-[#FAFAFA]">
                        {receipt.link_title}
                      </h3>

                      <div className="flex flex-wrap items-center gap-4 font-mono-tabular text-xs text-[#A1A1AA]">
                        <span>
                          Paid:{" "}
                          <strong className="text-[#10B981]">
                            {formatInrFromPaise(receipt.total_paid_paise)}
                          </strong>
                        </span>
                        <span>
                          {formatDateIst(receipt.paid_at || receipt.created_at)}
                        </span>
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                      <a
                        href={receipt.target_url}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex h-10 items-center justify-center gap-1.5 rounded-xl bg-[#10B981] px-4 text-xs font-semibold text-[#041E14] transition-all duration-150 hover:bg-[#059669] active:scale-[0.98]"
                      >
                        <span>Open Unlocked Link</span>
                        <ExternalLink className="h-3.5 w-3.5" strokeWidth={1.5} />
                      </a>

                      <Link
                        href={`/r/${receipt.order_code}`}
                        className="inline-flex h-10 items-center justify-center gap-1.5 rounded-xl border border-white/[0.08] bg-[#18181B] px-4 text-xs font-medium text-[#FAFAFA] transition-all duration-150 hover:border-white/[0.16] active:scale-[0.98]"
                      >
                        <Receipt className="h-3.5 w-3.5" strokeWidth={1.5} />
                        <span>View Receipt</span>
                      </Link>
                    </div>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* Refill Gas Wallet Modal */}
      {refillOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="refill-gas-title"
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4 backdrop-blur-sm"
        >
          <div className="vault-card relative w-full max-w-md rounded-2xl p-6">
            <div className="flex items-center justify-between border-b border-white/[0.08] pb-4">
              <div>
                <h2
                  id="refill-gas-title"
                  className="font-display text-lg font-semibold tracking-[-0.02em] text-[#FAFAFA]"
                >
                  Refill AvighnaLink Gas
                </h2>
                <p className="text-xs text-[#71717A]">
                  Credits exact refill amount to your gas wallet once verified.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setRefillOpen(false)}
                className="flex h-8 w-8 items-center justify-center rounded-lg border border-white/[0.08] bg-[#18181B] text-[#A1A1AA] hover:text-[#FAFAFA]"
                aria-label="Close modal"
              >
                <X className="h-4 w-4" strokeWidth={1.5} />
              </button>
            </div>

            {topupSession ? (
              <div className="mt-5 space-y-4">
                <div className="space-y-2 rounded-xl border border-emerald-500/30 bg-emerald-500/10 p-4 text-xs">
                  <div className="font-medium text-[#10B981]">
                    Top-Up Session Ready
                  </div>
                  <div className="flex items-center justify-between text-[#FAFAFA]">
                    <span>Gas Credit Amount</span>
                    <span className="font-mono-tabular">
                      {formatInrFromPaise(topupSession.base_amount_paise)}
                    </span>
                  </div>
                  {topupSession.surge_paise > 0 && (
                    <div className="flex items-center justify-between text-[#A1A1AA]">
                      <span>Unique Match Paise</span>
                      <span className="font-mono-tabular">
                        +{formatInrFromPaise(topupSession.surge_paise)}
                      </span>
                    </div>
                  )}
                  <div className="flex items-center justify-between border-t border-white/[0.08] pt-2 font-semibold text-[#FAFAFA]">
                    <span>Exact UPI Payable</span>
                    <span className="font-mono-tabular text-[#10B981]">
                      {formatInrFromPaise(topupSession.exact_payable_paise)}
                    </span>
                  </div>
                </div>

                <a
                  href={topupSession.checkout_url}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="flex h-11 w-full items-center justify-center gap-2 rounded-xl bg-[#10B981] text-xs font-semibold text-[#041E14] transition-all hover:bg-[#059669] active:scale-[0.98]"
                >
                  <span>Open UPI Refill Checkout</span>
                  <ExternalLink className="h-3.5 w-3.5" strokeWidth={1.5} />
                </a>

                <p className="text-center text-[11px] text-[#71717A]">
                  Credits exact refill amount to your gas wallet once verified.
                </p>

                <div className="flex gap-2.5">
                  <button
                    type="button"
                    onClick={async () => {
                      await fetchGasWallet();
                      setRefillOpen(false);
                    }}
                    className="flex h-10 flex-1 items-center justify-center gap-1.5 rounded-xl border border-white/[0.12] bg-[#18181B] text-xs font-medium text-[#FAFAFA] hover:border-white/[0.2]"
                  >
                    <RefreshCw className="h-3.5 w-3.5" strokeWidth={1.5} />
                    <span>Refresh Balance</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setTopupSession(null)}
                    className="h-10 rounded-xl border border-white/[0.08] bg-[#18181B] px-4 text-xs text-[#A1A1AA] hover:text-[#FAFAFA]"
                  >
                    Back
                  </button>
                </div>
              </div>
            ) : (
              <form onSubmit={handleStartTopup} className="mt-5 space-y-4">
                <div className="grid grid-cols-3 gap-2">
                  {[50, 100, 200].map((preset) => {
                    const active = Number(refillRupees) === preset;
                    return (
                      <button
                        key={preset}
                        type="button"
                        onClick={() => setRefillRupees(String(preset))}
                        className={`h-10 rounded-xl border font-mono-tabular text-xs font-medium transition-all active:scale-[0.98] ${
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

                <div>
                  <label
                    htmlFor="refill-gas-amount"
                    className="mb-1.5 flex items-center justify-between text-xs font-medium text-[#A1A1AA]"
                  >
                    <span>Custom Amount (INR)</span>
                    <span className="font-mono-tabular text-[11px] text-[#71717A]">
                      Min ₹50
                    </span>
                  </label>
                  <div className="relative">
                    <span className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 font-mono-tabular text-sm text-[#71717A]">
                      ₹
                    </span>
                    <input
                      id="refill-gas-amount"
                      type="number"
                      min={50}
                      max={10000}
                      step="1"
                      required
                      value={refillRupees}
                      onChange={(e) => setRefillRupees(e.target.value)}
                      className="h-10 w-full rounded-xl border border-white/[0.08] bg-[#18181B] pl-8 pr-3.5 font-mono-tabular text-sm text-[#FAFAFA] outline-none focus:border-white/[0.16]"
                    />
                  </div>
                </div>

                {topupError && (
                  <div className="flex items-start gap-2 rounded-xl border border-red-500/30 bg-red-500/10 p-3 text-xs text-red-300">
                    <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" strokeWidth={1.5} />
                    <span>{topupError}</span>
                  </div>
                )}

                <div className="flex gap-2.5 pt-1">
                  <button
                    type="submit"
                    disabled={creatingTopup}
                    className="flex h-10 flex-1 items-center justify-center gap-2 rounded-xl bg-[#10B981] text-xs font-semibold text-[#041E14] transition-all hover:bg-[#059669] active:scale-[0.98] disabled:opacity-60"
                  >
                    {creatingTopup ? (
                      <>
                        <Loader2
                          className="h-3.5 w-3.5 animate-spin"
                          strokeWidth={1.5}
                        />
                        <span>Creating Checkout...</span>
                      </>
                    ) : (
                      <span>Continue to UPI Checkout</span>
                    )}
                  </button>
                  <button
                    type="button"
                    onClick={() => setRefillOpen(false)}
                    className="h-10 rounded-xl border border-white/[0.08] bg-[#18181B] px-4 text-xs font-medium text-[#A1A1AA] hover:text-[#FAFAFA]"
                  >
                    Cancel
                  </button>
                </div>
              </form>
            )}
          </div>
        </div>
      )}

      {/* Quick Edit Vault Modal */}
      {editingVault && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="quick-edit-title"
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4 backdrop-blur-sm"
        >
          <div className="vault-card relative w-full max-w-md rounded-2xl p-6">
            <div className="flex items-center justify-between border-b border-white/[0.08] pb-4">
              <div>
                <h2
                  id="quick-edit-title"
                  className="font-display text-lg font-semibold tracking-[-0.02em] text-[#FAFAFA]"
                >
                  Edit Vault
                </h2>
                <p className="font-mono-tabular text-xs text-[#71717A]">
                  /{editingVault.slug}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setEditingVault(null)}
                className="flex h-8 w-8 items-center justify-center rounded-lg border border-white/[0.08] bg-[#18181B] text-[#A1A1AA] hover:text-[#FAFAFA]"
                aria-label="Close modal"
              >
                <X className="h-4 w-4" strokeWidth={1.5} />
              </button>
            </div>

            <form onSubmit={handleSaveEdit} className="mt-5 space-y-4">
              <div>
                <label
                  htmlFor="edit-vault-title"
                  className="mb-1.5 block text-xs font-medium text-[#A1A1AA]"
                >
                  Vault Title
                </label>
                <input
                  id="edit-vault-title"
                  type="text"
                  maxLength={100}
                  required
                  value={editTitle}
                  onChange={(e) => setEditTitle(e.target.value)}
                  className="h-10 w-full rounded-xl border border-white/[0.08] bg-[#18181B] px-3.5 text-sm text-[#FAFAFA] outline-none focus:border-white/[0.16]"
                />
              </div>

              <div>
                <label
                  htmlFor="edit-vault-price"
                  className="mb-1.5 block text-xs font-medium text-[#A1A1AA]"
                >
                  Unlock Price (INR)
                </label>
                <input
                  id="edit-vault-price"
                  type="number"
                  min={1}
                  max={100000}
                  step="1"
                  required
                  value={editPriceRupees}
                  onChange={(e) => setEditPriceRupees(e.target.value)}
                  className="h-10 w-full rounded-xl border border-white/[0.08] bg-[#18181B] px-3.5 font-mono-tabular text-sm text-[#FAFAFA] outline-none focus:border-white/[0.16]"
                />
              </div>

              <div>
                <label
                  htmlFor="edit-vault-target-url"
                  className="mb-1.5 flex items-center justify-between text-xs font-medium text-[#A1A1AA]"
                >
                  <span>Replace Destination URL</span>
                  <span className="text-[#71717A]">Optional</span>
                </label>
                <input
                  id="edit-vault-target-url"
                  type="url"
                  value={editTargetUrl}
                  onChange={(e) => setEditTargetUrl(e.target.value)}
                  placeholder="https://... (leave blank to keep existing URL)"
                  className="h-10 w-full rounded-xl border border-white/[0.08] bg-[#18181B] px-3.5 font-mono-tabular text-xs text-[#FAFAFA] placeholder-[#71717A] outline-none focus:border-white/[0.16]"
                />
                <p className="mt-1 text-[11px] text-[#71717A]">
                  Current destination remains protected on the server unless you
                  replace it with a verified HTTPS link.
                </p>
              </div>

              {editError && (
                <div className="flex items-start gap-2 rounded-xl border border-red-500/30 bg-red-500/10 p-3 text-xs text-red-300">
                  <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" strokeWidth={1.5} />
                  <span>{editError}</span>
                </div>
              )}

              <div className="flex gap-2.5 pt-2">
                <button
                  type="submit"
                  disabled={savingEdit}
                  className="flex h-10 flex-1 items-center justify-center gap-2 rounded-xl bg-[#10B981] text-xs font-semibold text-[#041E14] transition-all hover:bg-[#059669] active:scale-[0.98] disabled:opacity-60"
                >
                  {savingEdit ? (
                    <>
                      <Loader2
                        className="h-3.5 w-3.5 animate-spin"
                        strokeWidth={1.5}
                      />
                      <span>Saving...</span>
                    </>
                  ) : (
                    <span>Save Changes</span>
                  )}
                </button>
                <button
                  type="button"
                  onClick={() => setEditingVault(null)}
                  className="h-10 rounded-xl border border-white/[0.08] bg-[#18181B] px-4 text-xs font-medium text-[#A1A1AA] hover:text-[#FAFAFA]"
                >
                  Cancel
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
