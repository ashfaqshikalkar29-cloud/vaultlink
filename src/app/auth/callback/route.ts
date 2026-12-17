import { NextRequest, NextResponse } from "next/server";
import { createServerClient } from "@supabase/ssr";
import type { EmailOtpType } from "@supabase/supabase-js";
import { sanitizeNextPath } from "@/lib/redirect";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request: NextRequest) {
  const url = new URL(request.url);
  const code = url.searchParams.get("code");
  const tokenHash = url.searchParams.get("token_hash");
  const type = url.searchParams.get("type") as EmailOtpType | null;
  const authError =
    url.searchParams.get("error_description") || url.searchParams.get("error");
  const nextPath = sanitizeNextPath(url.searchParams.get("next"), "/dashboard");

  const forwardedHost = request.headers.get("x-forwarded-host");
  const forwardedProto = request.headers.get("x-forwarded-proto") || "https";
  const isLocal = process.env.NODE_ENV === "development";
  const redirectOrigin =
    !isLocal && forwardedHost ? `${forwardedProto}://${forwardedHost}` : url.origin;

  if (authError) {
    const loginUrl = new URL("/login", redirectOrigin);
    loginUrl.searchParams.set("error", authError);
    if (nextPath !== "/dashboard") {
      loginUrl.searchParams.set("next", nextPath);
    }
    return NextResponse.redirect(loginUrl);
  }

  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const supabaseAnonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;

  if (!supabaseUrl || !supabaseAnonKey) {
    const loginUrl = new URL("/login", redirectOrigin);
    loginUrl.searchParams.set("error", "Supabase authentication is not configured");
    return NextResponse.redirect(loginUrl);
  }

  const pendingCookies: Array<{
    name: string;
    value: string;
    options?: Record<string, unknown>;
  }> = [];

  const supabase = createServerClient(supabaseUrl, supabaseAnonKey, {
    cookies: {
      getAll() {
        return request.cookies.getAll();
      },
      setAll(cookiesToSet) {
        cookiesToSet.forEach(({ name, value, options }) => {
          pendingCookies.push({
            name,
            value,
            options: options as Record<string, unknown> | undefined,
          });
        });
      },
    },
  });

  let verified = false;

  if (code) {
    const { error } = await supabase.auth.exchangeCodeForSession(code);
    verified = !error;
  } else if (tokenHash && type) {
    const { error } = await supabase.auth.verifyOtp({
      type,
      token_hash: tokenHash,
    });
    verified = !error;
  }

  if (verified) {
    const destination = new URL(nextPath, redirectOrigin);
    const response = NextResponse.redirect(destination);
    pendingCookies.forEach(({ name, value, options }) => {
      response.cookies.set(name, value, options);
    });
    return response;
  }

  const fallbackLogin = new URL("/login", redirectOrigin);
  fallbackLogin.searchParams.set(
    "error",
    "Verification link expired or already used. Please sign in again."
  );
  if (nextPath !== "/dashboard") {
    fallbackLogin.searchParams.set("next", nextPath);
  }
  return NextResponse.redirect(fallbackLogin);
}
