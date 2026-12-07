import { NextResponse } from "next/server";
import {
  BUDGETS,
  matchingDiscoverySource,
  normalizePageContexts,
  normalizeUrls,
  type AuditKind,
  type AuditJob,
} from "@/lib/audit/contracts";
import {
  auditAdmin,
  auditOwnerAccess,
  auditSignal,
  entitlementDetails,
  identity,
  ownedAudit,
  publicAudit,
  rateBuckets,
  requireAuditEnvironment,
  sameOrigin,
} from "@/lib/audit/server";
export async function GET() {
  try {
    requireAuditEnvironment();
    const actor = await identity();
    if (!actor.user && !actor.hash)
      return NextResponse.json({ audits: [], signedIn: false });
    let query = auditAdmin()
      .from("reader_audits")
      .select("*")
      .order("created_at", { ascending: false })
      .limit(50);
    query = actor.user
      ? query.eq("user_id", actor.user.id)
      // The per-browser capability is intentionally retained for signed-in
      // reports. It is a recovery path for the originating browser, not a
      // substitute for sign-in when starting or purchasing an assessment.
      : query.eq("anonymous_hash", actor.hash);
    const { data, error } = await query;
    if (error) throw new Error("Saved audits are temporarily unavailable.");
    const purchases = actor.user
      ? await auditAdmin()
          .from("reader_audit_entitlements")
          .select("entitlement_key,kind,parent_id")
          .eq("user_id", actor.user.id)
          .or("entitlement_key.like.checkout:%,entitlement_key.like.gift:%")
          .is("consumed_at", null)
          .is("audit_id", null)
      : { data: [] };
    return NextResponse.json({
      audits: (data || []).map(publicAudit),
      signedIn: !!actor.user,
      purchases: purchases.data || [],
      ownerTestAccess: await auditOwnerAccess(actor.user),
    });
  } catch (error) {
    return NextResponse.json(
      { error: error instanceof Error ? error.message : "Audit unavailable" },
      { status: 503 },
    );
  }
}
export async function POST(req: Request) {
  try {
    requireAuditEnvironment();
    sameOrigin(req);
    const body = await req.json();
    if (!/^[\da-f-]{36}$/i.test(body.id))
      throw new Error("Invalid request identifier.");
    const kind: AuditKind = body.kind;
    if (!Object.hasOwn(BUDGETS, kind)) throw new Error("Invalid audit type.");
    const actor = await identity(true);
    if (!actor.user)
      return NextResponse.json(
        { error: "Sign in to purchase or use an audit." },
        { status: 401 },
      );
    const ownerAuthorised = await auditOwnerAccess(actor.user);
    const ownerTest = ownerAuthorised && body.ownerTest === true && !body.checkout;
    let urls: string[];
    let contexts: string[];
    let parent: AuditJob | null = null;
    if (kind === "readiness") {
      parent = await ownedAudit(body.parentId);
      if (
        !["mini", "comprehensive"].includes(parent.kind) ||
        parent.status !== "completed" ||
        parent.user_id !== actor.user?.id
      )
        throw new Error("Select your completed Reader Side audit.");
      urls = parent.urls;
      const savedContexts = parent.page_contexts;
      contexts = urls.map((_, index) => savedContexts?.[index] || "");
    } else {
      urls = normalizeUrls(body.urls, kind);
      contexts = normalizePageContexts(body.contexts, urls);
    }
    let grant: { key: string; sourceAuditId: string | null };
    if (kind === "readiness" && parent && !body.checkout) {
      const key = `included-readiness:${parent.id}`;
      const { error } = await auditAdmin().from("reader_audit_entitlements").upsert(
        { entitlement_key: key, user_id: actor.user.id, kind: "readiness", parent_id: parent.id },
        { onConflict: "entitlement_key", ignoreDuplicates: true },
      );
      if (error) throw new Error("Could not prepare the included assessment.");
      grant = { key, sourceAuditId: null };
    } else if (ownerTest && (kind === "mini" || kind === "comprehensive")) {
      const key = `owner-test:${actor.user.id}:${body.id}`;
      const { error } = await auditAdmin().from("reader_audit_entitlements").upsert(
        { entitlement_key: key, user_id: actor.user.id, kind },
        { onConflict: "entitlement_key", ignoreDuplicates: true },
      );
      if (error) throw new Error("Could not prepare the owner test audit.");
      grant = { key, sourceAuditId: null };
    } else {
      grant = await entitlementDetails(actor.user.id, kind, body.checkout);
    }
    let carrySourceId: string | null = null;
    if (kind === "comprehensive" && grant.sourceAuditId) {
      // The discount belongs to the account. Saved evidence is reusable only
      // for the exact homepage it assessed; another site starts from page one.
      const source = await ownedAudit(grant.sourceAuditId);
      carrySourceId = matchingDiscoverySource(source, actor.user.id, urls[0]);
    }
    const daily = Number(process.env.AUDIT_DAILY_USD || "25");
    if (!Number.isFinite(daily) || daily <= 0 || daily > 250)
      throw new Error("Audit daily budget is not configured.");
    const { data, error } = await auditAdmin().rpc("create_reader_audit", {
      p_id: body.id,
      p_user: actor.user?.id || null,
      p_anonymous: actor.hash,
      p_kind: kind,
      p_urls: urls,
      p_parent: parent?.id || null,
      p_entitlement: grant.key,
      // A completed mini already supplies the homepage capture and page report.
      // Reserve only the remaining work, while retaining a conservative bound.
      p_reserve:
        kind === "comprehensive" && carrySourceId
          ? BUDGETS.comprehensive.reserve - BUDGETS.mini.reserve
          : BUDGETS[kind].reserve,
      p_daily_limit: Math.floor(daily * 1000000),
      p_buckets: ownerTest || (ownerAuthorised && kind === "readiness" && !body.checkout) ? [] : rateBuckets(req, actor.user?.id || null, actor.hash, kind, grant.key),
      p_source: carrySourceId,
      p_contexts: contexts,
    });
    if (error) {
      if (kind === "comprehensive" && !body.checkout && error.message === "Audit entitlement unavailable")
        throw new Error("Your included audit is unavailable or has already been used for this billing period.");
      throw new Error(error.message);
    }
    await auditSignal("audit.started", {
      id: data,
      kind,
      user_id: actor.user?.id || null,
      anonymous_hash: actor.hash,
    });
    const response = NextResponse.json({
      audit: publicAudit(await ownedAudit(data)),
    });
    // Route-handler cookie writes are made explicit here. This opaque token is
    // a per-browser recovery capability for the saved audit only; it is never
    // accepted as an account session or payment authority.
    if (actor.createdBrowserCapability && actor.token) {
      response.cookies.set("mr_audit_owner", actor.token, {
        httpOnly: true,
        secure: process.env.NODE_ENV === "production",
        sameSite: "lax",
        path: "/",
        maxAge: 60 * 60 * 24 * 30,
      });
    }
    return response;
  } catch (error) {
    return NextResponse.json(
      {
        error:
          error instanceof Error ? error.message : "Could not start audit.",
      },
      { status: 400 },
    );
  }
}
