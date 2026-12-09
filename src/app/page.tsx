import Link from "next/link";
import { ArrowRight, Lock, ShieldCheck } from "lucide-react";
import { Navbar } from "@/components/ui/Navbar";
import { VaultMiniDemo } from "@/components/landing/VaultMiniDemo";

export default function HomePage() {
  return (
    <div className="relative min-h-screen bg-[#09090B] text-[#FAFAFA]">
      <Navbar showCreateCta={true} />

      <main className="relative overflow-hidden">
        {/* Subtle 6% top radial emerald ambient light */}
        <div className="vault-ambient pointer-events-none absolute inset-x-0 top-0 h-[520px]" />

        <div className="relative mx-auto max-w-5xl px-4 pb-20 pt-14 sm:px-6 sm:pt-20">
          {/* Minimal Swiss Fintech Hero */}
          <div className="mx-auto max-w-2xl text-center">
            <div className="mb-6 inline-flex items-center gap-2 rounded-full border border-white/[0.08] bg-[#111113] px-3 py-1">
              <ShieldCheck className="h-3.5 w-3.5 text-[#10B981]" strokeWidth={1.5} />
              <span className="font-mono-tabular text-xs text-[#A1A1AA]">
                Powered by AvighnaLink Connect · Direct UPI
              </span>
            </div>

            <h1 className="font-display text-4xl font-semibold tracking-[-0.03em] text-[#FAFAFA] sm:text-5xl sm:leading-[1.08]">
              Monetize any link behind an instant UPI vault.
            </h1>

            <p className="mx-auto mt-4 max-w-xl text-base leading-relaxed text-[#A1A1AA] sm:text-lg">
              Lock any Drive, Notion, Figma, or private URL behind a single-scan
              paywall with automatic bank verification and permanent receipts.
            </p>

            <div className="mt-8 flex justify-center">
              <Link
                href="/create"
                className="inline-flex h-12 items-center justify-center gap-2.5 rounded-xl bg-[#10B981] px-6 text-sm font-semibold text-[#09090B] transition-all duration-150 hover:bg-[#059669] active:scale-[0.98]"
              >
                <Lock className="h-4 w-4" strokeWidth={1.5} />
                <span>Create Vault Link</span>
                <ArrowRight className="h-4 w-4" strokeWidth={1.5} />
              </Link>
            </div>
          </div>

          {/* Live Interactive Mini-Demo */}
          <div className="mt-14 sm:mt-16">
            <div className="mb-4 text-center">
              <span className="font-mono-tabular text-[11px] uppercase tracking-[0.14em] text-[#71717A]">
                Interactive Checkout Preview
              </span>
            </div>
            <VaultMiniDemo />
          </div>
        </div>
      </main>
    </div>
  );
}
