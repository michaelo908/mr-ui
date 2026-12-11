import type Stripe from "stripe";

export const GOOGLE_ADS_ID = "AW-18557334809";
export const GOOGLE_ADS_DESTINATION = `${GOOGLE_ADS_ID}/LyyGCO34kckdEJnq6ZBF`;

export function googleAdsMode(hostname: string) {
  if (hostname === "gravitas-staging.multirrupt.ai") return "dry-run";
  if (["multirrupt.ai", "www.multirrupt.ai"].includes(hostname)
    && process.env.NEXT_PUBLIC_READER_GOOGLE_ADS === "true") return "live";
  return null;
}

export function verifiedGoogleAdsPurchase(
  session: Stripe.Checkout.Session,
  userId: string,
  live: boolean,
) {
  const kind = session.metadata?.reader_audit_kind;
  const transactionId = session.payment_intent;
  if (!isPaidGoogleAdsCheckout(session, live) ||
    session.mode !== "payment" || session.metadata?.user_id !== userId ||
    (kind !== "mini" && kind !== "comprehensive")
  ) return null;
  return googleAdsAmount(transactionId, session.amount_total, session.currency);
}

export function isPaidGoogleAdsCheckout(session: Stripe.Checkout.Session, live: boolean) {
  return session.livemode === live && session.status === "complete" && session.payment_status === "paid";
}

export function googleAdsAmount(transactionId: unknown, amount: number | null, code: string | null) {
  const currency = code?.toUpperCase();
  if (typeof transactionId !== "string" || !/^pi_[a-zA-Z0-9]+$/.test(transactionId) ||
    transactionId.length > 64 || !currency || !/^[A-Z]{3}$/.test(currency) ||
    amount === null || !Number.isSafeInteger(amount) || amount <= 0
  ) return null;
  const places = ["ISK", "UGX"].includes(currency)
    ? 2
    : new Intl.NumberFormat("en", { style: "currency", currency }).resolvedOptions().maximumFractionDigits ?? 2;
  return { transaction_id: transactionId, value: amount / 10 ** places, currency };
}
