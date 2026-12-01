import { getSignalsAdminClient } from "@/lib/signals/server";
import {
  paginateDashboardSignals,
  type DashboardSignal,
} from "@/lib/signals/dashboard";
import { auditMetrics, ownerAuditPayments, type AuditUsage } from "./metrics";
import { budgetSnapshot } from "./budget";
export async function AuditSignalsPanel({
  since,
  until,
  includeTest,
  events,
}: {
  since: string;
  until: string;
  includeTest: boolean;
  events: DashboardSignal[];
}) {
  // Called only inside the founder-authorised Signals page.
  if (process.env.AUDIT_ENABLED !== "true") return null;
  const staging = process.env.AUDIT_ENVIRONMENT !== "live";
  if (staging && !includeTest)
    return (
      <section className="mt-8 rounded-2xl border border-neutral-800 p-5">
        <h2 className="text-xl font-semibold">Reader Side Audit</h2>
        <p className="mt-2 text-neutral-400">
          Include test/demo to inspect staging audit usage.
        </p>
      </section>
    );
  const admin = getSignalsAdminClient();
  if (!admin) return null;
  const today = new Date().toISOString().slice(0, 10);
  const { data: dailyBudget, error: budgetError } = await admin.from("reader_audit_daily_budget").select("reserved_microusd,execution_microusd").eq("day", today).maybeSingle();
  const budget = budgetError ? null : budgetSnapshot(dailyBudget, process.env.AUDIT_DAILY_USD);
  const alertMode = process.env.AUDIT_BUDGET_ALERT_MODE;
  const alertsReady = ((staging && alertMode === "test" && (process.env.AUDIT_ENVIRONMENT || "staging") === "staging") || (!staging && alertMode === "live")) && Boolean(process.env.AUDIT_BUDGET_ALERT_EMAIL && process.env.RESEND_API_KEY && process.env.NEXT_PUBLIC_APP_URL);
  // Operational queue state is current, independent of the reporting window.
  const now = new Date().toISOString();
  const { data: deliveryFailures, error: deliveryError, count: deliveryFailureCount } = await admin
    .from("reader_audit_deliveries")
    .select("audit_id,attempts,updated_at", { count: "exact" })
    .gte("attempts", 5)
    .or(`status.eq.pending,and(status.eq.sending,lease_until.lt.${now})`)
    .order("updated_at", { ascending: true })
    .limit(20);
  const usage = await paginateDashboardSignals<AuditUsage>(async (from, to) => {
    const { data, error } = await admin
      .from("reader_audit_usage")
      .select("reserved_microusd,actual_microusd,metrics,reader_audits(kind)")
      .gte("created_at", since)
      .lte("created_at", until)
      .order("created_at")
      .order("id")
      .range(from, to);
    if (error) throw error;
    return (data || []) as unknown as AuditUsage[];
  }).catch(() => null);
  // This live database only accepts verified live Stripe audit payments. Query
  // owner-labelled payment events separately, even when test activity is hidden.
  const ownerEvents = staging ? null : await paginateDashboardSignals<DashboardSignal>(async (from, to) => {
    const { data, error } = await admin.from("gravitas_signals")
      .select("id,occurred_at,signal_name,visitor_id,session_id,surface,verified,is_test,properties,first_touch,last_touch")
      .eq("signal_name", "audit.purchased").eq("verified", true).eq("is_test", true)
      .gte("occurred_at", since).lte("occurred_at", until)
      .order("occurred_at").order("id").range(from, to);
    if (error) throw error;
    return (data || []) as DashboardSignal[];
  }).catch(() => null);
  const ownerPayments = ownerEvents === null ? null : ownerAuditPayments(ownerEvents);
  const snapshot = auditMetrics(events, usage ?? []);
  return (
    <section className="mt-8 rounded-2xl border border-neutral-800 p-5">
      <h2 className="text-xl font-semibold">Reader Side Audit{staging ? " · staging" : ""}</h2>
      <div className={`mt-4 rounded-lg border p-4 ${budget && budget.percent >= 90 ? "border-red-600 text-red-200" : budget && budget.percent >= 70 ? "border-amber-600 text-amber-200" : "border-neutral-700 text-neutral-300"}`}>
        <p className="font-semibold">Daily processing capacity {budget ? `· ${budget.percent.toFixed(1)}%` : "· unavailable"}</p>
        {budget && <><p className="mt-1">${budget.used.toFixed(2)} of ${budget.limit.toFixed(2)} reserved · resets at midnight UTC</p><p className="mt-1 text-sm">Admission reservations: ${budget.reserved.toFixed(2)} · processing reservations: ${budget.execution.toFixed(2)}. The higher figure determines the limit; these are capacity reservations, not actual spending.</p></>}
        <p className="mt-1 text-sm">70% and 90% email alerts: {alertsReady ? "configured" : "not configured"}.</p>
      </div>
      <p className="mt-3 text-sm text-neutral-400">
        Report email delivery: {process.env.AUDIT_DELIVERY_MODE === "live" ? "enabled" : process.env.AUDIT_DELIVERY_MODE === "test" && process.env.AUDIT_DELIVERY_TEST_ENABLED === "true" ? "restricted test" : "disabled"}.
      </p>
      {deliveryError ? (
        <p className="mt-3 text-amber-200">Report email delivery status is unavailable.</p>
      ) : deliveryFailureCount ? (
        <div className="mt-3 rounded-lg border border-amber-700 p-3 text-amber-200">
          <p>{deliveryFailureCount} report email{deliveryFailureCount === 1 ? "" : "s"} need attention after repeated delivery failures.</p>
          <p className="mt-1 text-sm">Check delivery configuration and the affected audit before retrying. Showing up to 20 audit IDs:</p>
          <ul className="mt-2 text-xs">{deliveryFailures?.map((delivery) => <li key={delivery.audit_id}>{delivery.audit_id} · {delivery.attempts} attempts · last updated {delivery.updated_at}</li>)}</ul>
        </div>
      ) : (
        <p className="mt-3 text-sm text-neutral-400">No report emails have exhausted automatic retries.</p>
      )}
      {!staging && <div className="mt-4 rounded-lg border border-neutral-700 p-4">
        <p className="font-semibold">Owner audit payments · {ownerPayments ? `${ownerPayments.count} · $${ownerPayments.grossUsd.toFixed(2)} gross` : "unavailable"}</p>
        <p className="mt-1 text-xs text-neutral-400">Verified live payment events made with the owner account, shown separately from customer activity. Gross amounts do not account for refunds, fees or taxes; check Stripe for reconciliation.</p>
      </div>}
      {!staging && !includeTest && <p className="mt-2 text-xs text-neutral-500">Processing costs include owner test audits.</p>}
      {usage === null ? (
        <p className="mt-3 text-amber-200">
          Audit usage storage is unavailable.
        </p>
      ) : (
        <>
          <p className="mt-3 text-neutral-300">
            {snapshot.miniVisitors} identified mini-audit visitors ·{" "}
            {snapshot.converted} also purchased a comprehensive audit ·{" "}
            {snapshot.conversion === null
              ? "—"
              : `${(snapshot.conversion * 100).toFixed(1)}%`}{" "}
            linked conversion.
          </p>
          <p className="mt-2 text-xs text-neutral-500">
            Both events must fall in this reporting window. Cookie loss and
            different browsers may leave purchases unlinked. This is not a
            complete acquisition cohort.
          </p>
          <div className="mt-5 overflow-x-auto">
            <table className="w-full min-w-[600px] text-left text-sm">
              <thead><tr><th>Reader Side activity</th><th>Purchases</th><th>Started</th><th>Completed</th><th>Failures</th><th>Editor handoffs</th></tr></thead>
              <tbody>{snapshot.activity.map((row) => (
                <tr key={row.kind} className="border-t border-neutral-800">
                  <td className="py-3">{row.kind === "mini" ? "Discovery" : row.kind === "comprehensive" ? "Comprehensive" : "AI Answer Readiness"}</td>
                  <td>{row.kind === "readiness" ? "Included" : row.purchased}</td><td>{row.started}</td><td>{row.completed}</td><td>{row.failed}</td><td>{row.handoffs}</td>
                </tr>
              ))}</tbody>
            </table>
          </div>
          <p className="mt-2 text-xs text-neutral-500">Verified customer events in this reporting window; {snapshot.ownerTests} completed owner tests are excluded. Failures and editor handoffs are events, so the same audit can appear more than once. Subscription allowances are included in starts and completions, not purchases. Earlier tests may not be labelled.</p>
          <div className="mt-5 overflow-x-auto">
            <table className="w-full min-w-[550px] text-left text-sm">
              <thead>
                <tr>
                  <th>Assessment</th>
                  <th>Stage attempts</th>
                  <th>Input / output tokens</th>
                  <th>US$ exposure</th>
                  <th>Uncertain attempts</th>
                </tr>
              </thead>
              <tbody>
                {snapshot.costs.map((c) => (
                  <tr key={c.kind} className="border-t border-neutral-800">
                    <td className="py-3">{c.kind}</td>
                    <td>{c.attempts}</td>
                    <td>
                      {c.input.toLocaleString()} / {c.output.toLocaleString()}
                    </td>
                    <td>{c.cost.toFixed(3)}</td>
                    <td>{c.uncertain}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="mt-3 text-xs text-neutral-500">
            Includes failed attempts. Known model tokens use US$10/million input
            and US$50/million output without cache discounts; capture allowance
            is conservative. Unknown provider outcomes retain the full reserved
            stage allowance. Hosting, payment fees and taxes are excluded.
          </p>
        </>
      )}
    </section>
  );
}
