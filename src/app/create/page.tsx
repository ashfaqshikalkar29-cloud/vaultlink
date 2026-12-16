import Link from "next/link";
import { redirect } from "next/navigation";
import { ArrowLeft } from "lucide-react";
import { Navbar } from "@/components/ui/Navbar";
import { SellerWorkbench } from "@/components/create/SellerWorkbench";
import { SellerSignOutButton } from "@/components/create/SellerSignOutButton";
import { getAuthenticatedSellerContext } from "@/lib/auth";

export const dynamic = "force-dynamic";

export const metadata = {
  title: "Create Vault Link — VaultLink",
  description:
    "Wrap any HTTPS link behind an instant single-scan UPI paywall powered by AvighnaLink Connect.",
};

export default async function CreatePage() {
  const { user, seller } = await getAuthenticatedSellerContext();
  if (!user) {
    redirect("/login?next=/create");
  }

  return (
    <div className="min-h-screen bg-[#09090B] text-[#FAFAFA]">
      <Navbar
        showCreateCta={false}
        rightSlot={
          <div className="flex items-center gap-2">
            <Link
              href="/"
              className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-white/[0.08] bg-[#18181B] px-3 text-xs font-medium text-[#A1A1AA] transition-all duration-150 hover:border-white/[0.16] hover:text-[#FAFAFA] active:scale-[0.98]"
            >
              <ArrowLeft className="h-3.5 w-3.5" strokeWidth={1.5} />
              <span>Overview</span>
            </Link>
            <SellerSignOutButton />
          </div>
        }
      />

      <main className="mx-auto max-w-6xl px-4 py-8 sm:px-6 sm:py-12">
        <SellerWorkbench
          initialSeller={seller}
          userEmail={user.email ?? ""}
        />
      </main>
    </div>
  );
}
