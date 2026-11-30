export function canWorkOnAudit(state: string, passLimitEnabled: boolean): boolean {
  return state === "subscriber" || (passLimitEnabled && state === "day_pass");
}
