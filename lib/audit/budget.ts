export function budgetSnapshot(row: { reserved_microusd: number | string; execution_microusd: number | string } | null, limitValue: string | undefined) {
  const limit = Number(limitValue || "25");
  const reserved = Number(row?.reserved_microusd ?? 0);
  const execution = Number(row?.execution_microusd ?? 0);
  if (!Number.isFinite(limit) || limit <= 0 || limit > 250 || !Number.isFinite(reserved) || reserved < 0 || !Number.isFinite(execution) || execution < 0) return null;
  const used = Math.max(reserved, execution) / 1_000_000;
  return { limit, reserved: reserved / 1_000_000, execution: execution / 1_000_000, used, percent: used / limit * 100 };
}
