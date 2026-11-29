import "server-only";
import { Resend } from "resend";
import { stripe } from "@/lib/supabase/stripe";
import { readerAuditReadyEmail } from "@/lib/transactional-emails";
import { auditAdmin } from "./server";
import type { AuditJob } from "./contracts";

// Explicitly disabled until staging delivery is configured and reviewed.
export async function deliverReaderAudit(job: AuditJob) {
  const mode = process.env.AUDIT_DELIVERY_MODE;
  // The one-off staging test has concluded; do not send again in test mode.
  if (mode === "test" && process.env.AUDIT_DELIVERY_TEST_ENABLED !== "true") return;
  const testMode = mode === "test";
  if ((mode !== "live" && !testMode) || job.status !== "completed" || job.kind === "readiness" || !job.user_id || !job.result) return;
  if (testMode && (!process.env.AUDIT_DELIVERY_TEST_RECIPIENT || job.id !== process.env.AUDIT_DELIVERY_TEST_AUDIT_ID)) return;
  const db = auditAdmin();
  const { error: queueError } = await db.from("reader_audit_deliveries").upsert({ audit_id: job.id }, { onConflict: "audit_id", ignoreDuplicates: true });
  if (queueError) throw new Error("Could not queue audit delivery.");
  // Retain the pending delivery when configuration is temporarily unavailable.
  if (!process.env.RESEND_API_KEY || !process.env.NEXT_PUBLIC_APP_URL || (!testMode && !process.env.STRIPE_SECRET_KEY?.startsWith("sk_live_"))) throw new Error("Audit delivery is not configured.");
  const lease = crypto.randomUUID();
  const { data: claimed, error: claimError } = await db.rpc("claim_reader_audit_delivery", { p_id: job.id, p_lease: lease });
  if (claimError) throw new Error("Could not claim audit delivery.");
  if (!claimed) return;
  try {
    let email: string | null = testMode ? process.env.AUDIT_DELIVERY_TEST_RECIPIENT! : null;
    if (!testMode && job.entitlement_key?.startsWith("checkout:")) {
      const session = await stripe.checkout.sessions.retrieve(job.entitlement_key.slice(9));
      if (session.metadata?.user_id !== job.user_id || session.payment_status !== "paid" || !session.livemode) throw new Error("Audit checkout does not match the owner.");
      email = session.customer_details?.email || null;
    }
    if (!email) {
      const { data, error } = await db.auth.admin.getUserById(job.user_id);
      if (error) throw new Error("Could not find the audit account.");
      email = data.user?.email || null;
    }
    if (!email) throw new Error("No delivery email available.");
    const content = readerAuditReadyEmail(process.env.NEXT_PUBLIC_APP_URL, job.id, job.result.summary);
    const { error } = await new Resend(process.env.RESEND_API_KEY).emails.send({ from: testMode ? "Multirrupt Staging <support@multirrupt.ai>" : "Multirrupt <support@multirrupt.ai>", replyTo: "support@multirrupt.ai", to: email, ...content }, { idempotencyKey: `reader-audit-${testMode ? "test-" : ""}${job.id}` });
    if (error) throw new Error("Audit email was not accepted.");
    const saved = await db.from("reader_audit_deliveries").update({ status: "sent", lease: null, lease_until: null, updated_at: new Date().toISOString() }).eq("audit_id", job.id).eq("lease", lease);
    if (saved.error) throw new Error("Could not record audit delivery.");
  } catch (error) {
    await db.from("reader_audit_deliveries").update({ status: "pending", lease: null, lease_until: null, updated_at: new Date().toISOString() }).eq("audit_id", job.id).eq("lease", lease);
    throw error;
  }
}
