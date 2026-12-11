import { NextResponse } from "next/server";
import { auditAdmin, auditOwnerAccess, identity, sameOrigin } from "@/lib/audit/server";
import { googleAdsMode } from "@/lib/google-ads-purchase";
import { adsTokenHash, verifiedCheckoutConversions } from "@/lib/google-ads-server";
import { stripe } from "@/lib/supabase/stripe";

export async function POST(req: Request) {
  try {
    sameOrigin(req);
    const mode = googleAdsMode(new URL(req.url).hostname);
    if (!mode) return new Response(null, { status: 204 });
    const live = mode === "live";
    const keyMode = process.env.STRIPE_SECRET_KEY?.match(/^(?:sk|rk)_(live|test)_/)?.[1];
    if (keyMode !== (live ? "live" : "test")) return new Response(null, { status: 204 });

    const { checkout, token } = await req.json();
    const { user } = await identity();
    if (live && user && await auditOwnerAccess(user)) return new Response(null, { status: 204 });
    const purchases = [];
    if (user && typeof checkout === "string" && checkout.length <= 200 &&
      new RegExp(`^cs_${live ? "live" : "test"}_[a-zA-Z0-9]+$`).test(checkout)) {
      try {
        purchases.push(...await verifiedCheckoutConversions(await stripe.checkout.sessions.retrieve(checkout), live, user.id));
      } catch {}
    }

    if (typeof token === "string" && /^[0-9a-f]{32}$/.test(token)) {
      const { data } = await auditAdmin().from("google_ads_link_purchases")
        .select("transaction_id,value,currency")
        .eq("token_hash", adsTokenHash(token)).eq("livemode", live)
        .gte("created_at", new Date(Date.now() - 30 * 86400000).toISOString())
        .order("created_at", { ascending: false }).limit(50);
      purchases.push(...(data ?? []));
    }

    if (purchases.length) return NextResponse.json(purchases, { headers: { "Cache-Control": "no-store" } });
  } catch {}
  return new Response(null, { status: 204 });
}
