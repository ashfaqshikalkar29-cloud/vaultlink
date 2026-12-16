import Link from "next/link";

interface PlgFooterProps {
  compact?: boolean;
}

export function PlgFooter({ compact = false }: PlgFooterProps) {
  return (
    <footer
      className={
        compact
          ? "border-t border-white/[0.08] pt-3.5 text-center"
          : "mt-5 text-center"
      }
    >
      <p className="font-mono-tabular text-[11px] text-[#71717A]">
        0% Commission · Instant UPI Delivery · Powered by AvighnaLink
      </p>
      <div className="mt-1.5">
        <Link
          href="/create"
          className="inline-flex items-center font-sans text-xs font-medium text-[#A1A1AA] transition-colors hover:text-[#10B981]"
        >
          Launch your vault in 60s →
        </Link>
      </div>
    </footer>
  );
}
