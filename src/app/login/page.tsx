import Link from "next/link";
import { redirect } from "next/navigation";
import { ArrowLeft } from "lucide-react";
import { Navbar } from "@/components/ui/Navbar";
import { LoginCard } from "@/components/auth/LoginCard";
import {
  getAuthenticatedUser,
  isSupabaseAuthConfigured,
} from "@/lib/auth";

export const dynamic = "force-dynamic";

export const metadata = {
  title: "Seller Sign In — VaultLink",
  description:
    "Sign in to configure your UPI VPA, Telegram 1-tap alerts, and create monetized VaultLinks.",
};

function resolveSafeNext(rawNext: string | string[] | undefined): string {
  const val = Array.isArray(rawNext) ? rawNext[0] : rawNext;
  if (val && val.startsWith("/") && !val.startsWith("//")) {
    return val;
  }
  return "/create";
}

export default async function LoginPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const params = await searchParams;
  const nextPath = resolveSafeNext(params.next);
  const rawError = Array.isArray(params.error) ? params.error[0] : params.error;

  const user = await getAuthenticatedUser();
  if (user) {
    redirect(nextPath);
  }

  return (
    <div className="min-h-screen bg-[#09090B] text-[#FAFAFA]">
      <Navbar
        showCreateCta={false}
        rightSlot={
          <Link
            href="/"
            className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-white/[0.08] bg-[#18181B] px-3 text-xs font-medium text-[#A1A1AA] transition-all duration-150 hover:border-white/[0.16] hover:text-[#FAFAFA] active:scale-[0.98]"
          >
            <ArrowLeft className="h-3.5 w-3.5" strokeWidth={1.5} />
            <span>Overview</span>
          </Link>
        }
      />

      <main className="mx-auto flex max-w-md flex-col justify-center px-4 py-12 sm:py-16">
        <LoginCard
          nextPath={nextPath}
          initialError={rawError || null}
          isConfigured={isSupabaseAuthConfigured()}
        />
      </main>
    </div>
  );
}
