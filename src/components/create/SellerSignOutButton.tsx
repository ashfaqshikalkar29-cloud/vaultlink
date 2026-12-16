"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Loader2, LogOut } from "lucide-react";
import { createSupabaseBrowserClient } from "@/lib/supabaseBrowser";

export function SellerSignOutButton() {
  const router = useRouter();
  const [signingOut, setSigningOut] = useState(false);

  async function handleSignOut() {
    setSigningOut(true);
    try {
      const supabase = createSupabaseBrowserClient();
      await supabase.auth.signOut();
      router.push("/login");
      router.refresh();
    } catch {
      setSigningOut(false);
    }
  }

  return (
    <button
      type="button"
      onClick={handleSignOut}
      disabled={signingOut}
      className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-white/[0.08] bg-[#18181B] px-3 text-xs font-medium text-[#A1A1AA] transition-all duration-150 hover:border-white/[0.16] hover:text-[#FAFAFA] active:scale-[0.98] disabled:opacity-60"
    >
      {signingOut ? (
        <Loader2 className="h-3.5 w-3.5 animate-spin" strokeWidth={1.5} />
      ) : (
        <LogOut className="h-3.5 w-3.5" strokeWidth={1.5} />
      )}
      <span>Sign Out</span>
    </button>
  );
}
