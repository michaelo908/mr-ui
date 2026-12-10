"use client";

import { readerCampaignForCheckout } from "@/lib/signals/client";
import { useEffect, useRef, useState } from "react";
import type {
  AuditJob,
  AuditKind,
  AuditReport,
  AuditSource,
} from "@/lib/audit/contracts";
import { createClient } from "@/lib/supabase/client";
import { normalizeUrls, normalizePageContexts, splitPageContext, joinPageContext } from "@/lib/audit/contracts";
const button =
  "rounded-full bg-[#dbfb71] px-5 py-3 font-semibold text-[#15170e] transition hover:bg-white disabled:opacity-40";
async function api(path: string, body?: unknown) {
  const supabase = createClient();
  // Validate/refresh a browser-held session before forwarding its bearer token
  // to the account-owned audit API. A stale access token can otherwise make a
  // still-recoverable local session look signed out after a page reload.
  await supabase.auth.getUser();
  const {
    data: { session },
  } = await supabase.auth.getSession();
  const r = await fetch(path, {
    method: body ? "POST" : "GET",
    headers: {
      ...(body ? { "Content-Type": "application/json" } : {}),
      ...(session?.access_token
        ? { Authorization: `Bearer ${session.access_token}` }
        : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
    cache: "no-store",
  });
  const data = await r.json();
  if (!r.ok) throw new Error(data.error || "Request failed.");
  return data;
}
function EvidencePeek({ jobId, evidence }: { jobId: string; evidence: AuditReport["findings"][number]["evidence"][number] }) {
  const [open, setOpen] = useState(false);
  const [source, setSource] = useState<AuditSource | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  async function toggle() {
    if (open) { setOpen(false); return; }
    setOpen(true);
    if (source || loading) return;
    setLoading(true); setError("");
    try { const data = await api(`/api/audit/${jobId}/source?page=${evidence.page - 1}`); setSource(data.source); }
    catch (e) { setError(e instanceof Error ? e.message : "Saved evidence is unavailable."); }
    finally { setLoading(false); }
  }
  const imageIndex = evidence.viewport ? evidence.viewport - 1 : 0;
  return <>
    <button type="button" className="text-sky-300 underline" aria-expanded={open} onClick={() => void toggle()}>
      {open ? "Hide cited view" : "Show cited view"} {evidence.viewport}
    </button>
    {open && <div className="mt-3 rounded-lg border border-sky-800 bg-[#151813] p-4 text-neutral-300">
      {loading && <p role="status">Loading saved evidence…</p>}
      {error && <p role="alert">{error} <button type="button" className="underline" onClick={() => { setOpen(false); setError(""); }}>Close and retry</button></p>}
      {source && <>
        <div className="flex flex-wrap items-start gap-4">
          {evidence.viewport && source.images[imageIndex] && <figure className="w-36 shrink-0">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={source.images[imageIndex]} alt={`Cited view ${evidence.viewport}`} className="w-full rounded" />
            <figcaption className="mt-1 text-xs text-neutral-400">Cited view {evidence.viewport}</figcaption>
          </figure>}
          <div className="min-w-0 flex-1"><p className="font-semibold text-[#eeeae0]">{source.title || `Page ${evidence.page}`}</p><p className="mt-1 break-all text-xs text-neutral-400">{source.finalUrl}</p>{evidence.quote && <p className="mt-3 border-l-2 border-[#dbfb71] pl-3">“{evidence.quote}”</p>}</div>
        </div>
        <details className="mt-4"><summary className="cursor-pointer text-neutral-400">View full supporting text</summary><pre className="mt-3 max-h-96 overflow-auto whitespace-pre-wrap text-sm">{source.text}{source.technicalEvidence ? `\n\n${source.technicalEvidence}` : ""}</pre></details>
        <details className="mt-3"><summary className="cursor-pointer text-neutral-400">View all saved page views</summary><div className="mt-3 grid gap-3 sm:grid-cols-2">{source.images.map((url, i) => <figure key={i}>{/* eslint-disable-next-line @next/next/no-img-element */}<img src={url} alt={`Saved view ${i + 1}`} className="w-full rounded" /><figcaption className="text-xs text-neutral-400">View {i + 1}{source.imageOffsets?.[i] !== undefined ? ` · starts ${source.imageOffsets[i]} pixels from the top` : ""}</figcaption></figure>)}</div></details>
      </>}
    </div>}
  </>;
}
function Report({
  report,
  job,
  reportPage,
}: {
  report: AuditReport;
  job: AuditJob;
  reportPage?: number;
}) {
  return (
    <section className="space-y-6">
      <p className="border-l-2 border-[#dbfb71] pl-5 font-serif text-xl leading-relaxed text-[#f2eee5] sm:text-2xl">{report.summary}</p>
      <dl className="grid gap-3 sm:grid-cols-2">
        {report.profile.map((p, i) => (
          <div
            key={p.dimension}
            className="border-t border-[#555b4d] py-5"
          >
            <dt className="font-serif text-xl font-semibold">
              <span className="mr-3 font-sans text-xs font-normal tracking-widest text-[#dbfb71]">{String(i + 1).padStart(2, "0")}</span>
              {p.dimension}{" "}
              <span className="mt-2 block font-sans text-xs uppercase tracking-widest text-[#dbfb71]">{p.level}</span>
            </dt>
            <dd className="mt-2 text-sm text-neutral-300">{p.rationale}</dd>
          </div>
        ))}
      </dl>
      <div className="space-y-4">
        {report.findings.map((f, i) => (
          <article key={i} className="border-t border-[#555b4d] py-7">
            <p className="mb-3 text-xs uppercase tracking-[.25em] text-[#dbfb71]">Finding {String(i + 1).padStart(2, "0")}</p>
            <h3 className="font-serif text-2xl leading-tight text-[#f2eee5] sm:text-3xl">{f.title}</h3>
            <p className="mt-2 text-neutral-300">{f.consequence}</p>
            <p className="mt-3">
              <strong>Remedy: </strong>
              {f.remedy}
            </p>
            <p className="mt-2 text-sm text-sky-200">
              <strong>Why this priority: </strong>
              {f.priority}
            </p>
            <div className="mt-3 space-y-2">
              {f.evidence.map((e, j) => (
                <blockquote
                  key={j}
                  className="border-l-2 border-neutral-600 pl-3 text-sm text-neutral-400"
                >
                  {e.quote && <p>“{e.quote}”</p>}
                  {e.viewport ? <EvidencePeek key={`${job.id}-${reportPage ?? "summary"}-${i}-${j}`} jobId={job.id} evidence={e} /> : job.urls.length > 1 && <span className="mt-1 block text-xs text-neutral-500">{e.page === 1 ? "Homepage" : `Page ${e.page}`} · {job.urls[e.page - 1]}</span>}
                </blockquote>
              ))}
            </div>
            <a
              className="mt-4 inline-block text-sky-300 underline"
              href={`/audit/${job.id}/remediate?page=${f.evidence[0].page - 1}&finding=${i}&report=${reportPage === undefined ? "summary" : reportPage}`}
            >
              Improve this page
            </a>
          </article>
        ))}
      </div>
      {report.beyond_homepage && (
        <aside className="border border-[#dbfb71]/40 bg-[#dbfb71]/5 p-6">
          <h3 className="font-serif text-2xl text-[#dbfb71]">Beyond the Homepage</h3>
          <p className="mt-2">{report.beyond_homepage}</p>
        </aside>
      )}
      <details>
        <summary className="cursor-pointer text-neutral-400">
          Evidence and coverage limits
        </summary>
        <ul className="mt-2 list-disc space-y-1 pl-5 text-sm text-neutral-400">
          {report.limitations.map((x, i) => (
            <li key={i}>{x}</li>
          ))}
        </ul>
      </details>
    </section>
  );
}
function VisualEvidence({ job }: { job: AuditJob }) {
  const [page, setPage] = useState(0);
  const [source, setSource] = useState<AuditSource | null>(null);
  const [selected, setSelected] = useState<number | null>(null);
  const [loading, setLoading] = useState(true);
  const [unavailable, setUnavailable] = useState(false);
  useEffect(() => {
    let active = true;
    // Clear the previous page immediately when the selected saved source changes.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setSource(null); setSelected(null); setLoading(true); setUnavailable(false);
    void api(`/api/audit/${job.id}/source?page=${page}`)
      .then((data) => { if (active) setSource(data.source); })
      .catch(() => { if (active) setUnavailable(true); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [job.id, page]);
  return (
    <section className="border border-[#59604e] bg-[#1d211a] p-5 sm:p-6" aria-label="Visual evidence">
      <h3 className="font-serif text-2xl">The page through Reader Side</h3>
      <p className="mt-2 text-sm text-neutral-400">These saved views show the visual evidence used for this page. Selected views may skip sections; they are not necessarily consecutive.</p>
      {job.urls.length > 1 && <label className="mt-4 block text-sm text-neutral-300">Choose a page
        <select className="mt-2 block max-w-full rounded-lg border border-neutral-600 bg-neutral-900 p-2" value={page} onChange={(e) => setPage(Number(e.target.value))}>
          {job.urls.map((url, i) => <option key={url} value={i}>Page {i + 1} · {url}</option>)}
        </select>
      </label>}
      {loading && <p className="mt-4 text-sm text-neutral-400" role="status">Loading saved views…</p>}
      {unavailable && <p className="mt-4 text-sm text-neutral-400">Saved views are temporarily unavailable.</p>}
      {source && !source.images.length && <p className="mt-4 text-sm text-neutral-400">No visual evidence was saved for this page.</p>}
      {source && source.images.length > 0 && <div className="mt-5 grid grid-cols-2 gap-3 sm:grid-cols-4 lg:grid-cols-8">
        {source.images.map((url, i) => <button key={i} type="button" onClick={() => setSelected(selected === i ? null : i)} aria-expanded={selected === i} className="text-left text-xs text-neutral-400 hover:text-[#dbfb71]">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={url} alt={`Page ${page + 1}, selected view ${i + 1}`} className="aspect-[4/3] w-full rounded border border-neutral-700 object-cover object-top" />
          <span className="mt-2 block">View {i + 1} of {source.images.length}</span>
        </button>)}
      </div>}
      {source && selected !== null && source.images[selected] && <figure className="mt-5">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={source.images[selected]} alt={`Enlarged page ${page + 1}, selected view ${selected + 1}`} className="max-h-[70vh] rounded border border-neutral-700" />
        <figcaption className="mt-2 text-sm text-neutral-400">Selected view {selected + 1} of {source.images.length}</figcaption>
      </figure>}
    </section>
  );
}
export default function AuditWorkspace() {
  const [purchases, setPurchases] = useState<
    { entitlement_key: string; kind: AuditKind; parent_id: string | null }[]
  >([]);
  const [urls, setUrls] = useState(["https://"]);
  const [contexts, setContexts] = useState([""]);
  const [suggestions, setSuggestions] = useState<{ url: string; label: string }[]>([]);
  const [discoveryMessage, setDiscoveryMessage] = useState("");
  const [discovering, setDiscovering] = useState(false);
  const discoveryGeneration = useRef(0);
  const [audits, setAudits] = useState<AuditJob[]>([]);
  const [job, setJob] = useState<AuditJob | null>(null);
  const reportRef = useRef<HTMLElement>(null);
  const [signedIn, setSignedIn] = useState(false);
  const [accountLoading, setAccountLoading] = useState(true);
  const [reportAccessError, setReportAccessError] = useState(false);
  const [ownerTestAccess, setOwnerTestAccess] = useState(false);
  const [busy, setBusy] = useState(false);
  const [progressKind, setProgressKind] = useState<AuditKind | null>(null);
  const [error, setError] = useState("");
  const [checkout, setCheckout] = useState<string | null>(null);
  const [paidKind, setPaidKind] = useState<AuditKind>("comprehensive");
  const [parentId, setParentId] = useState<string | null>(null);
  const [showComprehensive, setShowComprehensive] = useState(false);
  const [returningToDiscovery, setReturningToDiscovery] = useState(false);
  const discoveryPurchaseRef = useRef<HTMLDivElement>(null);
  const comprehensiveRef = useRef<HTMLDivElement>(null);
  const [returningToComprehensive, setReturningToComprehensive] = useState(false);
  const [readerUpdates, setReaderUpdates] = useState(false);
  const running = useRef(false);
  const starting = useRef(false);
  async function refresh() {
    const data = await api("/api/audit");
    setAudits(data.audits);
    setSignedIn(data.signedIn);
    setOwnerTestAccess(data.ownerTestAccess === true);
    setPurchases(data.purchases || []);
    return data;
  }
  useEffect(() => {
    const q = new URLSearchParams(window.location.search);
    setCheckout(q.get("checkout"));
    if ((q.get("checkout") && q.get("kind") === "comprehensive") || q.get("offer") === "comprehensive") setShowComprehensive(true);
    setPaidKind(q.get("kind") === "mini" ? "mini" : q.get("kind") === "readiness" ? "readiness" : "comprehensive");
    setParentId(q.get("parent"));
    try {
      setReaderUpdates(sessionStorage.getItem("mr-audit-reader-updates") === "true");
      const saved = sessionStorage.getItem("mr-audit-urls");
      const savedUrls = saved ? JSON.parse(saved) : ["https://"];
      const savedContexts = sessionStorage.getItem("mr-audit-contexts");
      const restoredContexts = savedContexts ? JSON.parse(savedContexts) : [];
      if (Array.isArray(savedUrls)) {
        setUrls(savedUrls.map((value) => typeof value === "string" && value.trim() ? value : "https://"));
        setContexts(
          savedUrls.map((_, index) =>
            Array.isArray(restoredContexts) && typeof restoredContexts[index] === "string"
              ? restoredContexts[index]
              : "",
          ),
        );
      }
    } catch {}
    void api("/api/audit/claim", {})
      .catch(() => {})
      .then(refresh)
      .then(async (data) => {
        if (data.signedIn && !q.get("checkout") && !q.get("report") && sessionStorage.getItem("mr-audit-signin-discovery") === "true") {
          setReturningToDiscovery(true);
          requestAnimationFrame(() => discoveryPurchaseRef.current?.scrollIntoView({ behavior: "smooth", block: "center" }));
        }
        if (!q.get("checkout") && !q.get("report") && sessionStorage.getItem("mr-audit-signin-comprehensive") === "true") {
          setShowComprehensive(true);
          if (data.signedIn) {
            setReturningToComprehensive(true);
            requestAnimationFrame(() => comprehensiveRef.current?.scrollIntoView({ behavior: "smooth", block: "center" }));
          }
        }
        if (q.get("checkout") && q.get("kind") === "comprehensive") {
          requestAnimationFrame(() => comprehensiveRef.current?.scrollIntoView({ behavior: "smooth", block: "center" }));
        }
        const requestedReport = q.get("report");
        if (!requestedReport || !data.signedIn) return;
        if (!/^[\da-f-]{36}$/i.test(requestedReport)) throw new Error("Audit unavailable.");
        let audit: AuditJob;
        try {
          ({ audit } = await api(`/api/audit/${encodeURIComponent(requestedReport)}`));
        } catch {
          setReportAccessError(true);
          return;
        }
        if (audit.status !== "completed") throw new Error("This audit is not complete yet. You can find it in your saved audits.");
        setJob(audit);
        requestAnimationFrame(() => reportRef.current?.scrollIntoView({ behavior: "smooth", block: "start" }));
      })
      .catch((e) => setError(e.message))
      .finally(() => setAccountLoading(false));
  }, []);
  async function run(initial: AuditJob) {
    if (running.current) return;
    running.current = true;
    setProgressKind(initial.kind);
    setBusy(true);
    setError("");
    let current = initial;
    try {
      while (current.status !== "completed") {
        const next = await api(`/api/audit/${current.id}/advance`, {});
        current = next.audit;
        setJob(current);
        if (current.status === "failed") break;
        if (current.status === "running")
          await new Promise((r) => setTimeout(r, 2500));
      }
      await refresh();
      return current;
    } catch (e) {
      setError(
        e instanceof Error
          ? e.message
          : "Processing interrupted. Your progress is saved.",
      );
    } finally {
      running.current = false;
      setProgressKind(null);
      setBusy(false);
    }
  }
  async function start(kind: AuditKind, ownerTest = false) {
    if (starting.current || running.current) return;
    starting.current = true;
    setProgressKind(kind);
    setError("");
    setBusy(true);
    try {
      const selectedUrls = kind === "mini" ? [urls[0]] : urls;
      if (kind !== "readiness") normalizePageContexts(selectedUrls.map((_, index) => contexts[index] || ""), selectedUrls);
      const data = await api("/api/audit", {
        id: crypto.randomUUID(),
        kind,
        urls: selectedUrls,
        contexts: selectedUrls.map((_, index) => contexts[index] || ""),
        checkout: !ownerTest && kind === paidKind ? checkout : null,
        ownerTest,
        parentId,
      });
      setJob(data.audit);
      const completed = await run(data.audit);
      if (completed?.status === "completed" && !ownerTest && checkout && kind === paidKind) {
        setCheckout(null);
        const location = new URL(window.location.href);
        location.searchParams.delete("checkout");
        location.searchParams.delete("kind");
        window.history.replaceState(null, "", location.toString());
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not start audit.");
    } finally {
      starting.current = false;
      setProgressKind(null);
      setBusy(false);
    }
  }
  async function purchase(kind: AuditKind, parent?: string) {
    setError("");
    setBusy(true);
    try {
      if (kind !== "readiness") {
        const selectedUrls = kind === "mini" ? [urls[0]] : urls;
        normalizeUrls(selectedUrls, kind);
        normalizePageContexts(selectedUrls.map((_, index) => contexts[index] || ""), selectedUrls);
      }
      sessionStorage.setItem("mr-audit-urls", JSON.stringify(urls));
      sessionStorage.setItem(
        "mr-audit-contexts",
        JSON.stringify(urls.map((_, index) => contexts[index] || "")),
      );
      const data = await api("/api/audit/checkout", {
        kind,
        parentId: parent,
        requestId: crypto.randomUUID(),
        readerUpdates,
        readerCampaign: readerCampaignForCheckout(),
      });
      if (kind === "mini") {
        sessionStorage.removeItem("mr-audit-signin-discovery");
        setReturningToDiscovery(false);
      }
      if (kind === "comprehensive") {
        sessionStorage.removeItem("mr-audit-signin-comprehensive");
        setReturningToComprehensive(false);
      }
      window.location.assign(data.url);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Checkout unavailable.");
      setBusy(false);
    }
  }
  async function findPages() {
    const generation = ++discoveryGeneration.current;
    setDiscovering(true); setDiscoveryMessage(""); setSuggestions([]);
    try {
      const data = await api("/api/audit/discover", { url: urls[0] });
      if (generation !== discoveryGeneration.current) return;
      setSuggestions(data.pages);
      if (!data.pages.length) setDiscoveryMessage("No links found on this page. You can still enter pages manually.");
    } catch (e) {
      if (generation === discoveryGeneration.current) setDiscoveryMessage(e instanceof Error ? e.message : "Could not find pages. You can still enter them manually.");
    } finally { if (generation === discoveryGeneration.current) setDiscovering(false); }
  }
  async function setArchived(audit: AuditJob, archived: boolean) {
    setError("");
    try {
      await api(`/api/audit/${audit.id}/archive`, { archived });
      setAudits((all) => all.map((a) => a.id === audit.id ? { ...a, archived_at: archived ? new Date().toISOString() : null } : a));
      if (archived && job?.id === audit.id) setJob(null);
    } catch (e) { setError(e instanceof Error ? e.message : "Could not update the saved audit."); }
  }
  function exportReport(format: "markdown" | "html") {
    if (!job) return;
    const href = `/api/audit/${job.id}/export?format=${format}`;
    if (format === "html") window.open(href, "_blank", "noopener,noreferrer");
    else window.location.assign(href);
  }
  const availableDiscoveries = purchases.filter((purchase) => purchase.kind === "mini").length;
  return (
    <main className="min-h-screen bg-[#151813] px-5 py-10 text-[#eeeae0]">
      <div className="mx-auto max-w-5xl space-y-10">
        <header className="relative isolate overflow-hidden border-b border-[#666e59] pb-12">
          <div aria-hidden="true" className="pointer-events-none absolute inset-0 -z-10 bg-[linear-gradient(90deg,#151813_0%,rgba(21,24,19,0.96)_30%,rgba(21,24,19,0.25)_78%),url('/reader-side-discovery.png')] bg-cover bg-[center_right]" />
          <a href="/workbench" className="text-sm text-neutral-400 underline">
            ← Multirrupt editor
          </a>
          <p className="mt-12 text-xs uppercase tracking-[.3em] text-[#dbfb71]">
            Reader Side · Audit / 01{process.env.NEXT_PUBLIC_APP_URL === "https://gravitas-staging.multirrupt.ai" ? " · Staging" : ""}
          </p>
          <h1 className="mt-5 max-w-3xl font-serif text-5xl leading-[.98] tracking-tight sm:text-7xl">
            Your website, <span className="italic text-[#dbfb71]">from the reader’s side.</span>
          </h1>
          <p className="mt-7 max-w-2xl text-xl font-bold leading-relaxed text-[#f2eee5]">
            Examine how your pages build understanding, trust and a clear way
            forward. Start with the $5 Reader Discovery Audit, or select up to five
            pages for a Reader Side Comprehensive Audit.
          </p>
          <p className="mt-9 text-xs uppercase tracking-[.2em] text-[#aeb6a4]">Powered by <span className="font-bold text-[#eeeae0]">Multirrupt</span></p>
        </header>
        <section className="border border-[#59604e] bg-[#1d211a] p-6 sm:p-8">
          {reportAccessError && <p role="alert" className="mb-5 rounded-lg border border-amber-700 p-4 text-amber-200">We couldn’t open this saved audit. If you signed in with a different email, sign out and use the Multirrupt account you were signed into when you purchased it. Your payment email may be different. You do not need to pay again. If you still need help, contact support@multirrupt.ai.</p>}
          <p className="mb-3 text-xs uppercase tracking-[.25em] text-[#dbfb71]">Begin here / 01</p>
          <h2 className="font-serif text-3xl">Your Site</h2>
          {availableDiscoveries > 0 && <p role="status" className="mt-4 rounded-lg border border-[#dbfb71]/50 bg-[#dbfb71]/10 px-4 py-3 font-semibold text-[#dbfb71]">{availableDiscoveries} × Discovery Audit{availableDiscoveries === 1 ? "" : "s"} available</p>}
          <p className="mt-2 text-sm text-neutral-400">
            Enter the homepage you’d like us to examine.
          </p>
          <div className="my-5 space-y-3">
            {urls.map((u, i) => i === 0 ? (
              <div key={i} className="block text-sm">
                <div className="flex items-center justify-between gap-3">
                  <label htmlFor={`audit-url-${i}`}>{i === 0 ? "Homepage" : `Page ${i + 1}`}</label>
                  {i > 0 && <button type="button" disabled={busy} aria-label={`Remove page ${i + 1}`} title={`Remove page ${i + 1}`} onClick={() => { setUrls(v => v.filter((_, n) => n !== i)); setContexts(v => v.filter((_, n) => n !== i)); }} className="flex h-9 w-9 items-center justify-center rounded-full border border-neutral-600 text-xl leading-none text-neutral-300 transition hover:border-[#dbfb71] hover:text-[#dbfb71] disabled:opacity-40">×</button>}
                </div>
                <input
                  id={`audit-url-${i}`}
                  value={u}
                  onChange={(e) => {
                    if (i === 0) { discoveryGeneration.current++; setSuggestions([]); setDiscoveryMessage(""); setDiscovering(false); }
                    setUrls((v) =>
                      v.map((x, n) => (n === i ? e.target.value.replace(/^https:\/\/(?=https?:\/\/)/i, "") : x)),
                    );
                  }}
                  type="url"
                  placeholder="https://example.com"
                  disabled={busy}
                  className="mt-1 block w-full rounded-lg border border-neutral-600 bg-neutral-900 p-3"
                />
                <details className="mt-3 rounded-lg border border-[#7b8656] bg-[#252b1e] p-4 text-neutral-300">
                  <summary className="cursor-pointer font-semibold text-[#dbfb71]">Additional resources <span className="font-normal text-neutral-300">— context, videos and more</span> <span className="font-normal text-neutral-400">(optional)</span>{contexts[i] ? " · added" : ""}<span className="mt-2 block text-sm font-normal text-neutral-300">Add your page’s purpose and a video description or transcript to help inform your audit.</span></summary>
                  <label htmlFor={`audit-context-${i}`} className="mt-3 block">
                    What should this page help its reader understand, feel, or do?
                  </label>
                  <textarea
                    id={`audit-context-${i}`}
                    value={splitPageContext(contexts[i] || "").reader}
                    onChange={(e) =>
                      setContexts((v) =>
                        v.map((x, n) => (n === i ? joinPageContext(e.target.value, splitPageContext(x).video) : x)),
                      )
                    }
                    maxLength={1200}
                    disabled={busy}
                    placeholder="For example: reassure an existing customer, introduce a high-consideration offer, or invite a warm reader to apply."
                    className="mt-1 block min-h-24 w-full rounded-lg border border-neutral-600 bg-neutral-900 p-3"
                  />
                  <label htmlFor={`audit-video-${i}`} className="mt-5 block font-semibold text-neutral-200">Does this page include a product video?</label>
                  <p className="mt-2">If your video explains your offer, shows how it works or answers important questions, add a detailed description or paste a transcript here. It’s worth taking a few minutes: this helps Reader Side consider what your video communicates alongside the rest of your page.</p>
                  <textarea id={`audit-video-${i}`} value={splitPageContext(contexts[i] || "").video} onChange={(e) => setContexts((v) => v.map((x, n) => n === i ? joinPageContext(splitPageContext(x).reader, e.target.value) : x))} disabled={busy} placeholder="Describe the video or paste its transcript (up to 10,000 characters)." className="mt-2 block min-h-32 w-full rounded-lg border border-neutral-600 bg-neutral-900 p-3" />
                  <p className="mt-2 text-xs text-neutral-400">Reader Side uses the information you provide; it doesn’t watch the video. {splitPageContext(contexts[i] || "").video.length.toLocaleString()} / 10,000 characters per page.</p>
                </details>
              </div>
            ) : null)}
          </div>
          <label className="mb-6 flex cursor-pointer items-start gap-3 text-sm text-neutral-300">
            <input type="checkbox" className="mt-0.5 h-5 w-5 shrink-0 accent-[#dbfb71]" checked={readerUpdates} disabled={busy} onChange={(e) => { setReaderUpdates(e.target.checked); sessionStorage.setItem("mr-audit-reader-updates", String(e.target.checked)); }} />
            <span>When I purchase an audit, send me occasional Reader Side ideas, examples and updates by email. Optional; unsubscribe anytime.</span>
          </label>
          {checkout && paidKind === "mini" && !progressKind && <p role="status" className="mb-4 rounded-lg border border-[#dbfb71]/50 bg-[#dbfb71]/10 p-4 font-semibold text-[#dbfb71]">Your Discovery Audit is ready. Check your homepage above, then select Start purchased Discovery Audit.</p>}
          {progressKind && <div role="status" aria-live="polite" className="mb-5 flex items-start gap-3 rounded-lg border border-sky-700 bg-sky-950/30 p-4 text-sky-100">
            <span aria-hidden="true" className="mt-1 h-5 w-5 shrink-0 animate-spin rounded-full border-2 border-sky-300 border-t-transparent" />
            <div><p className="font-semibold">{progressKind === "readiness" ? "Preparing your AI Answer Readiness review…" : "Your Reader Side audit is underway…"}</p><p className="mt-1 text-sm text-sky-100/80">{progressKind === "mini" ? "We’re examining your homepage." : progressKind === "comprehensive" ? "We’re examining your selected pages and how they work together." : "We’re reviewing the pages from your completed audit."} This may take a few minutes. Your report will appear below and be saved to your account.</p></div>
          </div>}
          <div className="rounded-lg border border-[#7b8656] bg-[#252b1e] p-5 sm:p-6">
            <p className="max-w-2xl text-lg font-medium leading-relaxed text-[#f2eee5]">Your report shows you how readers see your site: what keeps them reading and what might hold them back.</p>
            <p className="mb-4 mt-2 text-neutral-300">Three practical findings show you what to do next.</p>
          {!accountLoading && !signedIn && <p className="mb-3 text-sm text-neutral-300">You’ll be asked to sign in or create a free account first, so your audit can be saved. Then return here to continue to payment.</p>}
          <div ref={discoveryPurchaseRef} className="scroll-mt-6">
          {returningToDiscovery && signedIn && !checkout && <div role="status" className="mb-3 flex items-center gap-3 text-[#dbfb71]">
            <span aria-hidden="true" className="inline-block text-4xl leading-none motion-safe:animate-bounce">↓</span>
            <p className="text-lg font-bold">You’re signed in. Click below to purchase your Discovery Audit.</p>
          </div>}
          <div className="flex flex-wrap gap-3">
            {!(checkout && paidKind === "mini") && (
            <button
              className={button}
              disabled={busy || accountLoading || !/^(?:https?:\/\/)?[^/:\s]+(?=[:/?#]|$)/i.test(urls[0]) || /^https?:\/\/$/i.test(urls[0].trim())}
              onClick={() => {
                if (signedIn) { void purchase("mini"); return; }
                try {
                  sessionStorage.setItem("mr-audit-urls", JSON.stringify(urls));
                  sessionStorage.setItem("mr-audit-contexts", JSON.stringify(contexts));
                  sessionStorage.setItem("mr-audit-signin-discovery", "true");
                } catch {}
                window.location.assign("/login?next=%2Faudit");
              }}
            >
              Reader Discovery Audit · $5
            </button>
            )}
            {ownerTestAccess && <button className="rounded-lg border border-cyan-500 px-4 py-2" disabled={busy} onClick={() => void start("mini", true)}>Run Discovery test</button>}
            {checkout && paidKind === "mini" && <button className="rounded-full bg-sky-300 px-6 py-3 font-bold text-slate-950 hover:bg-sky-200 disabled:opacity-40" disabled={busy || accountLoading || !signedIn} onClick={() => void start("mini")}>Start purchased Discovery Audit</button>}
          </div>
          </div>
          </div>
          <p className="mt-3 max-w-2xl text-sm text-neutral-300"><strong className="text-[#eeeae0]">Try it with confidence.</strong> If your Reader Discovery Audit doesn’t work or you’re unhappy with it, just email us and we’ll refund your $5.</p>
          <details className="mt-3 text-sm text-neutral-400">
            <summary className="cursor-pointer">What’s included and how the credit works</summary>
            <p className="mt-2">Your Discovery Audit includes a summary, seven-dimension reader profile, three evidence-backed findings and tailored Beyond the Homepage guidance. One $5 credit can be applied to a comprehensive audit, even for a different site; credits do not stack. When the homepage matches, your saved evidence and findings carry forward.</p>
          </details>
          <div ref={comprehensiveRef} className="mt-6 scroll-mt-6 border-t border-neutral-800 pt-5">
            <p className="max-w-2xl text-lg font-medium leading-relaxed text-[#f2eee5]">See how your pages work together — and discover what will make the whole journey clearer and more compelling.</p>
            <button type="button" className="mt-4 rounded-lg border border-neutral-500 px-4 py-2" aria-expanded={showComprehensive} onClick={() => setShowComprehensive((open) => !open)}>{showComprehensive ? "Hide Comprehensive page selection" : "Reader Side Comprehensive Audit · $59"}</button>
            {showComprehensive && <div>
              <p className="mt-4 text-sm text-neutral-300">Your homepage above is included. Choose up to four more pages, or continue with just the homepage.</p>
          <div className="my-5 space-y-3">
            {urls.map((u, i) => i > 0 ? (
              <div key={i} className="block text-sm">
                <div className="flex items-center justify-between gap-3">
                  <label htmlFor={`audit-url-${i}`}>{i === 0 ? "Homepage" : `Page ${i + 1}`}</label>
                  {i > 0 && <button type="button" disabled={busy} aria-label={`Remove page ${i + 1}`} title={`Remove page ${i + 1}`} onClick={() => { setUrls(v => v.filter((_, n) => n !== i)); setContexts(v => v.filter((_, n) => n !== i)); }} className="flex h-9 w-9 items-center justify-center rounded-full border border-neutral-600 text-xl leading-none text-neutral-300 transition hover:border-[#dbfb71] hover:text-[#dbfb71] disabled:opacity-40">×</button>}
                </div>
                <input
                  id={`audit-url-${i}`}
                  value={u}
                  onChange={(e) => {
                    if (i === 0) { discoveryGeneration.current++; setSuggestions([]); setDiscoveryMessage(""); setDiscovering(false); }
                    setUrls((v) =>
                      v.map((x, n) => (n === i ? e.target.value.replace(/^https:\/\/(?=https?:\/\/)/i, "") : x)),
                    );
                  }}
                  type="url"
                  placeholder="https://example.com"
                  disabled={busy}
                  className="mt-1 block w-full rounded-lg border border-neutral-600 bg-neutral-900 p-3"
                />
                <details className="mt-3 rounded-lg border border-[#7b8656] bg-[#252b1e] p-4 text-neutral-300">
                  <summary className="cursor-pointer font-semibold text-[#dbfb71]">Additional resources <span className="font-normal text-neutral-300">— context, videos and more</span> <span className="font-normal text-neutral-400">(optional)</span>{contexts[i] ? " · added" : ""}<span className="mt-2 block text-sm font-normal text-neutral-300">Add your page’s purpose and a video description or transcript to help inform your audit.</span></summary>
                  <label htmlFor={`audit-context-${i}`} className="mt-3 block">
                    What should this page help its reader understand, feel, or do?
                  </label>
                  <textarea
                    id={`audit-context-${i}`}
                    value={splitPageContext(contexts[i] || "").reader}
                    onChange={(e) =>
                      setContexts((v) =>
                        v.map((x, n) => (n === i ? joinPageContext(e.target.value, splitPageContext(x).video) : x)),
                      )
                    }
                    maxLength={1200}
                    disabled={busy}
                    placeholder="For example: reassure an existing customer, introduce a high-consideration offer, or invite a warm reader to apply."
                    className="mt-1 block min-h-24 w-full rounded-lg border border-neutral-600 bg-neutral-900 p-3"
                  />
                  <label htmlFor={`audit-video-${i}`} className="mt-5 block font-semibold text-neutral-200">Does this page include a product video?</label>
                  <p className="mt-2">If your video explains your offer, shows how it works or answers important questions, add a detailed description or paste a transcript here. It’s worth taking a few minutes: this helps Reader Side consider what your video communicates alongside the rest of your page.</p>
                  <textarea id={`audit-video-${i}`} value={splitPageContext(contexts[i] || "").video} onChange={(e) => setContexts((v) => v.map((x, n) => n === i ? joinPageContext(splitPageContext(x).reader, e.target.value) : x))} disabled={busy} placeholder="Describe the video or paste its transcript (up to 10,000 characters)." className="mt-2 block min-h-32 w-full rounded-lg border border-neutral-600 bg-neutral-900 p-3" />
                  <p className="mt-2 text-xs text-neutral-400">Reader Side uses the information you provide; it doesn’t watch the video. {splitPageContext(contexts[i] || "").video.length.toLocaleString()} / 10,000 characters per page.</p>
                </details>
              </div>
            ) : null)}
          </div>
          <div className="mb-6 border-t border-[#59604e] pt-5">
            <button type="button" disabled={busy || discovering || !urls[0] || /^https?:\/\/$/i.test(urls[0].trim())} onClick={() => void findPages()} className="rounded-lg border border-neutral-600 px-4 py-2 disabled:opacity-40">
              {discovering ? "Finding pages…" : "Find pages on this site"}
            </button>
            <p className="mt-2 text-sm text-neutral-400">We’ll look for links on this page. Choose up to four more pages, or enter them yourself.</p>
            {discoveryMessage && <p className="mt-3 text-sm text-neutral-300" role="status">{discoveryMessage}</p>}
            {suggestions.length > 0 && <ul className="mt-4 max-h-72 space-y-2 overflow-auto">{suggestions.map((page) => {
              const selected = urls.some((u) => { try { return new URL(u).toString().replace(/\/$/, '') === page.url.replace(/\/$/, ''); } catch { return false; } });
              return <li key={page.url}><button type="button" disabled={busy || selected || (urls.length >= 5 && !urls.slice(1).some(u => !u.trim() || /^https?:\/\/$/i.test(u.trim())))} onClick={() => { setUrls(v => { const blank = v.findIndex((u, n) => n > 0 && (!u.trim() || /^https?:\/\/$/i.test(u.trim()))); if (blank >= 0) return v.map((u, n) => n === blank ? page.url : u); return [...v, page.url]; }); setContexts(v => { const blank = urls.findIndex((u, n) => n > 0 && (!u.trim() || /^https?:\/\/$/i.test(u.trim()))); return blank >= 0 ? v.map((c, n) => n === blank ? '' : c) : [...v, '']; }); }} className="w-full rounded border border-neutral-700 p-3 text-left text-sm hover:border-[#dbfb71] disabled:opacity-50"><span className="font-semibold">{selected ? 'Added · ' : '+ '}{page.label}</span><span className="block break-all text-neutral-400">{page.url}</span></button></li>;
            })}</ul>}
          </div>
              <div className="mb-4 flex flex-wrap gap-3">
            {urls.length < 5 && (
              <button
                disabled={busy}
                onClick={() => {
                  setUrls((v) => [...v, "https://"]);
                  setContexts((v) => [...v, ""]);
                }}
                className="rounded-lg border border-neutral-600 px-4 py-2"
              >
                Add a page
              </button>
            )}
              </div>
            {signedIn && !progressKind && ((checkout && paidKind === "comprehensive") || (returningToComprehensive && !checkout)) && <div role="status" className="mb-3 flex items-center gap-3 text-[#dbfb71]"><span aria-hidden="true" className="inline-block text-4xl leading-none motion-safe:animate-bounce">↓</span><p className="text-lg font-bold">{checkout ? "Your Comprehensive Audit is ready. Check your pages, then start your audit below." : "You’re signed in. Check your pages, then click below to purchase your Comprehensive Audit."}</p></div>}
            <div className="flex flex-wrap gap-3">
              {accountLoading ? (
                <p className="text-sm text-neutral-400" role="status">Checking your account and saved audits…</p>
              ) : signedIn ? (
                <>
                  {!(checkout && paidKind === "comprehensive") && <>
                    <button className={button} disabled={busy} onClick={() => void purchase("comprehensive")}>
                      Purchase Comprehensive Audit · $59
                    </button>
                    <button className="rounded-lg border border-neutral-600 px-4 py-2" disabled={busy} onClick={() => void start("comprehensive")}>
                      Use subscription allowance
                    </button>
                  </>}
                  {ownerTestAccess && <button className="rounded-lg border border-cyan-500 px-4 py-2" disabled={busy} onClick={() => void start("comprehensive", true)}>Run Comprehensive test</button>}
                </>
              ) : (
                <button className={button} disabled={busy} onClick={() => {
                  try {
                    sessionStorage.setItem("mr-audit-urls", JSON.stringify(urls));
                    sessionStorage.setItem("mr-audit-contexts", JSON.stringify(contexts));
                    sessionStorage.setItem("mr-audit-signin-comprehensive", "true");
                  } catch {}
                  window.location.assign("/login?next=%2Faudit");
                }}>Reader Side Comprehensive Audit · $59</button>
              )}
              {checkout && paidKind !== "mini" && (
                <button
                  className="rounded-full bg-sky-300 px-6 py-3 font-bold text-slate-950 hover:bg-sky-200 disabled:opacity-40"
                  disabled={busy || accountLoading || !signedIn}
                  onClick={() => void start(paidKind)}
                >
                  Start {checkout.startsWith("gift_") ? "gifted" : "purchased"}{" "}
                  {paidKind === "readiness"
                    ? "Reader Side AI Answer Readiness"
                    : "Comprehensive Audit"}
                </button>
              )}
            </div>
            <p className="mt-2 text-sm text-neutral-300">Up to five pages. A clear plan for what to improve first.</p>
            <details className="mt-3 text-sm text-neutral-400">
              <summary className="cursor-pointer">Audit and subscription details</summary>
              <p className="mt-2">Includes individual page assessments, cross-page synthesis and prioritised remedies. One unused $5 Discovery Audit credit reduces the price to $54, even for a different site. A completed Discovery Audit’s homepage evidence and findings carry forward when the homepage matches. Subscribers receive one comprehensive audit per billing period, with no rollover. Failed runs do not consume the allowance.</p>
            </details>
            </div>}
          </div>
        </section>
        {purchases.some((p) => p.entitlement_key !== (checkout?.startsWith("gift_") ? `gift:${checkout.slice(5)}` : `checkout:${checkout}`)) && (
          <section className="space-y-3">
            <h2 className="text-xl font-semibold">
              Assessments ready to use
            </h2>
            {purchases.filter((p) => p.entitlement_key !== (checkout?.startsWith("gift_") ? `gift:${checkout.slice(5)}` : `checkout:${checkout}`)).map((p) => (
              <button
                key={p.entitlement_key}
                className="mr-3 rounded-lg border border-sky-700 px-4 py-2"
                disabled={busy}
                onClick={() => {
                  setCheckout(p.entitlement_key.startsWith("gift:") ? `gift_${p.entitlement_key.slice(5)}` : p.entitlement_key.slice(9));
                  setPaidKind(p.kind);
                  if (p.kind === "comprehensive") setShowComprehensive(true);
                  setParentId(p.parent_id);
                  setError(
                    "Assessment selected. Check your URLs, then select Start audit above.",
                  );
                }}
              >
                Select {p.kind === "mini" ? "Discovery" : p.kind === "comprehensive" ? "Comprehensive Audit" : "AI Answer Readiness"}
              </button>
            ))}
          </section>
        )}
        {error && (
          <p
            role="alert"
            className="rounded-lg border border-amber-700 p-4 text-amber-200"
          >
            {error}
          </p>
        )}
        {job && (
          <section ref={reportRef} className="scroll-mt-6 space-y-6">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <h2 className="text-2xl font-semibold">
                {job.kind === "mini"
                  ? "Reader Discovery Audit"
                  : job.kind === "readiness"
                    ? "Reader Side AI Answer Readiness"
                    : "Reader Side Comprehensive Audit"}
              </h2>
              <span role="status" className="text-sm text-neutral-400">
                {progressKind ? "Working on your review…" : job.status}
              </span>
            </div>
            <p className="break-all text-xl font-bold text-[#eeeae0]">{job.urls[0]}</p>
            {job.status === "completed" && job.kind !== "readiness" && <VisualEvidence key={job.id} job={job} />}
            {job.failure && (
              <p className="text-amber-200">
                {job.failure === "The audit did not meet the evidence contract."
                  ? "This audit could not be completed because some of its evidence could not be verified."
                  : job.failure === "The audit response was incomplete."
                    ? "This audit could not be completed because the analysis was interrupted before it finished."
                    : job.failure} Your entitlement has not been consumed.
              </p>
            )}
            {job.status === "completed" && job.result && (
              <div className="flex flex-wrap gap-3">
                <button
                  className="rounded-lg border border-neutral-600 px-4 py-2"
                  onClick={() => exportReport("html")}
                >
                  Print or save as PDF
                </button>
                <button
                  className="rounded-lg border border-neutral-600 px-4 py-2"
                  onClick={() => exportReport("markdown")}
                >
                  Download Markdown
                </button>
              </div>
            )}
            {job.status !== "completed" && !busy && job.attempts < 2 && (
              <button className={button} onClick={() => void run(job)}>
                Resume from saved progress
              </button>
            )}
            {job.result && (
              <div className="rounded-xl border border-sky-700 p-5">
                <h3 className="font-semibold">Improve the whole page</h3>
                <p className="my-2 text-sm text-neutral-300">When findings affect the overall narrative, work with them together while preserving what already works. Choose a saved page to bring its audit guidance into the subscription editor.</p>
                <div className="flex flex-wrap gap-3">{job.urls.map((url, i) => <a key={url} className="text-sky-300 underline" href={`/audit/${job.id}/remediate?page=${i}`}>Improve page {i + 1}</a>)}</div>
              </div>
            )}
            {job.result && (
              <Report
                report={job.result}
                job={job}
              />
            )}{" "}
            {job.reports.map((r, i) => (
              <details
                key={i}
                className="rounded-xl border border-neutral-800 p-5"
              >
                <summary className="cursor-pointer font-semibold">
                  Page {i + 1}{i === 0 && job.source_audit_id ? " · homepage mini carried forward" : ""} · {job.urls[i]}
                </summary>
                <div className="mt-5">
                  <Report
                    report={r}
                    job={job}
                    reportPage={i}
                  />
                </div>
              </details>
            ))}
            {job.status === "completed" && job.kind === "mini" && <aside className="rounded-xl border border-[#dbfb71]/40 bg-[#dbfb71]/5 p-5"><h3 className="font-semibold text-[#dbfb71]">Ready to look beyond the homepage?</h3><p className="my-3 text-sm text-neutral-300">Choose up to four more pages and discover how they work together. Your eligible $5 Discovery credit is applied at checkout.</p><button className={button} onClick={() => { setUrls([job.urls[0]]); setContexts([job.page_contexts?.[0] || ""]); setShowComprehensive(true); requestAnimationFrame(() => comprehensiveRef.current?.scrollIntoView({ behavior: "smooth", block: "start" })); }}>Explore the Comprehensive Audit</button></aside>}
          </section>
        )}
        <section>
          <h2 className="text-xl font-semibold">Saved audits</h2>
          <p className="mt-2 text-sm text-neutral-400">
            Your reports are saved automatically. Open one to download a copy; reopening it does not run another analysis.
            {!accountLoading && !signedIn &&
              " Sign in to retain audits in your account; anonymous access depends on this browser's cookie."}
          </p>
          <ul className="mt-4 space-y-2">
            {audits.filter((a) => !a.archived_at).map((a) => (
              <li key={a.id} className="flex items-center gap-2">
                <button
                  disabled={busy}
                  onClick={() => {
                    setJob(a);
                    if (a.status === "completed") void api(`/api/audit/${a.id}`).catch(() => {});
                    setError("");
                    requestAnimationFrame(() => reportRef.current?.scrollIntoView({ behavior: "smooth", block: "start" }));
                  }}
                  className="group flex w-full items-center justify-between gap-4 rounded-lg border border-neutral-700 p-4 text-left transition hover:border-[#dbfb71] hover:bg-[#dbfb71]/5 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#dbfb71] disabled:opacity-40"
                >
                  <span className="min-w-0"><span className="block break-all">{a.urls[0]}</span>
                  <span className="mt-1 block text-sm text-neutral-400">
                    {a.kind === "mini" ? "Reader Discovery Audit" : a.kind === "comprehensive" ? "Reader Side Comprehensive Audit" : "Reader Side AI Answer Readiness"} · {a.status} ·{" "}
                    {new Date(a.created_at).toLocaleDateString()}
                  </span></span>
                  <span aria-hidden="true" className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-[#dbfb71] text-xl font-bold text-[#15170e] transition group-hover:bg-white">→</span>
                </button>
                {signedIn && <button type="button" disabled={busy || a.status === "running" || a.status === "queued"} aria-label={`Remove ${a.urls[0]} from saved audits`} title="Move to recently removed" onClick={() => void setArchived(a, true)} className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full border border-neutral-600 text-neutral-300 transition hover:border-red-400 hover:text-red-300 disabled:opacity-40">×</button>}
              </li>
            ))}
          </ul>
          {audits.some((a) => a.archived_at) && <details className="mt-5 text-sm text-neutral-400">
            <summary className="cursor-pointer">Recently removed · {audits.filter((a) => a.archived_at).length}</summary>
            <p className="mt-2">Removed audits can be restored. Their saved evidence and credits remain available.</p>
            <ul className="mt-3 space-y-2">{audits.filter((a) => a.archived_at).map((a) => <li key={a.id} className="flex items-center justify-between gap-4 rounded-lg border border-neutral-700 p-3"><span className="break-all">{a.urls[0]} · {a.kind === "mini" ? "Discovery" : a.kind === "comprehensive" ? "Comprehensive" : "AI Answer Readiness"}</span><button type="button" onClick={() => void setArchived(a, false)} className="shrink-0 text-[#dbfb71] underline">Restore</button></li>)}</ul>
          </details>}
        </section>
      </div>
    </main>
  );
}
