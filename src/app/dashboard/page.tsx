import { redirect } from "next/navigation";
import { Navbar } from "@/components/ui/Navbar";
import { DashboardHubClient } from "@/components/dashboard/DashboardHubClient";
import { getAuthenticatedUser } from "@/lib/auth";
import {
  getClaimedReceiptsForBuyer,
  getOwnedVaultsSummary,
} from "@/lib/db";

export const dynamic = "force-dynamic";

export const metadata = {
  title: "Account Hub — VaultLink",
  description:
    "Manage your UPI paywall vaults and access claimed digital receipts.",
};

export default async function DashboardPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const user = await getAuthenticatedUser();
  if (!user) {
    redirect("/login?next=/dashboard");
  }

  const params = await searchParams;
  const rawTab = Array.isArray(params.tab) ? params.tab[0] : params.tab;
  const initialTab = rawTab === "receipts" ? "receipts" : "vaults";

  const [vaultData, receipts] = await Promise.all([
    getOwnedVaultsSummary(user.id),
    getClaimedReceiptsForBuyer(user.id),
  ]);

  return (
    <div className="min-h-screen bg-[#09090B] text-[#FAFAFA]">
      <Navbar />

      <main className="mx-auto max-w-6xl px-4 py-8 sm:px-6 sm:py-12">
        <DashboardHubClient
          initialTab={initialTab}
          userEmail={user.email ?? ""}
          initialSeller={vaultData.seller}
          initialVaults={vaultData.vaults}
          initialReceipts={receipts}
          initialStats={vaultData.stats}
        />
      </main>
    </div>
  );
}
