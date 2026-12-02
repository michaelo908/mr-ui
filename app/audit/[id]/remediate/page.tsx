import { notFound, redirect } from "next/navigation";
import GravitasApp from "@/components/GravitasApp";
import { authenticatedLifecycle } from "@/lib/lifecycle-server";
import { canWorkOnAudit } from "@/lib/audit/editor-access";
import { splitPageContext } from "@/lib/audit/contracts";
import { PassCheckout } from "./pass-checkout";
import { PassActivation } from "./pass-activation";
import { stripe } from "@/lib/supabase/stripe";
import {
  auditSignal,
  getSource,
  ownedAudit,
  requireAuditEnvironment,
} from "@/lib/audit/server";
export const dynamic = "force-dynamic";
export default async function Remediate({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ page?: string; finding?: string; report?: string; pass_checkout?: string }>;
}) {
  let live: boolean;
  try {
    live = requireAuditEnvironment();
  } catch {
    notFound();
  }
  const { id } = await params;
  const query = await searchParams;
  const index = Number(query.page || 0);
  const findingNumber = query.finding === undefined ? null : Number(query.finding);
  const reportNumber = query.report === "summary" ? null : Number(query.report);
  const findingTarget = findingNumber !== null && Number.isInteger(findingNumber) && findingNumber >= 0 && (query.report === "summary" || (query.report !== undefined && Number.isInteger(reportNumber) && reportNumber! >= 0))
    ? `&finding=${findingNumber}&report=${query.report}` : "";
  const access = await authenticatedLifecycle();
  const pendingCheckout = /^cs_(?:test|live)_[A-Za-z0-9]+$/.test(query.pass_checkout || "") ? `&pass_checkout=${query.pass_checkout}` : "";
  if (!access)
    redirect(
      `/login?next=${encodeURIComponent(`/audit/${id}/remediate?page=${index}${findingTarget}${pendingCheckout}`)}`,
    );
  const job = await ownedAudit(id);
  if (
    job.status !== "completed" ||
    job.user_id !== access.user.id ||
    !Number.isInteger(index) ||
    index < 0 ||
    index >= job.urls.length
  )
    notFound();
  if (!canWorkOnAudit(access.lifecycle.state, process.env.DAY_PASS_ANALYSIS_LIMIT_ENABLED === "true") && pendingCheckout) {
    try {
      const checkout = await stripe.checkout.sessions.retrieve(query.pass_checkout!);
      if (checkout.livemode === live && checkout.payment_status === "paid" && checkout.client_reference_id === access.user.id && checkout.metadata?.reader_side_pass_owner === access.user.id) return <PassActivation />;
    } catch {
      return <main className="mx-auto max-w-2xl space-y-5 p-10 text-neutral-100"><h1 className="text-3xl font-semibold">Checking your pass</h1><p>We couldn&apos;t confirm your payment just now. Please refresh this page or contact support@multirrupt.ai before purchasing another pass.</p></main>;
    }
  }
  if (!canWorkOnAudit(access.lifecycle.state, process.env.DAY_PASS_ANALYSIS_LIMIT_ENABLED === "true"))
    return (
      <main className="mx-auto max-w-2xl space-y-6 p-10 text-neutral-100">
        <h1 className="text-3xl font-semibold">Put your audit into practice</h1>
        <p>
          To improve this page using the Multirrupt Narrative Intelligence Editor,
          {process.env.DAY_PASS_ANALYSIS_LIMIT_ENABLED === "true" ? " choose a 48-Hour Pass or a subscription." : " you’ll need a subscription."} After checkout, you&apos;ll return
          to your saved audit work and can get started.
        </p>
        {process.env.DAY_PASS_ANALYSIS_LIMIT_ENABLED === "true" && <PassCheckout resumeTarget={`/audit/${id}/remediate?page=${index}${findingTarget}`} />}
        <a className="block text-sky-300 underline" href={`/workbench?resumeTarget=${encodeURIComponent(`/audit/${id}/remediate?page=${index}${findingTarget}`)}`}>
          Continue to subscription
        </a>
        <a href="/audit" className="text-sky-300 underline">
          Return to Audit
        </a>
      </main>
    );
  const source = await getSource(job, index);
  const selectedReport = query.report === "summary" ? job.result : (reportNumber !== null ? job.reports[reportNumber!] : null);
  const selectedFinding = findingTarget && selectedReport?.findings[findingNumber!] || null;
  if (selectedFinding && !selectedFinding.evidence.some((e) => e.page === index + 1)) notFound();
  if (findingTarget && !selectedFinding) notFound();
  const pageContext = splitPageContext(job.page_contexts?.[index] || "");
  const context = JSON.stringify({
    methodology: "Reader Side Audit V1.0",
    page: index + 1,
    source_url: source.finalUrl,
    captured_at: source.capturedAt,
    declared_reader_context: pageContext.reader,
    owner_supplied_video_context: pageContext.video,
    work_focus: selectedFinding ? "Address the selected finding while preserving the coherence and strengths of the whole page." : "Consider the page as a whole, addressing interconnected findings together while preserving its strengths.",
    selected_finding: selectedFinding,
    individual: job.reports[index] || null,
    synthesis: job.result,
  });
  await auditSignal("audit.remediation_opened", job, { page: index + 1 });
  const pageReport = job.reports[index] || job.result;
  const guidance = {
    summary: pageReport?.summary || "",
    selectedFinding,
    findings: pageReport?.findings.filter((finding) =>
      finding.evidence.some((evidence) => evidence.page === index + 1),
    ) || [],
    readerContext: pageContext.reader,
  };
  return <GravitasApp auditHandoff={{ id: job.id, source, context, focus: selectedFinding?.title || null, guidance }} />;
}
