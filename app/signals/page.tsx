import { AuditSignalsPanel } from "@/lib/audit/signals-panel";
import Link from "next/link";
import { notFound } from "next/navigation";
import SignalsBrowserExclusion from "@/components/SignalsBrowserExclusion";
import SignalsRefreshButton from "@/components/SignalsRefreshButton";
import { createClient } from "@/lib/supabase/server";
import { getSignalsAdminClient } from "@/lib/signals/server";
import {
  buildAnonymousStories,
  buildCampaignBreakdown,
  buildFounderSnapshot,
  buildFunnel,
  buildHighlights,
  buildPurchaseAttribution,
  buildSurfaceBreakdown,
  buildSourceBreakdown,
  getDashboardWindowStart,
  paginateDashboardSignals,
  type DashboardSignal,
  type SnapshotWindow,
} from "@/lib/signals/dashboard";

export const dynamic = "force-dynamic";

function shortId(value: string) { return `${value.slice(0, 8)}…`; }

export default async function SignalsPage({
  searchParams,
}: {
  searchParams: Promise<{ window?: string; include_test?: string }>;
}) {
  const params = await searchParams;
  const days: SnapshotWindow = params.window === "1" || params.window === "30" ? Number(params.window) as SnapshotWindow : 7;
  const includeTest = params.include_test === "1";
  const auth = await createClient();
  const { data: { user } } = await auth.auth.getUser();
  const founders = (process.env.FOUNDER_EMAILS ?? "").split(",").map((email) => email.trim().toLowerCase()).filter(Boolean);
  const isFounder = Boolean(user && (user.app_metadata?.role === "founder" || (user.email && founders.includes(user.email.toLowerCase()))));
  if (!isFounder) notFound();

  // This dynamic server page intentionally snapshots request-time reporting windows.
  // eslint-disable-next-line react-hooks/purity
  const now = new Date(Date.now());
  const since = getDashboardWindowStart(days, now).toISOString();
  const admin = getSignalsAdminClient();
  let rows: DashboardSignal[] = [];
  let unavailable = false;
  if (admin) {
    rows = await paginateDashboardSignals<DashboardSignal>(async (from, to) => {
      let query = admin.from("gravitas_signals").select("id,occurred_at,signal_name,visitor_id,session_id,surface,verified,is_test,properties,first_touch,last_touch").gte("occurred_at", since).lte("occurred_at", now.toISOString()).order("occurred_at", { ascending: false }).order("id", { ascending: false }).range(from, to);
      if (!includeTest) query = query.eq("is_test", false);
      const result = await query;
      if (result.error) {
        unavailable = true;
        return [];
      }
      return (result.data ?? []) as DashboardSignal[];
    });
  } else unavailable = true;

  const commercialViews = rows.filter((row) => row.signal_name === "acquisition.commercial_page_viewed");
  const commercialVisitors = new Set(commercialViews.map((row) => row.visitor_id).filter(Boolean));
  const commercialClicks = rows.filter((row) => row.signal_name === "acquisition.commercial_whatsapp_clicked");
  const commercialSources = new Map<string, { source: string; campaign: string; visits: number; clicks: number }>();
  for (const row of [...commercialViews, ...commercialClicks]) {
    const touch = row.last_touch;
    const source = String(touch?.utmSource || touch?.referrerHost || "Direct / unknown");
    const campaign = String(touch?.utmCampaign || "—");
    const key = JSON.stringify([source, campaign]);
    const count = commercialSources.get(key) ?? { source, campaign, visits: 0, clicks: 0 };
    if (row.signal_name === "acquisition.commercial_page_viewed") count.visits += 1;
    else count.clicks += 1;
    commercialSources.set(key, count);
  }

  const snapshot = buildFounderSnapshot(rows);
  const funnel = buildFunnel(rows);
  const purchaseAttribution = buildPurchaseAttribution(rows);
  const highlights = buildHighlights(rows);
  const surfaces = buildSurfaceBreakdown(rows);
  const sources = buildSourceBreakdown(rows);
  const campaigns = buildCampaignBreakdown(rows);
  const stories = buildAnonymousStories(rows);

  return (
    <main className="min-h-screen bg-neutral-950 px-4 py-10 text-neutral-100">
      <div className="mx-auto max-w-6xl">
        <p className="text-xs font-semibold uppercase tracking-[0.24em] text-[#C6A75A]">Multirrupt Signals</p>
        <h1 className="mt-2 text-3xl font-semibold">Growth snapshot</h1>
        <div className="mt-5 flex flex-wrap gap-2">
          {([1, 7, 30] as const).map((value) => <Link key={value} href={`/signals?window=${value}${includeTest ? "&include_test=1" : ""}`} className={`rounded-lg border px-3 py-2 text-sm ${days === value ? "border-[#C6A75A] text-[#C6A75A]" : "border-neutral-800 text-neutral-400"}`}>{value === 1 ? "Today" : `${value} days`}</Link>)}
          <Link href={`/signals?window=${days}${includeTest ? "" : "&include_test=1"}`} className={`rounded-lg border px-3 py-2 text-sm transition ${includeTest ? "border-[#C6A75A] bg-[#C6A75A]/15 text-[#E7CD8D] hover:border-[#E7CD8D]" : "border-neutral-800 text-neutral-400 hover:border-neutral-600 hover:text-neutral-200"}`}>{includeTest ? "✓ Test/demo included" : "Include test/demo"}</Link>
          <SignalsBrowserExclusion />
          <SignalsRefreshButton />
        </div>
        <AuditSignalsPanel since={since} until={now.toISOString()} includeTest={includeTest} events={rows} />
        <p className="mt-3 text-xs text-neutral-500">Today begins at midnight in Australia/Melbourne. Seven- and thirty-day views are rolling windows ending now. Test/demo activity is excluded by default; keep this browser marked as excluded while developing.</p>

        {unavailable ? <div className="mt-6 rounded-xl border border-amber-700/50 bg-amber-950/30 p-4 text-amber-200">Signals storage is not available yet. Apply the included Supabase migration and configure the service-role key.</div> : null}

        <section className="mt-8 rounded-2xl border border-neutral-800 p-5"><h2 className="text-xl font-semibold">Free guide</h2><p className="mt-2 text-sm text-neutral-500">Activity in this period. Views and clicks can include repeat visits; signup counts are successful guide emails, not unique people.</p><div className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-5">{[["Guide views", "guide.viewed"], ["Guide emails sent", "guide.signup_completed"], ["Guide opened", "guide.download_clicked"], ["Discovery link clicks", "guide.audit_clicked"], ["Delivery failures", "guide.delivery_failed"]].map(([label, name]) => <div key={name} className="rounded-lg bg-neutral-900/60 p-3"><div className="text-sm text-neutral-400">{label}</div><div className="mt-1 text-2xl">{rows.filter(row => row.signal_name === name).length}</div></div>)}</div><p className="mt-3 text-xs text-neutral-500">Guide opens count clicks on the immediate browser link, not downloads from email. Activity starts when tracking is enabled. {rows.filter(row => row.signal_name === "guide.signup_completed" && row.properties?.outcome !== "captured").length} guide signups were not confirmed as added to the mailing list in this period.</p></section>

        <section className="mt-8 rounded-2xl border border-neutral-800 p-5">
          <h2 className="text-xl font-semibold">Multirrupt Commercial</h2>
          <dl className="mt-4 grid gap-3 sm:grid-cols-3">
            <div><dt>Page visits</dt><dd className="text-2xl">{commercialViews.length}</dd></div>
            <div><dt>Unique visitors</dt><dd className="text-2xl">{commercialVisitors.size}</dd></div>
            <div><dt>WhatsApp clicks</dt><dd className="text-2xl">{commercialClicks.length}</dd></div>
          </dl>
          <p className="mt-3 text-sm text-neutral-400">WhatsApp clicks measure contact interest. They do not verify an enquiry or sale.</p>
          {commercialSources.size > 0 && (
            <div className="mt-4 overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead><tr><th className="pr-3">Source</th><th className="pr-3">Campaign</th><th className="pr-3">Visits</th><th>Clicks</th></tr></thead>
                <tbody>
                  {[...commercialSources.values()]
                    .sort((a, b) => b.visits - a.visits || b.clicks - a.clicks)
                    .map(({ source, campaign, visits, clicks }) => (
                      <tr key={JSON.stringify([source, campaign])} className="border-t border-neutral-800">
                        <td className="py-2 pr-3">{source}</td><td className="pr-3">{campaign}</td><td className="pr-3">{visits}</td><td>{clicks}</td>
                      </tr>
                    ))}
                </tbody>
              </table>
            </div>
          )}
        </section>

        <section className="mt-8 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          {[["Landing visitors", snapshot.visitors], ["Landing views", snapshot.landings], ["Editor sessions", snapshot.sessions], ["Verified analyses", snapshot.completed], ["Purchases", snapshot.purchases], ["Analysis starts", snapshot.starts], ["Rewrite engagement", snapshot.rewrites]].map(([label, value]) => <div key={label} className="rounded-xl border border-neutral-800 bg-neutral-900/50 p-4"><div className="text-sm text-neutral-400">{label}</div><div className="mt-2 text-2xl font-semibold">{value}</div></div>)}
        </section>

        <div className="mt-8 grid gap-6 lg:grid-cols-2">
          <section className="rounded-2xl border border-neutral-800 p-5"><h2 className="text-xl font-semibold">Journey activity</h2><p className="mt-2 text-sm text-neutral-500">Counts are recorded during this period and may include different people or repeated actions; they are not conversion rates.</p><div className="mt-5 space-y-4">{funnel.map((stage) => <div key={stage.label} className="flex justify-between text-sm"><span>{stage.label}</span><span>{stage.value}</span></div>)}</div>{purchaseAttribution.separatelyVerifiedPurchases ? <p className="mt-5 rounded-lg bg-neutral-900/60 p-3 text-sm text-neutral-400">{purchaseAttribution.separatelyVerifiedPurchases} verified {purchaseAttribution.separatelyVerifiedPurchases === 1 ? "purchase was" : "purchases were"} recorded separately and could not yet be linked to an earlier journey.</p> : null}</section>
          <section className="rounded-2xl border border-neutral-800 p-5"><h2 className="text-xl font-semibold">Highlights</h2><ul className="mt-5 space-y-3 text-neutral-300">{highlights.map((highlight) => <li key={highlight} className="rounded-lg bg-neutral-900/60 p-3">{highlight}</li>)}</ul></section>
        </div>

        <section className="mt-8 rounded-2xl border border-neutral-800 p-5"><h2 className="text-xl font-semibold">Activity by workspace</h2><p className="mt-1 text-sm text-neutral-500">Separates free Jump In exploration from analysis carried out in the paid editor after a Day Pass or subscription.</p><div className="mt-5 overflow-x-auto"><table className="min-w-full text-left text-sm"><thead className="border-b border-neutral-800 text-neutral-400"><tr><th className="pb-3 pr-5 font-medium">Workspace</th><th className="pb-3 pr-5 text-right font-medium">Sessions</th><th className="pb-3 pr-5 text-right font-medium">Starts</th><th className="pb-3 pr-5 text-right font-medium">Completed</th><th className="pb-3 text-right font-medium">Rewrite engaged</th></tr></thead><tbody>{surfaces.map((surface) => <tr key={surface.surface} className="border-b border-neutral-900"><td className="py-3 pr-5 text-neutral-200">{surface.surface === "jump-in" ? "Jump In (free session)" : "Paid editor (Day Pass / subscription)"}</td><td className="py-3 pr-5 text-right text-neutral-300">{surface.sessions}</td><td className="py-3 pr-5 text-right text-neutral-300">{surface.starts}</td><td className="py-3 pr-5 text-right font-medium text-[#C6A75A]">{surface.completed}</td><td className="py-3 text-right text-neutral-300">{surface.rewrites}</td></tr>)}</tbody></table></div></section>

        <section className="mt-8 rounded-2xl border border-neutral-800 p-5"><h2 className="text-xl font-semibold">Activity by source</h2><p className="mt-1 text-sm text-neutral-500">Tagged links show whether a post, comment or ad led to genuine use. Untagged visits remain visible as direct traffic.</p><div className="mt-5 overflow-x-auto"><table className="min-w-full text-left text-sm"><thead className="border-b border-neutral-800 text-neutral-400"><tr><th className="pb-3 pr-5 font-medium">Source</th><th className="pb-3 pr-5 text-right font-medium">Sessions</th><th className="pb-3 pr-5 text-right font-medium">Starts</th><th className="pb-3 text-right font-medium">Completed</th></tr></thead><tbody>{sources.length ? sources.map((source) => <tr key={source.source} className="border-b border-neutral-900"><td className="py-3 pr-5 text-neutral-200">{source.source}</td><td className="py-3 pr-5 text-right text-neutral-300">{source.sessions}</td><td className="py-3 pr-5 text-right text-neutral-300">{source.starts}</td><td className="py-3 text-right font-medium text-[#C6A75A]">{source.completed}</td></tr>) : <tr><td colSpan={4} className="py-5 text-neutral-500">No attributed activity in this period yet.</td></tr>}</tbody></table></div></section>

        <section className="mt-8 rounded-2xl border border-neutral-800 p-5"><h2 className="text-xl font-semibold">Campaign performance</h2><p className="mt-1 text-sm text-neutral-500">Shows which tagged campaign produces meaningful use and sales. No location or personal data is stored.</p><div className="mt-5 overflow-x-auto"><table className="min-w-[760px] text-left text-sm"><thead className="border-b border-neutral-800 text-neutral-400"><tr><th className="pb-3 pr-5 font-medium">Campaign</th><th className="pb-3 pr-5 text-right font-medium">Sessions</th><th className="pb-3 pr-5 text-right font-medium">Starts</th><th className="pb-3 pr-5 text-right font-medium">Completed</th><th className="pb-3 pr-5 text-right font-medium">Sign-ins</th><th className="pb-3 pr-5 text-right font-medium">Day Pass clicks</th><th className="pb-3 text-right font-medium">Purchases</th></tr></thead><tbody>{campaigns.length ? campaigns.map((campaign) => <tr key={campaign.campaign} className="border-b border-neutral-900"><td className="py-3 pr-5 text-neutral-200">{campaign.campaign}</td><td className="py-3 pr-5 text-right text-neutral-300">{campaign.sessions}</td><td className="py-3 pr-5 text-right text-neutral-300">{campaign.starts}</td><td className="py-3 pr-5 text-right font-medium text-[#C6A75A]">{campaign.completed}</td><td className="py-3 pr-5 text-right text-neutral-300">{campaign.authRequests}</td><td className="py-3 pr-5 text-right text-neutral-300">{campaign.dayPassClicks}</td><td className="py-3 text-right font-medium text-[#C6A75A]">{campaign.purchases}</td></tr>) : <tr><td colSpan={7} className="py-5 text-neutral-500">No campaign-labelled activity in this period yet.</td></tr>}</tbody></table></div></section>

        <section className="mt-8 rounded-2xl border border-neutral-800 p-5"><h2 className="text-xl font-semibold">Anonymous user stories</h2><p className="mt-1 text-sm text-neutral-500">Privacy-safe event journeys; no submitted content, email address, or full URL is stored.</p><div className="mt-5 space-y-4">{stories.map((story) => <article key={story.visitorId} className="rounded-xl bg-neutral-900/50 p-4"><div className="text-sm font-semibold text-[#C6A75A]">Visitor {shortId(story.visitorId)}</div><div className="mt-3 flex flex-wrap gap-2">{story.events.map((event) => <span key={event.id} title={new Date(event.occurred_at).toLocaleString()} className="rounded-full border border-neutral-700 px-2.5 py-1 text-xs text-neutral-300">{event.signal_name === "audit.remediation_opened" ? "improve this page opened" : event.signal_name.replace(/^[^.]+\./, "").replaceAll("_", " ")}</span>)}</div></article>)}</div></section>
      </div>
    </main>
  );
}
