"use client";

import { useEffect, useState } from "react";
import { ExternalLink } from "lucide-react";
import { getConfiguredAppOrigin } from "@/lib/pricing";
import { CopyButton } from "@/components/ui/CopyButton";

interface ReceiptCopyActionsProps {
  targetUrl: string;
  orderCode: string;
}

export function ReceiptCopyActions({
  targetUrl,
  orderCode,
}: ReceiptCopyActionsProps) {
  const [receiptUrl, setReceiptUrl] = useState(`/r/${orderCode}`);

  useEffect(() => {
    if (typeof window !== "undefined") {
      const baseOrigin = (
        window.location.origin || getConfiguredAppOrigin()
      ).replace(/\/+$/, "");
      setReceiptUrl(baseOrigin ? `${baseOrigin}/r/${orderCode}` : `/r/${orderCode}`);
    }
  }, [orderCode]);

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
        <CopyButton
          value={targetUrl}
          label="Copy Target Link"
          copiedLabel="Copied"
          variant="primary"
          className="w-full"
        />
        <a
          href={targetUrl}
          target="_blank"
          rel="noopener noreferrer"
          className="inline-flex h-12 w-full items-center justify-center gap-2 rounded-xl border border-white/[0.16] bg-[#18181B] px-4 text-sm font-medium text-[#FAFAFA] transition-all duration-150 hover:border-white/30 active:scale-[0.98]"
        >
          <span>Open Destination</span>
          <ExternalLink className="h-4 w-4" strokeWidth={1.5} />
        </a>
      </div>

      <div className="flex items-center justify-between gap-3 rounded-xl border border-white/[0.08] bg-[#09090B] px-3.5 py-2.5">
        <div className="min-w-0">
          <div className="text-[11px] text-[#71717A]">Bookmark Receipt URL</div>
          <div className="truncate font-mono-tabular text-xs text-[#A1A1AA]">
            {receiptUrl}
          </div>
        </div>
        <CopyButton
          value={receiptUrl}
          label="Copy Receipt"
          copiedLabel="Copied"
          variant="compact"
          className="shrink-0"
        />
      </div>
    </div>
  );
}
