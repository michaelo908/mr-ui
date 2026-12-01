import type { DashboardSignal } from "@/lib/signals/dashboard";
export type AuditUsage = {
  reserved_microusd: number;
  actual_microusd: number | null;
  metrics: Record<string, unknown>;
  reader_audits: { kind: string } | null;
};
export function auditMetrics(events: DashboardSignal[], usage: AuditUsage[]) {
  const customerEvents = events.filter((event) => event.properties?.owner_test !== true);
  const ownerTests = events.filter((event) => event.verified && event.signal_name === "audit.completed" && event.properties?.owner_test === true).length;
  const miniVisitors = new Set(
    customerEvents
      .filter(
        (e) =>
          e.signal_name === "audit.completed" &&
          e.verified &&
          e.properties?.audit_kind === "mini" &&
          e.visitor_id,
      )
      .map((e) => e.visitor_id),
  );
  const purchasers = new Set(
    customerEvents
      .filter(
        (e) =>
          e.signal_name === "audit.purchased" &&
          e.verified &&
          e.properties?.audit_kind === "comprehensive" &&
          e.visitor_id,
      )
      .map((e) => e.visitor_id),
  );
  const converted = [...miniVisitors].filter((v) => purchasers.has(v)).length;
  const activity = ["mini", "comprehensive", "readiness"].map((kind) => {
    const rows = customerEvents.filter((event) => event.verified && event.properties?.audit_kind === kind);
    const count = (name: string) => rows.filter((event) => event.signal_name === name).length;
    return {
      kind,
      purchased: count("audit.purchased"),
      started: count("audit.started"),
      completed: count("audit.completed"),
      failed: count("audit.failed"),
      handoffs: count("audit.remediation_opened"),
    };
  });
  const costs = ["mini", "comprehensive", "readiness"].map((kind) => {
    const rows = usage.filter((u) => u.reader_audits?.kind === kind);
    return {
      kind,
      attempts: rows.length,
      cost:
        rows.reduce(
          (s, u) => s + Number(u.actual_microusd ?? u.reserved_microusd),
          0,
        ) / 1e6,
      uncertain: rows.filter((u) => u.actual_microusd === null).length,
      input: rows.reduce(
        (s, u) => s + (Number(u.metrics.input_tokens) || 0),
        0,
      ),
      output: rows.reduce(
        (s, u) => s + (Number(u.metrics.output_tokens) || 0),
        0,
      ),
    };
  });
  return {
    miniVisitors: miniVisitors.size,
    converted,
    conversion: miniVisitors.size ? converted / miniVisitors.size : null,
    activity,
    ownerTests,
    costs,
  };
}

/** Live owner payments are retained as test-labelled events to keep customer funnels clean. */
export function ownerAuditPayments(events: DashboardSignal[]) {
  const rows = events.filter((event) =>
    event.signal_name === "audit.purchased" && event.verified && event.is_test &&
    event.properties?.owner_test === true &&
    (event.properties?.audit_kind === "mini" || event.properties?.audit_kind === "comprehensive") &&
    typeof event.properties?.amount_total === "number" &&
    Number.isSafeInteger(event.properties.amount_total) && event.properties.amount_total > 0
  );
  return { count: rows.length, grossUsd: rows.reduce((sum, event) => sum + (event.properties!.amount_total as number), 0) / 100 };
}
