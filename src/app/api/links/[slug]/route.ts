import { NextRequest, NextResponse } from "next/server";
import { getAuthenticatedUser } from "@/lib/auth";
import { updateOwnedVaultLink } from "@/lib/db";
import {
  MAX_PRICE_PAISE,
  MIN_PRICE_PAISE,
  validateHttpsTargetUrl,
} from "@/lib/pricing";
import { verifyLiveDestinationUrl } from "@/lib/urlCheck";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function PATCH(
  req: NextRequest,
  context: { params: Promise<{ slug: string }> }
) {
  try {
    const user = await getAuthenticatedUser();
    if (!user) {
      return NextResponse.json(
        { error: "Unauthorized", message: "Sign in to edit vault settings" },
        { status: 401, headers: { "Cache-Control": "no-store" } }
      );
    }

    const { slug } = await context.params;
    const body = await req.json().catch(() => null);
    if (!body || typeof body !== "object") {
      return NextResponse.json(
        { error: "InvalidRequest", message: "Invalid JSON payload" },
        { status: 400 }
      );
    }

    // Strict allowlist ONLY: title, price_paise, is_active, optional target_url.
    // Any client attempt to overwrite owner_id, seller_id, trust_score, is_frozen,
    // freeze_reason, verified_sales_count, or feedback counters is strictly ignored.
    let nextTitle: string | undefined;
    if (body.title !== undefined) {
      const cleanedTitle = String(body.title).trim();
      if (cleanedTitle.length < 2 || cleanedTitle.length > 100) {
        return NextResponse.json(
          {
            error: "ValidationError",
            field: "title",
            message: "Title must be between 2 and 100 characters",
          },
          { status: 400 }
        );
      }
      nextTitle = cleanedTitle;
    }

    let nextPricePaise: number | undefined;
    if (body.price_paise !== undefined) {
      const parsedPrice = Number(body.price_paise);
      if (
        !Number.isInteger(parsedPrice) ||
        parsedPrice < MIN_PRICE_PAISE ||
        parsedPrice > MAX_PRICE_PAISE
      ) {
        return NextResponse.json(
          {
            error: "ValidationError",
            field: "price_paise",
            message: "Price must be between ₹1.00 and ₹1,00,000.00",
          },
          { status: 400 }
        );
      }
      nextPricePaise = parsedPrice;
    }

    let nextIsActive: boolean | undefined;
    if (body.is_active !== undefined) {
      if (typeof body.is_active !== "boolean") {
        return NextResponse.json(
          {
            error: "ValidationError",
            field: "is_active",
            message: "is_active must be true or false",
          },
          { status: 400 }
        );
      }
      nextIsActive = body.is_active;
    }

    let nextTargetUrl: string | undefined;
    let nextStatusCode: number | undefined;
    let nextVerifiedAt: string | undefined;

    if (typeof body.target_url === "string" && body.target_url.trim().length > 0) {
      const syntaxCheck = validateHttpsTargetUrl(body.target_url);
      if (!syntaxCheck.valid || !syntaxCheck.normalized) {
        return NextResponse.json(
          {
            error: "UnverifiedTargetUrl",
            field: "target_url",
            message: syntaxCheck.error || "Invalid HTTPS target URL",
          },
          { status: 422 }
        );
      }

      const liveCheck = await verifyLiveDestinationUrl(syntaxCheck.normalized);
      if (!liveCheck.ok || !liveCheck.normalizedUrl) {
        return NextResponse.json(
          {
            error: "UnverifiedTargetUrl",
            field: "target_url",
            message:
              liveCheck.error || "Destination URL could not be verified as live.",
          },
          { status: 422 }
        );
      }

      nextTargetUrl = liveCheck.normalizedUrl;
      nextStatusCode = liveCheck.statusCode ?? 200;
      nextVerifiedAt = liveCheck.verifiedAt ?? new Date().toISOString();
    }

    const result = await updateOwnedVaultLink({
      slug,
      userId: user.id,
      title: nextTitle,
      price_paise: nextPricePaise,
      is_active: nextIsActive,
      target_url: nextTargetUrl,
      url_status_code: nextStatusCode,
      url_verified_at: nextVerifiedAt,
    });

    if (!result.ok || !result.link) {
      const statusMap = {
        NOT_FOUND: 404,
        FORBIDDEN: 403,
        FROZEN_LOCKED: 403,
        SERVER_ERROR: 500,
      } as const;
      return NextResponse.json(
        {
          error: result.code || "UpdateError",
          message: result.message || "Failed to update vault link",
        },
        { status: result.code ? statusMap[result.code] : 500 }
      );
    }

    return NextResponse.json(
      { ok: true, link: result.link },
      { status: 200, headers: { "Cache-Control": "no-store" } }
    );
  } catch (err) {
    console.error("[PATCH /api/links/[slug]] Error:", err);
    return NextResponse.json(
      {
        error: "ServerError",
        message: err instanceof Error ? err.message : "Failed to update vault link",
      },
      { status: 500 }
    );
  }
}
