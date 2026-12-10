import { readerCampaignTouch } from "@/lib/signals/reader-campaign";
import { NextResponse } from "next/server";
import { miniUpgradeCoupon } from "@/lib/audit/pricing";
import { stripe } from "@/lib/supabase/stripe";
import {
  auditVisitor,
  identity,
  ownedAudit,
  requireAuditEnvironment,
  sameOrigin,
} from "@/lib/audit/server";
export async function POST(req: Request) {
  try {
    requireAuditEnvironment();
    sameOrigin(req);
    const actor = await identity();
    if (!actor.user)
      return NextResponse.json(
        { error: "Sign in to purchase a Reader Side assessment." },
        { status: 401 },
      );
    const body = await req.json();
    const kind = body.kind;
    if (kind === "readiness") throw new Error("Reader Side AI Answer Readiness is included with your report.");
    if (
      !["mini", "comprehensive", "readiness"].includes(kind) ||
      !/^[\da-f-]{36}$/i.test(body.requestId)
    )
      throw new Error("Invalid purchase.");
    if (kind === "readiness") {
      const parent = await ownedAudit(body.parentId);
      if (
        parent.kind !== "comprehensive" ||
        parent.status !== "completed" ||
        parent.user_id !== actor.user.id
      )
        throw new Error("Select a completed Reader Side Comprehensive.");
    }
    const credit = kind === "comprehensive" ? await miniUpgradeCoupon(actor.user.id) : null;
    const campaignVisitor = body.readerCampaign?.visitorId;
    const campaignMetadata: Record<string, string> = typeof campaignVisitor === "string" &&
      /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(campaignVisitor)
      ? {
          reader_campaign_visitor: campaignVisitor,
          reader_campaign_utm: readerCampaignTouch(body.readerCampaign.campaign).utmCampaign ?? "",
        }
      : {};
    const base = process.env.NEXT_PUBLIC_APP_URL!;
    const session = await stripe.checkout.sessions.create(
      {
        mode: "payment",
        // The uploaded logo belongs to the staging Stripe test account only.
        ...(process.env.STRIPE_SECRET_KEY?.startsWith("sk_test_")
          ? { branding_settings: { logo: { type: "file" as const, file: "file_1Uh4kCPEeaE0AI8SPHYGu6jl" } } }
          : {}),
        ...(credit ? { discounts: [{ coupon: credit.coupon }] } : {}),
        payment_method_types: ["card"],
        client_reference_id: actor.user.id,
        line_items: [
          {
            quantity: 1,
            price_data: {
              currency: "usd",
              unit_amount: kind === "mini" ? 500 : kind === "comprehensive" ? 5900 : 2900,
              product_data: {
                name:
                  kind === "mini" ? "Reader Side Discovery" : kind === "comprehensive"
                    ? "Reader Side Comprehensive"
                    : "Reader Side AI Answer Readiness",
              },
            },
          },
        ],
        success_url: `${base}/audit?checkout={CHECKOUT_SESSION_ID}&kind=${kind}${kind === "readiness" ? `&parent=${encodeURIComponent(body.parentId)}` : ""}`,
        cancel_url: `${base}/audit`,
        metadata: {
          user_id: actor.user.id,
          mini_credit_key: credit?.key || "",
          audit_visitor_id: auditVisitor(actor.hash) || "",
          reader_audit_kind: kind,
          audit_request_id: body.requestId,
          parent_audit_id: body.parentId || "",
          reader_side_updates: body.readerUpdates === true ? "yes" : "no",
          ...campaignMetadata,
          reader_side_consent_version: "2026-11-29",
        },
      },
      { idempotencyKey: `reader-audit:${actor.user.id}:${body.requestId}` },
    );
    return NextResponse.json({ url: session.url });
  } catch (error) {
    return NextResponse.json(
      {
        error: error instanceof Error ? error.message : "Checkout unavailable.",
      },
      { status: 400 },
    );
  }
}
