import { NextRequest, NextResponse } from "next/server";
import { getAuthenticatedUser } from "@/lib/auth";
import { claimPaidReceipt } from "@/lib/db";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(req: NextRequest) {
  try {
    const user = await getAuthenticatedUser();
    if (!user) {
      return NextResponse.json(
        { error: "Unauthorized", message: "Sign in to claim paid receipts" },
        { status: 401, headers: { "Cache-Control": "no-store" } }
      );
    }

    const body = await req.json().catch(() => null);
    const rawCode =
      body && typeof body === "object"
        ? String((body as Record<string, unknown>).order_code ?? "")
        : "";

    const result = await claimPaidReceipt({
      orderCode: rawCode,
      userId: user.id,
    });

    if (!result.ok) {
      const statusMap = {
        INVALID_FORMAT: 400,
        NOT_FOUND: 404,
        NOT_PAID: 400,
        ALREADY_CLAIMED: 409,
        SERVER_ERROR: 500,
      } as const;
      return NextResponse.json(
        {
          error:
            result.code === "ALREADY_CLAIMED"
              ? "AlreadyClaimed"
              : result.code || "ClaimFailed",
          message: result.message || "Could not claim receipt.",
        },
        {
          status: result.code ? statusMap[result.code] : 400,
          headers: { "Cache-Control": "no-store" },
        }
      );
    }

    return NextResponse.json(
      {
        ok: true,
        already_claimed_by_you: Boolean(result.alreadyClaimedByYou),
        order_code: result.orderCode,
      },
      { status: 200, headers: { "Cache-Control": "no-store" } }
    );
  } catch (err) {
    console.error("[POST /api/receipts/claim] Error:", err);
    return NextResponse.json(
      { error: "ServerError", message: "Failed to claim receipt" },
      { status: 500, headers: { "Cache-Control": "no-store" } }
    );
  }
}
