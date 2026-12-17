"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import {
  AlertCircle,
  ArrowRight,
  CheckCircle2,
  KeyRound,
  Loader2,
  Lock,
  Mail,
  ShieldCheck,
} from "lucide-react";
import { createSupabaseBrowserClient } from "@/lib/supabaseBrowser";
import { sanitizeNextPath } from "@/lib/redirect";

interface LoginCardProps {
  nextPath: string;
  initialError?: string | null;
  isConfigured: boolean;
}

type AuthTab = "password" | "otp";
type PasswordMode = "signin" | "signup";

export function LoginCard({
  nextPath,
  initialError = null,
  isConfigured,
}: LoginCardProps) {
  const router = useRouter();
  const safeNext = sanitizeNextPath(nextPath, "/dashboard");
  const [tab, setTab] = useState<AuthTab>("password");
  const [passwordMode, setPasswordMode] = useState<PasswordMode>("signin");

  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [otpToken, setOtpToken] = useState("");
  const [otpSent, setOtpSent] = useState(false);

  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(initialError);
  const [infoMsg, setInfoMsg] = useState<string | null>(null);

  function buildCallbackUrl(): string {
    const origin =
      typeof window !== "undefined" ? window.location.origin : "";
    return `${origin}/auth/callback?next=${encodeURIComponent(safeNext)}`;
  }

  async function handlePasswordSubmit(e: React.FormEvent) {
    e.preventDefault();
    setErrorMsg(null);
    setInfoMsg(null);

    if (!isConfigured) {
      setErrorMsg("Supabase auth environment keys are missing.");
      return;
    }

    const cleanEmail = email.trim().toLowerCase();
    if (!cleanEmail || !cleanEmail.includes("@")) {
      setErrorMsg("Enter a valid email address.");
      return;
    }
    if (password.length < 6) {
      setErrorMsg("Password must be at least 6 characters.");
      return;
    }

    setLoading(true);
    try {
      const supabase = createSupabaseBrowserClient();

      if (passwordMode === "signin") {
        const { error } = await supabase.auth.signInWithPassword({
          email: cleanEmail,
          password,
        });
        if (error) {
          setErrorMsg(error.message);
          return;
        }
        router.push(safeNext);
        router.refresh();
        return;
      }

      const { data, error } = await supabase.auth.signUp({
        email: cleanEmail,
        password,
        options: {
          emailRedirectTo: buildCallbackUrl(),
        },
      });

      if (error) {
        setErrorMsg(error.message);
        return;
      }

      if (data.session) {
        router.push(safeNext);
        router.refresh();
        return;
      }

      setInfoMsg(
        `Check ${cleanEmail} to confirm your account, or sign in directly once verified.`
      );
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : "Authentication failed."
      );
    } finally {
      setLoading(false);
    }
  }

  async function handleSendOtp(e: React.FormEvent) {
    e.preventDefault();
    setErrorMsg(null);
    setInfoMsg(null);

    if (!isConfigured) {
      setErrorMsg("Supabase auth environment keys are missing.");
      return;
    }

    const cleanEmail = email.trim().toLowerCase();
    if (!cleanEmail || !cleanEmail.includes("@")) {
      setErrorMsg("Enter a valid email address.");
      return;
    }

    setLoading(true);
    try {
      const supabase = createSupabaseBrowserClient();
      const { error } = await supabase.auth.signInWithOtp({
        email: cleanEmail,
        options: {
          shouldCreateUser: true,
          emailRedirectTo: buildCallbackUrl(),
        },
      });

      if (error) {
        setErrorMsg(error.message);
        return;
      }

      setOtpSent(true);
      setInfoMsg(
        `We sent a sign-in link and code to ${cleanEmail}. Click the link or enter the code below.`
      );
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : "Could not send verification email."
      );
    } finally {
      setLoading(false);
    }
  }

  async function handleVerifyOtp(e: React.FormEvent) {
    e.preventDefault();
    setErrorMsg(null);

    const cleanEmail = email.trim().toLowerCase();
    const cleanToken = otpToken.trim();
    if (!cleanToken || cleanToken.length < 6) {
      setErrorMsg("Enter the verification code sent to your email.");
      return;
    }

    setLoading(true);
    try {
      const supabase = createSupabaseBrowserClient();
      const { error } = await supabase.auth.verifyOtp({
        email: cleanEmail,
        token: cleanToken,
        type: "email",
      });

      if (error) {
        setErrorMsg(error.message);
        return;
      }

      router.push(safeNext);
      router.refresh();
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : "Failed to verify code."
      );
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="vault-card relative overflow-hidden rounded-2xl p-6 sm:p-8">
      <div className="vault-ambient pointer-events-none absolute inset-0" />

      <div className="relative space-y-6">
        {/* Header */}
        <div className="space-y-2">
          <div className="inline-flex items-center gap-2 rounded-full border border-emerald-500/30 bg-emerald-500/10 px-3 py-1 font-mono-tabular text-[11px] font-medium text-[#10B981]">
            <ShieldCheck className="h-3.5 w-3.5" strokeWidth={1.5} />
            VAULTLINK ACCOUNT · FLAT 8% FEE · ₹0/MO
          </div>
          <h1 className="font-display text-2xl font-semibold tracking-[-0.03em] text-[#FAFAFA]">
            Access Vaults &amp; Receipts
          </h1>
          <p className="text-sm text-[#A1A1AA]">
            Sign in or create an account to launch UPI paywalls, approve unlocks
            via Telegram, or save purchased receipts across devices.
          </p>
        </div>

        {/* Auth Method Switch */}
        <div className="grid grid-cols-2 gap-1 rounded-xl border border-white/[0.08] bg-[#18181B] p-1">
          <button
            type="button"
            onClick={() => {
              setTab("password");
              setErrorMsg(null);
              setInfoMsg(null);
            }}
            className={`inline-flex h-9 items-center justify-center gap-2 rounded-lg text-xs font-medium transition-all duration-150 ${
              tab === "password"
                ? "bg-[#111113] text-[#FAFAFA] ring-1 ring-white/[0.12]"
                : "text-[#A1A1AA] hover:text-[#FAFAFA]"
            }`}
          >
            <KeyRound className="h-3.5 w-3.5" strokeWidth={1.5} />
            <span>Email &amp; Password</span>
          </button>
          <button
            type="button"
            onClick={() => {
              setTab("otp");
              setErrorMsg(null);
              setInfoMsg(null);
            }}
            className={`inline-flex h-9 items-center justify-center gap-2 rounded-lg text-xs font-medium transition-all duration-150 ${
              tab === "otp"
                ? "bg-[#111113] text-[#FAFAFA] ring-1 ring-white/[0.12]"
                : "text-[#A1A1AA] hover:text-[#FAFAFA]"
            }`}
          >
            <Mail className="h-3.5 w-3.5" strokeWidth={1.5} />
            <span>Magic Link / Code</span>
          </button>
        </div>

        {errorMsg && (
          <div className="flex items-start gap-2.5 rounded-xl border border-red-500/30 bg-red-500/10 p-3 text-xs text-red-400">
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" strokeWidth={1.5} />
            <span>{errorMsg}</span>
          </div>
        )}

        {infoMsg && (
          <div className="flex items-start gap-2.5 rounded-xl border border-emerald-500/30 bg-emerald-500/10 p-3 text-xs text-emerald-300">
            <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" strokeWidth={1.5} />
            <span>{infoMsg}</span>
          </div>
        )}

        {tab === "password" ? (
          <form onSubmit={handlePasswordSubmit} className="space-y-4">
            {/* Sign In / Sign Up Switch */}
            <div className="flex items-center justify-between rounded-xl border border-white/[0.08] bg-[#09090B] px-3 py-2 text-xs">
              <span className="text-[#71717A]">Account mode</span>
              <div className="flex items-center gap-3">
                <button
                  type="button"
                  onClick={() => {
                    setPasswordMode("signin");
                    setErrorMsg(null);
                    setInfoMsg(null);
                  }}
                  className={`font-medium transition-colors ${
                    passwordMode === "signin"
                      ? "text-[#10B981]"
                      : "text-[#A1A1AA] hover:text-[#FAFAFA]"
                  }`}
                >
                  Sign In
                </button>
                <span className="text-white/[0.16]">·</span>
                <button
                  type="button"
                  onClick={() => {
                    setPasswordMode("signup");
                    setErrorMsg(null);
                    setInfoMsg(null);
                  }}
                  className={`font-medium transition-colors ${
                    passwordMode === "signup"
                      ? "text-[#10B981]"
                      : "text-[#A1A1AA] hover:text-[#FAFAFA]"
                  }`}
                >
                  Create Account
                </button>
              </div>
            </div>

            <div className="space-y-1.5">
              <label
                htmlFor="account-email-pw"
                className="text-xs font-medium text-[#A1A1AA]"
              >
                Email Address
              </label>
              <input
                id="account-email-pw"
                type="email"
                autoComplete="email"
                placeholder="you@domain.com"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                className="h-11 w-full rounded-[10px] border border-white/[0.08] bg-[#18181B] px-3.5 text-sm text-[#FAFAFA] placeholder:text-[#71717A] focus:border-[#10B981]/60 focus:outline-none"
                required
              />
            </div>

            <div className="space-y-1.5">
              <label
                htmlFor="account-password"
                className="text-xs font-medium text-[#A1A1AA]"
              >
                Password
              </label>
              <input
                id="account-password"
                type="password"
                autoComplete={
                  passwordMode === "signin" ? "current-password" : "new-password"
                }
                placeholder="Minimum 6 characters"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                className="h-11 w-full rounded-[10px] border border-white/[0.08] bg-[#18181B] px-3.5 text-sm text-[#FAFAFA] placeholder:text-[#71717A] focus:border-[#10B981]/60 focus:outline-none"
                required
              />
            </div>

            <button
              type="submit"
              disabled={loading}
              className="inline-flex h-12 w-full items-center justify-center gap-2 rounded-[10px] bg-[#10B981] px-4 text-sm font-semibold text-[#041E14] transition-all duration-150 hover:bg-[#059669] active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-60"
            >
              {loading ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" strokeWidth={1.5} />
                  <span>
                    {passwordMode === "signin"
                      ? "Signing In..."
                      : "Creating Account..."}
                  </span>
                </>
              ) : (
                <>
                  <span>
                    {passwordMode === "signin" ? "Sign In" : "Create Account"}
                  </span>
                  <ArrowRight className="h-4 w-4" strokeWidth={1.5} />
                </>
              )}
            </button>
          </form>
        ) : otpSent ? (
          <form onSubmit={handleVerifyOtp} className="space-y-4">
            <div className="space-y-1.5">
              <div className="flex items-center justify-between">
                <label
                  htmlFor="otp-code"
                  className="text-xs font-medium text-[#A1A1AA]"
                >
                  Email Verification Code
                </label>
                <button
                  type="button"
                  onClick={() => {
                    setOtpSent(false);
                    setOtpToken("");
                    setInfoMsg(null);
                    setErrorMsg(null);
                  }}
                  className="text-xs text-[#71717A] transition-colors hover:text-[#FAFAFA]"
                >
                  Change email
                </button>
              </div>
              <input
                id="otp-code"
                type="text"
                inputMode="numeric"
                autoComplete="one-time-code"
                placeholder="Enter code from email"
                value={otpToken}
                onChange={(e) => setOtpToken(e.target.value)}
                className="h-11 w-full rounded-[10px] border border-white/[0.08] bg-[#18181B] px-3.5 font-mono-tabular text-sm text-[#FAFAFA] placeholder:text-[#71717A] focus:border-[#10B981]/60 focus:outline-none"
                required
              />
            </div>

            <button
              type="submit"
              disabled={loading}
              className="inline-flex h-12 w-full items-center justify-center gap-2 rounded-[10px] bg-[#10B981] px-4 text-sm font-semibold text-[#041E14] transition-all duration-150 hover:bg-[#059669] active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-60"
            >
              {loading ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" strokeWidth={1.5} />
                  <span>Verifying Code...</span>
                </>
              ) : (
                <>
                  <span>Verify &amp; Continue</span>
                  <ArrowRight className="h-4 w-4" strokeWidth={1.5} />
                </>
              )}
            </button>

            <button
              type="button"
              disabled={loading}
              onClick={handleSendOtp}
              className="inline-flex h-9 w-full items-center justify-center rounded-[10px] border border-white/[0.08] bg-[#18181B] text-xs font-medium text-[#A1A1AA] transition-all duration-150 hover:border-white/[0.16] hover:text-[#FAFAFA] active:scale-[0.98]"
            >
              Resend sign-in email
            </button>
          </form>
        ) : (
          <form onSubmit={handleSendOtp} className="space-y-4">
            <div className="space-y-1.5">
              <label
                htmlFor="account-email-otp"
                className="text-xs font-medium text-[#A1A1AA]"
              >
                Email Address
              </label>
              <input
                id="account-email-otp"
                type="email"
                autoComplete="email"
                placeholder="you@domain.com"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                className="h-11 w-full rounded-[10px] border border-white/[0.08] bg-[#18181B] px-3.5 text-sm text-[#FAFAFA] placeholder:text-[#71717A] focus:border-[#10B981]/60 focus:outline-none"
                required
              />
            </div>

            <button
              type="submit"
              disabled={loading}
              className="inline-flex h-12 w-full items-center justify-center gap-2 rounded-[10px] bg-[#10B981] px-4 text-sm font-semibold text-[#041E14] transition-all duration-150 hover:bg-[#059669] active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-60"
            >
              {loading ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" strokeWidth={1.5} />
                  <span>Sending Sign-In Link...</span>
                </>
              ) : (
                <>
                  <span>Send Magic Link / Code</span>
                  <ArrowRight className="h-4 w-4" strokeWidth={1.5} />
                </>
              )}
            </button>
          </form>
        )}

        <div className="border-t border-white/[0.08] pt-4 text-center text-xs text-[#71717A]">
          <span className="inline-flex items-center gap-1.5">
            <Lock className="h-3.5 w-3.5 text-[#10B981]" strokeWidth={1.5} />
            Cross-device VaultLink session · Syncs vaults &amp; paid receipts
          </span>
        </div>
      </div>
    </div>
  );
}
