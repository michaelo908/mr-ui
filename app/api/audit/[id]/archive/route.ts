import { NextResponse } from "next/server";
import { auditAdmin, identity, ownedAudit, requireAuditEnvironment, sameOrigin } from "@/lib/audit/server";

export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    requireAuditEnvironment();
    sameOrigin(req);
    const actor = await identity();
    const audit = await ownedAudit((await params).id);
    if (!actor.user || audit.user_id !== actor.user.id) throw new Error("Sign in to manage your saved audits.");
    const body = await req.json();
    if (typeof body.archived !== "boolean") throw new Error("Invalid action.");
    if (audit.status === "running" || audit.status === "queued") throw new Error("Wait until the audit has finished before removing it.");
    const { data, error } = await auditAdmin().from("reader_audits").update({ archived_at: body.archived ? new Date().toISOString() : null }).eq("id", audit.id).eq("user_id", actor.user.id).in("status", ["completed", "failed"]).select("id").maybeSingle();
    if (error || !data) throw new Error("Could not update the saved audit.");
    return NextResponse.json({ ok: true });
  } catch (error) {
    return NextResponse.json({ error: error instanceof Error ? error.message : "Could not update the saved audit." }, { status: 400 });
  }
}
