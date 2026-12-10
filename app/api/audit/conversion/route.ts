import { NextResponse } from "next/server";
import { auditOwnerAccess, identity, requireAuditEnvironment, sameOrigin } from "@/lib/audit/server";
import { googleAdsMode, verifiedGoogleAdsPurchase } from "@/lib/google-ads-purchase";
import { stripe } from "@/lib/supabase/stripe";

export async function POST(req: Request) {
  try {
    sameOrigin(req);
    const mode = googleAdsMode(new URL(req.url).hostname);
    const live = requireAuditEnvironment();
    if (!mode || live !== (mode === "live")) return new Response(null, { status: 204 });

    const { checkout } = await req.json();
    if (typeof checkout !== "string" || checkout.length > 200 ||
      !new RegExp(`^cs_${live ? "live" : "test"}_[a-zA-Z0-9]+$`).test(checkout)) {
      return new Response(null, { status: 204 });
    }
    const { user } = await identity();
    if (!user || (live && await auditOwnerAccess(user))) return new Response(null, { status: 204 });

    const session = await stripe.checkout.sessions.retrieve(checkout);
    const purchase = verifiedGoogleAdsPurchase(session, user.id, live);
    if (purchase) return NextResponse.json(purchase, { headers: { "Cache-Control": "no-store" } });
  } catch {
    // Measurement is independent of the audit workspace and Stripe fulfilment.
  }
  return new Response(null, { status: 204 });
}
