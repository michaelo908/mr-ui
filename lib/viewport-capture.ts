import { supportingHtmlEvidence } from "@/lib/audit/html-evidence";
import { fetchPublicHtml } from "@/lib/audit/public-html";
import { lookup } from "node:dns/promises";
import { isIP } from "node:net";
import sharp from "sharp";
import { captureFullPagePng } from "@/lib/screenshotone";
import {
  calculateViewportPositions,
  calculateDiscoveryPositions,
  extractHtmlTitle,
  MAX_URL_VIEWPORTS,
  stripHtmlToReadableText,
  type SourceImage,
} from "@/lib/sources";

const VIEWPORT = { width: 1280, height: 800 };
export const MAX_VIEWPORTS = MAX_URL_VIEWPORTS;
const MAX_FULL_PAGE_BYTES = 30_000_000;
const MAX_FULL_PAGE_PIXELS = 80_000_000;
const MAX_TOTAL_SCREENSHOT_BYTES = 3_000_000;
const HTML_TIMEOUT_MS = 15_000;
const MAX_HTML_BYTES = 5_000_000;
const MAX_HTML_REDIRECTS = 5;
const MAX_SUPPORTING_TEXT = 28_000;
export const AUDIT_MAX_SUPPORTING_TEXT = 50_000;
const DISCOVERY_CAPTURE_HEIGHT = 24_000;
const DESKTOP_USER_AGENT =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) " +
  "AppleWebKit/537.36 (KHTML, like Gecko) Chrome/149.0.0.0 Safari/537.36";
const TRANSIENT_DNS_RETRY_DELAY_MS = 150;

async function lookupPublicAddresses(hostname: string) {
  try {
    return await lookup(hostname, { all: true, verbatim: true });
  } catch (error) {
    const code =
      error && typeof error === "object" && "code" in error
        ? String(error.code)
        : "";
    if (code !== "EBUSY" && code !== "EAI_AGAIN") throw error;
    await new Promise((resolve) =>
      setTimeout(resolve, TRANSIENT_DNS_RETRY_DELAY_MS)
    );
    return lookup(hostname, { all: true, verbatim: true });
  }
}

function isPrivateAddress(address: string) {
  if (address === "::1" || address === "0.0.0.0") return true;
  if (address.includes(":")) {
    const normalized = address.toLowerCase();
    return (
      normalized.startsWith("fc") ||
      normalized.startsWith("fd") ||
      normalized.startsWith("fe8") ||
      normalized.startsWith("fe9") ||
      normalized.startsWith("fea") ||
      normalized.startsWith("feb")
    );
  }

  const parts = address.split(".").map(Number);
  if (parts.length !== 4 || parts.some((part) => !Number.isFinite(part))) return true;
  return (
    parts[0] === 10 ||
    parts[0] === 127 ||
    parts[0] === 0 ||
    (parts[0] === 169 && parts[1] === 254) ||
    (parts[0] === 172 && parts[1] >= 16 && parts[1] <= 31) ||
    (parts[0] === 192 && parts[1] === 168)
  );
}

export async function validatePublicBrowserUrl(url: URL) {
  if (!["http:", "https:"].includes(url.protocol)) {
    throw new Error("Only public HTTP and HTTPS pages can be analysed.");
  }
  if (
    url.username ||
    url.password ||
    url.hostname === "localhost" ||
    url.hostname.endsWith(".local")
  ) {
    throw new Error("That address is not a public webpage.");
  }

  const addresses = isIP(url.hostname)
    ? [{ address: url.hostname }]
    : await lookupPublicAddresses(url.hostname);
  if (addresses.length === 0 || addresses.some(({ address }) => isPrivateAddress(address))) {
    throw new Error("That address is not a public webpage.");
  }
}

async function fetchSupportingPage(initialUrl: URL) {
  let currentUrl = new URL(initialUrl.toString());

  for (let redirect = 0; redirect <= MAX_HTML_REDIRECTS; redirect += 1) {
    await validatePublicBrowserUrl(currentUrl);
    const response = await fetchPublicHtml(currentUrl, MAX_HTML_BYTES, HTML_TIMEOUT_MS, DESKTOP_USER_AGENT);

    if (response.status >= 300 && response.status < 400) {
      const location = response.location;
      if (!location || redirect === MAX_HTML_REDIRECTS) {
        throw new Error("The page redirected too many times.");
      }
      currentUrl = new URL(location, currentUrl);
      continue;
    }
    const contentType = response.contentType.toLowerCase();
    const html = response.html;
    const text = stripHtmlToReadableText(html);
    const title = extractHtmlTitle(html);
    if (
      /bot verification|verify (?:that )?you are not a robot|checking your browser|human verification/i.test(
        `${title}\n${text.slice(0, 1_000)}`
      )
    ) {
      throw new Error("The supporting text request returned bot verification.");
    }
    return {
      finalUrl: currentUrl,
      title,
      text,
      technicalEvidence: supportingHtmlEvidence(html, response.status, contentType),
    };
  }

  throw new Error("The page redirected too many times.");
}

// The short-lived content URL uses the same bounded, DNS-pinned public fetch.
async function fetchRenderedContent(contentUrl: string, pageUrl: URL, status?: string) {
  const url = new URL(contentUrl);
  if (url.protocol !== "https:") throw new Error("Invalid rendered content URL.");
  const response = await fetchPublicHtml(url, MAX_HTML_BYTES, HTML_TIMEOUT_MS, DESKTOP_USER_AGENT);
  if (response.status < 200 || response.status >= 300) throw new Error("Rendered content unavailable.");
  const text = stripHtmlToReadableText(response.html);
  const title = extractHtmlTitle(response.html);
  if (!text || /bot verification|verify (?:that )?you are not a robot|checking your browser|human verification/i.test(`${title}\n${text.slice(0, 1000)}`)) throw new Error("Rendered content unavailable.");
  return { finalUrl: pageUrl, title, text, technicalEvidence: `Rendered HTML from the same capture; this does not establish crawler access.\n${supportingHtmlEvidence(response.html, Number(status) || 0, "text/html").replace("HTTP status: 0", "HTTP status: unavailable")}` };
}

async function sliceFullPageCapture(
  fullPagePng: Buffer,
  finalUrl: URL,
  requestId: string,
  maxViewports: number,
  discoverySampling: boolean,
) {
  if (fullPagePng.length === 0 || fullPagePng.length > MAX_FULL_PAGE_BYTES) {
    throw new Error("The webpage capture was empty or too large.");
  }

  const metadata = await sharp(fullPagePng, {
    limitInputPixels: MAX_FULL_PAGE_PIXELS,
  }).metadata();
  const width = metadata.width ?? 0;
  const height = metadata.height ?? 0;
  if (metadata.format !== "png" || width < 640 || height < 240) {
    throw new Error("The webpage capture did not contain a valid desktop page.");
  }

  const scaledViewportHeight = Math.max(
    1,
    Math.round((VIEWPORT.height * width) / VIEWPORT.width)
  );
  const positions = (discoverySampling ? calculateDiscoveryPositions : calculateViewportPositions)(
    height,
    scaledViewportHeight,
    maxViewports
  );
  const images: SourceImage[] = [];
  let totalBytes = 0;

  for (let index = 0; index < positions.length; index += 1) {
    const top = Math.min(positions[index], Math.max(0, height - 1));
    const sliceHeight = Math.min(scaledViewportHeight, height - top);
    const bytes = await sharp(fullPagePng, {
      limitInputPixels: MAX_FULL_PAGE_PIXELS,
    })
      .extract({ left: 0, top, width, height: sliceHeight })
      .jpeg({ quality: 72, mozjpeg: true })
      .toBuffer();

    if (totalBytes + bytes.length > MAX_TOTAL_SCREENSHOT_BYTES && images.length > 0) {
      break;
    }
    totalBytes += bytes.length;
    images.push({
      id: crypto.randomUUID(),
      type: "image",
      role: "viewport",
      title: `Viewport ${index + 1} of ${positions.length}`,
      originalLocation: finalUrl.toString(),
      dataUrl: `data:image/jpeg;base64,${bytes.toString("base64")}`,
      altText: `Rendered webpage viewport ${index + 1} of ${positions.length}`,
      order: index,
      topOffset: top,
    });
  }

  if (images.length === 0) {
    throw new Error("Multirrupt could not create analysis viewports.");
  }

  console.info("Gravitas viewport slicing completed", {
    requestId,
    hostname: finalUrl.hostname,
    sourceWidth: width,
    sourceHeight: height,
    plannedViewports: positions.length,
    emittedViewports: images.length,
    emittedBytes: totalBytes,
  });

  return { images: images.map((image, index) => ({
    ...image,
    title: `Viewport ${index + 1} of ${images.length}`,
    altText: `Rendered webpage viewport ${index + 1} of ${images.length}`,
  })), imageBytesLimitReached: images.length < positions.length };
}

export async function captureRenderedPage(
  initialUrl: URL,
  maxViewports = MAX_VIEWPORTS,
  maxSupportingText = MAX_SUPPORTING_TEXT,
  discoverySampling = false,
) {
  const safeMaxViewports = Math.max(
    1,
    Math.min(MAX_VIEWPORTS, Math.floor(maxViewports))
  );
  const requestId = crypto.randomUUID();
  await validatePublicBrowserUrl(initialUrl);

  const supportingPagePromise = fetchSupportingPage(initialUrl).catch((error) => {
    console.warn("Supporting webpage text was unavailable", {
      requestId,
      hostname: initialUrl.hostname,
      error,
    });
    return undefined;
  });
  const capture = await captureFullPagePng(
    initialUrl,
    requestId,
    discoverySampling ? DISCOVERY_CAPTURE_HEIGHT : safeMaxViewports * VIEWPORT.height
  );
  let supportingPage = await supportingPagePromise;
  if (capture.contentUrl) {
    try { supportingPage = await fetchRenderedContent(capture.contentUrl, supportingPage?.finalUrl ?? initialUrl, capture.targetStatus); }
    catch { console.warn("ScreenshotOne rendered content unavailable; using separately fetched text if available", { requestId, hostname: initialUrl.hostname }); }
  }
  const finalUrl = supportingPage?.finalUrl ?? initialUrl;
  await validatePublicBrowserUrl(finalUrl);

  const targetStatus = Number(capture.targetStatus);
  if (Number.isFinite(targetStatus) && targetStatus >= 400) {
    throw new Error(`The page returned HTTP ${targetStatus}.`);
  }

  const { images, imageBytesLimitReached } = await sliceFullPageCapture(
    capture.bytes,
    finalUrl,
    requestId,
    safeMaxViewports,
    discoverySampling,
  );
  const extractedText = supportingPage?.text ?? "";

  return {
    finalUrl,
    title: capture.pageTitle || supportingPage?.title || "",
    extractedText: extractedText.slice(0, maxSupportingText),
    technicalEvidence: supportingPage?.technicalEvidence ?? "Supporting HTML was unavailable. Technical accessibility is unverified.",
    wordCount: extractedText.split(/\s+/).filter(Boolean).length,
    truncated: extractedText.length > maxSupportingText,
    images,
    imageBytesLimitReached,
    captureHeightLimitReached: discoverySampling && (await sharp(capture.bytes).metadata()).height! >= DISCOVERY_CAPTURE_HEIGHT,
  };
}
