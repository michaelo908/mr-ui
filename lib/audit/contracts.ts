export const AUDIT_VERSION = "reader-side-1.0";
export const DIMENSIONS = [
  "Orientation",
  "Authority",
  "Continuity",
  "Dissonance",
  "Resonance",
  "Resolution",
  "Load",
] as const;
export const AI_DIMENSIONS = [
  "Accessibility",
  "Semantic Clarity",
  "Answer Sufficiency",
  "Contextual Independence",
  "Evidential Authority",
  "Semantic Consistency",
] as const;
export const LEVELS = [
  "Exceptional",
  "Effective",
  "Compromised",
  "Deficient",
  "Counterproductive",
  "Insufficient Evidence",
] as const;
export type AuditKind = "mini" | "comprehensive" | "readiness";
export type Finding = {
  title: string;
  evidence: { page: number; quote: string; viewport: number | null }[];
  consequence: string;
  remedy: string;
  priority: string;
};
export type AuditReport = {
  summary: string;
  profile: {
    dimension: string;
    level: (typeof LEVELS)[number];
    rationale: string;
  }[];
  findings: Finding[];
  beyond_homepage: string;
  limitations: string[];
};
export type AuditSource = {
  requestedUrl: string;
  finalUrl: string;
  title: string;
  text: string;
  images: string[];
  imageOffsets?: number[];
  capturedAt: string;
  technicalEvidence?: string;
  truncated: boolean;
  limitations: string[];
};
export type AuditJob = {
  id: string;
  user_id: string | null;
  anonymous_hash: string | null;
  kind: AuditKind;
  urls: string[];
  page_contexts: string[];
  status: "queued" | "running" | "failed" | "completed";
  step: number;
  reports: AuditReport[];
  result: AuditReport | null;
  failure: string | null;
  parent_id: string | null;
  source_audit_id: string | null;
  created_at: string;
  archived_at?: string | null;
  source_keys: string[];
  attempts: number;
  entitlement_key: string | null;
  spent_microusd: number;
};
export function matchingDiscoverySource(source: AuditJob, userId: string, homepage: string): string | null {
  if (source.user_id !== userId || source.kind !== "mini" || source.status !== "completed" || !source.result || !source.source_keys?.length)
    throw new Error("The saved Discovery Audit is temporarily unavailable. Please try again.");
  return source.urls[0] === homepage ? source.id : null;
}
export const BUDGETS = {
  mini: { input: 24000, output: 2500, reserve: 766000, viewports: 16 },
  comprehensive: {
    input: 150000,
    output: 32000,
    reserve: 6400000,
    viewports: 16,
  },
  readiness: { input: 45000, output: 8000, reserve: 2000000, viewports: 0 },
} as const;
export function normalizeUrls(values: unknown, kind: AuditKind): string[] {
  if (
    !Array.isArray(values) ||
    values.length < 1 ||
    values.length > (kind === "mini" ? 1 : 5)
  )
    throw new Error(
      "Enter the homepage and no more than four additional URLs.",
    );
  const urls = values.map((value) => {
    if (typeof value !== "string" || value.length > 2048)
      throw new Error("Invalid URL.");
    let u: URL;
    try {
      u = new URL(
        /^[a-z][a-z\d+.-]*:/i.test(value.trim())
          ? value.trim()
          : `https://${value.trim()}`,
      );
    } catch {
      throw new Error("Enter a valid address for each selected page, or remove any empty page.");
    }
    if (!["https:", "http:"].includes(u.protocol) || u.username || u.password)
      throw new Error("Only public HTTP and HTTPS pages are supported.");
    u.hash = "";
    return u.toString();
  });
  if (new Set(urls).size !== urls.length)
    throw new Error("Each URL must be different.");
  // The user identifies their homepage; localised homepages can have a path.
  return urls;
}
export const VIDEO_CONTEXT_MARKER = "\n\n[Owner-supplied video description or transcript]\n";
export function splitPageContext(value: string) {
  const index = value.indexOf(VIDEO_CONTEXT_MARKER);
  return index < 0 ? { reader: value, video: "" } : { reader: value.slice(0, index), video: value.slice(index + VIDEO_CONTEXT_MARKER.length) };
}
export function joinPageContext(reader: string, video: string) {
  return video ? `${reader}${VIDEO_CONTEXT_MARKER}${video}` : reader;
}
export function normalizePageContexts(values: unknown, urls: string[]) {
  if (!Array.isArray(values) || values.length !== urls.length)
    throw new Error("Add context for each selected page, or leave it blank.");
  return values.map((value) => {
    if (typeof value !== "string" || value.length > 12000)
      throw new Error("Page context is too long.");
    const { reader, video } = splitPageContext(value);
    if (reader.length > 1200 || video.length > 10000)
      throw new Error("Page context or video description is too long.");
    return joinPageContext(reader.trim(), video.trim());
  });
}
export function stageBudget(
  kind: AuditKind,
  _pageCount: number,
  synthesis: boolean,
) {
  if (kind === "mini") return { input: 24000, output: 2500 };
  if (kind === "readiness") return { input: 45000, output: 8000 };
  return synthesis
    ? { input: 30000, output: 7000 }
    : {
        input: 24000,
        output: 5000,
      };
}
