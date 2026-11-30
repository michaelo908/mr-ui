import { NextResponse } from "next/server";
import { authenticatedLifecycle } from "@/lib/lifecycle-server";
import { createClient } from "@supabase/supabase-js";

export async function GET() {
  try {
    const access = await authenticatedLifecycle();
    if (!access) return NextResponse.json({ error: "Not authenticated" }, { status: 401 });
    if (access.lifecycle.state === "day_pass" && process.env.DAY_PASS_ANALYSIS_LIMIT_ENABLED === "true") {
      const db = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!, { auth: { persistSession: false } });
      const { data, error } = await db.rpc("remaining_day_pass_analyses", { p_user: access.user.id });
      if (error) throw error;
      return NextResponse.json({ ...access.lifecycle, dayPassAnalysesRemaining: data });
    }
    return NextResponse.json(access.lifecycle);
  } catch {
    console.warn("Lifecycle access lookup failed", {
      provider: "supabase",
      category: "lifecycle_lookup_failed",
    });
    return NextResponse.json({ error: "Access lookup failed" }, { status: 503 });
  }
}
