"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  Bookmark,
  CheckCircle2,
  Loader2,
  Lock,
} from "lucide-react";
import { createSupabaseBrowserClient } from "@/lib/supabaseBrowser";

interface SaveReceiptButtonProps {
  orderCode: string;
  initialIsClaimed?: boolean;
  initialClaimedByCurrentUser?: boolean;
  isLoggedIn?: boolean;
  autoClaim?: boolean;
}

export function SaveReceiptButton({
  orderCode,
  initialIsClaimed = false,
  initialClaimedByCurrentUser = false,
  isLoggedIn,
  autoClaim = false,
}: SaveReceiptButtonProps) {
  const router = useRouter();
  const [signedIn, setSignedIn] = useState<boolean | null>(
    typeof isLoggedIn === "boolean" ? isLoggedIn : null
  );
  const [isClaimed, setIsClaimed] = useState(initialIsClaimed);
  const [claimedByMe, setClaimedByMe] = useState(initialClaimedByCurrentUser);
  const [claiming, setClaiming] = useState(false);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const autoClaimedRef = useRef(false);

  useEffect(() => {
    if (typeof isLoggedIn === "boolean") {
      setSignedIn(isLoggedIn);
      return;
    }
    let mounted = true;
    (async () => {
      try {
        const supabase = createSupabaseBrowserClient();
        const {
          data: { session },
        } = await supabase.auth.getSession();
        if (mounted) {
          setSignedIn(Boolean(session?.user));
        }
      } catch {
        if (mounted) {
          setSignedIn(false);
        }
      }
    })();
    return () => {
      mounted = false;
    };
  }, [isLoggedIn]);

  async function executeClaim() {
    setClaiming(true);
    setErrorMessage(null);
    setStatusMessage(null);

    try {
      const res = await fetch("/api/receipts/claim", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ order_code: orderCode }),
      });
      const data = await res.json().catch(() => ({}));

      if (res.status === 401) {
        const nextUrl = `/r/${encodeURIComponent(orderCode)}?claim=1`;
        router.push(`/login?next=${encodeURIComponent(nextUrl)}`);
        return;
      }

      if (res.status === 409) {
        setIsClaimed(true);
        setClaimedByMe(false);
        setErrorMessage(
          data.message || "This receipt is already linked to another account."
        );
        return;
      }

      if (!res.ok) {
        setErrorMessage(data.message || "Could not save receipt.");
        return;
      }

      setIsClaimed(true);
      setClaimedByMe(true);
      setStatusMessage(
        data.already_claimed_by_you
          ? "Receipt is saved in your account."
          : "Receipt saved to My Receipts."
      );
    } catch {
      setErrorMessage("Network error saving receipt. Please retry.");
    } finally {
      setClaiming(false);
    }
  }

  useEffect(() => {
    if (
      !autoClaim ||
      autoClaimedRef.current ||
      signedIn !== true ||
      claimedByMe ||
      isClaimed
    ) {
      return;
    }

    autoClaimedRef.current = true;
    executeClaim().finally(() => {
      router.replace(`/r/${encodeURIComponent(orderCode)}`, { scroll: false });
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [autoClaim, signedIn, claimedByMe, isClaimed, orderCode]);

  if (claimedByMe) {
    return (
      <div className="space-y-1.5">
        <Link
          href="/dashboard?tab=receipts"
          className="flex h-10 w-full items-center justify-center gap-2 rounded-xl border border-emerald-500/30 bg-emerald-500/10 px-4 text-xs font-medium text-[#10B981] transition-all duration-150 hover:bg-emerald-500/15 active:scale-[0.98]"
        >
          <CheckCircle2 className="h-3.5 w-3.5" strokeWidth={1.5} />
          <span>Saved to My Receipts</span>
        </Link>
        {statusMessage && (
          <p className="text-center text-[11px] text-[#71717A]">
            {statusMessage}
          </p>
        )}
      </div>
    );
  }

  if (isClaimed && !claimedByMe) {
    return (
      <div className="flex h-10 w-full items-center justify-center gap-2 rounded-xl border border-white/[0.08] bg-[#18181B] px-4 text-xs text-[#71717A]">
        <Lock className="h-3.5 w-3.5" strokeWidth={1.5} />
        <span>Linked to another account</span>
      </div>
    );
  }

  function handleClick() {
    if (signedIn) {
      executeClaim();
      return;
    }
    const nextUrl = `/r/${encodeURIComponent(orderCode)}?claim=1`;
    router.push(`/login?next=${encodeURIComponent(nextUrl)}`);
  }

  return (
    <div className="space-y-1.5">
      <button
        type="button"
        onClick={handleClick}
        disabled={claiming}
        className="flex h-10 w-full items-center justify-center gap-2 rounded-xl border border-white/[0.12] bg-[#18181B] px-4 text-xs font-medium text-[#FAFAFA] transition-all duration-150 hover:border-emerald-500/40 hover:text-[#10B981] active:scale-[0.98] disabled:opacity-60"
      >
        {claiming ? (
          <>
            <Loader2 className="h-3.5 w-3.5 animate-spin" strokeWidth={1.5} />
            <span>Saving Receipt...</span>
          </>
        ) : (
          <>
            <Bookmark className="h-3.5 w-3.5 text-[#10B981]" strokeWidth={1.5} />
            <span>Save Receipt to My Account</span>
          </>
        )}
      </button>

      {errorMessage && (
        <p className="text-center text-xs text-red-400">{errorMessage}</p>
      )}
    </div>
  );
}
