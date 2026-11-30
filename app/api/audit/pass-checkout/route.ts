import { NextResponse } from "next/server";
import { stripe } from "@/lib/supabase/stripe";
import { identity, ownedAudit, requireAuditEnvironment, sameOrigin } from "@/lib/audit/server";
import { isValidResumeTarget } from "@/lib/gravitas-workspace";

export async function POST(req: Request) {
  try {
    const live = requireAuditEnvironment();
    sameOrigin(req);
    if (process.env.DAY_PASS_ANALYSIS_LIMIT_ENABLED !== "true") throw new Error("Pass checkout is unavailable.");
    const actor = await identity();
    if (!actor.user) return NextResponse.json({ error: "Please sign in first." }, { status: 401 });
    const { resumeTarget } = await req.json();
    if (!isValidResumeTarget(resumeTarget) || !resumeTarget.startsWith("/audit/") || resumeTarget.includes("&pass_checkout=")) throw new Error("Invalid audit destination.");
    const auditId = resumeTarget.split("/")[2];
    const audit = await ownedAudit(auditId);
    if (audit.user_id !== actor.user.id || audit.status !== "completed") throw new Error("Saved audit unavailable.");
    const priceId = process.env.STRIPE_DAY_PASS_PRICE_ID;
    if (!priceId) throw new Error("Pass checkout is not configured.");
    const price = await stripe.prices.retrieve(priceId);
    if (price.livemode !== live || !price.active || price.currency !== "usd" || price.type !== "one_time" || (live && price.unit_amount !== 2900)) throw new Error("Pass checkout is not configured.");
    const destination = new URL(resumeTarget, process.env.NEXT_PUBLIC_APP_URL).toString();
    const session = await stripe.checkout.sessions.create({
      mode: "payment", line_items: [{ price: priceId, quantity: 1 }],
      client_reference_id: actor.user.id,
      metadata: { reader_side_pass_owner: actor.user.id },
      success_url: `${destination}&pass_checkout={CHECKOUT_SESSION_ID}`, cancel_url: destination,
    });
    return NextResponse.json({ url: session.url });
  } catch (error) {
    return NextResponse.json({ error: error instanceof Error ? error.message : "Pass checkout unavailable." }, { status: 400 });
  }
}
