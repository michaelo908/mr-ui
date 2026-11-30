import type { User } from "@supabase/supabase-js";

/** The allowlist is configured per environment; no account is privileged by default. */
export function hasAuditOwnerAccess(user: User | null): boolean {
  const configured = process.env.AUDIT_OWNER_TEST_EMAIL?.trim().toLowerCase();
  return Boolean(configured && user?.email_confirmed_at && user.email?.toLowerCase() === configured);
}
