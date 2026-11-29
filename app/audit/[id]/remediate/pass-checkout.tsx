"use client";
import { useState } from "react";

export function PassCheckout({ resumeTarget }: { resumeTarget: string }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  async function start() {
    setBusy(true); setError("");
    try {
      const response = await fetch("/api/audit/pass-checkout", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ resumeTarget }) });
      const data = await response.json();
      if (!response.ok || !data.url) throw new Error(data.error || "Could not open pass checkout.");
      window.location.assign(data.url);
    } catch (cause) { setError(cause instanceof Error ? cause.message : "Could not open pass checkout."); setBusy(false); }
  }
  return <div><button type="button" disabled={busy} onClick={start} className="rounded-lg border border-sky-400 px-4 py-2 text-sky-200 disabled:opacity-50">{busy ? "Opening checkout…" : "Get a 48-Hour Pass"}</button><p className="mt-2 text-sm text-neutral-400">48 hours · up to 10 analyses. Rewrites don&apos;t count as analyses.</p>{error && <p role="alert" className="mt-2 text-amber-200">{error}</p>}</div>;
}
