import "server-only";
import { createHash } from "node:crypto";
import { stripe } from "@/lib/supabase/stripe";
import { auditAdmin, requireAuditEnvironment } from "./server";

export function miniCouponId(key: string) {
  return `audit-mini-${createHash("sha256").update(key).digest("hex")}`;
}
export async function miniUpgradeCoupon(userId: string) {
  const live = requireAuditEnvironment();
  const { data, error } = await auditAdmin().from("reader_audit_entitlements")
    .select("entitlement_key").eq("user_id", userId).eq("kind", "mini")
    .is("upgrade_credit_used_at", null);
  if (error) throw new Error("Could not verify your Reader Discovery Audit credit. Please try again.");
  for (const row of data || []) {
    const id = miniCouponId(row.entitlement_key);
    let coupon;
    try { coupon = await stripe.coupons.retrieve(id); }
    catch (error) {
      if ((error as { code?: string }).code !== "resource_missing") throw error;
      try {
        coupon = await stripe.coupons.create({ id, amount_off: 500, currency: "usd",
          duration: "once", max_redemptions: 1, name: "Reader Discovery Audit credit",
          metadata: { user_id: userId, mini_entitlement: row.entitlement_key } },
          { idempotencyKey: id });
      } catch (error) {
        // Another checkout may have created the same deterministic coupon.
        if ((error as { code?: string }).code !== "resource_already_exists") throw error;
        coupon = await stripe.coupons.retrieve(id);
      }
    }
    if (coupon.valid && coupon.livemode === live && coupon.amount_off === 500 && coupon.currency === "usd"
      && coupon.max_redemptions === 1 && coupon.metadata?.user_id === userId) {
      if (coupon.name !== "Reader Discovery Audit credit") {
        await stripe.coupons.update(id, { name: "Reader Discovery Audit credit" });
      }
      return { key: row.entitlement_key, coupon: id };
    }
  }
  return null;
}
