import type { Metadata } from "next";
import Link from "next/link";
import { ArrowLeft, Lock, ShieldAlert } from "lucide-react";
import { getPublicVaultLinkBySlug } from "@/lib/db";
import { formatRupeesCompact, getConfiguredAppOrigin } from "@/lib/pricing";
import { Navbar } from "@/components/ui/Navbar";
import { VaultPaywallClient } from "@/components/paywall/VaultPaywallClient";

export const dynamic = "force-dynamic";

export async function generateMetadata(context: {
  params: Promise<{ slug: string }>;
}): Promise<Metadata> {
  const { slug } = await context.params;
  const link = await getPublicVaultLinkBySlug(slug);
  if (!link) {
    return {
      title: "Vault not found · VaultLink",
      description: "This VaultLink does not exist or is currently unavailable.",
    };
  }

  const priceFormatted = formatRupeesCompact(link.price_paise).replace(
    /^₹/,
    ""
  );
  const ogTitle = `${link.title} · ₹${priceFormatted} · Instant UPI Unlock`;
  const safeDescription = link.description
    ? `${link.description} — Instant UPI checkout for ${link.destination_domain}.`
    : `Pay ₹${priceFormatted} via UPI for instant access on ${link.destination_domain}.`;
  const appOrigin =
    getConfiguredAppOrigin() || "https://vaultlink-pay.vercel.app";

  return {
    title: ogTitle,
    description: safeDescription,
    openGraph: {
      title: ogTitle,
      description: safeDescription,
      type: "website",
      url: `${appOrigin}/${link.slug}`,
    },
    twitter: {
      card: "summary",
      title: ogTitle,
      description: safeDescription,
    },
  };
}

export default async function VaultSlugPage(context: {
  params: Promise<{ slug: string }>;
}) {
  const { slug } = await context.params;
  const link = await getPublicVaultLinkBySlug(slug);

  if (!link) {
    return (
      <div className="min-h-screen bg-[#09090B] text-[#FAFAFA]">
        <Navbar showCreateCta={true} />
        <main className="mx-auto flex max-w-[440px] flex-col items-center px-4 py-20">
          <div className="vault-card w-full rounded-2xl p-8 text-center">
            <div className="mx-auto mb-4 flex h-11 w-11 items-center justify-center rounded-xl border border-white/[0.08] bg-[#18181B]">
              <ShieldAlert className="h-5 w-5 text-[#A1A1AA]" strokeWidth={1.5} />
            </div>
            <h1 className="font-display text-xl font-semibold tracking-[-0.03em] text-[#FAFAFA]">
              Vault Not Found
            </h1>
            <p className="mt-2 text-sm text-[#A1A1AA]">
              This VaultLink short URL does not exist or could not be found.
            </p>
            <Link
              href="/"
              className="mt-6 inline-flex h-11 items-center justify-center gap-2 rounded-xl border border-white/[0.08] bg-[#18181B] px-5 text-sm font-medium text-[#FAFAFA] transition-all hover:border-white/[0.16] active:scale-[0.98]"
            >
              <ArrowLeft className="h-4 w-4" strokeWidth={1.5} />
              <span>Return to VaultLink</span>
            </Link>
          </div>
        </main>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-[#09090B] text-[#FAFAFA]">
      <Navbar
        showCreateCta={true}
        rightSlot={
          <span className="hidden items-center gap-1.5 rounded-full border border-white/[0.08] bg-[#111113] px-3 py-1 font-mono-tabular text-[11px] text-[#A1A1AA] md:inline-flex">
            <Lock className="h-3 w-3 text-[#10B981]" strokeWidth={1.5} />
            Escrow Verified
          </span>
        }
      />

      <main className="relative px-4 py-8 sm:py-14">
        <VaultPaywallClient link={link} />
      </main>
    </div>
  );
}
