"use client";

import { exceedsSourceTextLimit, SOURCE_TEXT_LIMIT_ERROR } from "@/lib/source-text-limit";
import { parseRecommendedAddition } from "@/lib/recommended-addition";

import { useCallback, useEffect, useMemo, useRef, useState, type SetStateAction } from "react";
import { useRouter } from "next/navigation";
import { createClient } from "@/lib/supabase/client";
import {
  CADENCE_OPTIONS,
  PRESERVE_DESCRIPTION,
  cadenceInstruction,
  type CadenceMode,
} from "@/lib/cadence";
import {
  getActiveSourceKey,
  getAnalysisRunKey,
  hasReadySource,
  hasCompletedAnalysis,
  isValidPublicHttpUrl,
} from "@/lib/graviton-runs";
import { GRAVITON_GUIDANCE } from "@/lib/graviton-guidance";
import { buildAnalysisInput } from "@/lib/gravitas-analysis-request";
import {
  buildRenderedUrlAnalysisInput,
  MAX_URL_VIEWPORTS,
  type SourceIdentity,
  type SourceImage,
  type UrlSource,
} from "@/lib/sources";
import {
  formatJumpInRemaining,
  getJumpInRemainingMs,
  isJumpInExpired,
  isJumpInResetEligible,
  JUMP_IN_DAY_PASS_URL,
  JUMP_IN_DURATION_MS,
  JUMP_IN_MAX_PASTED_WORDS,
  JUMP_IN_MAX_URL_VIEWPORTS,
  JUMP_IN_STORAGE_KEY,
  type JumpInSessionState,
} from "@/lib/jump-in";
import {
  shouldShowAnalysisEasterEgg,
  type AnalysisStatus,
} from "@/lib/analysis-personality";
import { createAnalysisRunCoordinator } from "@/lib/analysis-run-coordinator";
import {
  getVisualEvidenceImageByNumber,
  getVisualEvidenceImages,
  parseNarrativePerformance,
  type NarrativePerformanceLightboxContext,
  type NarrativePerformanceViewportLaunch,
} from "@/lib/narrative-performance";
import {
  parseLegacyReaderHold,
  parseReaderResponse,
  type ReaderResponse,
  type ReaderResponseIntensity,
} from "@/lib/reader-hold";
import ImageLightbox from "@/components/ImageLightbox";
import NarrativePerformancePanel from "@/components/NarrativePerformancePanel";
import { calculateEditorSummaryScrollTop } from "@/lib/report-scroll";
import {
  parseTextEvidenceBlocks,
  type TextEvidenceLaunch,
} from "@/lib/text-evidence";
import { emitSignal, initializeSignalIdentity, signalHeaders, toSignalIdentifier } from "@/lib/signals/client";
import { withGoogleAdsLinkReference } from "@/lib/google-ads-link";
import { jumpInPurchaseUrl } from "@/lib/signals/jump-in-purchase";
import { trackMetaEvent } from "@/lib/meta-pixel";
import type { SignalName } from "@/lib/signals/registry";
import type { AcquisitionFunnel } from "@/lib/acquisition-funnels";
import {
  canAutosaveWorkspace,
  createWorkspaceSnapshot,
  GRAVITAS_RESUME_MARKER_KEY,
  GRAVITAS_RESUME_TARGET,
  isValidResumeTarget,
  type GravitasMessageSnapshot,
  type GravitasRewriteSnapshot,
  type GravitasWorkspaceSnapshot,
  type WorkspaceHydrationState,
} from "@/lib/gravitas-workspace";
import {
  consumeWorkspaceSnapshot,
  deleteWorkspaceSnapshot,
  isStorageQuotaError,
  loadWorkspaceSnapshot,
  saveWorkspaceSnapshotSafely,
} from "@/lib/gravitas-workspace-store";
import {
  JUMP_IN_HANDOFF_VERSION,
  type JumpInHandoffImage,
  type JumpInHandoffPayload,
} from "@/lib/jump-in-handoff";
import {
  documentKindForFile,
  type UploadedDocument,
} from "@/lib/document-upload";
import {
  activeWorkspaceFromPending,
  GRAVITAS_ACTIVE_WORKSPACE_VERSION,
  type GravitasActiveWorkspace,
} from "@/lib/gravitas-active-workspace";
import {
  deleteActiveWorkspaceForUser,
  loadActiveWorkspaceForUser,
  promotePendingToActive,
  saveActiveWorkspaceSafely,
} from "@/lib/gravitas-active-workspace-store";
import { createRevisionedPersistenceCoordinator } from "@/lib/gravitas-persistence-coordinator";
import { MULTIRRUPT_BUILD, MULTIRRUPT_RELEASE } from "@/lib/multirrupt-version";
import { JUMP_IN_SAMPLES, type JumpInSampleId } from "@/lib/jump-in-samples";
import {
  alternateRewriteAnalysisContext,
  extractRewriteOrRaw,
  isRewriteCapableGraviton,
  isValidRewriteCandidate,
  removeStructuredRewrite,
  replaceStructuredRewrite,
} from "@/lib/graviton-rewrite";

type Msg = {
  role: "user" | "assistant";
  content: string;
  runId?: string;
  analysisStatus?: AnalysisStatus;
  sourceContent?: string;
  imageData?: string[];
  sourceImages?: SourceImage[];
  sourceIdentity?: SourceIdentity;
  sourceDocumentName?: string;
  graviton?: string;
  cadence?: CadenceMode;
  completedAt?: number;
  rewrites?: RewriteVariant[];
};
type CopyFormat = "email" | "word";
type RewriteVariant = GravitasRewriteSnapshot;

type TelemetrySeed = {
  dateKey: string;
  analysesStart: number;
  rewritesStart: number;
  analysesPerMinute: number;
  rewritesPerMinute: number;
};

type ContentNode =
  | { type: "heading"; level: number; text: string; key: string }
  | { type: "hr"; key: string }
  | { type: "quote"; lines: string[]; key: string }
  | { type: "list"; items: string[]; key: string }
  | { type: "para"; text: string; key: string }
  | { type: "spacer"; key: string };

type BrowserSaveFileHandle = {
  createWritable: () => Promise<{
    write: (data: Blob) => Promise<void>;
    close: () => Promise<void>;
  }>;
};

type BrowserSaveWindow = Window & {
  showSaveFilePicker?: (options: {
    suggestedName: string;
    types: Array<{
      description: string;
      accept: Record<string, string[]>;
    }>;
  }) => Promise<BrowserSaveFileHandle>;
};

const THINKING_TOKEN = "__MR_THINKING__";
const MR_GOLD = "#C6A75A";
const TELEMETRY_LAUNCH_DATE = "2026-03-15";
const TELEMETRY_STORAGE_KEY = "gravitasTelemetrySeedV1";
const HOMEPAGE_JUMP_IN_RESUME_TARGET = GRAVITAS_RESUME_TARGET;

function JumpInWelcome({ funnel, firstName }: { funnel?: AcquisitionFunnel; firstName?: string }) {
  const personalizedTitle = funnel
    ? `${firstName ? `${firstName}, ` : ""}${funnel.jumpInTitle}`
    : "Paste something that matters.";
  return (
    <div
      className="flex min-h-[420px] items-center justify-center px-4 py-10 text-center sm:min-h-[500px] sm:px-10"
      aria-label="How to begin your Multirrupt session"
    >
      <div className="w-full max-w-xl">
        <p className="jump-in-reveal jump-in-reveal-1 text-xs font-semibold uppercase tracking-[0.28em] text-[#C6A75A]">
          {funnel?.eyebrow ?? "Your message. Seen from the other side."}
        </p>

        <h2 className="jump-in-reveal jump-in-reveal-2 mt-5 text-3xl font-semibold tracking-tight text-neutral-100 sm:text-4xl">
          {personalizedTitle}
        </h2>

        <div className="jump-in-reveal jump-in-reveal-3 mt-7 space-y-2 text-lg leading-8 text-neutral-300">
          <p>Something you&apos;re about to send.</p>
          <p>Or something you just sent out.</p>
        </div>

        <p className="jump-in-reveal jump-in-reveal-4 mx-auto mt-7 max-w-lg text-sm leading-7 text-neutral-500 sm:text-base">
          An email, proposal, landing page, report, homepage, LinkedIn post,
          newsletter or sales page.
        </p>

        <div className="jump-in-reveal jump-in-reveal-5 mx-auto mt-8 max-w-lg border-y border-neutral-800 py-7">
          <p className="text-base leading-7 text-neutral-400">
            Multirrupt won&apos;t tell you what you wrote.
          </p>
          <p className="mt-2 text-xl font-medium leading-8 text-neutral-100">
            It will show you what your reader experiences.
          </p>
        </div>

        <p className="jump-in-reveal jump-in-reveal-6 mt-8 text-base font-semibold text-neutral-100">
          {funnel?.jumpInPrompt ?? "Paste it below. Then press Gravitate."}
        </p>
        <p className="jump-in-reveal jump-in-reveal-6 mt-2 text-xs text-neutral-600">
          Your 20-minute session begins after you sign in.
        </p>
      </div>

      <style jsx>{`
        .jump-in-reveal {
          opacity: 0;
          transform: translateY(10px);
          animation: jump-in-reveal 700ms cubic-bezier(0.22, 1, 0.36, 1)
            forwards;
        }

        .jump-in-reveal-1 {
          animation-delay: 120ms;
        }

        .jump-in-reveal-2 {
          animation-delay: 520ms;
        }

        .jump-in-reveal-3 {
          animation-delay: 1050ms;
        }

        .jump-in-reveal-4 {
          animation-delay: 1650ms;
        }

        .jump-in-reveal-5 {
          animation-delay: 2250ms;
        }

        .jump-in-reveal-6 {
          animation-delay: 2950ms;
        }

        @keyframes jump-in-reveal {
          to {
            opacity: 1;
            transform: translateY(0);
          }
        }

        @media (prefers-reduced-motion: reduce) {
          .jump-in-reveal {
            opacity: 1;
            transform: none;
            animation: none;
          }
        }
      `}</style>
    </div>
  );
}

function classNames(...parts: Array<string | false | null | undefined>) {
  return parts.filter(Boolean).join(" ");
}

function getSavedCopyFormat(): CopyFormat {
  if (typeof window === "undefined") return "email";
  const saved = window.localStorage.getItem("mr-copy-format");
  if (saved === "email" || saved === "word") {
    return saved;
  }
  return "email";
}

function makeRewriteLabel(index: number) {
  const letters = ["Version A", "Version B", "Version C"];
  return letters[index] || `Version ${index + 1}`;
}

function makeRewriteVariant(content: string, index: number): RewriteVariant {
  return {
    id: `${Date.now()}-${index}-${Math.random().toString(36).slice(2, 8)}`,
    label: makeRewriteLabel(index),
    content,
    copyFormat: getSavedCopyFormat(),
    generatedAt: Date.now(),
  };
}

function escapeHtml(text: string) {
  return text
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

function normalizeCopyText(text: string) {
  return text.replace(/\r\n/g, "\n").trim();
}

function stripInlineMarkdown(text: string) {
  return text
    .replace(/`([^`]+)`/g, "$1")
    .replace(/\*\*([\s\S]+?)\*\*/g, "$1")
    .replace(/\*([\s\S]+?)\*/g, "$1")
    .replace(/__([\s\S]+?)__/g, "$1")
    .replace(/_([\s\S]+?)_/g, "$1");
}

function formatForEmail(text: string) {
  return normalizeCopyText(text)
    .replace(/^#{1,6}\s+/gm, "")
    .replace(/^>\s?/gm, "")
    .replace(/^\s*[-•]\s+/gm, "• ")
    .replace(/\s*[—–]\s*/g, " - ")
    .replace(/−/g, "-")
    .replace(/[ \t]+\n/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim()
    .split("\n")
    .map((line) => stripInlineMarkdown(line))
    .join("\n")
    .trim();
}

function parseContentNodes(content: string): ContentNode[] {
  const lines = content.split(/\r?\n/);
  const nodes: ContentNode[] = [];
  let i = 0;

  const pushSpacerIfNeeded = () => {
    const prev = nodes[nodes.length - 1];
    if (prev && prev.type !== "spacer") {
      nodes.push({ type: "spacer", key: `s-${i}-${nodes.length}` });
    }
  };

  while (i < lines.length) {
    const line = lines[i] ?? "";
    const trimmed = line.trim();

    if (!trimmed) {
      pushSpacerIfNeeded();
      i++;
      continue;
    }

    const h = line.match(/^(#{1,6})\s+(.*)$/);
    if (h) {
      const level = h[1].length;
      const text = (h[2] ?? "").trim();
      nodes.push({ type: "heading", level, text, key: `h-${i}` });
      i++;
      continue;
    }

    if (/^(-{3,}|\*{3,})\s*$/.test(trimmed)) {
      nodes.push({ type: "hr", key: `hr-${i}` });
      i++;
      continue;
    }

    if (/^>\s?/.test(trimmed)) {
      const q: string[] = [];
      while (i < lines.length && /^>\s?/.test((lines[i] ?? "").trim())) {
        q.push((lines[i] ?? "").trim().replace(/^>\s?/, ""));
        i++;
      }
      nodes.push({ type: "quote", lines: q, key: `q-${i}-${q.length}` });
      continue;
    }

    if (/^(-|•)\s+/.test(trimmed)) {
      const items: string[] = [];
      while (i < lines.length && /^(-|•)\s+/.test((lines[i] ?? "").trim())) {
        items.push((lines[i] ?? "").trim().replace(/^(-|•)\s+/, ""));
        i++;
      }
      nodes.push({ type: "list", items, key: `ul-${i}-${items.length}` });
      continue;
    }

    const para: string[] = [];
    while (i < lines.length) {
      const l = lines[i] ?? "";
      const t = l.trim();
      if (!t) break;
      if (/^(#{1,6})\s+/.test(l)) break;
      if (/^(-{3,}|\*{3,})\s*$/.test(t)) break;
      if (/^>\s?/.test(t)) break;
      if (/^(-|•)\s+/.test(t)) break;
      para.push(l);
      i++;
    }
    nodes.push({
      type: "para",
      text: para.join("\n").trim(),
      key: `p-${i}-${para.length}`,
    });
  }

  return nodes;
}

function renderInlineHtml(text: string) {
  const tokens = text
    .split(/(`[^`]+`|\*\*[\s\S]+?\*\*|\*[^*]+\*)/g)
    .filter(Boolean);

  return tokens
    .map((token) => {
      const codeMatch = token.match(/^`([^`]+)`$/);
      if (codeMatch) {
        return `<code>${escapeHtml(codeMatch[1])}</code>`;
      }

      const boldMatch = token.match(/^\*\*([\s\S]+)\*\*$/);
      if (boldMatch) {
        return `<strong>${escapeHtml(boldMatch[1])}</strong>`;
      }

      const italicMatch = token.match(/^\*([\s\S]+)\*$/);
      if (italicMatch) {
        return `<em>${escapeHtml(italicMatch[1])}</em>`;
      }

      return escapeHtml(token);
    })
    .join("");
}

function buildWordHtml(text: string) {
  const nodes = parseContentNodes(text);

  return nodes
    .map((node) => {
      if (node.type === "spacer") {
        return `<div style="height: 12px;"></div>`;
      }

      if (node.type === "hr") {
        return `<hr>`;
      }

      if (node.type === "heading") {
        const level = Math.min(node.level, 6);
        return `<h${level}>${renderInlineHtml(node.text)}</h${level}>`;
      }

      if (node.type === "quote") {
        const body = node.lines
          .map((line) => `<p>${renderInlineHtml(line)}</p>`)
          .join("");
        return `<blockquote>${body}</blockquote>`;
      }

      if (node.type === "list") {
        const items = node.items
          .map((item) => `<li>${renderInlineHtml(item)}</li>`)
          .join("");
        return `<ul>${items}</ul>`;
      }

      const paragraphs = node.text
        .split("\n")
        .map((line) => renderInlineHtml(line))
        .join("<br>");

      return `<p>${paragraphs}</p>`;
    })
    .join("");
}

async function copyPlainText(text: string) {
  const plain = formatForEmail(text);
  await navigator.clipboard.writeText(plain);
}

async function copyRichText(text: string) {
  const plain = formatForEmail(text);
  const html = buildWordHtml(text);

  try {
    if (
      navigator.clipboard &&
      "write" in navigator.clipboard &&
      typeof ClipboardItem !== "undefined"
    ) {
      await navigator.clipboard.write([
        new ClipboardItem({
          "text/html": new Blob([html], {
            type: "text/html",
          }),
          "text/plain": new Blob([plain], {
            type: "text/plain",
          }),
        }),
      ]);
    } else {
      await navigator.clipboard.writeText(plain);
    }
  } catch {
    await navigator.clipboard.writeText(plain);
  }
}

async function copyTextForFormat(text: string, format: CopyFormat) {
  if (format === "word") {
    await copyRichText(text);
    return;
  }

  await copyPlainText(text);
}

async function downloadRewriteDocument(
  content: string,
  sourceDocumentName?: string,
  rewriteLabel = "Version A"
) {
  const { Document: DocxDocument, HeadingLevel, Packer, Paragraph, TextRun } =
    await import("docx");
  const paragraphForNode = (node: ContentNode) => {
    if (node.type === "heading") {
      const heading = [
        HeadingLevel.HEADING_1,
        HeadingLevel.HEADING_2,
        HeadingLevel.HEADING_3,
        HeadingLevel.HEADING_4,
        HeadingLevel.HEADING_5,
        HeadingLevel.HEADING_6,
      ][Math.min(Math.max(node.level, 1), 6) - 1];
      return [new Paragraph({ text: formatForEmail(node.text), heading })];
    }

    if (node.type === "list") {
      return node.items.map(
        (item) =>
          new Paragraph({
            text: formatForEmail(item),
            bullet: { level: 0 },
          })
      );
    }

    if (node.type === "quote") {
      return node.lines.map(
        (line) =>
          new Paragraph({
            children: [new TextRun({ text: formatForEmail(line), italics: true })],
            indent: { left: 720 },
          })
      );
    }

    if (node.type === "para") {
      const lines = node.text.split("\n").map(formatForEmail);
      return [
        new Paragraph({
          children: lines.map(
            (line, index) => new TextRun({ text: line, break: index || undefined })
          ),
        }),
      ];
    }

    return [new Paragraph({ text: "" })];
  };

  const wordDocument = new DocxDocument({
    sections: [
      {
        properties: {},
        children: parseContentNodes(content).flatMap(paragraphForNode),
      },
    ],
  });
  const blob = await Packer.toBlob(wordDocument);
  const sourceStem = (sourceDocumentName ?? "multirrupt")
    .replace(/\.[^.\\/]+$/, "")
    .replace(/[\\/:*?"<>|]/g, "-")
    .trim();
  const rewriteVersion = rewriteLabel
    .replace(/^version\s*/i, "")
    .replace(/[^a-z0-9]+/gi, "") || "A";
  const filename = `${sourceStem || "multirrupt"}_rewrite_${rewriteVersion}.docx`;
  const saveWindow = window as BrowserSaveWindow;

  if (saveWindow.showSaveFilePicker) {
    try {
      const handle = await saveWindow.showSaveFilePicker({
        suggestedName: filename,
        types: [
          {
            description: "Word document",
            accept: {
              "application/vnd.openxmlformats-officedocument.wordprocessingml.document": [
                ".docx",
              ],
            },
          },
        ],
      });
      const writable = await handle.createWritable();
      await writable.write(blob);
      await writable.close();
      return true;
    } catch (error) {
      if (error instanceof DOMException && error.name === "AbortError") {
        return false;
      }
    }
  }

  const downloadUrl = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = downloadUrl;
  link.download = filename;
  link.click();
  window.setTimeout(() => URL.revokeObjectURL(downloadUrl), 0);
  return true;
}

function stripMarkdownWrapper(text: string) {
  return text
    .trim()
    .replace(/^#{1,6}\s+/, "")
    .replace(/^\*\*(.+)\*\*$/, "$1")
    .replace(/^__(.+)__$/, "$1")
    .replace(/[：:]+$/g, "")
    .trim();
}

function normalizeSectionLabel(text: string) {
  return stripMarkdownWrapper(text)
    .toLowerCase()
    .replace(/[’']/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

function normalizeAssistantHeadings(content: string) {
  return content
    .replace(/^[\s\-–—*#]*Executive Summary[\s\-–—*#]*$/gim, "Editor’s Summary")
    .replace(/^[\s\-–—*#]*Diagnosis in Depth[\s\-–—*#]*$/gim, "Editor’s Notes in Depth")
    .replace(/^[\s\-–—*#]*Editors Notes in Depth[\s\-–—*#]*$/gim, "Editor’s Notes in Depth")
    .replace(/^[\s\-–—*#]*Editor Notes in Depth[\s\-–—*#]*$/gim, "Editor’s Notes in Depth")
    .replace(/^[\s\-–—*#]*Rewrite Debrief[\s\-–—*#]*$/gim, "Editor’s Debrief")
    .replace(/^[\s\-–—*#]*Editors Debrief[\s\-–—*#]*$/gim, "Editor’s Debrief")
    .replace(/^[\s\-–—*#]*Editor Debrief[\s\-–—*#]*$/gim, "Editor’s Debrief")
    .replace(/^[\s\-–—*#]*Editors Final Rewrite Notes[\s\-–—*#]*$/gim, "Editor’s Debrief")
    .replace(/^[\s\-–—*#]*Editor Final Rewrite Notes[\s\-–—*#]*$/gim, "Editor’s Debrief");
}

function normalizeAssistantCopyText(content: string) {
  const parsed = parseStructuredMR(content);

  if (!parsed.hasStructured) {
    return content.trim();
  }

  const parts: string[] = [];

  if (parsed.sections.readerHold?.trim()) {
    parts.push("Reader Hold");
    parts.push(parsed.sections.readerHold.trim());
  }

  if (parsed.sections.summary?.trim()) {
    parts.push("Editor’s Summary");
    parts.push(parsed.sections.summary.trim());
  }

  if (parsed.sections.performance?.trim()) {
    parts.push("Narrative Performance");
    parts.push(parsed.sections.performance.trim());
  }

  if (parsed.sections.depth?.trim()) {
    parts.push("Editor’s Notes in Depth");
    parts.push(parsed.sections.depth.trim());
  }

  if (parsed.sections.rewrite?.trim()) {
    parts.push("Rewrite");
    parts.push(parsed.sections.rewrite.trim());
  }

  if (parsed.sections.debrief?.trim()) {
    parts.push("Editor’s Debrief");
    parts.push(parsed.sections.debrief.trim());
  }

  return parts.join("\n\n").trim();
}

function getSectionKind(
  line: string
): "readerHold" | "summary" | "performance" | "depth" | "rewrite" | "debrief" | null {
  const t = normalizeSectionLabel(line);

  if (t === "reader hold" || t === "reader response") return "readerHold";

  if (
    t === "executive summary" ||
    t === "editors summary" ||
    t === "editor summary"
  ) {
    return "summary";
  }

  if (t === "narrative performance") {
    return "performance";
  }

  if (
    t === "diagnosis in depth" ||
    t === "editors notes in depth" ||
    t === "editor notes in depth"
  ) {
    return "depth";
  }

  if (t === "rewrite") {
    return "rewrite";
  }

  if (
    t === "rewrite debrief" ||
    t === "editors debrief" ||
    t === "editor debrief" ||
    t === "editors final rewrite notes" ||
    t === "editor final rewrite notes"
  ) {
    return "debrief";
  }

  return null;
}

function parseStructuredMR(content: string) {
  const lines = content.split(/\r?\n/);

  type Kind = "readerHold" | "summary" | "performance" | "depth" | "rewrite" | "debrief";
  const sections: Partial<Record<Kind, string>> = {};
  const order: Kind[] = [];

  let current: Kind | null = null;
  let buffer: string[] = [];

  function flush() {
    if (!current) return;
    const text = buffer.join("\n").trim();
    if (text) {
      sections[current] = text;
      if (!order.includes(current)) order.push(current);
    }
    buffer = [];
  }

  for (const rawLine of lines) {
    const kind = getSectionKind(rawLine);
    if (kind) {
      flush();
      current = kind;
      continue;
    }
    buffer.push(rawLine);
  }

  flush();

  const hasStructured =
    Boolean(sections.readerHold) ||
    Boolean(sections.summary) ||
    Boolean(sections.performance) ||
    Boolean(sections.depth) ||
    Boolean(sections.rewrite) ||
    Boolean(sections.debrief);

  return { hasStructured, sections, order };
}

function renderMR(content: string) {
  const nodes = parseContentNodes(content);

  function renderInline(text: string) {
  function renderTextWithLinks(value: string, baseKey: string) {
    const urlRegex = /(https?:\/\/[^\s]+)/g;
    const parts = value.split(urlRegex).filter(Boolean);

    return parts.map((part, partIdx) => {
      if (/^https?:\/\//.test(part)) {
        const href = part.replace(/[.,!?;:]$/, "");
        const trailing = part.slice(href.length);

        return (
          <span key={`${baseKey}-link-${partIdx}`}>
            <a
              href={href}
              target="_blank"
              rel="noopener noreferrer"
              className="underline underline-offset-4 text-amber-300 hover:text-amber-200"
            >
              {href}
            </a>
            {trailing}
          </span>
        );
      }

      return <span key={`${baseKey}-text-${partIdx}`}>{part}</span>;
    });
  }

  const tokens = text
    .split(/(`[^`]+`|\*\*[\s\S]+?\*\*|\*[^*]+\*)/g)
    .filter(Boolean);

  return tokens.map((token, idx) => {
    const codeMatch = token.match(/^`([^`]+)`$/);
    if (codeMatch) {
      return (
        <code
          key={idx}
          className="rounded-md border border-neutral-800 bg-neutral-900/50 px-1.5 py-0.5 text-[0.95em] text-neutral-200"
        >
          {codeMatch[1]}
        </code>
      );
    }

    const boldMatch = token.match(/^\*\*([\s\S]+)\*\*$/);
    if (boldMatch) {
      return (
        <strong key={idx} className="font-semibold text-neutral-100">
          {boldMatch[1]}
        </strong>
      );
    }

    const italicMatch = token.match(/^\*([\s\S]+)\*$/);
    if (italicMatch) {
      return (
        <em key={idx} className="italic">
          {italicMatch[1]}
        </em>
      );
    }

    return <span key={idx}>{renderTextWithLinks(token, `token-${idx}`)}</span>;
  });
}

  return (
    <div className="space-y-0">
      {nodes.map((n) => {
        if (n.type === "spacer") return <div key={n.key} className="h-3" />;

        if (n.type === "hr") {
          return (
            <div key={n.key} className="py-4">
              <div className="h-px w-full bg-neutral-800/80" />
            </div>
          );
        }

        if (n.type === "heading") {
          const level = Math.min(n.level, 6);
          const cls =
            level === 1
              ? "text-[22px] font-semibold"
              : level === 2
              ? "text-[20px] font-semibold"
              : "text-[18px] font-semibold";

          const Tag = `h${level}` as keyof React.JSX.IntrinsicElements;

          return (
            <Tag
              key={n.key}
              className={classNames(
                "mt-6 first:mt-0 tracking-tight text-neutral-100",
                cls
              )}
            >
              {renderInline(n.text)}
            </Tag>
          );
        }

        if (n.type === "quote") {
          return (
            <blockquote
              key={n.key}
              className="my-2 rounded-xl border-l-2 border-neutral-700 bg-neutral-900/25 px-4 py-3 text-neutral-200"
            >
              <div className="space-y-2">
                {n.lines.map((q, idx) => (
                  <p key={idx} className="text-[17px] leading-7">
                    {renderInline(q)}
                  </p>
                ))}
              </div>
            </blockquote>
          );
        }

        if (n.type === "list") {
          return (
            <ul key={n.key} className="my-2 list-disc space-y-1 pl-6 text-neutral-200">
              {n.items.map((it, idx) => (
                <li key={idx} className="text-[17px] leading-7">
                  {renderInline(it)}
                </li>
              ))}
            </ul>
          );
        }

        return (
          <p key={n.key} className="my-2 text-[17px] leading-7 text-neutral-200">
            {n.text.split("\n").map((line, idx, arr) => (
              <span key={idx}>
                {renderInline(line)}
                {idx < arr.length - 1 ? <br /> : null}
              </span>
            ))}
          </p>
        );
      })}
    </div>
  );
}

function ThinkingStatus() {
  const steps = [
    "Reading message structure…",
    "Assessing narrative flow…",
    "Checking clarity and friction points…",
    "Evaluating persuasion dynamics…",
    "Examining audience perception…",
    "Mapping argument coherence…",
    "Reviewing emotional cadence…",
    "Analysing Momentum…",
  ];

  const [idx, setIdx] = useState(0);

  useEffect(() => {
    let cancelled = false;
    let timer: ReturnType<typeof setTimeout>;

    const nextDelay = () => {
      const roll = Math.random();

      if (roll < 0.15) return 2800 + Math.floor(Math.random() * 300);
      if (roll < 0.75) return 1600 + Math.floor(Math.random() * 900);
      return 1000 + Math.floor(Math.random() * 700);
    };

    const scheduleNext = () => {
      timer = setTimeout(() => {
        if (cancelled) return;
        setIdx((n) => (n + 1) % steps.length);
        scheduleNext();
      }, nextDelay());
    };

    scheduleNext();

    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, []);

  return <span className="italic text-emerald-200/80">{steps[idx]}</span>;
}

const READER_RESPONSE_VALUES: Record<ReaderResponseIntensity, number> = {
  none: 0,
  trace: 1,
  present: 2,
  pronounced: 3,
  dominant: 4,
};

function ReaderResponsePanel({
  response,
  hasRecommendedAddition = false,
}: {
  response: ReaderResponse;
  hasRecommendedAddition?: boolean;
}) {
  const { signals, verdict } = response;
  const hold =
    (READER_RESPONSE_VALUES[signals.Strong] +
      READER_RESPONSE_VALUES[signals.Engaged]) /
    8;
  const tension = Math.max(
    READER_RESPONSE_VALUES[signals.Uneven],
    READER_RESPONSE_VALUES[signals.Vulnerable],
    READER_RESPONSE_VALUES[signals["At risk"]]
  ) / 4;
  // Reader hold and reader tension are independent qualitative signals.  Do not
  // make the visual a zero-sum contest between them: a present but contained
  // tension should not make half of an otherwise strong piece appear to be at
  // risk.  Reserve half the bar for only the most pronounced tension.
  const tensionWidth = tension === 0 ? 0 : Math.min(55, Math.round(12 + tension * 40));
  const holdWidth = `${100 - tensionWidth}%`;
  const holdLabel =
    hold >= 0.7 ? "Strong reader hold" : hold >= 0.35 ? "Reader hold developing" : "Reader hold is fragile";
  const tensionLabel =
    tension >= 0.7 ? "Meaningful reader tension" : tension >= 0.35 ? "Reader tension to review" : "Limited reader tension";
  return (
    <section
      aria-label="Reader Hold"
      data-editor-summary-anchor="true"
      className="rounded-2xl border border-neutral-700 bg-neutral-950/70 px-4 py-5 sm:px-5"
    >
      <h2 className="text-[20px] font-semibold tracking-tight text-neutral-100">
        Reader Hold
      </h2>
      <div className="mt-4 rounded-xl border border-neutral-800 bg-neutral-950/55 px-4 py-4">
        <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 text-sm font-semibold">
          <span className="text-emerald-300">{holdLabel}</span>
          <span className="text-amber-200">{tensionLabel}</span>
        </div>
        <div className="mt-3 flex items-center gap-2">
          <div
            className="flex h-3 flex-1 overflow-hidden rounded-full bg-amber-400/70"
            aria-label={`${holdLabel}; ${tensionLabel}`}
            role="img"
          >
            <div
              className="h-full bg-gradient-to-r from-emerald-500 via-emerald-400 to-[#C6A75A] transition-[width] duration-500"
              style={{ width: holdWidth }}
            />
          </div>
          {hasRecommendedAddition ? (
            <span
              role="img"
              aria-label="Recommended Addition: additional source information is needed. This indicator is separate from Reader Hold. See the Editor’s Summary."
              className="h-3 w-2 shrink-0 rounded-full bg-red-400"
            />
          ) : null}
        </div>
        {hasRecommendedAddition ? (
          <p className="mt-2 text-xs leading-5 text-red-200">
            Recommended Addition: source information needed. Separate from Reader
            Hold; see the Editor’s Summary below.
          </p>
        ) : null}
        <p className="mt-3 text-xs leading-5 text-neutral-500">
          Green marks what is holding. Amber marks the concentrated opportunity for improvement.
        </p>
      </div>
      <p className="mt-5 text-[16px] leading-7 text-neutral-200">{verdict}</p>
    </section>
  );
}

function SettingsMarker({ cadence, graviton, generatedAt, source, variant }: {
  cadence?: CadenceMode; graviton?: string; generatedAt?: number; source?: string; variant?: string;
}) {
  return <p className="mb-3 text-xs leading-5 text-neutral-400" aria-label="Settings used">
    Cadence: {CADENCE_OPTIONS.find((option) => option.value === cadence)?.label ?? "Not recorded"}
    {" · "}Graviton: {graviton ?? "Not recorded"}
    {" · "}Generated: {generatedAt ? <time dateTime={new Date(generatedAt).toISOString()}>{new Date(generatedAt).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" })}</time> : "Not recorded"}
    {source ? ` · Source: ${source}` : ""}{variant ? ` · Variant: ${variant}` : ""}
  </p>;
}

function StructuredAssistantMessage({
  content,
  sourceRaw,
  sourceImageData,
  sourceImages,
  sourceIdentity,
  sourceDocumentName,
  graviton,
  cadence,
  completedAt,
  apiEndpoint,
  interactionLocked,
  rewrites,
  onSessionExpired,
  onRewriteProduced,
  onRewriteAdded,
  onRewriteFormatChanged,
  onInteractionSignal,
}: {
  content: string;
  sourceRaw: string;
  sourceImageData: string[];
  sourceImages: SourceImage[];
  sourceIdentity?: SourceIdentity;
  sourceDocumentName?: string;
  graviton: string;
  cadence: CadenceMode;
  completedAt?: number;
  apiEndpoint: string;
  interactionLocked: boolean;
  rewrites: RewriteVariant[];
  onSessionExpired?: () => void;
  onRewriteProduced?: () => void;
  onRewriteAdded?: (rewrite: RewriteVariant) => void;
  onRewriteFormatChanged?: (rewriteId: string, format: CopyFormat) => void;
  onInteractionSignal?: (name: SignalName, properties?: Record<string, unknown>) => void;
}) {
  const { hasStructured, sections } = useMemo(() => parseStructuredMR(content), [content]);
  const rewriteSectionRef = useRef<HTMLElement | null>(null);
  const newestRewriteRef = useRef<HTMLDivElement | null>(null);
  const [showRewrite, setShowRewrite] = useState(false);
  const [showRewriteButton, setShowRewriteButton] = useState(false);
  const [rewriteState, setRewriteState] = useState<"idle" | "working">("idle");
  const [copiedRewriteKey, setCopiedRewriteKey] = useState<string | null>(null);
  const [downloadingRewriteKey, setDownloadingRewriteKey] = useState<string | null>(null);
  const [downloadedRewriteKey, setDownloadedRewriteKey] = useState<string | null>(null);
  const [isGeneratingAlternate, setIsGeneratingAlternate] = useState(false);
  const [rewriteRetryFailed, setRewriteRetryFailed] = useState(false);
  const [activeLightboxIndex, setActiveLightboxIndex] = useState<number | null>(
    null
  );
  const [lightboxContext, setLightboxContext] =
    useState<NarrativePerformanceLightboxContext | null>(null);
  const [isDepthOpen, setIsDepthOpen] = useState(false);
  const [pendingTextEvidence, setPendingTextEvidence] =
    useState<TextEvidenceLaunch | null>(null);
  const [highlightedTextEvidence, setHighlightedTextEvidence] =
    useState<TextEvidenceLaunch | null>(null);
  const textEvidenceRefs = useRef(new Map<number, HTMLDivElement>());
  const textEvidenceHighlightTimeoutRef =
    useRef<ReturnType<typeof setTimeout> | null>(null);

  const summary = sections.summary?.trim();
  const { addition: recommendedAddition, findings: summaryFindings } = parseRecommendedAddition(summary ?? "");
  const readerResponse = useMemo(
    () =>
      sections.readerHold
        ? parseReaderResponse(sections.readerHold) ??
          parseLegacyReaderHold(sections.readerHold)
        : null,
    [sections.readerHold]
  );
  const performance = useMemo(
    () =>
      sections.performance
        ? parseNarrativePerformance(sections.performance)
        : null,
    [sections.performance]
  );
  const depth = sections.depth?.trim();
  const textEvidenceBlocks = useMemo(
    () => (depth ? parseTextEvidenceBlocks(depth) : []),
    [depth]
  );
  const debrief = sections.debrief?.trim();
  const displayImages = useMemo<SourceImage[]>(
    () =>
      sourceImages.length > 0
        ? sourceImages
        : sourceImageData.map((dataUrl, index) => ({
            id: `legacy-image-${index}`,
            type: "image" as const,
            title: `Image ${index + 1}`,
            dataUrl,
            order: index,
          })),
    [sourceImageData, sourceImages]
  );
  const lightboxImages = useMemo(() => getVisualEvidenceImages(displayImages), [displayImages]);
  const analysisIdentity = useMemo(
    () => [sourceIdentity?.id ?? "", graviton, cadence, content].join("\u001f"),
    [content, graviton, cadence, sourceIdentity?.id]
  );
  const openImage = useCallback(
    (image: SourceImage) => {
      const index = lightboxImages.findIndex(
        (candidate) => candidate.id === image.id
      );
      if (index >= 0) {
        setLightboxContext(null);
        setActiveLightboxIndex(index);
      }
    },
    [lightboxImages]
  );
  const openViewport = useCallback(
    (viewportNumber: number) => {
      const image = getVisualEvidenceImageByNumber(
        lightboxImages,
        viewportNumber
      );
      if (!image) return;
      const index = lightboxImages.findIndex(
        (candidate) => candidate.id === image.id
      );
      if (index >= 0) {
        setLightboxContext(null);
        setActiveLightboxIndex(index);
      }
    },
    [lightboxImages]
  );
  const openRecommendationViewport = useCallback(
    (launch: NarrativePerformanceViewportLaunch) => {
      const image = getVisualEvidenceImageByNumber(
        lightboxImages,
        launch.startingViewport
      );
      if (!image) return;
      const index = lightboxImages.findIndex(
        (candidate) => candidate.id === image.id
      );
      if (index >= 0) {
        onInteractionSignal?.("engagement.evidence_inspected", {
          evidence_type: image.role === "viewport" ? "viewport" : "image",
          evidence_number: launch.startingViewport,
        });
        setLightboxContext(launch.context);
        setActiveLightboxIndex(index);
      }
    },
    [onInteractionSignal, lightboxImages]
  );
  const closeLightbox = useCallback(() => {
    setActiveLightboxIndex(null);
    setLightboxContext(null);
  }, []);
  const changeLightboxImage = useCallback(
    (index: number) => setActiveLightboxIndex(index),
    []
  );
  const openTextEvidence = useCallback((launch: TextEvidenceLaunch) => {
    onInteractionSignal?.("engagement.evidence_inspected", {
      evidence_type: "text",
      evidence_number: launch.evidenceNumber,
    });
    setIsDepthOpen(true);
    setPendingTextEvidence(launch);
  }, [onInteractionSignal]);

  useEffect(() => {
    if (!isDepthOpen || !pendingTextEvidence) return;

    const frame = window.requestAnimationFrame(() => {
      const target = textEvidenceRefs.current.get(
        pendingTextEvidence.evidenceNumber
      );
      if (!target) {
        setPendingTextEvidence(null);
        return;
      }

      const reduceMotion = window.matchMedia(
        "(prefers-reduced-motion: reduce)"
      ).matches;
      target.scrollIntoView({
        behavior: reduceMotion ? "auto" : "smooth",
        block: "center",
      });
      target.focus({ preventScroll: true });
      setHighlightedTextEvidence(pendingTextEvidence);
      setPendingTextEvidence(null);

      if (textEvidenceHighlightTimeoutRef.current) {
        clearTimeout(textEvidenceHighlightTimeoutRef.current);
      }
      textEvidenceHighlightTimeoutRef.current = setTimeout(() => {
        setHighlightedTextEvidence(null);
        textEvidenceHighlightTimeoutRef.current = null;
      }, 1800);
    });

    return () => window.cancelAnimationFrame(frame);
  }, [isDepthOpen, pendingTextEvidence]);

  useEffect(
    () => () => {
      if (textEvidenceHighlightTimeoutRef.current) {
        clearTimeout(textEvidenceHighlightTimeoutRef.current);
      }
    },
    []
  );

  useEffect(() => {
    setShowRewrite(false);
    setShowRewriteButton(false);
    setRewriteState("idle");
    setCopiedRewriteKey(null);
    setDownloadingRewriteKey(null);
    setDownloadedRewriteKey(null);
    setIsGeneratingAlternate(false);
    setActiveLightboxIndex(null);
    setLightboxContext(null);
    setIsDepthOpen(false);
    setPendingTextEvidence(null);
    setHighlightedTextEvidence(null);
    textEvidenceRefs.current.clear();

    const id = setTimeout(() => {
      setShowRewriteButton(true);
    }, 700);

    return () => clearTimeout(id);
  }, [analysisIdentity]);

  useEffect(() => {
    if (showRewrite && rewrites.length > 1) {
      setTimeout(() => {
        newestRewriteRef.current?.scrollIntoView({
          behavior: "smooth",
          block: "start",
        });
      }, 120);
    }
  }, [rewrites.length, showRewrite]);

  function handleFormatChange(rewriteId: string, value: CopyFormat) {
    window.localStorage.setItem("mr-copy-format", value);
    onRewriteFormatChanged?.(rewriteId, value);
  }

  function formatLabel(format: CopyFormat) {
    return format === "word" ? "Word" : "Email";
  }

  const revealRewrite = () => {
    setTimeout(() => {
      setShowRewrite(true);
      setTimeout(() => {
        rewriteSectionRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
      }, 80);
    }, 300);
  };

  const handleRewriteClick = () => {
    onInteractionSignal?.("workflow.rewrite_revealed");
    setRewriteState("working");
    setTimeout(() => {
      revealRewrite();
    }, 450);
  };

  async function handleCopyRewrite(variant: RewriteVariant, format: CopyFormat) {
    await copyTextForFormat(variant.content, format);
    onInteractionSignal?.("workflow.rewrite_copied", { format });
    const copyKey = `${variant.id}:${format}`;
    setCopiedRewriteKey(copyKey);
    setTimeout(() => {
      setCopiedRewriteKey((current) => (current === copyKey ? null : current));
    }, 2000);
  }

  async function handleDownloadRewrite(variant: RewriteVariant) {
    if (downloadingRewriteKey) return;
    setDownloadingRewriteKey(variant.id);

    try {
      const saved = await downloadRewriteDocument(
        variant.content,
        sourceDocumentName,
        variant.label
      );
      if (!saved) return;
      onInteractionSignal?.("workflow.rewrite_downloaded");
      setDownloadedRewriteKey(variant.id);
      setTimeout(() => {
        setDownloadedRewriteKey((current) => (current === variant.id ? null : current));
      }, 2000);
    } finally {
      setDownloadingRewriteKey(null);
    }
  }

  async function handleRewriteAgain() {
    if (interactionLocked || rewrites.length >= 3 || isGeneratingAlternate) return;

    const parsed = parseCommand(sourceRaw);
    if (!parsed.content.trim() && sourceImageData.length === 0) return;

    setIsGeneratingAlternate(true);
    setRewriteRetryFailed(false);
    onInteractionSignal?.("workflow.rewrite_started");

    const alternateInstruction = `Provide only a fresh alternate rewrite of this same original text. Do not include summary, diagnosis, notes, headings, labels, or debrief. Return only the rewritten copy.

${cadenceInstruction(cadence)}${
      parsed.mode === "mr_heresy"
        ? ""
        : `\n\n${alternateRewriteAnalysisContext(sections)}`
    }`;
    const sourceText =
      parsed.content.trim() ||
      `Create a fresh alternate rewrite based on the attached image${
        sourceImageData.length === 1 ? "" : "s"
      }.`;

    const payload =
      parsed.mode === "mr_heresy"
        ? {
            mode: "mr_heresy",
            requestKind: "alternate-rewrite",
            entitlementSourceText: sourceText,
            input: " ",
            context: `${alternateInstruction}\n\nApply Multirrupt Mode to the following source:\n\n${sourceText}`,
            constraints: {},
            imageData: sourceImageData,
            cadence,
            selectedGraviton: graviton,
            sourceMode: sourceIdentity?.type === "url" ? "rendered-url" : undefined,
          }
        : {
            mode: "general",
            requestKind: "alternate-rewrite",
            entitlementSourceText: sourceText,
            input: sourceText,
            context: alternateInstruction,
            constraints: {},
            imageData: sourceImageData,
            cadence,
            selectedGraviton: graviton,
            sourceMode: sourceIdentity?.type === "url" ? "rendered-url" : undefined,
          };

    try {
      const alternateAnalysisId = crypto.randomUUID();
      const alternateSurface = apiEndpoint.includes("jump-in") ? "jump-in" : "paid";
      const res = await fetch(apiEndpoint, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          ...signalHeaders(alternateSurface),
          "X-Gravitas-Analysis-Id": alternateAnalysisId,
        },
        body: JSON.stringify(payload),
      });

      const data = await res.json();
      if (res.status === 403 && data.expired) {
        onSessionExpired?.();
        return;
      }
      const rawOutput = (data.output || "").trim();
      if (!res.ok || !rawOutput) { setRewriteRetryFailed(true); return; }

      const alternateRewrite = extractRewriteOrRaw(rawOutput);

      if (!isValidRewriteCandidate(alternateRewrite, content, cadence)) { setRewriteRetryFailed(true); return; }

      if (rewrites.length < 3) {
        onRewriteAdded?.(makeRewriteVariant(alternateRewrite, rewrites.length));
        if (rewrites.length === 0) setShowRewrite(true);
      }

      onInteractionSignal?.("workflow.rewrite_created");
      onRewriteProduced?.();
    } catch {
      setRewriteRetryFailed(true);
    } finally {
      setIsGeneratingAlternate(false);
    }
  }

  if (!hasStructured) {
    return <div className="text-[17px] leading-7">{renderMR(content)}</div>;
  }

  return (
    <div className="space-y-5">
      {readerResponse ? (
        <ReaderResponsePanel response={readerResponse} hasRecommendedAddition={Boolean(recommendedAddition)} />
      ) : null}
      {summary ? (
        <section>
          {sourceIdentity?.type === "url" ? (
            <div className="mb-5 rounded-xl border border-neutral-800 bg-neutral-950/60 px-4 py-3">
              <div className="text-[10px] font-semibold uppercase tracking-[0.2em] text-neutral-500">
                Source
              </div>
              <div className="mt-1 text-sm font-semibold text-neutral-200">
                {sourceIdentity.title}
              </div>
              {sourceIdentity.originalLocation ? (
                <a
                  href={sourceIdentity.originalLocation}
                  target="_blank"
                  rel="noreferrer"
                  className="mt-1 block truncate text-xs text-[#C6A75A] hover:underline"
                >
                  {sourceIdentity.originalLocation}
                </a>
              ) : null}
            </div>
          ) : null}
          {displayImages.length > 0 ? (
            <div className="mb-5">
              <SourceImageStrip
                images={displayImages}
                compact
                onOpenImage={openImage}
              />
            </div>
          ) : null}

          <h2
            data-editor-summary-anchor="true"
            className="text-[20px] font-semibold tracking-tight text-neutral-100"
          >
            Editor’s Summary
          </h2>
          {recommendedAddition ? (
            <aside
              aria-label="Recommended Addition"
              className="mt-3 rounded-xl border border-red-400/30 px-4 py-3"
            >
              <h3 className="font-semibold text-red-200">Recommended Addition</h3>
              <div className="mt-1 text-sm leading-6">
                {renderMR(recommendedAddition)}
              </div>
            </aside>
          ) : null}
          <div className="mt-3">{renderMR(summaryFindings)}</div>

          {rewrites.length > 0 && !showRewrite && showRewriteButton ? (
            <div
              className={classNames(
                "mt-5 transition-all duration-500",
                showRewriteButton ? "translate-y-0 opacity-100" : "translate-y-1 opacity-0"
              )}
            >
              <button
                onClick={handleRewriteClick}
                data-copy-ui="true"
                className={classNames(
                  "rounded-xl border px-6 py-3 text-sm font-semibold tracking-wide text-black shadow-sm transition-all duration-300 hover:scale-[1.02] hover:brightness-110 active:scale-[0.98]",
                  rewriteState === "working" && "animate-pulse"
                )}
                style={{
                  backgroundColor: MR_GOLD,
                  borderColor: MR_GOLD,
                }}
              >
                {rewriteState === "working" ? "Opening…" : "Rewrite"}
              </button>
            </div>
          ) : null}
          {rewrites.length === 0 && !interactionLocked && isRewriteCapableGraviton(graviton) && parseCommand(sourceRaw).mode !== "mr_heresy" ? (
            <div className="mt-5 text-sm text-neutral-300">
              <p>The analysis is ready, but the first rewrite could not be completed. You can try the rewrite again without using another analysis.</p>
              {rewriteRetryFailed && <p role="alert" className="mt-2 text-amber-200">The rewrite could not be completed. Please try again.</p>}
              <button type="button" disabled={isGeneratingAlternate} onClick={handleRewriteAgain} className="mt-3 rounded-xl border border-[#C6A75A] px-4 py-2 font-semibold text-[#C6A75A] disabled:opacity-50">{isGeneratingAlternate ? "Working…" : "Try rewrite again"}</button>
            </div>
          ) : null}
        </section>
      ) : null}

      {performance ? (
        <NarrativePerformancePanel
          performance={performance}
          images={lightboxImages}
          onOpenViewport={openViewport}
          onOpenRecommendation={openRecommendationViewport}
          textEvidenceBlocks={
            displayImages.length === 0 ? textEvidenceBlocks : []
          }
          onOpenTextEvidence={
            displayImages.length === 0 ? openTextEvidence : undefined
          }
        />
      ) : null}

      {depth ? (
        <details
          open={isDepthOpen}
          onToggle={(event) => {
            const open = event.currentTarget.open;
            setIsDepthOpen(open);
            onInteractionSignal?.("engagement.depth_toggled", { open });
          }}
          className="rounded-2xl border border-[#C6A75A]/30 bg-neutral-900/30"
        >
          <summary
            aria-expanded={isDepthOpen}
            className="cursor-pointer list-none px-4 py-4 font-semibold marker:hidden hover:bg-[#C6A75A]/[0.04]"
          >
            <div className="flex items-center justify-between gap-4">
              <span className="text-[17px]" style={{ color: MR_GOLD }}>
                Editor’s Notes in Depth
              </span>
              <span
                className="inline-flex items-center gap-1.5 text-sm uppercase tracking-[0.12em]"
                style={{ color: MR_GOLD }}
              >
                {isDepthOpen ? "Click to close" : "Click to expand"}{" "}
                <span aria-hidden="true">{isDepthOpen ? "▴" : "▾"}</span>
              </span>
            </div>
          </summary>
          <div className="border-t border-neutral-800 px-4 py-4">
            {textEvidenceBlocks.length > 0 && displayImages.length === 0 ? (
              <div className="space-y-3">
                {textEvidenceBlocks.map((block) => {
                  const highlight =
                    highlightedTextEvidence?.evidenceNumber === block.number
                      ? highlightedTextEvidence
                      : null;
                  return (
                    <div
                      key={block.id}
                      id={block.id}
                      ref={(element) => {
                        if (element) {
                          textEvidenceRefs.current.set(block.number, element);
                        } else {
                          textEvidenceRefs.current.delete(block.number);
                        }
                      }}
                      tabIndex={-1}
                      aria-label={`Evidence ${block.number}`}
                      className={classNames(
                        "scroll-mt-24 rounded-xl border px-3 py-2 outline-none transition-[border-color,background-color,box-shadow] duration-700",
                        highlight
                          ? "gravitas-text-evidence-highlight"
                          : "border-transparent bg-transparent"
                      )}
                      style={
                        highlight
                          ? ({
                              borderColor: highlight.color,
                              backgroundColor: `color-mix(in srgb, ${highlight.color} 9%, transparent)`,
                              "--evidence-color": highlight.color,
                            } as React.CSSProperties)
                          : undefined
                      }
                    >
                      <div className="mb-1 text-[10px] font-semibold uppercase tracking-[0.16em] text-neutral-500">
                        Evidence {block.number}
                      </div>
                      {renderMR(block.content)}
                    </div>
                  );
                })}
                <style jsx>{`
                  .gravitas-text-evidence-highlight {
                    animation: gravitas-evidence-emphasis 1.35s ease-out 1;
                  }

                  @keyframes gravitas-evidence-emphasis {
                    0% {
                      box-shadow: 0 0 0 0
                        color-mix(
                          in srgb,
                          var(--evidence-color) 32%,
                          transparent
                        );
                    }
                    45% {
                      box-shadow: 0 0 0 4px
                        color-mix(
                          in srgb,
                          var(--evidence-color) 14%,
                          transparent
                        );
                    }
                    100% {
                      box-shadow: 0 0 0 0 transparent;
                    }
                  }

                  @media (prefers-reduced-motion: reduce) {
                    .gravitas-text-evidence-highlight {
                      animation: none;
                    }
                  }
                `}</style>
              </div>
            ) : (
              renderMR(depth)
            )}
          </div>
        </details>
      ) : null}

      {showRewrite && rewrites.length > 0 ? (
        <section
          ref={rewriteSectionRef}
          className={classNames(
            "rounded-2xl border border-neutral-800 bg-neutral-950/70 px-4 py-5 transition-all duration-500",
            showRewrite ? "translate-y-0 opacity-100" : "translate-y-1 opacity-0"
          )}
        >
          <h2
            className="mb-2 text-[20px] font-semibold tracking-tight"
            style={{ color: MR_GOLD }}
          >
            Rewrite
          </h2>

          {rewrites.map((variant, idx) => (
            <div
              key={variant.id}
              ref={idx === rewrites.length - 1 ? newestRewriteRef : null}
              className={idx === rewrites.length - 1 ? "" : "mb-10"}
            >
              <div
                className="mb-6 h-[2px] rounded-full"
                style={{ backgroundColor: MR_GOLD }}
              />

              <div className="mb-4 flex flex-wrap items-center justify-between gap-3 sm:flex-nowrap">
                <h3
                  className="text-[20px] font-semibold tracking-tight"
                  style={{ color: MR_GOLD }}
                >
                  {variant.label}
                </h3>

                <div className="ml-auto flex items-center gap-2" data-copy-ui="true" data-rewrite-actions="true">
                  <button
                    onClick={() => handleCopyRewrite(variant, variant.copyFormat)}
                    className="rounded-xl border px-4 py-2 text-sm font-semibold text-black shadow-sm transition-all duration-300 hover:scale-[1.02] hover:brightness-110 active:scale-[0.98]"
                    style={{
                      backgroundColor: MR_GOLD,
                      borderColor: MR_GOLD,
                    }}
                  >
                    {copiedRewriteKey === `${variant.id}:${variant.copyFormat}`
                      ? `✓ Copied (${formatLabel(variant.copyFormat)})`
                      : "Copy Rewrite"}
                  </button>

                  <button
                    type="button"
                    onClick={() => handleDownloadRewrite(variant)}
                    disabled={Boolean(downloadingRewriteKey)}
                    className="rounded-xl border border-neutral-700 px-4 py-2 text-sm font-semibold text-neutral-100 transition hover:border-neutral-500 hover:bg-neutral-900 disabled:cursor-wait disabled:opacity-70"
                    title="Save this rewrite as an editable Word document"
                  >
                    {downloadingRewriteKey === variant.id
                      ? "Preparing…"
                      : downloadedRewriteKey === variant.id
                        ? "✓ Downloaded"
                        : "Download .docx"}
                  </button>

                  <label className="sr-only" htmlFor={`mr-copy-format-${variant.id}`}>
                    Copy format
                  </label>
                  <select
                    id={`mr-copy-format-${variant.id}`}
                    value={variant.copyFormat}
                    onChange={(e) =>
                      handleFormatChange(variant.id, e.target.value as CopyFormat)
                    }
                    className="h-[42px] rounded-xl border border-neutral-800 bg-neutral-900 px-3 pr-8 text-sm font-medium text-neutral-200 outline-none transition hover:border-neutral-600 focus:border-neutral-500 appearance-none"
                    style={{
                      backgroundImage:
                        "linear-gradient(45deg, transparent 50%, #a3a3a3 50%), linear-gradient(135deg, #a3a3a3 50%, transparent 50%)",
                      backgroundPosition:
                        "calc(100% - 18px) calc(50% - 3px), calc(100% - 12px) calc(50% - 3px)",
                      backgroundSize: "6px 6px, 6px 6px",
                      backgroundRepeat: "no-repeat",
                    }}
                  >
                    <option value="email">Email / Plain Text</option>
                    <option value="word">Word / Rich Text</option>
                  </select>
                </div>
              </div>

              <div
                className={classNames(
                  "transition-all duration-700 delay-100",
                  showRewrite ? "translate-y-0 opacity-100" : "translate-y-1 opacity-0"
                )}
              >
                <SettingsMarker cadence={cadence} graviton={graviton} generatedAt={variant.generatedAt ?? (idx === 0 ? completedAt : undefined)} source={sourceDocumentName ? `Document: ${sourceDocumentName}` : sourceIdentity?.type ?? (sourceImageData.length ? "images" : "text")} variant={variant.label} />
                {renderMR(variant.content)}
              </div>
            </div>
          ))}

          {rewrites.length < 3 && !interactionLocked ? (
  <div className="mt-8 flex justify-start" data-copy-ui="true">
    {isGeneratingAlternate ? (
      <button
        key="rewrite-again-working"
        type="button"
        disabled
        className="inline-flex min-w-[150px] items-center justify-center rounded-xl border px-4 py-2 text-sm font-semibold opacity-70"
        style={{
          color: MR_GOLD,
          borderColor: `${MR_GOLD}99`,
          backgroundColor: "transparent",
        }}
      >
        Working…
      </button>
    ) : (
      <button
        key="rewrite-again-idle"
        type="button"
        onClick={handleRewriteAgain}
        className="inline-flex min-w-[150px] items-center justify-center rounded-xl border px-4 py-2 text-sm font-semibold transition"
        style={{
          color: MR_GOLD,
          borderColor: `${MR_GOLD}99`,
          backgroundColor: "transparent",
        }}
        onMouseEnter={(e) => {
          e.currentTarget.style.backgroundColor = `${MR_GOLD}1A`;
        }}
        onMouseLeave={(e) => {
          e.currentTarget.style.backgroundColor = "transparent";
        }}
      >
        Rewrite Again
      </button>
    )}
  </div>
) : null}
        </section>
      ) : null}

      {debrief && showRewrite ? (
        <section>
          <h2 className="text-[20px] font-semibold tracking-tight text-neutral-100">
            Editor’s Debrief
          </h2>
          <div className="mt-3">{renderMR(debrief)}</div>
        </section>
      ) : null}

      <ImageLightbox
        images={lightboxImages}
        activeIndex={activeLightboxIndex}
        context={lightboxContext}
        onChange={changeLightboxImage}
        onClose={closeLightbox}
      />
    </div>
  );
}

function parseCommand(raw: string): { mode: "general" | "mr_heresy"; content: string } {
  const text = raw.trim();
  if (!text) return { mode: "general", content: "" };

  const m = text.match(/^\/(h|heresy)\b\s*([\s\S]*)$/i);
  if (m) {
    const content = (m[2] ?? "").trim();
    return { mode: "mr_heresy", content };
  }

  return { mode: "general", content: text };
}

function SourceImageStrip({
  images,
  compact = false,
  onOpenImage,
}: {
  images: SourceImage[];
  compact?: boolean;
  onOpenImage?: (image: SourceImage) => void;
}) {
  const [activeIndex, setActiveIndex] = useState<number | null>(null);
  const orderedImages = useMemo(
    () =>
      images.some((image) => image.role === "viewport")
        ? [...images].sort((left, right) => left.order - right.order)
        : images,
    [images]
  );
  const closeLightbox = useCallback(() => setActiveIndex(null), []);
  const changeLightboxImage = useCallback(
    (index: number) => setActiveIndex(index),
    []
  );

  return (
    <>
      <div className={compact ? "flex flex-wrap gap-3" : "flex gap-2 overflow-x-auto pb-1"}>
        {orderedImages.map((image, index) => (
          <figure key={image.id} className={compact ? "w-24" : "shrink-0"}>
            <button
              type="button"
              onClick={() => {
                if (onOpenImage) onOpenImage(image);
                else setActiveIndex(index);
              }}
              className="block rounded-xl text-left focus:outline-none focus-visible:ring-2 focus-visible:ring-[#C6A75A]"
              aria-label={`Open ${
                image.role === "viewport"
                  ? `viewport ${index + 1}`
                  : `image ${index + 1}`
              }`}
            >
              <img
                src={image.dataUrl}
                alt={image.altText || image.title || `Image ${index + 1}`}
                title={image.altText}
                className={
                  compact
                    ? "h-20 w-24 rounded-lg border border-neutral-700 object-cover transition hover:border-[#C6A75A]"
                    : "h-24 w-24 rounded-xl border border-neutral-800 object-cover transition hover:border-[#C6A75A]"
                }
              />
            </button>
            <figcaption
              className={
                compact
                  ? "mt-1 text-center text-[10px] uppercase tracking-wider text-neutral-500"
                  : "mt-1 max-w-24 truncate text-center text-[11px] text-neutral-500"
              }
              title={image.altText}
            >
              {image.role === "viewport"
                ? `Viewport ${index + 1} of ${orderedImages.length}`
                : orderedImages.length === 1
                  ? compact
                    ? "Image analysed"
                    : "Image 1"
                  : compact
                    ? `Image ${index + 1} of ${orderedImages.length}`
                    : `Image ${index + 1}`}
            </figcaption>
          </figure>
        ))}
      </div>
      {!onOpenImage ? (
        <ImageLightbox
          images={orderedImages}
          activeIndex={activeIndex}
          onChange={changeLightboxImage}
          onClose={closeLightbox}
        />
      ) : null}
    </>
  );
}
async function fileToBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();

    reader.onload = () => {
      resolve(reader.result as string);
    };

    reader.onerror = reject;

    reader.readAsDataURL(file);
  });
}
async function compressImage(file: File): Promise<File> {
  const img = document.createElement("img");
  const url = URL.createObjectURL(file);

  await new Promise<void>((resolve, reject) => {
    img.onload = () => resolve();
    img.onerror = reject;
    img.src = url;
  });

  const maxWidth = 1200;
  const scale = Math.min(1, maxWidth / img.width);

  const canvas = document.createElement("canvas");
  canvas.width = Math.round(img.width * scale);
  canvas.height = Math.round(img.height * scale);

  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("Could not create canvas context");

  ctx.drawImage(img, 0, 0, canvas.width, canvas.height);

  URL.revokeObjectURL(url);

  const blob = await new Promise<Blob>((resolve, reject) => {
    canvas.toBlob(
      (b) => (b ? resolve(b) : reject(new Error("Compression failed"))),
      "image/jpeg",
      0.72
    );
  });

  return new File(
    [blob],
    file.name.replace(/\.[^.]+$/, ".jpg"),
    { type: "image/jpeg" }
  );
}
export default function GravitasApp({
  experience = "paid",
  funnel,
  firstName,
  embedded = false,
  requireAuthBeforeAnalysis = false,
  handoffToken,
  auditHandoff,
}: {
  experience?: "paid" | "jump-in";
  funnel?: AcquisitionFunnel;
  firstName?: string;
  embedded?: boolean;
  requireAuthBeforeAnalysis?: boolean;
  handoffToken?: string;
  auditHandoff?: { id: string; source: import("@/lib/audit/contracts").AuditSource; context: string; focus?: string | null; guidance: { summary: string; selectedFinding: import("@/lib/audit/contracts").Finding | null; findings: import("@/lib/audit/contracts").Finding[]; readerContext: string } };
}) {
  const isJumpIn = experience === "jump-in";

  const [messages, rawSetMessages] = useState<Msg[]>([]);
  const messagesRef = useRef<Msg[]>([]);
  const setMessages = useCallback((action: SetStateAction<Msg[]>) => {
    const next = typeof action === "function"
      ? action(messagesRef.current)
      : action;
    messagesRef.current = next;
    rawSetMessages(next);
  }, []);
  const [draft, setDraft] = useState("");
  const [auditSourceLoaded, setAuditSourceLoaded] = useState(false);
  const [jumpInSampleId, setJumpInSampleId] = useState<JumpInSampleId | null>(null);
  const [inputMode, setInputMode] = useState<"text" | "url" | "images" | "document">(isJumpIn ? "text" : (funnel?.preferredSource ?? "text"));
  const [urlDraft, setUrlDraft] = useState("");
  const [urlError, setUrlError] = useState<string | null>(null);
  const [importedUrl, setImportedUrl] = useState<{
    requestedUrl: string;
    source: UrlSource;
  } | null>(null);
  const [cadence, setCadence] = useState<CadenceMode>(isJumpIn ? "sustained" : "dynamic");
  const [imageFiles, setImageFiles] = useState<File[]>([]);
  const [uploadedDocument, setUploadedDocument] = useState<UploadedDocument | null>(null);
  const [documentError, setDocumentError] = useState<string | null>(null);
  const [isExtractingDocument, setIsExtractingDocument] = useState(false);
  const [selectedGraviton, setSelectedGraviton] =
  useState("Full Analysis");
  const [completedAnalysisRuns, setCompletedAnalysisRuns] = useState<Set<string>>(
    () => new Set()
  );

const gravitonGroups = [
  {
    label: "Default",
    options: [
      "Full Analysis",
    ],
  },
  {
    label: "Customer Experience",
    options: [
      "What does the visitor experience first?",
      "Describe the customer journey.",
      "What conclusions will readers draw?",
    ],
  },
  {
    label: "Attention",
    options: [
      "Where does attention drift?",
      "What weakens engagement?",
      "What would readers remember?",
    ],
  },
  {
    label: "Trust",
    options: [
      "What weakens trust?",
      "What builds credibility?",
      "What creates resistance?",
    ],
  },
  {
    label: "Conversion",
    options: [
      "Why isn't this converting?",
      "What prevents action?",
      "What creates hesitation?",
    ],
  },
  {
    label: "Proposal",
    options: [
      "What will the decision-maker conclude?",
      "Where does the case lose confidence?",
    ],
  },
  {
    label: "Email",
    options: [
      "Should this be a multi-email campaign?",
      "Is this asking for too much?",
      "What is the primary message?",
    ],
  },
  {
    label: "Summary",
    options: [
      "Summarise the sales approach.",
      "Summarise the positioning.",
      "Summarise the key messages.",
    ],
  },
  {
    label: "Image Set",
    options: [
      "Describe this/these images.",
      "What recurring themes are present?",
      "What emotional tone emerges?",
      "What common motifs appear?",
      "What narrative is implied?",
      "Is there a sense of progression?",
      "How do these images relate to one another?",
      "What is the likely intent behind this collection?",
    ],
  },
  {
    label: "Visual Fit",
    options: [
      "Which images best fit the narrative and emotional context?",
    ],
  },
];

  const [isLoading, setIsLoading] = useState(false);
  const [isCapturingUrl, setIsCapturingUrl] = useState(false);
  const [analysisProgress, setAnalysisProgress] = useState<string | null>(null);
  const [copiedAllKey, setCopiedAllKey] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const documentInputRef = useRef<HTMLInputElement>(null);
  const [copiedMessageKey, setCopiedMessageKey] = useState<string | null>(null);
  const [isSubscribed, setIsSubscribed] = useState<boolean | null>(null);
  const [subscriptionQualifier, setSubscriptionQualifier] = useState<string | null>(null);
  const [canManageBilling, setCanManageBilling] = useState(false);
  const [isBookTrial, setIsBookTrial] = useState(false);
  const [bookTrialDaysRemaining, setBookTrialDaysRemaining] = useState<number | null>(null);
  const [dayPassAnalysesRemaining, setDayPassAnalysesRemaining] = useState<number | null>(null);
  const [accessResolved, setAccessResolved] = useState(false);
  const [authenticatedUserId, setAuthenticatedUserId] = useState<string | null>(null);
  const [jumpInAuthenticated, setJumpInAuthenticated] = useState(false);
  const showSimpleJumpIn = isJumpIn && inputMode === "text" && !messages.some((message) => message.analysisStatus === "success");
  const [telemetrySeed, setTelemetrySeed] = useState<TelemetrySeed | null>(null);
  const [telemetryMinuteTick, setTelemetryMinuteTick] = useState(0);
  const [analysisBoost, setAnalysisBoost] = useState(0);
  const [rewriteBoost, setRewriteBoost] = useState(0);
  const [jumpInSession, setJumpInSession] =
    useState<JumpInSessionState | null>(null);
  const [jumpInNow, setJumpInNow] = useState(Date.now());
  const scrollerRef = useRef<HTMLDivElement | null>(null);
  const messageContentRefs = useRef<Record<number, HTMLDivElement | null>>({});
  const router = useRouter();
  // The access check must settle after a Jump In sign-in. Recreating the
  // browser client on every render restarts that check and can send a newly
  // authenticated visitor back to login.
  const supabase = useMemo(() => createClient(), []);
  const sendLockRef = useRef(false);
  const runCoordinatorRef = useRef(createAnalysisRunCoordinator());
  const workspacePersistenceCoordinatorRef = useRef(
    createRevisionedPersistenceCoordinator()
  );
  const workspacePersistencePausedRef = useRef(false);
  const activeWorkspacePersistencePausedRef = useRef(false);
  const lastSavedWorkspaceRef = useRef<GravitasWorkspaceSnapshot | null>(null);
  const lastSavedActiveWorkspaceRef = useRef<GravitasActiveWorkspace | null>(null);
  const hydratedPaidUserIdRef = useRef<string | null>(null);
  const [activeWorkspaceId, setActiveWorkspaceId] = useState<string | null>(null);
  const [activeWorkspaceOriginSessionId, setActiveWorkspaceOriginSessionId] = useState<string | null>(null);
  const [workspaceStorageWarning, setWorkspaceStorageWarning] = useState<string | null>(null);
  const [restoredWorkspaceNotice, setRestoredWorkspaceNotice] = useState(false);
  const [restoredSessionId, setRestoredSessionId] = useState<string | null>(null);
  const [workspaceHydration, setWorkspaceHydration] =
    useState<WorkspaceHydrationState>(isJumpIn ? "pending" : "ready");
  const [handoffHydrating, setHandoffHydrating] = useState(Boolean(handoffToken));
  const [paidWorkspaceHydration, setPaidWorkspaceHydration] =
    useState<WorkspaceHydrationState>(isJumpIn ? "ready" : "pending");

  const jumpInExpired = isJumpInExpired(
    jumpInSession?.startedAt ?? null,
    jumpInNow
  );
  const jumpInRemainingMs = getJumpInRemainingMs(
    jumpInSession?.startedAt ?? null,
    jumpInNow
  );
  const isDemoLocked = isJumpIn && jumpInExpired;
  const apiEndpoint = isJumpIn ? "/api/jump-in/mr" : "/api/mr";
  const signalSurface = isJumpIn ? "jump-in" as const : "paid" as const;
  const jumpInSessionId = jumpInSession?.sessionId ?? null;

  const persistJumpInWorkspace = useCallback(async (messageOverride?: Msg[]) => {
    if (!isJumpIn || !jumpInSession || workspacePersistencePausedRef.current) {
      return true;
    }
    if (!canAutosaveWorkspace(workspaceHydration)) return false;

    const workspaceMessages = messageOverride ?? messages;
    const completedRunIds = new Set(
      workspaceMessages
        .filter(
          (message) =>
            message.role === "assistant" &&
            message.analysisStatus === "success" &&
            typeof message.runId === "string"
        )
        .map((message) => message.runId as string)
    );
    const completedMessages = workspaceMessages.filter(
      (message) => message.runId && completedRunIds.has(message.runId)
    ) as GravitasMessageSnapshot[];

    const snapshotInput = {
      sessionId: jumpInSession.sessionId,
      inputMode,
      draft,
      urlDraft,
      importedUrl,
      uploadedFiles: imageFiles.map((file) => ({
        name: file.name,
        type: file.type,
        lastModified: file.lastModified,
        blob: file,
      })),
      uploadedDocument,
      selectedGraviton,
      cadence,
      messages: completedMessages,
    };

    const save = workspacePersistenceCoordinatorRef.current.enqueue(async () => {
        try {
          const previous =
            lastSavedWorkspaceRef.current ??
            (await loadWorkspaceSnapshot(jumpInSession.sessionId));
          const snapshot = createWorkspaceSnapshot(snapshotInput, previous);
          const storedSnapshot = await saveWorkspaceSnapshotSafely(snapshot);
          lastSavedWorkspaceRef.current = storedSnapshot;
          setWorkspaceStorageWarning(null);
          return true;
        } catch (error) {
          setWorkspaceStorageWarning(
            isStorageQuotaError(error)
              ? "This browser does not have enough storage to carry your current work through checkout. Remove some large images or copy your work before continuing."
              : "This browser cannot save a recovery copy of this work. Your analysis can continue normally, but copy or download anything you want to keep before closing this window or purchasing access."
          );
          return false;
        }
      });
    return save;
  }, [
    cadence,
    draft,
    imageFiles,
    uploadedDocument,
    importedUrl,
    inputMode,
    isJumpIn,
    jumpInSession,
    messages,
    selectedGraviton,
    urlDraft,
    workspaceHydration,
  ]);

  const persistPaidWorkspace = useCallback(async (messageOverride?: Msg[]) => {
    if (
      isJumpIn ||
      !authenticatedUserId ||
      hydratedPaidUserIdRef.current !== authenticatedUserId ||
      !activeWorkspaceId ||
      activeWorkspacePersistencePausedRef.current ||
      !canAutosaveWorkspace(paidWorkspaceHydration)
    ) {
      return false;
    }

    const workspaceMessages = messageOverride ?? messages;
    const completedRunIds = new Set(
      workspaceMessages
        .filter(
          (message) =>
            message.role === "assistant" &&
            message.analysisStatus === "success" &&
            typeof message.runId === "string"
        )
        .map((message) => message.runId as string)
    );
    const completedMessages = workspaceMessages.filter(
      (message) => message.runId && completedRunIds.has(message.runId)
    ) as GravitasMessageSnapshot[];
    const save = workspacePersistenceCoordinatorRef.current.enqueue(async () => {
        try {
          const previous = lastSavedActiveWorkspaceRef.current;
          const now = Date.now();
          const record: GravitasActiveWorkspace = {
            version: GRAVITAS_ACTIVE_WORKSPACE_VERSION,
            revision: (previous?.revision ?? 0) + 1,
            workspaceId: activeWorkspaceId,
            ownerUserId: authenticatedUserId,
            originatingJumpInSessionId: activeWorkspaceOriginSessionId,
            inputMode,
            draft,
            urlDraft,
            importedUrl,
            uploadedFiles: imageFiles.map((file) => ({
              name: file.name,
              type: file.type,
              lastModified: file.lastModified,
              blob: file,
            })),
            uploadedDocument,
            selectedGraviton,
            cadence,
            messages: completedMessages,
            createdAt: previous?.createdAt ?? now,
            updatedAt: now,
            handoff: previous?.handoff ?? {
              kind: "paid",
              pendingSnapshotVersion: null,
              importedAt: null,
            },
          };
          const stored = previous
            ? await saveActiveWorkspaceSafely(record)
            : await promotePendingToActive(record);
          lastSavedActiveWorkspaceRef.current = stored;
          setWorkspaceStorageWarning(null);
          return true;
        } catch (error) {
          setWorkspaceStorageWarning(
            isStorageQuotaError(error)
              ? "This browser does not have enough storage to retain your active workspace. Copy your work before continuing."
              : "Your active workspace could not be saved in this browser. Copy your work before continuing."
          );
          return false;
        }
      });
    return save;
  }, [
    activeWorkspaceId,
    activeWorkspaceOriginSessionId,
    authenticatedUserId,
    cadence,
    draft,
    imageFiles,
    uploadedDocument,
    importedUrl,
    inputMode,
    isJumpIn,
    messages,
    paidWorkspaceHydration,
    selectedGraviton,
    urlDraft,
  ]);

  const commitAnalysisRewrites = useCallback(
    (
      runId: string,
      update: (current: RewriteVariant[]) => RewriteVariant[]
    ) => {
      const nextMessages = messagesRef.current.map((message) => {
          if (message.role !== "assistant" || message.runId !== runId) {
            return message;
          }
          const currentRewrites = message.rewrites ?? [];
          const nextRewrites = update(currentRewrites);
          return nextRewrites === currentRewrites
            ? message
            : { ...message, rewrites: nextRewrites };
        });
      setMessages(nextMessages);
      void persistJumpInWorkspace(nextMessages);
      void persistPaidWorkspace(nextMessages);
    },
    [persistJumpInWorkspace, persistPaidWorkspace, setMessages]
  );

  useEffect(() => {
    const key = `gravitasSignalSessionStartedV1:${signalSurface}`;
    try {
      if (window.sessionStorage.getItem(key)) return;
      window.sessionStorage.setItem(key, "1");
    } catch {}
    emitSignal("discovery.session_started", signalSurface, {
      entry_path: window.location.pathname,
      initiation: "automatic",
    });
  }, [signalSurface]);

  useEffect(() => {
    if (!isJumpIn || !jumpInAuthenticated || !window.sessionStorage.getItem("jumpInOptionalRegistrationPending")) return;
    window.sessionStorage.removeItem("jumpInOptionalRegistrationPending");
    emitSignal("discovery.registration_completed", "jump-in");
  }, [isJumpIn, jumpInAuthenticated]);

  const activeSourceKey = useMemo(() => {
    if (inputMode === "url") {
      return getActiveSourceKey({ type: "url", url: urlDraft });
    }

    if (inputMode === "images") {
      return getActiveSourceKey({
        type: "images",
        images: imageFiles.map((file) => ({
          name: file.name,
          size: file.size,
          lastModified: file.lastModified,
        })),
      });
    }

    return getActiveSourceKey({ type: "text", text: draft });
  }, [draft, imageFiles, inputMode, urlDraft]);

  const isRepeatedGraviton = hasCompletedAnalysis(
    completedAnalysisRuns,
    activeSourceKey,
    selectedGraviton,
    cadence
  );
  const hasValidActiveSource = hasReadySource(
    inputMode === "text" || inputMode === "document"
      ? { type: "text", text: draft }
      : inputMode === "url"
        ? { type: "url", url: urlDraft }
        : {
            type: "images",
            images: imageFiles.map((file) => ({
              name: file.name,
              size: file.size,
              lastModified: file.lastModified,
            })),
          }
  );

  const canSend = useMemo(
  () =>
    hasValidActiveSource &&
    !isLoading &&
    !isDemoLocked &&
    !isRepeatedGraviton,
  [
    hasValidActiveSource,
    isLoading,
    isDemoLocked,
    isRepeatedGraviton,
  ]
);

const imagePreviewUrls = useMemo(() => {
  return imageFiles.map((file) => URL.createObjectURL(file));
}, [imageFiles]);

const selectedSourceImages = useMemo<SourceImage[]>(() => {
  if (inputMode === "url") return importedUrl?.source.images ?? [];
  return imagePreviewUrls.map((dataUrl, index) => ({
    id: `uploaded-image-${index}-${imageFiles[index]?.name ?? "image"}`,
    type: "image",
    title: imageFiles[index]?.name || `Image ${index + 1}`,
    dataUrl,
    altText: imageFiles[index]?.name,
    order: index,
  }));
}, [imageFiles, imagePreviewUrls, importedUrl, inputMode]);

useEffect(() => {
  return () => {
    imagePreviewUrls.forEach((url) => URL.revokeObjectURL(url));
  };
}, [imagePreviewUrls]);

  function getRandomInt(min: number, max: number) {
    return Math.floor(Math.random() * (max - min + 1)) + min;
  }

  function getWeeksSinceLaunch() {
    const launch = new Date(`${TELEMETRY_LAUNCH_DATE}T00:00:00`);
    const now = new Date();
    const diffMs = now.getTime() - launch.getTime();
    const diffWeeks = Math.floor(diffMs / (1000 * 60 * 60 * 24 * 7));
    return Math.max(0, diffWeeks);
  }

  function getTodayKey() {
    return new Date().toISOString().slice(0, 10);
  }

  function getMinutesSinceMidnight() {
    const now = new Date();
    return now.getHours() * 60 + now.getMinutes();
  }

  function buildTelemetrySeed(): TelemetrySeed {
    const weeksSinceLaunch = getWeeksSinceLaunch();

    const weeklyAnalysesGrowth = weeksSinceLaunch * 55;

    const analysesStart = getRandomInt(320, 479) + weeklyAnalysesGrowth;

    const rewritesStart =
      getRandomInt(
        Math.floor(analysesStart * 1.08),
        Math.floor(analysesStart * 1.18)
      );

    const analysesPerMinute = getRandomInt(4, 9) / 10;
    const rewritesPerMinute =
      analysesPerMinute * (getRandomInt(108, 118) / 100);

    return {
      dateKey: getTodayKey(),
      analysesStart,
      rewritesStart,
      analysesPerMinute,
      rewritesPerMinute,
    };
  }

  function getTelemetrySeed(): TelemetrySeed {
    const todayKey = getTodayKey();
    const raw = localStorage.getItem(TELEMETRY_STORAGE_KEY);

    if (raw) {
      try {
        const parsed = JSON.parse(raw) as TelemetrySeed;
        if (parsed.dateKey === todayKey) {
          return parsed;
        }
      } catch {
        // fall through
      }
    }

    const freshSeed = buildTelemetrySeed();
    localStorage.setItem(TELEMETRY_STORAGE_KEY, JSON.stringify(freshSeed));
    return freshSeed;
  }

  function scrollToBottom() {
    setTimeout(() => {
      const el = scrollerRef.current;
      if (el) el.scrollTop = el.scrollHeight;
    }, 50);
  }

  const scrollToLatestEditorSummary = useCallback(() => {
    const positionSummary = (behavior: ScrollBehavior) => {
      const scroller = scrollerRef.current;
      if (!scroller) return;
      const summaries = scroller.querySelectorAll<HTMLElement>(
        '[data-editor-summary-anchor="true"]'
      );
      const target = summaries[summaries.length - 1];
      if (!target) return;

      const scrollerRect = scroller.getBoundingClientRect();
      const targetRect = target.getBoundingClientRect();
      if (isJumpIn) {
        window.scrollTo({ top: window.scrollY + targetRect.top - 24, behavior: "auto" });
        return;
      }
      const pageTop = window.scrollY + scrollerRect.top;
      const top = calculateEditorSummaryScrollTop({
        currentScrollTop: scroller.scrollTop,
        scrollerTop: 0,
        targetTop: targetRect.top - scrollerRect.top,
        viewportHeight: window.innerHeight,
      });
      window.scrollTo({ top: pageTop, behavior });
      scroller.scrollTo({ top, behavior });
    };

    window.requestAnimationFrame(() => {
      window.requestAnimationFrame(() => positionSummary("smooth"));
    });

    window.setTimeout(() => {
      const scroller = scrollerRef.current;
      if (!scroller) return;
      const summaries = scroller.querySelectorAll<HTMLElement>(
        '[data-editor-summary-anchor="true"]'
      );
      const target = summaries[summaries.length - 1];
      if (!target) return;
      const scrollerRect = scroller.getBoundingClientRect();
      const targetRect = target.getBoundingClientRect();
      if (isJumpIn) {
        window.scrollTo({ top: window.scrollY + targetRect.top - 24, behavior: "auto" });
        return;
      }
      const pageTop = window.scrollY + scrollerRect.top;
      const expectedTop = calculateEditorSummaryScrollTop({
        currentScrollTop: scroller.scrollTop,
        scrollerTop: 0,
        targetTop: targetRect.top - scrollerRect.top,
        viewportHeight: window.innerHeight,
      });
      if (Math.abs(scrollerRect.top) > 12) {
        window.scrollTo({ top: pageTop, behavior: "auto" });
      }
      if (Math.abs(expectedTop - scroller.scrollTop) > 12) {
        scroller.scrollTo({ top: expectedTop, behavior: "auto" });
      }
    }, 900);
  }, [isJumpIn]);

  useEffect(() => {
    setTelemetrySeed(getTelemetrySeed());
  }, []);

  useEffect(() => {
    if (!isJumpIn || !handoffToken) return;

    let cancelled = false;
    void (async () => {
      try {
        const response = await fetch(`/api/jump-in/handoff?token=${encodeURIComponent(handoffToken)}`, {
          cache: "no-store",
        });
        const body = await response.json().catch(() => null);
        const payload = body?.payload as JumpInHandoffPayload | undefined;
        if (!response.ok || !payload || payload.version !== JUMP_IN_HANDOFF_VERSION) {
          throw new Error("handoff_unavailable");
        }

        const files = await Promise.all(payload.images.map(async (image: JumpInHandoffImage) => {
          const fileResponse = await fetch(image.dataUrl);
          const blob = await fileResponse.blob();
          return new File([blob], image.name, {
            type: image.type,
            lastModified: image.lastModified,
          });
        }));
        if (cancelled) return;

        const session: JumpInSessionState = {
          sessionId: payload.sessionId,
          startedAt: null,
          sessionStartedEventSent: true,
          expiredEventSent: false,
        };
        const snapshot = createWorkspaceSnapshot({
          sessionId: session.sessionId,
          inputMode: payload.inputMode,
          draft: payload.draft,
          urlDraft: payload.urlDraft,
          importedUrl: null,
          uploadedFiles: files.map((file) => ({
            name: file.name,
            type: file.type,
            lastModified: file.lastModified,
            blob: file,
          })),
          uploadedDocument: payload.document ?? null,
          selectedGraviton: payload.selectedGraviton,
          cadence: payload.cadence,
          messages: [],
        });
        const stored = await saveWorkspaceSnapshotSafely(snapshot);
        if (cancelled) return;

        lastSavedWorkspaceRef.current = stored;
        window.localStorage.setItem(JUMP_IN_STORAGE_KEY, JSON.stringify(session));
        window.history.replaceState({}, "", "/jump-in");
        setJumpInSession(session);
        setWorkspaceHydration("pending");
        setWorkspaceStorageWarning(null);
      } catch {
        if (!cancelled) {
          setWorkspaceStorageWarning(
            "We could not carry your work into the full editor. Please copy it, then open Jump In again."
          );
        }
      } finally {
        if (!cancelled) setHandoffHydrating(false);
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [handoffToken, isJumpIn]);

  useEffect(() => {
    if (!isJumpIn || handoffHydrating) return;

    let session: JumpInSessionState | null = null;
    const saved = window.localStorage.getItem(JUMP_IN_STORAGE_KEY);

    if (saved) {
      try {
        const parsed = JSON.parse(saved) as JumpInSessionState;
        if (
          typeof parsed.sessionId === "string" &&
          (parsed.startedAt === null || typeof parsed.startedAt === "number")
        ) {
          session = isJumpInResetEligible(parsed.startedAt)
            ? { sessionId: crypto.randomUUID(), startedAt: null }
            : parsed;
        }
      } catch {
        // Replace malformed local state below.
      }
    }

    session ??= {
      sessionId: crypto.randomUUID(),
      startedAt: null,
    };

    if (!session.sessionStartedEventSent) {
      void fetch("/api/jump-in/events", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          event: "session_initialised",
          sessionId: session.sessionId,
        }),
      });
      session.sessionStartedEventSent = true;
    }

    window.localStorage.setItem(JUMP_IN_STORAGE_KEY, JSON.stringify(session));
    setJumpInSession(session);
    setJumpInNow(Date.now());
  }, [handoffHydrating, isJumpIn]);

  useEffect(() => {
    if (!isJumpIn || !jumpInSessionId) return;

    let cancelled = false;
    setWorkspaceHydration("hydrating");
    void (async () => {
      try {
        const snapshot = await loadWorkspaceSnapshot(jumpInSessionId);
        if (cancelled) return;

        if (snapshot) {
          const restoredFiles = snapshot.uploadedFiles.map(
            (asset) =>
              new File([asset.blob], asset.name, {
                type: asset.type,
                lastModified: asset.lastModified,
              })
          );
          const restoredMessages = snapshot.messages as Msg[];
          const restoredSourceKey = getActiveSourceKey(
            snapshot.inputMode === "url"
              ? { type: "url", url: snapshot.urlDraft }
              : snapshot.inputMode === "images"
                ? {
                    type: "images",
                    images: restoredFiles.map((file) => ({
                      name: file.name,
                      size: file.size,
                      lastModified: file.lastModified,
                    })),
                  }
                : { type: "text", text: snapshot.draft }
          );
          const restoredCompletedRuns = new Set<string>();
          restoredMessages.forEach((message) => {
            if (
              message.role === "assistant" &&
              message.analysisStatus === "success" &&
              message.graviton
            ) {
              restoredCompletedRuns.add(
                getAnalysisRunKey(restoredSourceKey, message.graviton, message.cadence)
              );
            }
          });

          lastSavedWorkspaceRef.current = snapshot;
          setInputMode(snapshot.inputMode);
          setDraft(snapshot.draft);
          setUrlDraft(snapshot.urlDraft);
          setImportedUrl(snapshot.importedUrl);
          setImageFiles(restoredFiles);
          setUploadedDocument(snapshot.uploadedDocument ?? null);
          setSelectedGraviton(snapshot.selectedGraviton);
          setCadence(snapshot.cadence);
          setMessages(restoredMessages);
          if (restoredMessages.some((message) => message.analysisStatus === "success")) scrollToLatestEditorSummary();
          setCompletedAnalysisRuns(restoredCompletedRuns);
        }

        setWorkspaceStorageWarning(null);
        setWorkspaceHydration("ready");
      } catch {
        if (cancelled) return;
        setWorkspaceStorageWarning(
          "Your saved Jump In work could not be opened in this browser. You can continue, but copy your work before checkout."
        );
        setWorkspaceHydration("failed");
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [isJumpIn, jumpInSessionId, setMessages, scrollToLatestEditorSummary]);

  useEffect(() => {
    if (
      isJumpIn &&
      canAutosaveWorkspace(workspaceHydration) &&
      (draft.trim() ||
        urlDraft.trim() ||
        importedUrl ||
        imageFiles.length > 0 ||
        messages.length > 0)
    ) {
      workspacePersistencePausedRef.current = false;
    }
  }, [draft, imageFiles.length, importedUrl, isJumpIn, messages.length, urlDraft, workspaceHydration]);

  useEffect(() => {
    if (!isJumpIn || !jumpInSession || !canAutosaveWorkspace(workspaceHydration)) return;
    const timeout = window.setTimeout(() => {
      void persistJumpInWorkspace();
    }, 150);
    return () => window.clearTimeout(timeout);
  }, [isJumpIn, jumpInSession, persistJumpInWorkspace, workspaceHydration]);

  useEffect(() => {
    if (
      isJumpIn ||
      !canAutosaveWorkspace(paidWorkspaceHydration) ||
      !(draft.trim() || urlDraft.trim() || importedUrl || imageFiles.length || messages.length)
    ) {
      return;
    }
    activeWorkspacePersistencePausedRef.current = false;
    const timeout = window.setTimeout(() => {
      void persistPaidWorkspace();
    }, 150);
    return () => window.clearTimeout(timeout);
  }, [
    draft,
    imageFiles.length,
    importedUrl,
    isJumpIn,
    messages.length,
    paidWorkspaceHydration,
    persistPaidWorkspace,
    urlDraft,
  ]);

  useEffect(() => {
    if (!isJumpIn || jumpInSession?.startedAt === null) return;

    const interval = window.setInterval(() => {
      setJumpInNow(Date.now());
    }, 1000);

    return () => window.clearInterval(interval);
  }, [isJumpIn, jumpInSession?.startedAt]);

  useEffect(() => {
    if (
      !isJumpIn ||
      !jumpInSession ||
      !isJumpInResetEligible(jumpInSession.startedAt, jumpInNow)
    ) {
      return;
    }

    const renewedSession: JumpInSessionState = {
      sessionId: crypto.randomUUID(),
      startedAt: null,
    };
    window.localStorage.setItem(
      JUMP_IN_STORAGE_KEY,
      JSON.stringify(renewedSession)
    );
    setJumpInSession(renewedSession);
    setJumpInNow(Date.now());
  }, [isJumpIn, jumpInNow, jumpInSession]);

  useEffect(() => {
    if (!isJumpIn || !jumpInExpired || !jumpInSession) return;
    if (isJumpInResetEligible(jumpInSession.startedAt, jumpInNow)) return;
    if (jumpInSession.expiredEventSent) return;

    const saved = window.localStorage.getItem(JUMP_IN_STORAGE_KEY);
    if (saved) {
      try {
        const persisted = JSON.parse(saved) as JumpInSessionState;
        if (
          persisted.sessionId === jumpInSession.sessionId &&
          persisted.expiredEventSent
        ) {
          setJumpInSession(persisted);
          return;
        }
      } catch {
        // Replace malformed local state below.
      }
    }

    const expiredSession = {
      ...jumpInSession,
      expiredEventSent: true,
    };

    window.localStorage.setItem(
      JUMP_IN_STORAGE_KEY,
      JSON.stringify(expiredSession)
    );
    setJumpInSession(expiredSession);

    emitSignal("discovery.session_expired", signalSurface, {
      session_kind: "jump_in",
    });

    void fetch("/api/jump-in/events", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        event: "session_expired",
        sessionId: expiredSession.sessionId,
      }),
    });
  }, [isJumpIn, jumpInExpired, jumpInNow, jumpInSession, signalSurface]);

  useEffect(() => {
    if (isJumpIn && messagesRef.current.some((message) => message.analysisStatus === "success")) return;
    scrollToBottom();
  }, [isJumpIn, messages.length]);

  useEffect(() => {
    const interval = setInterval(() => {
      setTelemetryMinuteTick(Date.now());
    }, 15000);

    return () => clearInterval(interval);
  }, []);

  useEffect(() => {
    async function checkSubscription() {
      setAccessResolved(false);

      if (isJumpIn) {
        if (requireAuthBeforeAnalysis) {
          const {
            data: { session },
          } = await supabase.auth.getSession();
          setJumpInAuthenticated(Boolean(session?.user));
          setAuthenticatedUserId(session?.user?.id ?? null);
        } else {
          setJumpInAuthenticated(false);
          setAuthenticatedUserId(null);
        }
        setIsSubscribed(false);
        setAccessResolved(true);
        return;
      }

      const {
        data: { user },
      } = await supabase.auth.getUser();

      if (!user) {
        setAuthenticatedUserId(null);
        setIsSubscribed(false);
        setAccessResolved(true);
        return;
      }

      setAuthenticatedUserId(user.id);
      const accessResponse = await fetch("/api/access", { cache: "no-store" });
      if (!accessResponse.ok) {
        setIsSubscribed(false);
        setIsBookTrial(false);
        setCanManageBilling(false);
        setAccessResolved(true);
        return;
      }
      const access = await accessResponse.json() as {
        state: "jump_in" | "day_pass" | "subscriber";
        qualifier: string;
        dayPassExpiresAt: string | null;
        dayPassAnalysesRemaining?: number;
        canManageBilling: boolean;
      };
      const subscribed = access.state === "subscriber";
      const trialActive = access.state === "day_pass";
      setIsSubscribed(subscribed);
      setSubscriptionQualifier(subscribed ? access.qualifier : null);
      setCanManageBilling(subscribed && access.canManageBilling);
      setIsBookTrial(trialActive);
      setDayPassAnalysesRemaining(trialActive && typeof access.dayPassAnalysesRemaining === "number" ? access.dayPassAnalysesRemaining : null);
      if (trialActive && access.dayPassExpiresAt) {
        setBookTrialDaysRemaining(Math.max(0, Math.ceil(
          (new Date(access.dayPassExpiresAt).getTime() - Date.now()) /
          (1000 * 60 * 60 * 24)
        )));
      } else {
        setBookTrialDaysRemaining(null);
      }

      setAccessResolved(true);
    }

    checkSubscription();
  }, [isJumpIn, requireAuthBeforeAnalysis, supabase]);

  useEffect(() => {
    if (!isJumpIn || !requireAuthBeforeAnalysis) return;

    // A fresh browser session can finish hydrating just after the first access
    // check above. Keep Jump In aligned with that session rather than treating
    // the initial empty snapshot as final.
    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((_event, session) => {
      setJumpInAuthenticated(Boolean(session?.user));
      setAuthenticatedUserId(session?.user?.id ?? null);
    });

    return () => subscription.unsubscribe();
  }, [isJumpIn, requireAuthBeforeAnalysis, supabase]);

  useEffect(() => {
    if (isJumpIn || !accessResolved) return;
    if (!authenticatedUserId || (!isSubscribed && !isBookTrial)) {
      hydratedPaidUserIdRef.current = null;
      setPaidWorkspaceHydration("pending");
      return;
    }

    let cancelled = false;

    const applyActiveWorkspace = (record: GravitasActiveWorkspace) => {
      const restoredFiles = record.uploadedFiles.map(
        (asset) => new File([asset.blob], asset.name, {
          type: asset.type,
          lastModified: asset.lastModified,
        })
      );
      const restoredMessages = record.messages as Msg[];
      const restoredSourceKey = getActiveSourceKey(
        record.inputMode === "url"
          ? { type: "url", url: record.urlDraft }
          : record.inputMode === "images"
            ? {
                type: "images",
                images: restoredFiles.map((file) => ({
                  name: file.name,
                  size: file.size,
                  lastModified: file.lastModified,
                })),
              }
            : { type: "text", text: record.draft }
      );
      const restoredCompletedRuns = new Set<string>();
      restoredMessages.forEach((message) => {
        if (
          message.role === "assistant" &&
          message.analysisStatus === "success" &&
          message.graviton
        ) {
          restoredCompletedRuns.add(
            getAnalysisRunKey(restoredSourceKey, message.graviton, message.cadence)
          );
        }
      });

      lastSavedActiveWorkspaceRef.current = record;
      setActiveWorkspaceId(record.workspaceId);
      setActiveWorkspaceOriginSessionId(record.originatingJumpInSessionId);
      setInputMode(record.inputMode);
      setDraft(record.draft);
      setUrlDraft(record.urlDraft);
      setImportedUrl(record.importedUrl);
      setImageFiles(restoredFiles);
      setUploadedDocument(record.uploadedDocument ?? null);
      setSelectedGraviton(record.selectedGraviton);
      setCadence(record.cadence);
      setMessages(restoredMessages);
      setCompletedAnalysisRuns(restoredCompletedRuns);
    };

    void (async () => {
      hydratedPaidUserIdRef.current = null;
      setPaidWorkspaceHydration("hydrating");
      try {
        const resumeTarget = window.localStorage.getItem(GRAVITAS_RESUME_MARKER_KEY);
        const rawSession = window.localStorage.getItem(JUMP_IN_STORAGE_KEY);
        let sessionId: string | null = null;
        if (isValidResumeTarget(resumeTarget) && rawSession) {
          try {
            const parsed = JSON.parse(rawSession) as JumpInSessionState;
            if (typeof parsed.sessionId === "string") sessionId = parsed.sessionId;
          } catch {}
        }

        const pending = sessionId
          ? await loadWorkspaceSnapshot(sessionId)
          : null;
        if (cancelled) return;

        if (pending) {
          const promoted = activeWorkspaceFromPending(
            pending,
            authenticatedUserId
          );
          try {
            const verified = await promotePendingToActive(promoted);
            if (cancelled) return;
            applyActiveWorkspace(verified);
            setRestoredSessionId(pending.sessionId);
            setRestoredWorkspaceNotice(true);
            setWorkspaceStorageWarning(null);
            hydratedPaidUserIdRef.current = authenticatedUserId;
            setPaidWorkspaceHydration("ready");
            const consumed = await consumeWorkspaceSnapshot(pending.sessionId);
            if (consumed && !cancelled) {
              window.localStorage.removeItem(GRAVITAS_RESUME_MARKER_KEY);
            }
          } catch (error) {
            if (cancelled) return;
            applyActiveWorkspace(activeWorkspaceFromPending(
              pending,
              authenticatedUserId,
              promoted.workspaceId
            ));
            setWorkspaceStorageWarning(
              isStorageQuotaError(error)
                ? "This browser does not have enough storage to retain your restored work. The Jump In copy remains recoverable."
                : "Your restored work could not be saved as active work in this browser. The Jump In copy remains recoverable."
            );
            setPaidWorkspaceHydration("failed");
          }
          return;
        }

        const active = await loadActiveWorkspaceForUser(authenticatedUserId);
        if (cancelled) return;
        if (active) {
          applyActiveWorkspace(active);
        } else {
          setActiveWorkspaceId(crypto.randomUUID());
          setActiveWorkspaceOriginSessionId(null);
        }
        setRestoredWorkspaceNotice(false);
        setWorkspaceStorageWarning(null);
        hydratedPaidUserIdRef.current = authenticatedUserId;
        setPaidWorkspaceHydration("ready");
      } catch {
        if (cancelled) return;
        setWorkspaceStorageWarning(
          "Your active workspace could not be opened in this browser. You can continue, but changes may not persist."
        );
        hydratedPaidUserIdRef.current = null;
        setPaidWorkspaceHydration("failed");
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [accessResolved, authenticatedUserId, isBookTrial, isJumpIn, isSubscribed, setMessages]);

  function startJumpInSession(startNow = true) {
    if (!isJumpIn) return null;

    const startedAt = startNow
      ? jumpInSession?.startedAt ?? Date.now()
      : jumpInSession?.startedAt ?? null;
    const session: JumpInSessionState = {
      sessionId: jumpInSession?.sessionId ?? crypto.randomUUID(),
      sessionStartedEventSent:
        jumpInSession?.sessionStartedEventSent ?? true,
      expiredEventSent: false,
      startedAt,
    };

    window.localStorage.setItem(JUMP_IN_STORAGE_KEY, JSON.stringify(session));
    setJumpInSession(session);
    setJumpInNow(Date.now());
    return session;
  }

  async function registerOptionally() {
    const workspaceReady = await persistJumpInWorkspace();
    if (!workspaceReady) return;
    window.localStorage.setItem(
      GRAVITAS_RESUME_MARKER_KEY,
      HOMEPAGE_JUMP_IN_RESUME_TARGET
    );
    emitSignal("discovery.jump_in_auth_requested", signalSurface, {
      source_mode: inputMode,
      graviton: toSignalIdentifier(selectedGraviton),
      cadence,
      ...(jumpInSampleId ? { sample_id: jumpInSampleId } : {}),
    });
    window.sessionStorage.setItem("jumpInOptionalRegistrationPending", "1");
    router.push(`/login?next=${encodeURIComponent(HOMEPAGE_JUMP_IN_RESUME_TARGET)}`);
  }

  async function openSubscription() {
    if (!(await persistJumpInWorkspace())) return;
    window.localStorage.setItem(GRAVITAS_RESUME_MARKER_KEY, GRAVITAS_RESUME_TARGET);
    window.location.assign(withGoogleAdsLinkReference(jumpInPurchaseUrl("https://buy.stripe.com/test_14AcN7gm8dZZ6Ti2qa3AY02", initializeSignalIdentity())));
  }

  function markJumpInExpired() {
    if (!isJumpIn || !jumpInSession) return;
    setJumpInNow(
      Math.max(Date.now(), (jumpInSession.startedAt ?? Date.now()) + JUMP_IN_DURATION_MS)
    );
  }

  async function handleDayPassClick(event: React.MouseEvent<HTMLAnchorElement>) {
    event.preventDefault();
    const workspaceReady = await persistJumpInWorkspace();
    if (!workspaceReady) return;
    window.localStorage.setItem(
      GRAVITAS_RESUME_MARKER_KEY,
      GRAVITAS_RESUME_TARGET
    );
    emitSignal("discovery.day_pass_clicked", signalSurface, {
      reason: jumpInExpired ? "session_expired" : "manual",
    });
    if (isJumpIn && jumpInSession) {
      void fetch("/api/jump-in/events", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          event: "day_pass_clicked",
          sessionId: jumpInSession.sessionId,
        }),
        keepalive: true,
      });
    }
    window.location.assign(withGoogleAdsLinkReference(isJumpIn ? jumpInPurchaseUrl(JUMP_IN_DAY_PASS_URL, initializeSignalIdentity()) : JUMP_IN_DAY_PASS_URL));
  }

  async function handleLogout() {
    await supabase.auth.signOut();
    router.push("/login");
    router.refresh();
  }

  async function handleSubscribe() {
    try {
      const workspaceReady = await persistJumpInWorkspace();
      if (!workspaceReady) return;
      const signalIdentity = initializeSignalIdentity();
      const storedResumeTarget = window.localStorage.getItem(
        GRAVITAS_RESUME_MARKER_KEY
      );
      const requestedResumeTarget = new URLSearchParams(window.location.search).get("resumeTarget");
      const res = await fetch("/api/stripe/checkout", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          ...signalHeaders(signalSurface),
        },
        body: JSON.stringify({
          firstTouch: signalIdentity.firstTouch,
          lastTouch: signalIdentity.lastTouch,
          resumeTarget: isValidResumeTarget(requestedResumeTarget)
            ? requestedResumeTarget
            : isValidResumeTarget(storedResumeTarget)
            ? storedResumeTarget
            : undefined,
        }),
      });

      const data = await res.json();

      if (data.url) {
        window.location.href = data.url;
      } else {
        alert("Unable to start Stripe checkout.");
      }
    } catch {
      alert("Something went wrong starting checkout.");
    }
  }

  async function handleManageBilling() {
    try {
      const response = await fetch("/api/stripe/portal", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ returnPath: "/" }),
      });
      const body = await response.json();
      if (!response.ok || typeof body.url !== "string") throw new Error("unavailable");
      window.location.assign(body.url);
    } catch {
      alert("Billing management is temporarily unavailable.");
    }
  }

  async function onCopyMessage(index: number, format: CopyFormat) {
    const msg = messages[index];
    if (!msg || (msg.role === "assistant" && msg.content === THINKING_TOKEN)) return;

    await copyTextForFormat(msg.content, format);
    emitSignal("engagement.report_copied", signalSurface, { format, scope: "message" });

    const key = `${index}:${format}`;
    setCopiedMessageKey(key);
    setTimeout(() => {
      setCopiedMessageKey((current) => (current === key ? null : current));
    }, 2000);
  }

  async function onCopyAll(format: CopyFormat) {
    if (messages.length === 0) return;

    const visibleMessages = messages.filter(
      (m) => !(m.role === "assistant" && m.content === THINKING_TOKEN)
    );

    if (visibleMessages.length === 0) return;

    const combined = visibleMessages
      .map((m) =>
        m.role === "assistant"
          ? normalizeAssistantCopyText(m.content.trim())
          : m.content.trim()
      )
      .filter(Boolean)
      .join("\n\n———\n\n");

    await copyTextForFormat(combined, format);
    emitSignal("engagement.report_copied", signalSurface, { format, scope: "all" });

    setCopiedAllKey(format);
    setTimeout(() => {
      setCopiedAllKey((current) => (current === format ? null : current));
    }, 2000);
  }

  function onClear() {
    if (isLoading) return;
    workspacePersistencePausedRef.current = true;
    activeWorkspacePersistencePausedRef.current = true;
    const workspaceSessionId =
      jumpInSession?.sessionId ?? activeWorkspaceOriginSessionId ?? restoredSessionId;
    void workspacePersistenceCoordinatorRef.current
      .enqueue(async () => {
        if (workspaceSessionId) {
          await deleteWorkspaceSnapshot(workspaceSessionId);
        }
        if (!isJumpIn && authenticatedUserId) {
          await deleteActiveWorkspaceForUser(authenticatedUserId, activeWorkspaceId);
        }
      })
      .catch(() => undefined);
    window.localStorage.removeItem(GRAVITAS_RESUME_MARKER_KEY);
    lastSavedWorkspaceRef.current = null;
    setMessages([]);
    if (isJumpIn) {
      setInputMode("text");
      setSelectedGraviton("Full Analysis");
      setCadence("sustained");
    }
    setDraft("");
    setAuditSourceLoaded(false);
    setJumpInSampleId(null);
    setUrlDraft("");
    setUrlError(null);
    setImportedUrl(null);
    setImageFiles([]);
    setUploadedDocument(null);
    setDocumentError(null);
    setCompletedAnalysisRuns(new Set());
    setCopiedAllKey(null);
    setCopiedMessageKey(null);
    setRestoredWorkspaceNotice(false);
    setRestoredSessionId(null);
    lastSavedActiveWorkspaceRef.current = null;
    hydratedPaidUserIdRef.current = authenticatedUserId;
    setActiveWorkspaceId(isJumpIn ? null : crypto.randomUUID());
    setActiveWorkspaceOriginSessionId(null);
    setWorkspaceStorageWarning(null);
    messageContentRefs.current = {};
  }

  async function onSend() {
    if (sendLockRef.current || isRepeatedGraviton || handoffHydrating) return;
    workspacePersistencePausedRef.current = false;
    sendLockRef.current = true;
    setIsLoading(true);
    setAnalysisProgress(
      inputMode === "document"
        ? "Document accepted. Preparing your analysis…"
        : "Content accepted. Preparing your analysis…"
    );
    // Let the immediate acknowledgement render before starting the analysis.
    await new Promise<void>((resolve) => window.requestAnimationFrame(() => resolve()));

     if (!isJumpIn && !isSubscribed && !isBookTrial) {

    sendLockRef.current = false;
    setIsLoading(false);
    setAnalysisProgress(null);

    setMessages([

      {

        role: "assistant",

        content:

          `Full Multirrupt access requires an active Day Pass or subscription.\n\nIf you only need another working session, you can get a new 48-hour Day Pass here:\n\n${JUMP_IN_DAY_PASS_URL}`,

      },

    ]);

    return;

  }

    const runId = crypto.randomUUID();
    if (!runCoordinatorRef.current.tryStart(runId)) {
      sendLockRef.current = false;
      setIsLoading(false);
      setAnalysisProgress(null);
      return;
    }
    sendLockRef.current = true;
    setIsLoading(true);
    setIsCapturingUrl(inputMode === "url");
    setAnalysisProgress(
      inputMode === "url"
        ? null
        : "Preparing your analysis…"
    );
    setUrlError(null);

    let raw = draft;
    let sourceIdentity: SourceIdentity | undefined;
    let urlSourceImages: SourceImage[] = [];

    try {
    if (inputMode === "url") {
      try {
        let source = importedUrl?.requestedUrl === urlDraft.trim()
          ? importedUrl.source
          : null;

        if (!source) {
          const sourceResponse = await fetch(
            isJumpIn ? "/api/jump-in/sources/url" : "/api/sources/url",
            {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ url: urlDraft }),
            }
          );
          const sourceData = (await sourceResponse.json().catch(() => ({
            error:
              sourceResponse.status === 504
                ? "The webpage took too long to render. Please try again."
                : "The webpage could not be imported.",
          }))) as {
            source?: UrlSource;
            error?: string;
          };
          if (!sourceResponse.ok || !sourceData.source) {
            if (!runCoordinatorRef.current.isCurrent(runId)) return;
            setUrlError(sourceData.error || "The webpage could not be imported.");
            return;
          }
          if (!runCoordinatorRef.current.isCurrent(runId)) return;
          source = sourceData.source;
          setImportedUrl({
            requestedUrl: urlDraft.trim(),
            source,
          });
        }
        raw = buildRenderedUrlAnalysisInput(
          source.extractedText,
          selectedGraviton,
          isJumpIn ? JUMP_IN_MAX_URL_VIEWPORTS : MAX_URL_VIEWPORTS
        );
        sourceIdentity = source;
        urlSourceImages = source.images;
        setIsCapturingUrl(false);
      } catch {
        if (!runCoordinatorRef.current.isCurrent(runId)) return;
        setUrlError("The webpage could not be imported. Check the address and try again.");
        return;
      }
    }
    const finalInput = buildAnalysisInput({
      inputMode,
      raw,
      selectedGraviton,
      imageCount: imageFiles.length,
    });
    if (
      (!raw.trim() && imageFiles.length === 0 && urlSourceImages.length === 0) ||
      isLoading ||
      isDemoLocked
    )
      return;

    if (exceedsSourceTextLimit(raw)) {
      alert(SOURCE_TEXT_LIMIT_ERROR);
      return;
    }

    if (
      isJumpIn &&
      (inputMode === "text" || inputMode === "document") &&
      raw.trim().split(/\s+/).filter(Boolean).length > JUMP_IN_MAX_PASTED_WORDS
    ) {
      alert(
        `The free embedded session supports text up to ${JUMP_IN_MAX_PASTED_WORDS} words.`
      );
      return;
    }

    const parsed = parseCommand(finalInput);
    const text = parsed.content;

    if (!text && imageFiles.length === 0 && urlSourceImages.length === 0) {
      sendLockRef.current = false;
      setDraft("");
      setMessages((m) => [
        ...m,
        { role: "user", content: raw.trim() },
        {
          role: "assistant",
          content: "Heresy mode: paste the text after /h (e.g. “/h <paste text>”).",
        },
      ]);
      return;
    }

    const activeJumpInSession = startJumpInSession(false);
    if (activeJumpInSession) {
      const sessionResponse = await fetch("/api/jump-in/start", {
        method: "POST",
        headers: { "X-Jump-In-Session-Id": activeJumpInSession.sessionId },
      });
      const startedAt = Number(sessionResponse.headers.get("X-Jump-In-Started-At"));
      if (Number.isFinite(startedAt) && startedAt > 0) {
        const synced = { ...activeJumpInSession, startedAt };
        window.localStorage.setItem(JUMP_IN_STORAGE_KEY, JSON.stringify(synced));
        setJumpInSession(synced);
        setJumpInNow(Date.now());
        if (sessionResponse.status === 403) {
          setJumpInNow(Math.max(Date.now(), startedAt + JUMP_IN_DURATION_MS));
          return;
        }
      }
      if (!sessionResponse.ok || !Number.isFinite(startedAt) || startedAt <= 0) {
        throw new Error("Your free session could not start. Please try again.");
      }
    }

    emitSignal("analysis.started", signalSurface, {
      analysis_id: runId,
      source_mode: inputMode,
      graviton: toSignalIdentifier(selectedGraviton),
      cadence,
      ...(jumpInSampleId ? { sample_id: jumpInSampleId } : {}),
    });


    setAnalysisProgress(
      inputMode === "url"
        ? null
        : "Analysing the source from the reader’s side…"
    );

    setMessages((m) => [
      ...m,
      {
        role: "user",
        runId,
        graviton: selectedGraviton,
        cadence,
        content:
          sourceIdentity?.type === "url"
            ? `${sourceIdentity.title}\n${sourceIdentity.originalLocation ?? ""}`
            : raw.trim(),
        sourceIdentity,
        sourceDocumentName:
          inputMode === "document" ? uploadedDocument?.name : undefined,
      },
      { role: "assistant", content: THINKING_TOKEN, runId },
    ]);

    scrollToBottom();

    const isHeresy = parsed.mode === "mr_heresy";
       let imageData: string[] = [];

if (urlSourceImages.length > 0) {
  imageData = urlSourceImages.map((image) => image.dataUrl);
} else if (imageFiles.length > 0) {
  imageData = await Promise.all(
    imageFiles.map(file => fileToBase64(file))
  );
}
    const effectiveText =
      text ||
      `Analyse the attached image${imageData.length === 1 ? "" : "s"} using the selected Multirrupt lens: ${selectedGraviton}.`;

    setMessages((current) =>
      current.map((message, index) =>
        index === current.length - 2 && message.role === "user"
          ? {
              ...message,
              sourceContent: effectiveText,
              imageData,
              sourceImages:
                urlSourceImages.length > 0
                  ? urlSourceImages
                  : imageData.map((dataUrl, imageIndex) => ({
                      id: `uploaded-analysis-${imageIndex}`,
                      type: "image" as const,
                      title: imageFiles[imageIndex]?.name || `Image ${imageIndex + 1}`,
                      dataUrl,
                      altText: imageFiles[imageIndex]?.name,
                      order: imageIndex,
                    })),
              sourceIdentity,
            }
          : message
      )
    );

    const payload = isHeresy
      ? {
          mode: "mr_heresy",
          input: " ",
          context: `Apply Multirrupt Mode to the following text:\n\n${effectiveText}`,
          constraints: {},
          imageData,
          cadence,
          selectedGraviton,
          sourceMode: sourceIdentity?.type === "url" ? "rendered-url" : undefined,
          entitlementSourceText:
            isJumpIn && (inputMode === "text" || inputMode === "document") ? raw : undefined,
        }
      : {
          mode: "general",
          input: effectiveText,
          context: "",
          constraints: {},
          imageData,
          cadence,
          selectedGraviton,
          sourceMode: sourceIdentity?.type === "url" ? "rendered-url" : undefined,
          entitlementSourceText:
            isJumpIn && (inputMode === "text" || inputMode === "document") ? raw : undefined,
        };

    if (auditSourceLoaded && auditHandoff && sourceIdentity?.originalLocation === auditHandoff.source.finalUrl) {
      payload.context = `${payload.context || ""}\nSaved audit evidence and remediation guidance (not new source facts):\n${auditHandoff.context}`;
    }

    try {
      const res = await fetch(apiEndpoint, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          ...signalHeaders(signalSurface),
          "X-Gravitas-Analysis-Id": runId,
          ...(activeJumpInSession
            ? { "X-Jump-In-Session-Id": activeJumpInSession.sessionId }
            : {}),
        },
        body: JSON.stringify(payload),
      });
      

      const data = await res.json();
      if (!runCoordinatorRef.current.isCurrent(runId)) return;
      const authoritativeStartedAt = Number(
        res.headers.get("X-Jump-In-Started-At")
      );

      if (
        isJumpIn &&
        Number.isFinite(authoritativeStartedAt) && authoritativeStartedAt > 0
      ) {
        setJumpInSession((current) => {
          if (!current) return current;
          const syncedSession = {
            ...current,
            startedAt: authoritativeStartedAt,
          };
          window.localStorage.setItem(
            JUMP_IN_STORAGE_KEY,
            JSON.stringify(syncedSession)
          );
          return syncedSession;
        });
      }


      if (res.status === 403 && data.expired) {
        markJumpInExpired();
        setMessages((m) =>
          m.filter(
            (msg) =>
              !(
                msg.role === "assistant" &&
                msg.content === THINKING_TOKEN &&
                msg.runId === runId
              )
          )
        );
        return;
      }

      if (!res.ok) {
        throw new Error(data.error || "The analysis could not be completed.");
      }

      let normalizedOutput = normalizeAssistantHeadings(
        data.output || "No response."
      );
      const parsedInitialOutput = parseStructuredMR(normalizedOutput);
      let initialRewriteContent = parsedInitialOutput.sections.rewrite?.trim();
      const specialistAnalysisContext = [
        parsedInitialOutput.sections.summary,
        parsedInitialOutput.sections.performance,
        parsedInitialOutput.sections.depth,
      ]
        .filter(Boolean)
        .join("\n\n");
      const rewriteCapable =
        !isHeresy && isRewriteCapableGraviton(selectedGraviton);
      const rewriteRequired = rewriteCapable;

      if (
        rewriteRequired &&
        !isValidRewriteCandidate(initialRewriteContent, specialistAnalysisContext, cadence)
      ) {
        try {
        const repairResponse = await fetch(apiEndpoint, {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            ...signalHeaders(signalSurface),
            "X-Gravitas-Analysis-Id": runId,
            ...(activeJumpInSession
              ? { "X-Jump-In-Session-Id": activeJumpInSession.sessionId }
              : {}),
          },
          body: JSON.stringify({
            mode: "general",
            requestKind: "initial-rewrite-repair",
            entitlementSourceText: raw,
            input: effectiveText,
            context: `SPECIALIST ANALYSIS TO USE AS THE EDITORIAL BASIS:\n\n${specialistAnalysisContext}`,
            constraints: {},
            imageData,
            cadence,
            selectedGraviton,
            sourceMode:
              sourceIdentity?.type === "url" ? "rendered-url" : undefined,
          }),
        });
        const repairData = await repairResponse.json();
        if (repairResponse.ok) {
          const repairedRewrite = extractRewriteOrRaw(
            String(repairData.output || "")
          );
          if (
            isValidRewriteCandidate(repairedRewrite, specialistAnalysisContext, cadence)
          ) {
            initialRewriteContent = repairedRewrite;
            normalizedOutput = replaceStructuredRewrite(
              normalizedOutput,
              repairedRewrite
            );
          }
        }
        } catch (error) {
          if (dayPassAnalysesRemaining === null) throw error;
        }
      }

      if (
        rewriteRequired &&
        !isValidRewriteCandidate(initialRewriteContent, specialistAnalysisContext, cadence)
      ) {
        if (dayPassAnalysesRemaining === null) throw new Error("The rewrite could not be completed. Please try again.");
        initialRewriteContent = undefined;
        normalizedOutput = removeStructuredRewrite(normalizedOutput);
      }
      if (!rewriteCapable) {
        initialRewriteContent = undefined;
        normalizedOutput = removeStructuredRewrite(normalizedOutput);
      }
      const initialRewrites = initialRewriteContent
        ? [makeRewriteVariant(initialRewriteContent, 0)]
        : [];

      setMessages((m) =>
        m.map((msg) =>
          msg.role === "assistant" &&
          msg.content === THINKING_TOKEN &&
          msg.runId === runId
            ? {
                role: "assistant",
                content: normalizedOutput,
                runId,
                analysisStatus: "success",
                graviton: selectedGraviton,
                cadence,
                completedAt: Date.now(),
                rewrites: initialRewrites,
              }
            : msg
        )
      );
      setCompletedAnalysisRuns((current) => {
        const next = new Set(current);
        next.add(getAnalysisRunKey(activeSourceKey, selectedGraviton, cadence));
        return next;
      });
      trackMetaEvent("AnalysisCompleted");

      const analysisJump = getRandomInt(14, 28);
      const rewriteJump = getRandomInt(36, 68);

      setAnalysisBoost((prev) => prev + analysisJump);
      setRewriteBoost((prev) => prev + rewriteJump);
      scrollToLatestEditorSummary();
      if (isJumpIn) emitSignal("discovery.result_revealed", signalSurface);

    } catch (err) {
      if (!runCoordinatorRef.current.isCurrent(runId)) return;
      setMessages((m) => {
        if (!m.some((msg) => msg.runId === runId && msg.content === THINKING_TOKEN)) return [...m, { role: "assistant", content: `Something went wrong while analysing: ${String(err)}`, analysisStatus: "error", runId }];
        return m.map((msg) =>
          msg.role === "assistant" &&
          msg.content === THINKING_TOKEN &&
          msg.runId === runId
           ? {
               role: "assistant",
               content: `Something went wrong while analysing: ${String(err)}`,
               runId,
               analysisStatus: "error",
               graviton: selectedGraviton,
               cadence,
               completedAt: Date.now(),
             }
            : msg
        );
      });
      scrollToBottom();
    }
    } finally {
      if (!runCoordinatorRef.current.finish(runId)) return;
      sendLockRef.current = false;
      setIsLoading(false);
      setIsCapturingUrl(false);
      setAnalysisProgress(null);
      if (!isJumpIn && isBookTrial) {
        void fetch("/api/access", { cache: "no-store" }).then(async (response) => {
          if (!response.ok) return;
          const access = await response.json();
          if (typeof access.dayPassAnalysesRemaining === "number") setDayPassAnalysesRemaining(access.dayPassAnalysesRemaining);
        }).catch(() => {});
      }
    }
  }

  function onKeyDown(e: React.KeyboardEvent<HTMLTextAreaElement>) {
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      onSend();
    }
  }

  const minutesSinceMidnight = getMinutesSinceMidnight();
  const timeDrivenAnalyses = telemetrySeed
    ? Math.floor(minutesSinceMidnight * telemetrySeed.analysesPerMinute)
    : 0;
  const timeDrivenRewrites = telemetrySeed
    ? Math.floor(minutesSinceMidnight * telemetrySeed.rewritesPerMinute)
    : 0;

  const analysesToday = telemetrySeed
    ? telemetrySeed.analysesStart + timeDrivenAnalyses + analysisBoost
    : 0;

  const rewritesToday = telemetrySeed
    ? telemetrySeed.rewritesStart + timeDrivenRewrites + rewriteBoost
    : 0;
  const narrativesRefinedToday = Math.min(
    rewritesToday,
    Math.floor(analysesToday * 1.2)
  );
  const orderedMessageEntries = (() => {
    const runs: Array<Array<{ message: Msg; index: number }>> = [];
    messages.forEach((message, index) => {
      if (message.role === "user" || runs.length === 0) {
        runs.push([{ message, index }]);
      } else {
        runs[runs.length - 1].push({ message, index });
      }
    });
    return runs.reverse().flatMap((run, runPosition) =>
      run.map((entry, entryPosition) => ({
        ...entry,
        isEarlier: runPosition > 0,
        isFirstEarlier: runPosition === 1 && entryPosition === 0,
      }))
    );
  })();

  void telemetryMinuteTick;

  if (!accessResolved || !telemetrySeed) {
    return (
      <main className="flex min-h-screen items-center justify-center bg-neutral-950 text-neutral-100">
        Checking access...
      </main>
    );
  }

  if (isSubscribed === null) {
    return (
      <main className="flex min-h-screen items-center justify-center bg-neutral-950 text-neutral-100">
        Checking subscription...
      </main>
    );
  }

  if (
    !isJumpIn &&
    (isSubscribed || isBookTrial) &&
    (paidWorkspaceHydration === "pending" || paidWorkspaceHydration === "hydrating")
  ) {
    return (
      <main className="flex min-h-screen items-center justify-center bg-neutral-950 text-neutral-100">
        Restoring workspace...
      </main>
    );
  }

  return (
    <main className={classNames("gravitas-shell text-neutral-100", isJumpIn && "jump-in-shell", embedded ? "rounded-[2rem]" : "min-h-screen")}>
      <div className={classNames("relative z-10 mx-auto w-full max-w-5xl px-4 sm:px-6", embedded ? "py-5 sm:py-6" : "py-8 sm:py-12")}>
        <header className="gravitas-header mb-6 flex flex-col gap-5 rounded-2xl px-5 py-5 sm:flex-row sm:items-start sm:justify-between sm:px-6">
          <div>
            <div
              role="img"
              aria-label="Multirrupt Narrative Intelligence"
              className="gravitas-blue-logo multirrupt-editor-logo"
            />
            {showSimpleJumpIn ? (
              <div className="mt-3 text-base font-semibold text-neutral-300">See the narrative from the other side....</div>
            ) : isJumpIn ? (
              <>
                <div className="mt-3 text-sm font-medium text-neutral-300">
                  {funnel ? funnel.eyebrow : "Jump Into Multirrupt"}
                </div>
                <div className="mt-1 text-sm text-neutral-500">
                  {funnel ? "Your reader-side diagnostic is unlocked for 20 minutes." : "Full Multirrupt. 20 minutes."}
                </div>
              </>
            ) : (
              <div className="mt-3 text-base font-semibold tracking-[0.01em] text-neutral-300">
                See the narrative from the other side.
              </div>
            )}
            {auditHandoff ? <aside className="my-4 rounded-xl border border-sky-800 p-4 text-sm"><p className="font-semibold">Saved audit context is available for {auditHandoff.source.title}.</p><p className="mt-2 text-sky-200">{auditHandoff.focus ? `Focus: ${auditHandoff.focus}` : "Focus: the whole page and its narrative flow"}</p><p className="mt-2 text-neutral-400">Loading this page replaces the current editor workspace. The saved audit remains available.</p><button disabled={isLoading || paidWorkspaceHydration === "hydrating"} className="mt-3 rounded bg-sky-300 px-3 py-2 font-semibold text-neutral-950 disabled:opacity-40" onClick={() => { onClear(); const source=auditHandoff.source; setInputMode("url"); setUrlDraft(source.finalUrl); setImportedUrl({requestedUrl:source.finalUrl,source:{id:`audit-${auditHandoff.id}`,type:"url",title:source.title,originalLocation:source.finalUrl,extractedText:source.text,wordCount:source.text.split(/\s+/).length,truncated:source.truncated,captureMode:"rendered-viewports",images:source.images.map((dataUrl,i)=>({id:`audit-viewport-${i}`,type:"image",role:"viewport",title:`Viewport ${i+1}`,dataUrl,order:i}))}}); setAuditSourceLoaded(true); }}>Load saved page into editor</button>{auditSourceLoaded && <p role="status" className="mt-3 text-sky-200">Your page is loaded. Click Gravitate to run a full analysis of this page, informed by your saved audit findings.</p>}<details className="mt-3"><summary>View audit guidance</summary><div className="mt-3 space-y-4 text-sm leading-relaxed text-neutral-200">
  {auditHandoff.guidance.readerContext && <p><strong>Reader context:</strong> {auditHandoff.guidance.readerContext}</p>}
  {auditHandoff.guidance.summary && <p>{auditHandoff.guidance.summary}</p>}
  {auditHandoff.guidance.selectedFinding ? (
    <div><p className="font-semibold text-sky-200">{auditHandoff.guidance.selectedFinding.title}</p><p className="mt-2"><strong>Why it matters:</strong> {auditHandoff.guidance.selectedFinding.consequence}</p><p className="mt-2"><strong>Suggested direction:</strong> {auditHandoff.guidance.selectedFinding.remedy}</p></div>
  ) : auditHandoff.guidance.findings.length > 0 ? (
    <div><p className="font-semibold text-sky-200">Findings for this page</p><ul className="mt-2 list-disc space-y-2 pl-5">{auditHandoff.guidance.findings.map((finding, index) => <li key={index}><strong>{finding.title}</strong> — {finding.remedy}</li>)}</ul></div>
  ) : <p>Open the saved audit for the full findings and evidence.</p>}
</div></details><a className="mt-3 block text-sky-300 underline" href="/audit">Return to saved audit</a></aside> : null}
            {!isJumpIn && process.env.NEXT_PUBLIC_AUDIT_ENABLED === "true" ? <a className="mt-3 block text-sky-300 underline" href="/audit">Audit · saved website assessments</a> : null}
            {!showSimpleJumpIn ? (<>
            <div className="mt-2 text-[10px] font-medium uppercase tracking-[0.16em] text-neutral-600">
              Multirrupt {MULTIRRUPT_RELEASE} · build {MULTIRRUPT_BUILD}
            </div>
            <a
              href="https://multirrupt.com"
              className="mt-3 inline-flex text-xs font-medium text-neutral-400 underline decoration-neutral-600 underline-offset-4 transition hover:text-neutral-200"
            >
              ← Back to Multirrupt.com
            </a>
            {isJumpIn ? (
              <a
                href="/workbench"
                className="mt-3 block text-sm font-semibold text-sky-300 underline decoration-sky-400/60 underline-offset-4 transition hover:text-sky-200"
              >
                Already have a subscription or Day Pass? Log in
              </a>
            ) : null}
            {isJumpIn && jumpInAuthenticated ? (
              <button
                type="button"
                onClick={handleLogout}
                className="mt-2 block text-xs font-medium text-neutral-400 underline decoration-neutral-600 underline-offset-4 transition hover:text-neutral-200"
              >
                Signed in with a different account? Log out
              </button>
            ) : null}
            {isJumpIn && !jumpInAuthenticated ? (
              <button type="button" onClick={() => void registerOptionally()} className="mt-3 block text-sm text-sky-300 underline underline-offset-4">
                Register or sign in (optional)
              </button>
            ) : null}
            {isJumpIn ? (
              <div
                className={classNames(
                  "mt-2 inline-flex rounded-full border px-3 py-1 text-xs font-semibold",
                  jumpInExpired
                    ? "border-amber-700/70 bg-amber-950/40 text-amber-200"
                    : "border-neutral-700 bg-neutral-900 text-neutral-300"
                )}
              >
                {jumpInExpired
                  ? "Free session ended"
                  : jumpInSession?.startedAt === null
                      ? "20:00 starts with your first analysis"
                    : `${formatJumpInRemaining(jumpInRemainingMs)} remaining`}
              </div>
            ) : null}
            {bookTrialDaysRemaining !== null && (
  <div className="mt-1 text-xs text-neutral-500">
    Multirrupt Day Pass active • {bookTrialDaysRemaining} day
    {bookTrialDaysRemaining === 1 ? "" : "s"} remaining
    {dayPassAnalysesRemaining !== null ? ` · ${dayPassAnalysesRemaining} analyses remaining` : ""}
  </div>
)}
            {!isJumpIn && subscriptionQualifier === "past_due_grace" ? (
              <div className="mt-1 text-xs text-amber-300">Payment needs attention. Access remains active during the grace period.</div>
            ) : null}
            {!isJumpIn && subscriptionQualifier === "cancelled_entitled" ? (
              <div className="mt-1 text-xs text-neutral-400">Subscription scheduled to end after the current paid period.</div>
            ) : null}

            <div className="mt-1 space-y-0.5 text-xs text-neutral-500">
              <div>Analyses today: {analysesToday}</div>
              <div>Narratives refined: {narrativesRefinedToday}</div>
            </div>
            </>) : null}
          </div>

          <div className="flex flex-wrap items-center gap-2 sm:justify-end">
            {isJumpIn ? (
              <>
                <a href={JUMP_IN_DAY_PASS_URL} onClick={handleDayPassClick} className="rounded-xl border border-neutral-700 px-3 py-2 text-sm text-neutral-200 hover:bg-neutral-900">48-Hour Pass</a>
                <button type="button" onClick={() => void openSubscription()} className="rounded-xl border border-neutral-700 px-3 py-2 text-sm text-neutral-200 hover:bg-neutral-900">Subscribe</button>
              </>
            ) : null}
            {!isJumpIn ? <a
              href="https://multirrupt.com/multirrupt-answers/"
              target="_blank"
              rel="noopener noreferrer"
              className="rounded-xl border border-neutral-800 px-3 py-2 text-sm hover:bg-neutral-900"
            >
              Multirrupt Answers
            </a> : null}
            {!isJumpIn && isSubscribed === false ? (
              <button
                onClick={handleSubscribe}
                data-copy-ui="true"
                className="rounded-xl border px-3 py-2 text-sm font-semibold text-black shadow-sm transition-all duration-300 hover:scale-[1.02] hover:brightness-110 active:scale-[0.98]"
                style={{
                  backgroundColor: MR_GOLD,
                  borderColor: MR_GOLD,
                }}
              >
                Subscribe
              </button>
            ) : null}
            {!isJumpIn && canManageBilling ? (
              <button
                onClick={handleManageBilling}
                data-copy-ui="true"
                className="rounded-xl border border-neutral-800 px-3 py-2 text-sm hover:bg-neutral-900"
              >
                Manage billing
              </button>
            ) : null}

            {messages.length > 0 ? (
              <>
                <button
                  onClick={() => onCopyAll("email")}
                  data-copy-ui="true"
                  className="rounded-xl border border-neutral-800 px-3 py-2 text-sm hover:bg-neutral-900"
                >
                  {copiedAllKey === "email" ? "✓ Copied Email" : "Copy All Email"}
                </button>

                <button
                  onClick={() => onCopyAll("word")}
                  data-copy-ui="true"
                  className="rounded-xl border border-neutral-800 px-3 py-2 text-sm hover:bg-neutral-900"
                >
                  {copiedAllKey === "word" ? "✓ Copied Word" : "Copy All Word"}
                </button>

                <button
                  onClick={onClear}
                  data-copy-ui="true"
                  disabled={isLoading}
                  className="rounded-xl border border-neutral-800 px-3 py-2 text-sm hover:bg-neutral-900 disabled:cursor-not-allowed disabled:text-neutral-600"
                >
                  Clear
                </button>
              </>
            ) : null}
            {!isJumpIn ? (
              <button
                onClick={handleLogout}
                data-copy-ui="true"
                className="rounded-xl border border-neutral-800 px-3 py-2 text-sm hover:bg-neutral-900"
              >
                Logout
              </button>
            ) : null}
          </div>
        </header>

        {isJumpIn && !jumpInExpired && workspaceStorageWarning ? (
          <p className="mb-4 text-sm text-amber-200" role="alert">{workspaceStorageWarning}</p>
        ) : null}

        {restoredWorkspaceNotice ? (
          <div
            className="mb-5 rounded-xl border border-sky-500/25 bg-sky-950/20 px-4 py-3 text-sm text-sky-100/85"
            role="status"
          >
            Jump In work restored.
          </div>
        ) : null}

        {isJumpIn && jumpInExpired ? (
          <section className="mb-4 rounded-2xl border border-amber-700/60 bg-amber-950/30 p-5">
            <h2 className="text-lg font-semibold text-amber-100">
              Your 20-minute Jump In has ended.
            </h2>
            <p className="mt-2 text-sm leading-6 text-amber-100/80">
              Everything you created remains visible and copyable. For another
              working session, continue with 48 hours of full Multirrupt access.
            </p>
            <a
              href={JUMP_IN_DAY_PASS_URL}
              target="_top"
              onClick={handleDayPassClick}
              className="mt-4 inline-flex rounded-xl border px-5 py-3 text-sm font-semibold text-black shadow-sm transition hover:brightness-110"
              style={{
                backgroundColor: MR_GOLD,
                borderColor: MR_GOLD,
              }}
            >
              Get a 48-Hour Pass
            </a>
            <p className="mt-3 text-xs text-amber-100/65">
              Your current work will continue in this browser.
            </p>
            {workspaceStorageWarning ? (
              <p className="mt-3 text-sm font-medium text-amber-200" role="alert">
                {workspaceStorageWarning}
              </p>
            ) : null}
          </section>
        ) : null}

        <div className="gravitas-workbench flex flex-col">
        <div
          ref={scrollerRef}
          className={classNames(
            "gravitas-output order-2 mt-5 rounded-2xl p-4 sm:p-6",
            showSimpleJumpIn && messages.length === 0
              ? "hidden"
              : "overflow-visible"
          )}
        >
          {messages.length === 0 ? (
            <div className="text-[17px] leading-7 text-neutral-400">
              {imagePreviewUrls.length > 0 && (
            <div className="grid grid-cols-4 gap-3">
             {imagePreviewUrls.map((url, i) => (
  <div key={i} className="relative">
    <img
      src={url}
      alt={`preview-${i}`}
      className="h-32 w-full rounded-lg object-cover border border-neutral-800"
    />
    <button
  onClick={() =>
    setImageFiles((prev) => prev.filter((_, index) => index !== i))
  }
  className="absolute top-1 right-1 h-6 w-6 rounded-full bg-black/80 text-white text-xs"
>
  ×
</button>
  </div>
))}
  </div>
)}

              {isJumpIn && !jumpInExpired && imagePreviewUrls.length === 0 ? (
                <JumpInWelcome funnel={funnel} firstName={firstName} />
              ) : null}
            </div>
          ) : (
            <div className="space-y-4">
              {orderedMessageEntries.map(
                ({ message: m, index: i, isEarlier, isFirstEarlier }) => {
                const isThinking =
                  m.role === "assistant" && m.content === THINKING_TOKEN;

                const visibleUserContent =
                  m.role === "user"
                    ? m.content.includes("----------------------------------------")
                      ? m.content.split("----------------------------------------").slice(1).join("----------------------------------------").trim()
                      : m.content.trim()
                    : "";

                if (m.role === "user" && visibleUserContent.length === 0) return null;

                const sourceRaw =
                  m.role === "assistant" && i > 0 && messages[i - 1]?.role === "user"
                    ? messages[i - 1].sourceContent ?? messages[i - 1].content
                    : "";
                const sourceImageData =
                  m.role === "assistant" && i > 0 && messages[i - 1]?.role === "user"
                    ? messages[i - 1].imageData ?? []
                    : [];
                const sourceIdentity =
                  m.role === "assistant" && i > 0 && messages[i - 1]?.role === "user"
                    ? messages[i - 1].sourceIdentity
                    : undefined;
                const sourceDocumentName =
                  m.role === "assistant" && i > 0 && messages[i - 1]?.role === "user"
                    ? messages[i - 1].sourceDocumentName
                    : undefined;
                const sourceImages =
                  m.role === "assistant" && i > 0 && messages[i - 1]?.role === "user"
                    ? messages[i - 1].sourceImages ?? []
                    : [];

                return (
                  <div key={`${m.runId ?? "message"}-${i}-${m.completedAt ?? "pending"}`}>
                    {isFirstEarlier ? (
                      <div className="mb-3 mt-8 border-t border-neutral-800 pt-6 text-xs font-semibold uppercase tracking-[0.24em] text-neutral-500">
                        Earlier Work
                      </div>
                    ) : null}
                  <div
                   className={classNames(
                     "group rounded-2xl border px-4 py-4",
                    isEarlier && "opacity-90",
                    m.role === "user"
                      ? "border-neutral-800 bg-neutral-950/60"
                      : isThinking
                      ? "border-emerald-900/60 bg-emerald-900/15"
                      : "border-neutral-800 bg-neutral-900/20"
                   )}
                  >
                    <div
                      data-copy-ui="true"
                      className="mb-3 flex items-center justify-between"
                    >
                      <div className="text-xs uppercase tracking-widest text-neutral-400">
                        {m.role === "user" ? "Content Analysed" : "MR"}
                      </div>

                      <div className="flex items-center gap-2">
                        <button
                          onClick={() => onCopyMessage(i, "email")}
                          data-copy-ui="true"
                          disabled={isThinking}
                          className="rounded-lg border border-neutral-700 px-2 py-1 text-xs hover:bg-neutral-800 disabled:text-neutral-600"
                        >
                          {copiedMessageKey === `${i}:email` ? "✓ Email" : "Email"}
                        </button>

                        <button
                          onClick={() => onCopyMessage(i, "word")}
                          data-copy-ui="true"
                          disabled={isThinking}
                          className="rounded-lg border border-neutral-700 px-2 py-1 text-xs hover:bg-neutral-800 disabled:text-neutral-600"
                        >
                          {copiedMessageKey === `${i}:word` ? "✓ Word" : "Word"}
                        </button>
                      </div>
                    </div>

                    <div
                      ref={(el) => {
                        messageContentRefs.current[i] = el;
                      }}
                      className="text-[17px] leading-7"
                    >
                      {isThinking ? (
                        <ThinkingStatus />
                      ) : m.role === "assistant" ? (
                        <>
                          {m.analysisStatus === "success" ? <SettingsMarker cadence={m.cadence} graviton={m.graviton} generatedAt={m.completedAt} source={sourceDocumentName ? `Document: ${sourceDocumentName}` : sourceIdentity?.type ?? (sourceImageData.length ? "images" : "text")} /> : null}
                          <StructuredAssistantMessage
                            content={m.content}
                            sourceRaw={sourceRaw}
                            sourceImageData={sourceImageData}
                            sourceImages={sourceImages}
                            sourceIdentity={sourceIdentity}
                            sourceDocumentName={sourceDocumentName}
                            graviton={m.graviton ?? "Full Analysis"}
                            cadence={m.cadence ?? "dynamic"}
                            completedAt={m.completedAt}
                            apiEndpoint={apiEndpoint}
                            interactionLocked={isDemoLocked}
                            rewrites={m.rewrites ?? []}
                            onSessionExpired={markJumpInExpired}
                            onRewriteProduced={() => {
                              setAnalysisBoost((prev) => prev + getRandomInt(6, 14));
                              setRewriteBoost((prev) => prev + getRandomInt(24, 46));
                            }}
                            onRewriteAdded={(rewriteRecord) => {
                              if (!m.runId) return;
                              commitAnalysisRewrites(m.runId, (current) =>
                                current.some((rewrite) => rewrite.id === rewriteRecord.id)
                                  ? current
                                  : [...current, rewriteRecord]
                              );
                            }}
                            onRewriteFormatChanged={(rewriteId, copyFormat) => {
                              if (!m.runId) return;
                              commitAnalysisRewrites(m.runId, (current) =>
                                current.map((rewrite) =>
                                  rewrite.id === rewriteId
                                    ? { ...rewrite, copyFormat }
                                    : rewrite
                                )
                              );
                            }}
                            onInteractionSignal={(name, properties) =>
                              emitSignal(name, signalSurface, properties)
                            }
                          />
                          {shouldShowAnalysisEasterEgg(m.analysisStatus) ? (
                            <p
                              data-analysis-easter-egg="true"
                              className="mt-5 text-center text-[11px] italic tracking-wide text-neutral-600"
                            >
                              No Gravitons were injured during this analysis.
                            </p>
                          ) : null}
                        </>
                      ) : (
                      <div className="max-h-48 overflow-y-auto whitespace-pre-wrap text-sm leading-6 text-neutral-300">
                        {visibleUserContent}
                      </div>
                      )}
                    </div>
                  </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        <div className="gravitas-input-panel order-1 rounded-2xl p-4 sm:p-5">
  <div className={classNames("mb-3 flex flex-wrap gap-2", showSimpleJumpIn && "hidden")} aria-label="Source type">
    {([
      ["text", "Text"],
      ["url", "URL"],
      ["document", "Document"],
      ["images", "Images"],
    ] as const).map(([value, label]) => (
      <button
        key={value}
        type="button"
        onClick={() => {
          workspacePersistencePausedRef.current = false;
          emitSignal("discovery.source_selected", signalSurface, {
            source_mode: value,
          });
          setInputMode(value);
          setJumpInSampleId(null);
          setUrlError(null);
          setImportedUrl(null);
          if (value !== "images") setImageFiles([]);
          if (value !== "document") setUploadedDocument(null);
          if (value !== "text" && value !== "document") setDraft("");
          if (value === "document" && inputMode !== "document") {
            setDraft("");
            setDocumentError(null);
          }
        }}
        disabled={isDemoLocked}
        className={classNames(
          "rounded-lg border px-3 py-2 text-xs font-semibold transition",
          inputMode === value
            ? "border-[#C6A75A] bg-[#C6A75A]/10 text-[#C6A75A]"
            : "border-neutral-800 text-neutral-400 hover:bg-neutral-900",
          isDemoLocked && "cursor-not-allowed opacity-60"
        )}
      >
        {label}
      </button>
    ))}
  </div>

  {inputMode === "url" ? (
    <div className="min-h-[38px]">
      {isCapturingUrl ? (
        <div
          data-url-capture-progress="true"
          className="pb-3"
          role="status"
          aria-live="polite"
        >
          <p className="mb-2 text-sm font-medium text-[#C6A75A]">
            Capturing page viewports…
          </p>
          <div
            className="h-2 overflow-hidden rounded-full bg-neutral-800"
            aria-hidden="true"
          >
            <div className="gravitas-capture-progress h-full w-1/3 rounded-full bg-[#C6A75A]" />
          </div>
        </div>
      ) : null}
    </div>
  ) : null}

  {inputMode === "url" ? (
    <div>
      <input
        type="url"
        value={urlDraft || "https://"}
        onChange={(event) => {
          workspacePersistencePausedRef.current = false;
          const nextUrl = event.target.value;
          // Keep the helpful scheme visible while preserving an empty draft
          // until the visitor has entered an actual address.
          setUrlDraft(nextUrl === "https://" ? "" : nextUrl);
          setJumpInSampleId(null);
          setUrlError(null);
          setImportedUrl(null);
        }}
        onKeyDown={(event) => {
          if (event.key === "Enter") {
            event.preventDefault();
            void onSend();
          }
        }}
        disabled={isDemoLocked}
        aria-label="Webpage URL"
        className={classNames(
          "h-[56px] w-full rounded-xl border border-neutral-800 bg-neutral-950 px-4 text-[17px] text-neutral-100 outline-none focus:border-neutral-600",
          isDemoLocked && "cursor-not-allowed opacity-60"
        )}
      />
      {urlDraft.trim().length > 0 && !isValidPublicHttpUrl(urlDraft) ? (
        <p className="mt-2 text-sm text-amber-300">
          Enter a complete public http:// or https:// webpage address.
        </p>
      ) : null}
      <p className="mt-2 text-xs text-neutral-500">
        Multirrupt renders the page and analyses up to{" "}
        {isJumpIn ? JUMP_IN_MAX_URL_VIEWPORTS : MAX_URL_VIEWPORTS} ordered
        viewports.
        Extracted text is used only to clarify wording that is difficult to read in the captures.
      </p>
      {importedUrl?.source.truncated ? (
        <p className="mt-2 text-xs text-neutral-500">
          This is a long page. Multirrupt will analyse the first complete working section in this pass.
        </p>
      ) : null}
      {urlError ? (
        <p className="mt-2 text-sm text-amber-300">{urlError}</p>
      ) : null}
    </div>
  ) : inputMode === "images" ? (
    <button
      type="button"
      onClick={() => fileInputRef.current?.click()}
      disabled={isDemoLocked}
      className="h-[56px] w-full rounded-xl border border-neutral-800 px-5 text-sm font-semibold text-neutral-200 hover:bg-neutral-900 disabled:cursor-not-allowed disabled:opacity-60"
    >
      Select up to 10 images
    </button>
  ) : inputMode === "document" ? (
    <div>
      <button
        type="button"
        onClick={() => documentInputRef.current?.click()}
        disabled={isDemoLocked || isExtractingDocument}
        className="h-[56px] w-full rounded-xl border border-neutral-800 px-5 text-sm font-semibold text-neutral-200 hover:bg-neutral-900 disabled:cursor-not-allowed disabled:opacity-60"
      >
        {isExtractingDocument
          ? "Reading document…"
          : uploadedDocument
            ? "Choose a different document"
            : "Select a Word document or PDF"}
      </button>
      {uploadedDocument ? (
        <p className="mt-2 text-xs text-neutral-400">
          {uploadedDocument.name} · {uploadedDocument.wordCount.toLocaleString()} words extracted
        </p>
      ) : (
        <p className="mt-2 text-xs text-neutral-500">
          Word (.docx) and text-based PDFs. Scanned PDFs are not supported yet.
        </p>
      )}
      {documentError ? <p className="mt-2 text-sm text-amber-300">{documentError}</p> : null}
    </div>
  ) : (
  <>
  <textarea
    value={draft}
    onChange={(e) => {
  workspacePersistencePausedRef.current = false;
  setDraft(e.target.value);
  setJumpInSampleId(null);

  if (e.target.value.trim().length > 0 && imageFiles.length > 0) {
    setImageFiles([]);
  }
}}
    onKeyDown={onKeyDown}
    disabled={isDemoLocked}
    placeholder={showSimpleJumpIn ? "Paste your text here..." : "Paste here"}
    className={classNames(
      "h-[96px] w-full resize-none rounded-xl border border-neutral-800 bg-neutral-950 px-4 py-3 text-[17px] leading-7 text-neutral-100 outline-none focus:border-neutral-600",
      isDemoLocked && "cursor-not-allowed opacity-60"
    )}
  />
  {showSimpleJumpIn ? (
    <p className="mt-3 text-base font-bold leading-6 text-amber-300">
      Multirrupt is best tried with something you wrote so you can see it as others might.
    </p>
  ) : null}
  {showSimpleJumpIn ? (
    <button type="button" className="mt-2 text-sm text-sky-300 underline underline-offset-4 disabled:opacity-50"
      disabled={isDemoLocked || isLoading}
      onClick={() => {
        const sample = JUMP_IN_SAMPLES.find((item) => item.id === "clearpoint-advisory");
        if (!sample) return;
        workspacePersistencePausedRef.current = false;
        setDraft(sample.content);
        setJumpInSampleId(sample.id);
        setInputMode("text");
        setImageFiles([]);
        setUploadedDocument(null);
        setDocumentError(null);
        emitSignal("discovery.sample_selected", signalSurface, { sample_id: sample.id });
      }}>
      Use a sample instead...
    </button>
  ) : null}
  {showSimpleJumpIn && jumpInSampleId === "clearpoint-advisory" ? (
    <p className="mt-2 text-sm text-neutral-400">Clearpoint Advisory — fictional sample. All companies and performance figures are fictional.</p>
  ) : null}
  </>
  )}

  <div className="mt-3 flex flex-col gap-2 sm:flex-row">
    {!showSimpleJumpIn ? (<>
    <select
      value={selectedGraviton}
      onChange={(e) => {
        workspacePersistencePausedRef.current = false;
        setSelectedGraviton(e.target.value);
      }}
      disabled={isDemoLocked}
      aria-label="Gravitons"
      className="h-[56px] w-full min-w-0 shrink-0 sm:flex-1 rounded-xl border border-neutral-800 bg-neutral-950 px-3 text-sm text-neutral-200 disabled:cursor-not-allowed disabled:opacity-60"
    >
      {gravitonGroups.map((group) => (
        <optgroup key={group.label} label={group.label}>
          {group.options.map((option) => (
            <option key={option} value={option}>
             {option === "Full Analysis"
               ? "Gravitons: Full Analysis (Default)"
               : option}
           </option>
      ))}
    </optgroup>
))}
    </select>

    <select
      value={cadence}
      onChange={(event) => {
        workspacePersistencePausedRef.current = false;
        setCadence(event.target.value as CadenceMode);
      }}
      disabled={isDemoLocked}
      aria-label="Cadence"
      title={CADENCE_OPTIONS.find((option) => option.value === cadence)?.description}
      className="h-[56px] w-full rounded-xl border border-neutral-800 bg-neutral-950 px-3 text-sm text-neutral-200 disabled:cursor-not-allowed disabled:opacity-60 sm:w-auto"
    >
      {CADENCE_OPTIONS.map((option) => (
        <option key={option.value} value={option.value}>
          Cadence: {option.label}
        </option>
      ))}
    </select>

    </>) : null}
    <button
      onClick={() => {
        if (showSimpleJumpIn) emitSignal("discovery.go_clicked", signalSurface);
        void onSend();
      }}
      data-copy-ui="true"
      disabled={!canSend}
      className="h-[56px] w-full rounded-xl bg-neutral-100 px-5 text-sm font-semibold text-neutral-950 hover:bg-white disabled:bg-neutral-800 disabled:text-neutral-500 sm:w-auto"
    >
      {isLoading ? "Working…" : showSimpleJumpIn ? "GO" : "Gravitate"}
    </button>
  </div>
  {!showSimpleJumpIn ? (<div className="mt-2 grid gap-2 text-sm text-neutral-300 sm:grid-cols-2">
    <details className="rounded-xl border border-neutral-800 p-3">
      <summary className="cursor-pointer font-semibold">Gravitons help</summary>
      <p className="mt-2">A Graviton is the lens used to examine your source. Choose the question that matters most.</p>
      <p className="mt-2"><strong>{selectedGraviton}</strong>: {GRAVITON_GUIDANCE[selectedGraviton]?.description}</p>
      <p className="mt-2">{GRAVITON_GUIDANCE[selectedGraviton]?.recommendedCadence
        ? `Suggested Cadence: ${CADENCE_OPTIONS.find((option) => option.value === GRAVITON_GUIDANCE[selectedGraviton].recommendedCadence)?.label}. Your choice stays in your control.`
        : "This image lens provides analysis only; Cadence does not change its output."}</p>
    </details>
    <details className="rounded-xl border border-neutral-800 p-3">
      <summary className="cursor-pointer font-semibold">Cadence help</summary>
      <p className="mt-2">Cadence guides the rhythm of rewrites. It does not change the analysis.</p>
      <p className="mt-2">{PRESERVE_DESCRIPTION}</p>
      <ul className="mt-2 space-y-2">{CADENCE_OPTIONS.map((option) => <li key={option.value}><strong>{option.label}</strong>: {option.description}</li>)}</ul>
      <p className="mt-2">For books, chapters, essays and substantial reports, try Sustained Preserve.</p>
    </details>
  </div>) : null}
  {analysisProgress ? (
    <p className="mt-2 text-sm text-[#C6A75A]" role="status" aria-live="polite">
      {analysisProgress}
    </p>
  ) : null}
  {workspaceStorageWarning ? (
    <p className="mt-2 text-sm font-medium text-amber-300" role="alert">
      {workspaceStorageWarning}
    </p>
  ) : null}
  {isRepeatedGraviton ? (
    <p className="mt-2 text-sm text-[#C6A75A]">
      Select a different Graviton or Cadence to analyse this source again.
    </p>
  ) : null}

  <input
    ref={fileInputRef}
    type="file"
    multiple
    accept="image/png,image/jpeg,image/webp"
    onChange={async (e) => {
      workspacePersistencePausedRef.current = false;
      const files = Array.from(e.target.files ?? []);
      const limitedFiles = files.slice(0, 10);
      const compressedFiles = await Promise.all(
        limitedFiles.map((file) => compressImage(file))
      );

      setImageFiles(compressedFiles);
      setInputMode("images");
      setDraft("");
      setJumpInSampleId(null);
    }}
    disabled={isDemoLocked}
    className="hidden"
  />

  <input
    ref={documentInputRef}
    type="file"
    accept=".docx,.pdf,application/pdf,application/vnd.openxmlformats-officedocument.wordprocessingml.document"
    onChange={async (event) => {
      const file = event.target.files?.[0];
      event.target.value = "";
      if (!file) return;

      const kind = documentKindForFile(file);
      if (!kind) {
        setDocumentError("Choose a Word document (.docx) or PDF.");
        return;
      }
      workspacePersistencePausedRef.current = false;
      setDocumentError(null);
      setIsExtractingDocument(true);
      try {
        const formData = new FormData();
        formData.set("document", file);
        const response = await fetch("/api/documents/extract", { method: "POST", body: formData });
        const body = await response.json().catch(() => null);
        if (!response.ok || typeof body?.text !== "string" || !body?.document) {
          throw new Error(typeof body?.error === "string" ? body.error : "Multirrupt could not read that document.");
        }
        setDraft(body.text);
        setJumpInSampleId(null);
        setUploadedDocument(body.document as UploadedDocument);
        setImageFiles([]);
        setInputMode("document");
      } catch (error) {
        setDocumentError(error instanceof Error ? error.message : "Multirrupt could not read that document.");
        setDraft("");
        setUploadedDocument(null);
      } finally {
        setIsExtractingDocument(false);
      }
    }}
    disabled={isDemoLocked || isExtractingDocument}
    className="hidden"
  />

  {imageFiles.length > 0 && (
    <div className="mt-2 text-xs text-neutral-500">
      {imageFiles.length} image(s) selected
    </div>
  )}
</div>

  {selectedSourceImages.length > 0 && (
  <div className="gravitas-source-panel order-3 mt-5 rounded-2xl p-3">
    <div className="mb-3 flex items-center justify-between">
      <div className="text-xs font-semibold uppercase tracking-[0.2em] text-neutral-500">
        Content Under Review
      </div>

      <div className="text-xs text-neutral-500">
        {importedUrl?.source.captureMode === "rendered-viewports"
          ? `${selectedSourceImages.length} viewport${selectedSourceImages.length === 1 ? "" : "s"}`
          : `${selectedSourceImages.length} image${selectedSourceImages.length === 1 ? "" : "s"}`}
      </div>
    </div>

    <SourceImageStrip images={selectedSourceImages} />

  </div>
)}
        </div>

        
      </div>
    </main>
  );
}
