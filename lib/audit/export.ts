import type { AuditJob, AuditReport } from "./contracts";

function title(job: AuditJob) {
  return job.kind === "mini"
    ? "Reader Discovery Audit"
    : job.kind === "readiness"
      ? "Reader Side AI Answer Readiness"
      : "Reader Side Comprehensive Audit";
}
function reportMarkdown(report: AuditReport, heading: string) {
  return [
    `## ${heading}`,
    "",
    report.summary,
    "",
    "### Reader profile",
    "",
    ...report.profile.flatMap((item) => [
      `- **${item.dimension} — ${item.level}:** ${item.rationale}`,
    ]),
    "",
    "### Findings and remedies",
    "",
    ...report.findings.flatMap((finding, index) => [
      `#### ${index + 1}. ${finding.title}`,
      "",
      `**Consequence:** ${finding.consequence}`,
      "",
      `**Remedy:** ${finding.remedy}`,
      "",
      `**Why this priority:** ${finding.priority}`,
      "",
      ...finding.evidence.flatMap((evidence) =>
        evidence.quote
          ? [`> ${evidence.quote}`, "", `Page ${evidence.page}${evidence.viewport ? ` · viewport ${evidence.viewport}` : ""}`, ""]
          : [`Page ${evidence.page}${evidence.viewport ? ` · viewport ${evidence.viewport}` : ""}`, ""],
      ),
    ]),
    ...(report.beyond_homepage
      ? ["### Beyond the Homepage", "", report.beyond_homepage, ""]
      : []),
    "### Evidence and coverage limits",
    "",
    ...report.limitations.map((limit) => `- ${limit}`),
  ].join("\n");
}
export function auditMarkdown(job: AuditJob) {
  const sections = [
    "# Reader Side Audit",
    "",
    "*Powered by Multirrupt*",
    "",
    `**Assessment:** ${title(job)}`,
    `**Saved:** ${new Date(job.created_at).toISOString()}`,
    "",
    "## Selected pages",
    "",
    ...job.urls.map((url, index) => `${index + 1}. ${url}`),
    "",
  ];
  if (job.result) sections.push(reportMarkdown(job.result, "Assessment report"));
  job.reports.forEach((report, index) =>
    sections.push("", reportMarkdown(report, `Page ${index + 1} assessment`)),
  );
  return `${sections.join("\n").trim()}\n`;
}
function escapeHtml(value: string) {
  return value.replace(/[&<>"']/g, (character) => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#39;",
  })[character]!);
}
export function auditHtml(job: AuditJob) {
  const e = escapeHtml;
  const report = (r: AuditReport, heading: string) => `<section><h2>${e(heading)}</h2><p>${e(r.summary)}</p><h3>Reader profile</h3><dl>${r.profile.map(p => `<dt>${e(p.dimension)} — ${e(p.level)}</dt><dd>${e(p.rationale)}</dd>`).join("")}</dl><h3>Findings and remedies</h3>${r.findings.map((f, i) => `<article><h4>${i + 1}. ${e(f.title)}</h4><p><strong>Consequence:</strong> ${e(f.consequence)}</p><p><strong>Remedy:</strong> ${e(f.remedy)}</p><p><strong>Why this priority:</strong> ${e(f.priority)}</p>${f.evidence.map(v => `<blockquote>${v.quote ? `<p>${e(v.quote)}</p>` : ""}<small>Page ${v.page}${v.viewport ? ` · viewport ${v.viewport}` : ""}</small></blockquote>`).join("")}</article>`).join("")}${r.beyond_homepage ? `<h3>Beyond the Homepage</h3><p>${e(r.beyond_homepage)}</p>` : ""}<h3>Evidence and coverage limits</h3><ul>${r.limitations.map(l => `<li>${e(l)}</li>`).join("")}</ul></section>`;
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${e(title(job))} · Multirrupt</title><style>body{font:16px/1.55 ui-sans-serif,system-ui,sans-serif;color:#172033;max-width:900px;margin:0 auto;padding:48px 28px}h1,h2,h3,h4{line-height:1.25}h2{margin-top:2em}dt{font-weight:700;margin-top:1em}dd{margin-left:0}article{margin:2em 0}blockquote{border-left:3px solid #aab6c5;margin:1em 0;padding:.1em 1em;color:#425067}button{position:fixed;right:24px;top:20px;border:0;border-radius:8px;padding:10px 14px;background:#172033;color:white;font-weight:600;cursor:pointer}@media print{body{padding:0;max-width:none}button{display:none}h2,h3,h4{break-after:avoid}blockquote{break-inside:avoid}}</style></head><body><button onclick="window.print()">Print / Save PDF</button><p class="signature">Powered by Multirrupt</p><h1>Reader Side Audit</h1><p><strong>Assessment:</strong> ${e(title(job))}<br><strong>Saved:</strong> ${e(new Date(job.created_at).toISOString())}</p><h2>Selected pages</h2><ol>${job.urls.map(u => `<li>${e(u)}</li>`).join("")}</ol>${job.result ? report(job.result, "Assessment report") : ""}${job.reports.map((r, i) => report(r, `Page ${i + 1} assessment`)).join("")}</body></html>`;
}
