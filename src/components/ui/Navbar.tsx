import Link from "next/link";
import { ArrowRight, Lock } from "lucide-react";

interface NavbarProps {
  showCreateCta?: boolean;
  rightSlot?: React.ReactNode;
}

export function Navbar({ showCreateCta = true, rightSlot }: NavbarProps) {
  return (
    <header className="sticky top-0 z-30 border-b border-white/[0.08] bg-[#09090B]/90 backdrop-blur-md">
      <div className="mx-auto flex h-16 max-w-6xl items-center justify-between px-4 sm:px-6">
        <Link
          href="/"
          className="inline-flex items-center gap-2.5 transition-opacity hover:opacity-90"
        >
          <span className="flex h-8 w-8 items-center justify-center rounded-lg border border-white/[0.08] bg-[#111113]">
            <Lock className="h-4 w-4 text-[#10B981]" strokeWidth={1.5} />
          </span>
          <span className="font-display text-base font-semibold tracking-[-0.03em] text-[#FAFAFA]">
            VaultLink
          </span>
          <span className="rounded-full border border-white/[0.08] bg-[#18181B] px-2 py-0.5 font-mono-tabular text-[11px] text-[#71717A]">
            v1.1
          </span>
        </Link>

        <div className="flex items-center gap-3">
          {rightSlot}
          {showCreateCta && (
            <Link
              href="/create"
              className="inline-flex h-9 items-center gap-2 rounded-lg border border-white/[0.08] bg-[#18181B] px-3.5 text-sm font-medium text-[#FAFAFA] transition-all duration-150 hover:border-white/[0.16] active:scale-[0.98]"
            >
              <span>Create Link</span>
              <ArrowRight className="h-3.5 w-3.5 text-[#10B981]" strokeWidth={1.5} />
            </Link>
          )}
        </div>
      </div>
    </header>
  );
}
