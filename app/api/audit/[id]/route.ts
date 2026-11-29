import { NextResponse } from "next/server";
import { deliverReaderAudit } from "@/lib/audit/delivery";
import {
  ownedAudit,
  publicAudit,
  requireAuditEnvironment,
} from "@/lib/audit/server";
export async function GET(
  _req: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  try {
    requireAuditEnvironment();
    const audit = await ownedAudit((await params).id);
    if (audit.status === "completed") {
      try { await deliverReaderAudit(audit); } catch { console.warn("Reader Side report delivery will need retry."); }
    }
    return NextResponse.json({ audit: publicAudit(audit) });
  } catch {
    return NextResponse.json({ error: "Audit unavailable." }, { status: 404 });
  }
}
