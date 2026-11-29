import { NextResponse } from "next/server";
import { deliverReaderAudit } from "@/lib/audit/delivery";
import {
  advance,
  ownedAudit,
  publicAudit,
  requireAuditEnvironment,
  sameOrigin,
} from "@/lib/audit/server";
export const maxDuration = 300;
export async function POST(
  req: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  try {
    requireAuditEnvironment();
    sameOrigin(req);
    const id = (await params).id;
    await advance(await ownedAudit(id));
    const completed = await ownedAudit(id);
    if (completed.status === "completed") {
      try { await deliverReaderAudit(completed); } catch { console.warn("Reader Side report delivery will need retry."); }
    }
    return NextResponse.json({ audit: publicAudit(completed) });
  } catch (error) {
    return NextResponse.json(
      {
        error:
          error instanceof Error ? error.message : "Audit step unavailable.",
      },
      { status: 409 },
    );
  }
}
