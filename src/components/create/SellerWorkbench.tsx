"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import {
  AlertCircle,
  ArrowUpRight,
  CheckCircle2,
  Globe,
  Link2,
  Loader2,
  Lock,
  Plus,
  QrCode,
  ShieldCheck,
  Smartphone,
} from "lucide-react";
import { QRCodeSVG } from "qrcode.react";
import {
  calculateFeeBreakdown,
  DEFAULT_PLATFORM_FEE_BPS,
  formatInrFromPaise,
  formatRupeesCompact,
  getConfiguredAppOrigin,
  validateHttpsTargetUrl,
} from "@/lib/pricing";
import { CopyButton } from "@/components/ui/CopyButton";
import type { PublicVaultLink } from "@/types/vaultlink";

const PRICE_PRESETS_RUPEES = [19, 49, 99, 199];

export function SellerWorkbench() {
  const [targetUrl, setTargetUrl] = useState("");
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [priceInput, setPriceInput] = useState("49");
  const [buyerFeeEnabled, setBuyerFeeEnabled] = useState(false);
  const [sellerHandle, setSellerHandle] = useState("");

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

  const urlValidation = useMemo(() => {
    if (!targetUrl.trim()) return { valid: false, domain: undefined, error: undefined };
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
  const previewUpiUri = `upi://pay?pa=${encodeURIComponent(
    sellerHandle.trim() || "seller@okaxis"
  )}&pn=VaultLink&am=${(breakdown.totalBuyerPaysPaise / 100).toFixed(2)}&cu=INR`;

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setErrorMsg(null);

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

    if (sellerHandle.trim().length < 3) {
      setErrorMsg("Enter a valid Seller AvighnaLink ID or UPI handle.");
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
          seller_avighnalink_id: sellerHandle.trim(),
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
    setErrorMsg(null);
  }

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
            <div className="flex items-center justify-between">
              <span className="inline-flex items-center gap-2 rounded-full border border-emerald-500/30 bg-emerald-500/10 px-3 py-1 font-mono-tabular text-xs font-medium text-[#10B981]">
                <CheckCircle2 className="h-3.5 w-3.5" strokeWidth={1.5} />
                VAULT CREATED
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
                <p className="text-sm text-[#A1A1AA]">{createdLink.description}</p>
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
                <div className="text-[11px] text-[#71717A]">Direct Fee (8%)</div>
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
                <ArrowUpRight className="h-4 w-4 text-[#10B981]" strokeWidth={1.5} />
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

  return (
    <div className="grid grid-cols-1 gap-8 lg:grid-cols-12 lg:items-start">
      {/* Left Pane: Precision Seller Form */}
      <div className="lg:col-span-7">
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
              Destination URL stays hidden server-side until UPI settlement is verified.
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
              {targetUrl.trim().length > 0 && !urlValidation.valid && urlValidation.error && (
                <p className="mt-1.5 text-xs text-red-400">{urlValidation.error}</p>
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

            {/* Pass 3% buyer fee toggle + Live Seller Net Breakdown */}
            <div className="rounded-xl border border-white/[0.08] bg-[#18181B] p-4">
              <div className="flex items-center justify-between gap-4">
                <div>
                  <div className="text-sm font-medium text-[#FAFAFA]">
                    Pass 3% buyer fee to buyer
                  </div>
                  <p className="mt-0.5 text-xs text-[#71717A]">
                    Adds 3% convenience fee at checkout, increasing your net payout from
                    92% to 95%.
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
                  <span>Buyer Total Payable</span>
                  <span className="font-mono-tabular font-medium">
                    {formatInrFromPaise(breakdown.totalBuyerPaysPaise)}
                  </span>
                </div>
                <div className="flex items-center justify-between text-[#71717A]">
                  <span>Direct Fee (8.0%: 7% VaultLink + 1% AvighnaLink)</span>
                  <span className="font-mono-tabular">
                    -{formatInrFromPaise(breakdown.platformFeePaise)}
                  </span>
                </div>
                <div className="flex items-center justify-between border-t border-white/[0.08] pt-2.5 text-sm font-medium">
                  <span className="text-[#FAFAFA]">Seller Net Payout</span>
                  <span className="font-mono-tabular font-semibold text-[#10B981]">
                    {formatInrFromPaise(breakdown.sellerNetPaise)}
                  </span>
                </div>
              </div>
            </div>

            {/* Seller AvighnaLink ID / Handle */}
            <div>
              <label
                htmlFor="seller-id"
                className="mb-2 flex items-center justify-between text-xs font-medium text-[#A1A1AA]"
              >
                <span>Seller AvighnaLink ID / UPI Handle</span>
                <span className="font-mono-tabular text-[11px] text-[#71717A]">
                  Direct VPA or App ID
                </span>
              </label>
              <input
                id="seller-id"
                type="text"
                required
                value={sellerHandle}
                onChange={(e) => setSellerHandle(e.target.value)}
                placeholder="creator@okaxis"
                className="h-11 w-full rounded-xl border border-white/[0.08] bg-[#18181B] px-3.5 font-mono-tabular text-sm text-[#FAFAFA] placeholder-[#71717A] outline-none transition-colors focus:border-white/[0.16]"
              />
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
                    Create Vault Link · {formatRupeesCompact(breakdown.basePricePaise)}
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
            <Smartphone className="h-3.5 w-3.5 text-[#10B981]" strokeWidth={1.5} />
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
            <span className="font-mono-tabular text-[10px] text-[#71717A]">HTTPS</span>
          </div>

          {/* Live Paywall Card */}
          <div className="vault-card relative overflow-hidden rounded-2xl p-5">
            <div className="vault-ambient pointer-events-none absolute inset-0" />
            <div className="relative space-y-4">
              {/* Header */}
              <div className="flex items-center justify-between">
                <span className="flex h-8 w-8 items-center justify-center rounded-lg border border-white/[0.08] bg-[#18181B]">
                  <Lock className="h-4 w-4 text-[#A1A1AA]" strokeWidth={1.5} />
                </span>
                <span className="inline-flex items-center gap-1.5 rounded-full border border-white/[0.08] bg-[#18181B] px-2.5 py-0.5 font-mono-tabular text-[10px] uppercase tracking-wider text-[#A1A1AA]">
                  <span className="h-1.5 w-1.5 rounded-full bg-[#71717A]" />
                  Locked
                </span>
              </div>

              {/* Title + Description */}
              <div className="space-y-1">
                <h3 className="font-display text-lg font-semibold tracking-[-0.03em] text-[#FAFAFA] line-clamp-2">
                  {previewTitle}
                </h3>
                {previewDesc && (
                  <p className="text-xs text-[#A1A1AA] line-clamp-2">
                    {previewDesc}
                  </p>
                )}
              </div>

              {/* Masked Domain Pill */}
              <div className="flex items-center gap-2 rounded-xl border border-white/[0.08] bg-[#18181B] px-3 py-2">
                <Globe className="h-3.5 w-3.5 shrink-0 text-[#71717A]" strokeWidth={1.5} />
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
                  Pay {formatInrFromPaise(breakdown.totalBuyerPaysPaise)} via UPI App
                </span>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
