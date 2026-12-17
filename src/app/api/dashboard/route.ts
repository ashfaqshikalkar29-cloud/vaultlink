import { NextResponse } from "next/server";
import { getAuthenticatedUser } from "@/lib/auth";
import {
  getClaimedReceiptsForBuyer,
  getOwnedVaultsSummary,
} from "@/lib/db";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET() {
  try {
    const user = await getAuthenticatedUser();
    if (!user) {
      return NextResponse.json(
        { error: "Unauthorized", message: "Sign in to view your dashboard" },
        { status: 401, headers: { "Cache-Control": "no-store" } }
      );
    }

    const [vaultData, receipts] = await Promise.all([
      getOwnedVaultsSummary(user.id),
      getClaimedReceiptsForBuyer(user.id),
    ]);

    return NextResponse.json(
      {
        user: {
          id: user.id,
          email: user.email ?? null,
        },
        seller: vaultData.seller,
        stats: vaultData.stats,
        vaults: vaultData.vaults,
        receipts,
      },
      { status: 200, headers: { "Cache-Control": "no-store" } }
    );
  } catch (err) {
    console.error("[GET /api/dashboard] Error:", err);
    return NextResponse.json(
      {
        error: "ServerError",
        message: err instanceof Error ? err.message : "Failed to load dashboard",
      },
      { status: 500, headers: { "Cache-Control": "no-store" } }
    );
  }
}
