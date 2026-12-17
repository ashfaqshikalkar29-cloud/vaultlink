"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  ArrowRight,
  LayoutDashboard,
  Loader2,
  Lock,
  LogIn,
  LogOut,
  Plus,
} from "lucide-react";
import { createSupabaseBrowserClient } from "@/lib/supabaseBrowser";

interface NavbarProps {
  showCreateCta?: boolean;
  rightSlot?: React.ReactNode;
}

type AuthState = "loading" | "authenticated" | "anonymous";

export function Navbar({ showCreateCta = true, rightSlot }: NavbarProps) {
  const router = useRouter();
  const [authState, setAuthState] = useState<AuthState>("loading");
  const [signingOut, setSigningOut] = useState(false);

  useEffect(() => {
    let mounted = true;
    let subscription: { unsubscribe: () => void } | null = null;

    async function initAuth() {
      try {
        const supabase = createSupabaseBrowserClient();
        const {
          data: { session },
        } = await supabase.auth.getSession();
        if (!mounted) return;
        setAuthState(session?.user ? "authenticated" : "anonymous");

        const listener = supabase.auth.onAuthStateChange((_event, nextSession) => {
          if (!mounted) return;
          setAuthState(nextSession?.user ? "authenticated" : "anonymous");
        });
        subscription = listener.data.subscription;
      } catch {
        if (mounted) {
          setAuthState("anonymous");
        }
      }
    }

    initAuth();
    return () => {
      mounted = false;
      subscription?.unsubscribe();
    };
  }, []);

  async function handleSignOut() {
    setSigningOut(true);
    try {
      const supabase = createSupabaseBrowserClient();
      await supabase.auth.signOut();
      setAuthState("anonymous");
      router.push("/");
      router.refresh();
    } catch {
      setSigningOut(false);
    } finally {
      setSigningOut(false);
    }
  }

  return (
    <header className="sticky top-0 z-30 border-b border-white/[0.08] bg-[#09090B]/90 backdrop-blur-md">
      <div className="mx-auto flex h-16 max-w-6xl items-center justify-between gap-2 px-4 sm:px-6">
        <Link
          href="/"
          className="inline-flex shrink-0 items-center gap-2 transition-opacity hover:opacity-90 sm:gap-2.5"
        >
          <span className="flex h-8 w-8 items-center justify-center rounded-lg border border-white/[0.08] bg-[#111113]">
            <Lock className="h-4 w-4 text-[#10B981]" strokeWidth={1.5} />
          </span>
          <span className="font-display text-base font-semibold tracking-[-0.03em] text-[#FAFAFA]">
            VaultLink
          </span>
          <span className="hidden rounded-full border border-white/[0.08] bg-[#18181B] px-2 py-0.5 font-mono-tabular text-[11px] text-[#71717A] sm:inline-flex">
            v1.1.1
          </span>
        </Link>

        <nav className="flex items-center gap-1.5 sm:gap-2.5">
          {rightSlot}

          {authState === "loading" && (
            <div
              aria-hidden="true"
              className="h-9 w-[144px] animate-pulse rounded-lg border border-white/[0.06] bg-[#18181B]/70"
            />
          )}

          {authState === "authenticated" && (
            <>
              <Link
                href="/dashboard"
                className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-white/[0.08] bg-[#18181B] px-2.5 text-xs font-medium text-[#FAFAFA] transition-all duration-150 hover:border-white/[0.16] active:scale-[0.98] sm:px-3 sm:text-sm"
              >
                <LayoutDashboard
                  className="h-3.5 w-3.5 text-[#10B981]"
                  strokeWidth={1.5}
                />
                <span>Dashboard</span>
              </Link>

              <Link
                href="/create"
                className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-[#10B981] px-2.5 text-xs font-semibold text-[#041E14] transition-all duration-150 hover:bg-[#059669] active:scale-[0.98] sm:px-3 sm:text-sm"
              >
                <Plus className="h-3.5 w-3.5" strokeWidth={1.5} />
                <span>Create</span>
              </Link>

              <button
                type="button"
                onClick={handleSignOut}
                disabled={signingOut}
                title="Sign Out"
                className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-white/[0.08] bg-[#18181B] px-2.5 text-xs font-medium text-[#A1A1AA] transition-all duration-150 hover:border-white/[0.16] hover:text-[#FAFAFA] active:scale-[0.98] disabled:opacity-60 sm:px-3"
              >
                {signingOut ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" strokeWidth={1.5} />
                ) : (
                  <LogOut className="h-3.5 w-3.5" strokeWidth={1.5} />
                )}
                <span className="hidden sm:inline">Sign Out</span>
              </button>
            </>
          )}

          {authState === "anonymous" && (
            <>
              {showCreateCta && (
                <Link
                  href="/create"
                  className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-white/[0.08] bg-[#18181B] px-2.5 text-xs font-medium text-[#FAFAFA] transition-all duration-150 hover:border-white/[0.16] active:scale-[0.98] sm:px-3.5 sm:text-sm"
                >
                  <span>Create Vault</span>
                  <ArrowRight
                    className="h-3.5 w-3.5 text-[#10B981]"
                    strokeWidth={1.5}
                  />
                </Link>
              )}

              <Link
                href="/login"
                className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-[#10B981] px-2.5 text-xs font-semibold text-[#041E14] transition-all duration-150 hover:bg-[#059669] active:scale-[0.98] sm:px-3.5 sm:text-sm"
              >
                <LogIn className="h-3.5 w-3.5" strokeWidth={1.5} />
                <span>Sign In</span>
              </Link>
            </>
          )}
        </nav>
      </div>
    </header>
  );
}
