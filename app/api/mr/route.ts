import { NextResponse } from "next/server";
import { authenticatedLifecycle } from "@/lib/lifecycle-server";
import { handleMrRequest } from "@/lib/mr-request";
import { createClient } from "@supabase/supabase-js";
export const maxDuration = 300;
export async function POST(req: Request) {
  const access = await authenticatedLifecycle().catch(() => null);
  if (!access) return NextResponse.json({ error: "Not authenticated" }, { status: 401 });
  if (access.lifecycle.state === "jump_in") {
    return NextResponse.json({ error: "Active Multirrupt access required" }, { status: 403 });
  }
  if (access.lifecycle.state !== "day_pass" || process.env.DAY_PASS_ANALYSIS_LIMIT_ENABLED !== "true") return handleMrRequest(req);
  let body: { requestKind?: string };
  try { body = await req.clone().json(); } catch { return NextResponse.json({ error: "Invalid request" }, { status: 400 }); }
  if (body.requestKind === "alternate-rewrite" || body.requestKind === "initial-rewrite-repair") return handleMrRequest(req);
  const analysisId = req.headers.get("x-gravitas-analysis-id");
  if (!analysisId || !/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i.test(analysisId)) return NextResponse.json({ error: "Unable to identify this analysis. Please refresh and try again." }, { status: 400 });
  const db = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!, { auth: { persistSession: false } });
  const { data: reserved, error } = await db.rpc("reserve_day_pass_analysis", { p_user: access.user.id, p_analysis: analysisId });
  if (error) return NextResponse.json({ error: "Could not reserve an analysis. Please try again." }, { status: 503 });
  if (!reserved) return NextResponse.json({ error: "You have used all 10 analyses included in your 48-Hour Pass." }, { status: 403 });
  let success = false;
  try {
    const response = await handleMrRequest(req);
    if (response.ok) {
      try { const result = await response.clone().json(); success = typeof result.output === "string" && result.output.trim().length > 0; } catch { /* Invalid responses do not consume an analysis. */ }
    }
    return response;
  } finally {
    const { error: finishError } = await db.rpc("finish_day_pass_analysis", { p_user: access.user.id, p_analysis: analysisId, p_success: success });
    if (finishError) console.warn("Day pass analysis accounting requires attention.");
  }
}
