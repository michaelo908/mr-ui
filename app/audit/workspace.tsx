"use client";
import { useEffect, useRef, useState } from "react";
import type {
  AuditJob,
  AuditKind,
  AuditReport,
  AuditSource,
} from "@/lib/audit/contracts";
import { createClient } from "@/lib/supabase/client";
import { normalizeUrls } from "@/lib/audit/contracts";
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
function Report({
  report,
  job,
  onSource,
  reportPage,
}: {
  report: AuditReport;
  job: AuditJob;
  onSource: (index: number) => void;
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
                  <button
                    className="text-sky-300 underline"
                    onClick={() => onSource(e.page - 1)}
                  >
                    Page {e.page}
                    {e.viewport ? ` · viewport ${e.viewport}` : ""} · inspect
                    saved evidence
                  </button>
                </blockquote>
              ))}
            </div>
            <a
              className="mt-4 inline-block text-sky-300 underline"
              href={`/audit/${job.id}/remediate?page=${f.evidence[0].page - 1}&finding=${i}&report=${reportPage === undefined ? "summary" : reportPage}`}
            >
              Work on this finding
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
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [source, setSource] = useState<AuditSource | null>(null);
  const [checkout, setCheckout] = useState<string | null>(null);
  const [paidKind, setPaidKind] = useState<AuditKind>("comprehensive");
  const [parentId, setParentId] = useState<string | null>(null);
  const running = useRef(false);
  const starting = useRef(false);
  async function refresh() {
    const data = await api("/api/audit");
    setAudits(data.audits);
    setSignedIn(data.signedIn);
    setPurchases(data.purchases || []);
  }
  useEffect(() => {
    const q = new URLSearchParams(window.location.search);
    setCheckout(q.get("checkout"));
    setPaidKind(q.get("kind") === "mini" ? "mini" : q.get("kind") === "readiness" ? "readiness" : "comprehensive");
    setParentId(q.get("parent"));
    try {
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
      .catch((e) => setError(e.message))
      .finally(() => setAccountLoading(false));
  }, []);
  async function run(initial: AuditJob) {
    if (running.current) return;
    running.current = true;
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
    } catch (e) {
      setError(
        e instanceof Error
          ? e.message
          : "Processing interrupted. Your progress is saved.",
      );
    } finally {
      running.current = false;
      setBusy(false);
    }
  }
  async function start(kind: AuditKind) {
    if (starting.current || running.current) return;
    starting.current = true;
    setError("");
    setBusy(true);
    try {
      const selectedUrls = kind === "mini" ? [urls[0]] : urls;
      const data = await api("/api/audit", {
        id: crypto.randomUUID(),
        kind,
        urls: selectedUrls,
        contexts: selectedUrls.map((_, index) => contexts[index] || ""),
        checkout: kind === paidKind ? checkout : null,
        parentId,
      });
      setJob(data.audit);
      await run(data.audit);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not start audit.");
    } finally {
      starting.current = false;
      setBusy(false);
    }
  }
  async function purchase(kind: AuditKind, parent?: string) {
    setError("");
    setBusy(true);
    try {
      if (kind !== "readiness") normalizeUrls(kind === "mini" ? [urls[0]] : urls, kind);
      sessionStorage.setItem("mr-audit-urls", JSON.stringify(urls));
      sessionStorage.setItem(
        "mr-audit-contexts",
        JSON.stringify(urls.map((_, index) => contexts[index] || "")),
      );
      const data = await api("/api/audit/checkout", {
        kind,
        parentId: parent,
        requestId: crypto.randomUUID(),
      });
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
  async function inspect(index: number) {
    try {
      const data = await api(`/api/audit/${job!.id}/source?page=${index}`);
      setSource(data.source);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Source unavailable.");
    }
  }
  function exportReport(format: "markdown" | "html") {
    if (!job) return;
    const href = `/api/audit/${job.id}/export?format=${format}`;
    if (format === "html") window.open(href, "_blank", "noopener,noreferrer");
    else window.location.assign(href);
  }
  return (
    <main className="min-h-screen bg-[#151813] px-5 py-10 text-[#eeeae0]">
      <div className="mx-auto max-w-5xl space-y-10">
        <header className="relative isolate overflow-hidden border-b border-[#666e59] pb-12">
          <div aria-hidden="true" className="pointer-events-none absolute inset-0 -z-10 bg-[linear-gradient(90deg,#151813_0%,rgba(21,24,19,0.96)_30%,rgba(21,24,19,0.25)_78%),url('/reader-side-discovery.png')] bg-cover bg-[center_right]" />
          <a href="/workbench" className="text-sm text-neutral-400 underline">
            ← Multirrupt editor
          </a>
          <p className="mt-12 text-xs uppercase tracking-[.3em] text-[#dbfb71]">
            Reader Side · Audit / 01 · Staging
          </p>
          <h1 className="mt-5 max-w-3xl font-serif text-5xl leading-[.98] tracking-tight sm:text-7xl">
            Your website, <span className="italic text-[#dbfb71]">from the reader’s side.</span>
          </h1>
          <p className="mt-7 max-w-2xl text-xl font-bold leading-relaxed text-[#f2eee5]">
            Examine how your pages build understanding, trust and a clear way
            forward. Start with the US$5 Reader Discovery Audit, or select up to five
            pages for a Reader Side Comprehensive Audit.
          </p>
          <p className="mt-9 text-xs uppercase tracking-[.2em] text-[#aeb6a4]">Powered by <span className="font-bold text-[#eeeae0]">Multirrupt</span></p>
        </header>
        <section className="border border-[#59604e] bg-[#1d211a] p-6 sm:p-8">
          <p className="mb-3 text-xs uppercase tracking-[.25em] text-[#dbfb71]">Begin here / 01</p>
          <h2 className="font-serif text-3xl">Your selected pages</h2>
          <p className="mt-2 text-sm text-neutral-400">
            Start with your main page, then click “Find pages on this site”.
          </p>
          <div className="my-5 space-y-3">
            {urls.map((u, i) => (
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
                <details className="mt-3 text-neutral-400">
                  <summary className="cursor-pointer">Add reader context <span className="text-neutral-500">(optional)</span>{contexts[i] ? " · added" : ""}</summary>
                  <label htmlFor={`audit-context-${i}`} className="mt-3 block">
                    What should this page help its reader understand, feel, or do?
                  </label>
                  <textarea
                    id={`audit-context-${i}`}
                    value={contexts[i] || ""}
                    onChange={(e) =>
                      setContexts((v) =>
                        v.map((x, n) => (n === i ? e.target.value : x)),
                      )
                    }
                    maxLength={1200}
                    disabled={busy}
                    placeholder="For example: reassure an existing customer, introduce a high-consideration offer, or invite a warm reader to apply."
                    className="mt-1 block min-h-24 w-full rounded-lg border border-neutral-600 bg-neutral-900 p-3"
                  />
                </details>
              </div>
            ))}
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
          <p className="mb-4 max-w-2xl text-lg font-medium leading-relaxed text-[#f2eee5]">
            See your homepage through your readers’ eyes — what draws them in, what might hold them back, and what to do next.
          </p>
          <div className="flex flex-wrap gap-3">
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
            <button
              className={button}
              disabled={busy || accountLoading || !/^(?:https?:\/\/)?[^/:\s]+(?=[:/?#]|$)/i.test(urls[0]) || /^https?:\/\/$/i.test(urls[0].trim())}
              onClick={() => signedIn ? void purchase("mini") : window.location.assign("/login?next=%2Faudit")}
            >
              Reader Discovery Audit · US$5
            </button>
          </div>
          <p className="mt-3 text-sm text-neutral-300">Three practical findings. Just US$5 — credited toward a Reader Side Comprehensive Audit if you decide to go further.</p>
          <details className="mt-3 text-sm text-neutral-400">
            <summary className="cursor-pointer">What’s included and how the credit works</summary>
            <p className="mt-2">Your Discovery Audit includes a summary, seven-dimension reader profile, three evidence-backed findings and tailored Beyond the Homepage guidance. One US$5 credit can be applied to a comprehensive audit, even for a different site; credits do not stack. When the homepage matches, your saved evidence and findings carry forward.</p>
          </details>
          <div className="mt-6 border-t border-neutral-800 pt-5">
            <div className="flex flex-wrap gap-3">
              {accountLoading ? (
                <p className="text-sm text-neutral-400" role="status">Checking your account and saved audits…</p>
              ) : signedIn ? (
                <>
                  <button
                    className={button}
                    disabled={busy}
                    onClick={() => void purchase("comprehensive")}
                  >
                    Reader Side Comprehensive Audit · US$59
                  </button>
                  <button
                    className="rounded-lg border border-neutral-600 px-4 py-2"
                    disabled={busy}
                    onClick={() => void start("comprehensive")}
                  >
                    Use subscription allowance
                  </button>
                </>
              ) : (
                <a className={button} href="/login?next=%2Faudit">
                  Reader Side Comprehensive Audit · US$59
                </a>
              )}
              {checkout && (
                <button
                  className={button}
                  disabled={busy}
                  onClick={() => void start(paidKind)}
                >
                  Start purchased{" "}
                  {paidKind === "readiness"
                    ? "Reader Side AI Answer Readiness"
                    : "audit"}
                </button>
              )}
            </div>
            <p className="mt-4 max-w-2xl text-lg font-medium leading-relaxed text-[#f2eee5]">
              See how your pages work together — and discover what will make the whole journey clearer and more compelling.
            </p>
            <p className="mt-2 text-sm text-neutral-300">Up to five pages. A clear plan for what to improve first.</p>
            <details className="mt-3 text-sm text-neutral-400">
              <summary className="cursor-pointer">Audit and subscription details</summary>
              <p className="mt-2">Includes individual page assessments, cross-page synthesis and prioritised remedies. One unused US$5 Discovery Audit credit reduces the price to US$54, even for a different site. A completed Discovery Audit’s homepage evidence and findings carry forward when the homepage matches. Subscribers receive one comprehensive audit per billing period, with no rollover. Failed runs do not consume the allowance.</p>
            </details>
          </div>
        </section>
        {purchases.length > 0 && (
          <section className="space-y-3">
            <h2 className="text-xl font-semibold">
              Purchased assessments ready to use
            </h2>
            {purchases.map((p) => (
              <button
                key={p.entitlement_key}
                className="mr-3 rounded-lg border border-sky-700 px-4 py-2"
                disabled={busy}
                onClick={() => {
                  setCheckout(p.entitlement_key.slice(9));
                  setPaidKind(p.kind);
                  setParentId(p.parent_id);
                  setError(
                    "Purchase selected. Check your URLs, then select Start purchased audit above.",
                  );
                }}
              >
                Select purchased {p.kind}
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
                {busy ? `Processing · ${job.step} steps saved` : job.status}
              </span>
            </div>
            <p className="break-all text-xl font-bold text-[#eeeae0]">{job.urls[0]}</p>
            {job.failure && (
              <p className="text-amber-200">
                {job.failure} Your entitlement has not been consumed.
              </p>
            )}
            {job.status === "completed" && job.result && (
              <div className="flex flex-wrap gap-3">
                <button
                  className="rounded-lg border border-neutral-600 px-4 py-2"
                  onClick={() => exportReport("html")}
                >
                  Print / Save PDF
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
                <h3 className="font-semibold">Work on the whole page</h3>
                <p className="my-2 text-sm text-neutral-300">When findings affect the overall narrative, work with them together while preserving what already works. Choose a saved page to bring its audit guidance into the subscription editor.</p>
                <div className="flex flex-wrap gap-3">{job.urls.map((url, i) => <a key={url} className="text-sky-300 underline" href={`/audit/${job.id}/remediate?page=${i}`}>Work on page {i + 1}</a>)}</div>
              </div>
            )}
            {job.result && (
              <Report
                report={job.result}
                job={job}
                onSource={(i) => void inspect(i)}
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
                    onSource={(n) => void inspect(n)}
                    reportPage={i}
                  />
                </div>
              </details>
            ))}
            {job.status === "completed" && job.kind === "comprehensive" && (
              <aside className="rounded-xl border border-neutral-700 p-5">
                <h3 className="font-semibold">Reader Side AI Answer Readiness · US$29</h3>
                <p className="my-3 text-sm text-neutral-300">
                  Assess accessibility, semantic clarity, answer sufficiency,
                  contextual independence, evidential authority and semantic
                  consistency using these saved pages. No ranking or inclusion
                  guarantees.
                </p>
                <button
                  className={button}
                  disabled={busy}
                  onClick={() => void purchase("readiness", job.id)}
                >
                  Add Reader Side AI Answer Readiness
                </button>
              </aside>
            )}
          </section>
        )}
        {source && (
          <section className="rounded-xl border border-sky-800 p-5">
            <div className="flex justify-between gap-3">
              <h2 className="font-semibold">Saved source · {source.title}</h2>
              <button onClick={() => setSource(null)}>Close</button>
            </div>
            <p className="my-2 break-all text-sm text-neutral-400">
              {source.finalUrl} · captured{" "}
              {new Date(source.capturedAt).toLocaleString()}
            </p>
            <details>
              <summary className="cursor-pointer">Supporting text</summary>
              <pre className="mt-3 max-h-96 overflow-auto whitespace-pre-wrap text-sm">
                {source.text}
                {source.technicalEvidence ? `\n\n${source.technicalEvidence}` : ""}
              </pre>
            </details>
            <div className="mt-4 grid gap-4 sm:grid-cols-2">
              {source.images.map((url, i) => (
                <figure key={i}>
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img
                    src={url}
                    alt={`Saved viewport ${i + 1}`}
                    className="w-full rounded"
                  />
                  <figcaption className="text-sm text-neutral-400">
                    {source.imageOffsets ? `Selected view ${i + 1} · starts ${source.imageOffsets[i]} pixels from the top` : `Viewport ${i + 1}`}
                  </figcaption>
                </figure>
              ))}
            </div>
          </section>
        )}
        <section>
          <h2 className="text-xl font-semibold">Saved audits</h2>
          <p className="mt-2 text-sm text-neutral-400">
            Reopening a completed report does not run another analysis.
            {!accountLoading && !signedIn &&
              " Sign in to retain audits in your account; anonymous access depends on this browser's cookie."}
          </p>
          <ul className="mt-4 space-y-2">
            {audits.map((a) => (
              <li key={a.id}>
                <button
                  disabled={busy}
                  onClick={() => {
                    setJob(a);
                    setSource(null);
                    setError("");
                    requestAnimationFrame(() => reportRef.current?.scrollIntoView({ behavior: "smooth", block: "start" }));
                  }}
                  className="w-full rounded-lg border border-neutral-800 p-4 text-left"
                >
                  <span className="break-all">{a.urls[0]}</span>
                  <span className="mt-1 block text-sm text-neutral-400">
                    {a.kind === "mini" ? "Reader Discovery Audit" : a.kind === "comprehensive" ? "Reader Side Comprehensive Audit" : "Reader Side AI Answer Readiness"} · {a.status} ·{" "}
                    {new Date(a.created_at).toLocaleDateString()}
                  </span>
                </button>
              </li>
            ))}
          </ul>
        </section>
      </div>
    </main>
  );
}
