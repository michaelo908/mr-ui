import { notFound, redirect } from "next/navigation";
import GravitasApp from "@/components/GravitasApp";
import { authenticatedLifecycle } from "@/lib/lifecycle-server";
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
  searchParams: Promise<{ page?: string; finding?: string; report?: string }>;
}) {
  try {
    requireAuditEnvironment();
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
  if (!access)
    redirect(
      `/login?next=${encodeURIComponent(`/audit/${id}/remediate?page=${index}${findingTarget}`)}`,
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
  if (access.lifecycle.state !== "subscriber")
    return (
      <main className="mx-auto max-w-2xl space-y-6 p-10 text-neutral-100">
        <h1 className="text-3xl font-semibold">Put your audit into practice</h1>
        <p>
          Your saved audit and source context are ready. Remediation is included
          with an active Multirrupt subscription.
        </p>
        <a className="block text-sky-300 underline" href={`/workbench?resumeTarget=${encodeURIComponent(`/audit/${id}/remediate?page=${index}${findingTarget}`)}`}>
          Subscribe for US$97 to work on these recommendations
        </a>
        <p>After subscribing, you’ll return to this audit work.</p>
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
  const context = JSON.stringify({
    methodology: "Reader Side Audit V1.0",
    page: index + 1,
    source_url: source.finalUrl,
    captured_at: source.capturedAt,
    declared_reader_context: job.page_contexts?.[index] || "",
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
    readerContext: job.page_contexts?.[index] || "",
  };
  return <GravitasApp auditHandoff={{ id: job.id, source, context, focus: selectedFinding?.title || null, guidance }} />;
}
