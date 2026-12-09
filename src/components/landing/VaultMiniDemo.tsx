"use client";

import { useState } from "react";
import {
  AlertTriangle,
  CheckCircle2,
  ExternalLink,
  Globe,
  Loader2,
  Lock,
  RotateCcw,
  ShieldCheck,
  Smartphone,
  Unlock,
} from "lucide-react";
import { CopyButton } from "@/components/ui/CopyButton";

type DemoStage = "LOCKED" | "VERIFYING" | "UNLOCKED";

const DEMO_TARGET_URL = "https://drive.google.com/drive/folders/obsidian-tokens-v2";

export function VaultMiniDemo() {
  const [stage, setStage] = useState<DemoStage>("LOCKED");

  function handleSimulateUnlock() {
    if (stage !== "LOCKED") return;
    setStage("VERIFYING");
    window.setTimeout(() => {
      setStage("UNLOCKED");
    }, 650);
  }

  function handleReset() {
    setStage("LOCKED");
  }

  return (
    <div className="relative mx-auto w-full max-w-[440px]">
      <div className="vault-card overflow-hidden rounded-2xl shadow-none">
        {/* Card Top Metadata Header */}
        <div className="flex items-center justify-between border-b border-white/[0.08] px-6 py-4">
          <div className="flex items-center gap-2.5">
            <span
              className={`flex h-7 w-7 items-center justify-center rounded-lg border ${
                stage === "UNLOCKED"
                  ? "border-emerald-500/30 bg-emerald-500/10 text-[#10B981]"
                  : stage === "VERIFYING"
                  ? "border-white/[0.16] bg-[#18181B] text-[#FAFAFA]"
                  : "border-white/[0.08] bg-[#18181B] text-[#A1A1AA]"
              }`}
            >
              {stage === "UNLOCKED" ? (
                <Unlock className="h-3.5 w-3.5" strokeWidth={1.5} />
              ) : stage === "VERIFYING" ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" strokeWidth={1.5} />
              ) : (
                <Lock className="h-3.5 w-3.5" strokeWidth={1.5} />
              )}
            </span>
            <span className="font-mono-tabular text-xs text-[#A1A1AA]">
              vaultlink.in/k9x4m2
            </span>
          </div>

          <span
            className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 font-mono-tabular text-[11px] font-medium uppercase tracking-wider ${
              stage === "UNLOCKED"
                ? "border-emerald-500/30 bg-emerald-500/10 text-[#10B981]"
                : stage === "VERIFYING"
                ? "border-white/[0.16] bg-[#18181B] text-[#FAFAFA]"
                : "border-white/[0.08] bg-[#18181B] text-[#A1A1AA]"
            }`}
          >
            <span
              className={`h-1.5 w-1.5 rounded-full ${
                stage === "UNLOCKED"
                  ? "bg-[#10B981]"
                  : stage === "VERIFYING"
                  ? "animate-pulse bg-[#FAFAFA]"
                  : "bg-[#71717A]"
              }`}
            />
            {stage === "UNLOCKED"
              ? "PAID"
              : stage === "VERIFYING"
              ? "VERIFYING"
              : "LOCKED"}
          </span>
        </div>

        {/* Body */}
        <div className="p-6">
          <div className="flex items-start justify-between gap-4">
            <div className="space-y-1">
              <h2 className="font-display text-lg font-semibold tracking-[-0.03em] text-[#FAFAFA]">
                Fintech Design System & Tokens
              </h2>
              <p className="text-sm text-[#A1A1AA]">
                48-component Figma kit + Tailwind v3 preset.
              </p>
            </div>
            <div className="shrink-0 text-right">
              <div className="font-mono-tabular text-lg font-semibold text-[#FAFAFA]">
                ₹49.00
              </div>
              <div className="font-mono-tabular text-[11px] text-[#71717A]">
                Instant UPI
              </div>
            </div>
          </div>

          {/* Masked Destination Pill */}
          <div className="mt-4 flex items-center justify-between rounded-xl border border-white/[0.08] bg-[#18181B] px-3.5 py-2.5">
            <div className="flex items-center gap-2 text-xs text-[#A1A1AA]">
              <Globe className="h-3.5 w-3.5 text-[#71717A]" strokeWidth={1.5} />
              <span className="font-mono-tabular">
                {stage === "UNLOCKED"
                  ? "Unlocked · drive.google.com"
                  : "Locked · drive.google.com"}
              </span>
            </div>
            <span className="font-mono-tabular text-[11px] text-[#71717A]">
              VL-DEMO01
            </span>
          </div>

          {/* Interactive Stage Area */}
          {stage === "LOCKED" && (
            <div className="mt-5 space-y-3 border-t border-white/[0.08] pt-5">
              <div className="flex items-center justify-between text-xs text-[#71717A]">
                <span className="inline-flex items-center gap-1.5">
                  <ShieldCheck className="h-3.5 w-3.5 text-[#10B981]" strokeWidth={1.5} />
                  AvighnaLink Direct UPI Rail
                </span>
                <span className="font-mono-tabular">Single-Scan</span>
              </div>
              <button
                type="button"
                onClick={handleSimulateUnlock}
                className="flex h-11 w-full items-center justify-center gap-2 rounded-xl bg-[#10B981] text-sm font-semibold text-[#09090B] transition-all duration-150 hover:bg-[#059669] active:scale-[0.98]"
              >
                <Smartphone className="h-4 w-4" strokeWidth={1.5} />
                <span>Simulate Instant UPI Unlock · ₹49.00</span>
              </button>
            </div>
          )}

          {stage === "VERIFYING" && (
            <div className="mt-5 flex flex-col items-center justify-center gap-2.5 rounded-xl border border-white/[0.08] bg-[#18181B] py-6 text-center">
              <Loader2 className="h-5 w-5 animate-spin text-[#10B981]" strokeWidth={1.5} />
              <p className="text-sm font-medium text-[#FAFAFA]">
                Confirming UPI bank credit...
              </p>
              <p className="font-mono-tabular text-xs text-[#71717A]">
                Session VL-DEMO01 · ₹49.00
              </p>
            </div>
          )}

          {stage === "UNLOCKED" && (
            <div className="mt-5 space-y-3 border-t border-white/[0.08] pt-5">
              {/* Warm Amber Precaution Banner */}
              <div className="flex items-start gap-2.5 rounded-xl border border-amber-500/30 bg-amber-500/10 p-3 text-left">
                <AlertTriangle
                  className="mt-0.5 h-4 w-4 shrink-0 text-[#F59E0B]"
                  strokeWidth={1.5}
                />
                <p className="text-xs leading-relaxed text-amber-200/90">
                  Copy this link before opening — some apps open links in temporary
                  in-app browsers. Bookmark your permanent receipt below so you never
                  lose access.
                </p>
              </div>

              {/* Revealed Target URL Well */}
              <div className="rounded-xl border border-white/[0.08] bg-[#18181B] p-3">
                <div className="mb-1.5 flex items-center justify-between">
                  <span className="inline-flex items-center gap-1.5 text-[11px] font-medium text-[#10B981]">
                    <CheckCircle2 className="h-3.5 w-3.5" strokeWidth={1.5} />
                    Verified Target URL
                  </span>
                  <span className="font-mono-tabular text-[11px] text-[#71717A]">
                    UTR 419283746501
                  </span>
                </div>
                <p className="break-all font-mono-tabular text-xs text-[#FAFAFA]">
                  {DEMO_TARGET_URL}
                </p>
              </div>

              <div className="grid grid-cols-2 gap-2.5">
                <CopyButton
                  value={DEMO_TARGET_URL}
                  label="Copy Target"
                  copiedLabel="Copied"
                  variant="primary"
                  className="h-10 w-full rounded-xl text-xs"
                />
                <button
                  type="button"
                  onClick={handleReset}
                  className="inline-flex h-10 w-full items-center justify-center gap-1.5 rounded-xl border border-white/[0.08] bg-[#18181B] text-xs font-medium text-[#A1A1AA] transition-all duration-150 hover:border-white/[0.16] hover:text-[#FAFAFA] active:scale-[0.98]"
                >
                  <RotateCcw className="h-3.5 w-3.5" strokeWidth={1.5} />
                  <span>Reset Demo</span>
                </button>
              </div>

              <div className="flex items-center justify-between rounded-lg border border-white/[0.08] bg-[#09090B] px-3 py-2 text-[11px] text-[#71717A]">
                <span className="font-mono-tabular">/r/VL-DEMO01</span>
                <span className="inline-flex items-center gap-1 text-[#A1A1AA]">
                  Permanent Receipt
                  <ExternalLink className="h-3 w-3" strokeWidth={1.5} />
                </span>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
