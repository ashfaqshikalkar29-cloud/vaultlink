"use client";

import { useState } from "react";
import { Check, Copy } from "lucide-react";

interface CopyButtonProps {
  value: string;
  label?: string;
  copiedLabel?: string;
  variant?: "secondary" | "primary" | "compact";
  className?: string;
}

export function CopyButton({
  value,
  label = "Copy",
  copiedLabel = "Copied",
  variant = "secondary",
  className = "",
}: CopyButtonProps) {
  const [copied, setCopied] = useState(false);

  async function handleCopy() {
    try {
      await navigator.clipboard.writeText(value);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      const textarea = document.createElement("textarea");
      textarea.value = value;
      textarea.style.position = "fixed";
      textarea.style.opacity = "0";
      document.body.appendChild(textarea);
      textarea.select();
      document.execCommand("copy");
      document.body.removeChild(textarea);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    }
  }

  const baseStyles =
    "inline-flex items-center justify-center gap-2 font-medium transition-all duration-150 active:scale-[0.98] select-none cursor-pointer";

  const variantStyles =
    variant === "primary"
      ? copied
        ? "h-12 px-4 rounded-xl bg-emerald-500/15 border border-emerald-500/40 text-emerald-300 text-sm"
        : "h-12 px-4 rounded-xl bg-[#10B981] hover:bg-[#059669] text-[#09090B] font-semibold text-sm"
      : variant === "compact"
      ? copied
        ? "h-8 px-2.5 rounded-lg bg-emerald-500/10 border border-emerald-500/30 text-emerald-400 text-xs"
        : "h-8 px-2.5 rounded-lg bg-[#18181B] border border-white/[0.08] hover:border-white/[0.16] text-[#A1A1AA] hover:text-[#FAFAFA] text-xs"
      : copied
      ? "h-11 px-4 rounded-xl bg-emerald-500/10 border border-emerald-500/30 text-emerald-400 text-sm"
      : "h-11 px-4 rounded-xl bg-[#18181B] border border-white/[0.08] hover:border-white/[0.16] text-[#FAFAFA] text-sm";

  return (
    <button
      type="button"
      onClick={handleCopy}
      aria-label={copied ? copiedLabel : label}
      className={`${baseStyles} ${variantStyles} ${className}`}
    >
      {copied ? (
        <>
          <Check className="h-4 w-4 text-[#10B981]" strokeWidth={1.5} />
          <span>{copiedLabel}</span>
        </>
      ) : (
        <>
          <Copy className="h-4 w-4 opacity-80" strokeWidth={1.5} />
          <span>{label}</span>
        </>
      )}
    </button>
  );
}
