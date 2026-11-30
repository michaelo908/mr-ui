import "server-only";
import { Resend } from "resend";
import { auditAdmin } from "./server";
import { budgetSnapshot } from "./budget";

export async function checkAuditBudgetAlerts() {
  const mode = process.env.AUDIT_BUDGET_ALERT_MODE;
  const environment = process.env.AUDIT_ENVIRONMENT || "staging";
  if (!((mode === "test" && environment === "staging") || (mode === "live" && environment === "live"))) return;
  const recipient = process.env.AUDIT_BUDGET_ALERT_EMAIL;
  if (!recipient || !process.env.RESEND_API_KEY || !process.env.NEXT_PUBLIC_APP_URL) throw new Error("Budget alerts are not configured.");
  const day = new Date().toISOString().slice(0, 10);
  const db = auditAdmin();
  const { data, error } = await db.from("reader_audit_daily_budget").select("reserved_microusd,execution_microusd").eq("day", day).maybeSingle();
  if (error) throw new Error("Budget status unavailable.");
  const snapshot = budgetSnapshot(data, process.env.AUDIT_DAILY_USD);
  if (!snapshot) throw new Error("Budget configuration invalid.");
  for (const threshold of [70, 90]) {
    if (snapshot.percent < threshold) continue;
    const lease = crypto.randomUUID();
    const claim = await db.rpc("claim_reader_audit_budget_alert", { p_day: day, p_threshold: threshold, p_lease: lease });
    if (claim.error) throw new Error("Budget alert claim unavailable.");
    if (!claim.data) continue;
    try {
      const link = new URL("/signals", process.env.NEXT_PUBLIC_APP_URL).toString();
      const message = `Reader Side has reached ${threshold}% of its daily processing reservation limit.\n\nCurrent reservation: $${snapshot.used.toFixed(2)} of $${snapshot.limit.toFixed(2)} (${snapshot.percent.toFixed(1)}%). This is reserved capacity, not actual spending. The limit resets at midnight UTC.\n\nView Signals: ${link}`;
      const result = await new Resend(process.env.RESEND_API_KEY).emails.send({ from: mode === "test" ? "Multirrupt Staging <support@multirrupt.ai>" : "Multirrupt <support@multirrupt.ai>", to: recipient, subject: `${mode === "test" ? "[Staging] " : ""}Reader Side processing limit: ${threshold}%`, text: message }, { idempotencyKey: `audit-budget-${mode}-${day}-${threshold}` });
      if (result.error) throw new Error("Budget alert email was not accepted.");
      const saved = await db.from("reader_audit_budget_alerts").update({ status: "sent", lease: null, lease_until: null, updated_at: new Date().toISOString() }).eq("day", day).eq("threshold", threshold).eq("lease", lease);
      if (saved.error) throw new Error("Could not record budget alert.");
    } catch {
      await db.from("reader_audit_budget_alerts").update({ status: "pending", lease: null, lease_until: null, updated_at: new Date().toISOString() }).eq("day", day).eq("threshold", threshold).eq("lease", lease);
      console.warn("Reader Side budget alert will need retry.");
    }
  }
}
