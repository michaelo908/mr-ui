import "server-only";
import { createHash } from "node:crypto";
import type Stripe from "stripe";
import { stripe } from "@/lib/supabase/stripe";
import { isDayPassPrice } from "@/lib/day-pass-prices";
import { auditAdmin } from "@/lib/audit/server";
import { googleAdsAmount, isPaidGoogleAdsCheckout, verifiedGoogleAdsPurchase } from "./google-ads-purchase";
import { googleAdsLinkToken } from "./google-ads-link";

const currentPassPrice = process.env.STRIPE_DAY_PASS_PRICE_ID || "price_1TxjZXPEeaE0AI8SMYUQ1WhG";

export function adsTokenHash(token: string) {
  return createHash("sha256").update(token).digest("hex");
}

export async function verifiedCheckoutConversions(session: Stripe.Checkout.Session, live: boolean, userId?: string) {
  if (!isPaidGoogleAdsCheckout(session, live)) return [];
  if (userId && session.metadata?.user_id !== userId && session.metadata?.reader_side_pass_owner !== userId) return [];

  if (session.metadata?.reader_audit_kind) {
    const purchase = userId && verifiedGoogleAdsPurchase(session, userId, live);
    return purchase ? [purchase] : [];
  }

  const items = await stripe.checkout.sessions.listLineItems(session.id, { limit: 10 });
  if (session.mode === "payment" && items.data.some(({ price }) =>
    isDayPassPrice(price?.id, currentPassPrice, process.env.STRIPE_PREVIOUS_DAY_PASS_PRICE_ID)
  )) {
    const purchase = googleAdsAmount(session.payment_intent, session.amount_total, session.currency);
    return purchase ? [purchase] : [];
  }

  if (session.mode !== "subscription" || typeof session.invoice !== "string" ||
    !items.data.some(({ price }) => price?.id === process.env.STRIPE_PRICE_ID)
  ) return [];

  const invoice = await stripe.invoices.retrieve(session.invoice);
  if (invoice.livemode !== live || invoice.status !== "paid" || invoice.billing_reason !== "subscription_create") return [];
  const payments = await stripe.invoicePayments.list({ invoice: invoice.id, status: "paid" });
  return payments.data.flatMap((payment) => {
    if (payment.livemode !== live || payment.status !== "paid" || payment.payment.type !== "payment_intent") return [];
    const purchase = googleAdsAmount(payment.payment.payment_intent, payment.amount_paid, payment.currency);
    return purchase ? [purchase] : [];
  });
}

export async function recordGoogleAdsLinkPayment(session: Stripe.Checkout.Session, live: boolean) {
  try {
    const token = googleAdsLinkToken(session.client_reference_id);
    if (!token || !session.payment_link || (live && process.env.NEXT_PUBLIC_READER_GOOGLE_ADS !== "true")) return;
    const purchases = await verifiedCheckoutConversions(session, live);
    if (!purchases.length) return;
    const { error } = await auditAdmin().from("google_ads_link_purchases").upsert(
      purchases.map((purchase) => ({ ...purchase, token_hash: adsTokenHash(token), livemode: live })),
      { onConflict: "transaction_id,livemode", ignoreDuplicates: true },
    );
    if (error) console.warn("Google Ads link purchase could not be stored", { code: error.code });
  } catch {
    console.warn("Google Ads link purchase verification failed");
  }
}
