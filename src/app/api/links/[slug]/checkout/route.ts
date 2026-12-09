import { NextRequest, NextResponse } from "next/server";
import {
  createVaultOrder,
  getPublicVaultLinkBySlug,
  updateOrderSessionId,
  updateVaultOrderStatus,
} from "@/lib/db";
import { calculateFeeBreakdown } from "@/lib/pricing";
import {
  AvighnaLinkUpstreamError,
  buildUPIIntentURIs,
  createAvighnaLinkSession,
  isDevFallbackAllowed,
} from "@/lib/avighnalink";
import type { CheckoutSessionPayload } from "@/types/vaultlink";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(
  req: NextRequest,
  context: { params: Promise<{ slug: string }> }
) {
  try {
    const { slug } = await context.params;
    const link = await getPublicVaultLinkBySlug(slug);

    if (!link) {
      return NextResponse.json(
        { error: "NotFound", message: "Vault link not found or inactive" },
        { status: 404, headers: { "Cache-Control": "no-store" } }
      );
    }

    if (link.is_frozen) {
      return NextResponse.json(
        {
          error: "LinkFrozen",
          message:
            link.freeze_reason ||
            "This vault link has been frozen due to buyer safety reports.",
        },
        { status: 403, headers: { "Cache-Control": "no-store" } }
      );
    }

    const body = await req.json().catch(() => ({}));
    const forceFallback =
      Boolean(body?.force_fallback) && isDevFallbackAllowed();

    const fees = calculateFeeBreakdown(
      link.price_paise,
      link.buyer_fee_enabled,
      link.platform_fee_bps
    );

    const order = await createVaultOrder({
      link_id: link.id,
      amount_paise: fees.basePricePaise,
      buyer_fee_paise: fees.buyerFeePaise,
      total_paid_paise: fees.totalBuyerPaysPaise,
      avighnalink_session_id: null,
    });

    let session;
    if (forceFallback) {
      const cleanSeller = link.seller_avighnalink_id.trim();
      const payeeVpa = /^[\w.\-]+@[\w.\-]+$/.test(cleanSeller)
        ? cleanSeller.toLowerCase()
        : "vaultseller@okaxis";
      const intentUris = buildUPIIntentURIs({
        pa: payeeVpa,
        pn: "VaultLink Escrow",
        amPaise: fees.totalBuyerPaysPaise,
        orderId: order.order_code,
        note: `VaultLink_${link.slug}`,
      });
      session = {
        session_id: `avl_sim_${order.order_code.toLowerCase()}`,
        payable_paise: fees.totalBuyerPaysPaise,
        extra_paise: 0,
        payee_vpa: payeeVpa,
        payee_name: "VaultLink Escrow",
        upi_intent_uri: intentUris.standard,
        app_intent_uris: intentUris,
        expires_at: new Date(Date.now() + 5 * 60 * 1000).toISOString(),
        mode: "DEV_FALLBACK" as const,
        fallback_reason: "Dev Fallback Simulator manually enabled",
      };
    } else {
      try {
        session = await createAvighnaLinkSession({
          orderCode: order.order_code,
          slug: link.slug,
          title: link.title,
          totalPayablePaise: fees.totalBuyerPaysPaise,
          sellerAvighnaLinkId: link.seller_avighnalink_id,
        });
      } catch (upstreamErr) {
        const upstreamStatus =
          upstreamErr instanceof AvighnaLinkUpstreamError
            ? upstreamErr.status
            : 502;
        const details =
          upstreamErr instanceof Error
            ? upstreamErr.message
            : "AvighnaLink session creation failed";
        await updateVaultOrderStatus({
          orderCode: order.order_code,
          status: "FAILED",
        });
        return NextResponse.json(
          {
            error: "AvighnaLinkCheckoutFailed",
            upstream_status: upstreamStatus,
            message: details,
            details,
          },
          { status: 502, headers: { "Cache-Control": "no-store" } }
        );
      }
    }

    await updateOrderSessionId(
      order.order_code,
      session.session_id,
      session.payable_paise
    );

    const response: CheckoutSessionPayload = {
      order_code: order.order_code,
      link_slug: link.slug,
      amount_paise: order.amount_paise,
      buyer_fee_paise: order.buyer_fee_paise,
      total_paid_paise: session.payable_paise,
      payable_paise: session.payable_paise,
      extra_paise: session.extra_paise,
      avighnalink_session_id: session.session_id,
      upi_intent_uri: session.upi_intent_uri,
      app_intent_uris: session.app_intent_uris,
      payee_vpa: session.payee_vpa,
      payee_name: session.payee_name,
      status: order.status,
      expires_at: session.expires_at,
      mode: session.mode,
      dev_fallback_allowed: isDevFallbackAllowed(),
      fallback_reason: session.fallback_reason,
    };

    return NextResponse.json(response, {
      status: 201,
      headers: { "Cache-Control": "no-store" },
    });
  } catch (err) {
    console.error("[POST /api/links/[slug]/checkout] Error:", err);
    return NextResponse.json(
      {
        error: "CheckoutError",
        message:
          err instanceof Error ? err.message : "Failed to initiate UPI checkout",
      },
      { status: 500, headers: { "Cache-Control": "no-store" } }
    );
  }
}
