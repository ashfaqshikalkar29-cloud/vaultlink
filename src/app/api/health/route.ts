import { NextResponse } from "next/server";
import { isSupabaseConfigured } from "@/lib/supabase";
import {
  getAvighnaLinkBaseUrl,
  isDevFallbackAllowed,
} from "@/lib/avighnalink";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET() {
  const avighnaUrl = getAvighnaLinkBaseUrl();
  let reachable = false;
  let upstreamStatus: number | null = null;

  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 3000);
    const res = await fetch(avighnaUrl, {
      method: "GET",
      cache: "no-store",
      signal: controller.signal,
    });
    clearTimeout(timer);
    upstreamStatus = res.status;
    reachable = res.status < 500;
  } catch {
    reachable = false;
  }

  return NextResponse.json(
    {
      ok: true,
      service: "vaultlink-api",
      runtime: "nextjs-app-router",
      db_mode: isSupabaseConfigured() ? "supabase" : "local_fallback",
      avighnalink: {
        url: avighnaUrl,
        reachable,
        status: upstreamStatus,
        dev_fallback_allowed: isDevFallbackAllowed(),
      },
      timestamp: new Date().toISOString(),
    },
    {
      status: 200,
      headers: { "Cache-Control": "no-store" },
    }
  );
}
