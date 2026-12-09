import { NextRequest, NextResponse } from "next/server";
import { submitOrderFeedback } from "@/lib/db";
import type { FeedbackRating, FeedbackReason } from "@/types/vaultlink";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const ALLOWED_REASONS = new Set<FeedbackReason>([
  "DEAD_LINK",
  "FAKE_OR_WRONG_ASSET",
  "ACCESS_DENIED",
  "OTHER",
]);

export async function POST(
  req: NextRequest,
  context: { params: Promise<{ orderCode: string }> }
) {
  const { orderCode } = await context.params;
  const body = await req.json().catch(() => null);

  if (!body || typeof body !== "object") {
    return NextResponse.json(
      { error: "InvalidRequest", message: "Invalid JSON payload." },
      { status: 400 }
    );
  }

  const rawRating = String(body.rating || "")
    .trim()
    .toUpperCase();
  if (rawRating !== "WORKED" && rawRating !== "REPORTED") {
    return NextResponse.json(
      {
        error: "ValidationError",
        message: "Rating must be either 'WORKED' or 'REPORTED'.",
      },
      { status: 400 }
    );
  }

  const rating = rawRating as FeedbackRating;
  let reason: FeedbackReason | null = null;
  if (rating === "REPORTED") {
    const rawReason = String(body.reason || "OTHER")
      .trim()
      .toUpperCase() as FeedbackReason;
    if (!ALLOWED_REASONS.has(rawReason)) {
      return NextResponse.json(
        {
          error: "ValidationError",
          message:
            "Reason must be DEAD_LINK, FAKE_OR_WRONG_ASSET, ACCESS_DENIED, or OTHER.",
        },
        { status: 400 }
      );
    }
    reason = rawReason;
  }

  const result = await submitOrderFeedback({
    orderCode,
    rating,
    reason,
  });

  if (!result.ok) {
    const statusMap = {
      NOT_FOUND: 404,
      NOT_PAID: 403,
      ALREADY_SUBMITTED: 409,
      SERVER_ERROR: 500,
    } as const;
    const statusCode = result.code ? statusMap[result.code] : 500;
    return NextResponse.json(
      {
        error: result.code || "FeedbackError",
        message: result.message || "Could not submit feedback.",
      },
      { status: statusCode }
    );
  }

  return NextResponse.json(
    {
      ok: true,
      order_code: result.order?.order_code,
      feedback_rating: result.order?.feedback_rating,
      feedback_reason: result.order?.feedback_reason,
      feedback_submitted_at: result.order?.feedback_submitted_at,
      link_trust: result.linkTrust,
    },
    { status: 200, headers: { "Cache-Control": "no-store" } }
  );
}
