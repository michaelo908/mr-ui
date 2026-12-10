"use client";

import type { SignalAttribution } from "@/lib/signals/contracts";
import type { SignalName } from "@/lib/signals/registry";
import { READER_CAMPAIGN_STORAGE, readerCampaign } from "./reader-campaign";
import { trackMetaSignal } from "@/lib/meta-pixel";

const VISITOR_KEY = "gravitasVisitorIdV1";
const SESSION_KEY = "gravitasSessionIdV1";
const FIRST_TOUCH_KEY = "gravitasFirstTouchV1";
const LAST_TOUCH_KEY = "gravitasLastTouchV1";
export const SIGNALS_BROWSER_EXCLUSION_KEY = "multirruptSignalsBrowserExcludedV1";

const SIGNALS_EXCLUSION_CHANGED = "multirrupt-signals-exclusion-changed";

export function subscribeSignalsBrowserExclusion(onChange: () => void) {
  function onStorage(event: StorageEvent) {
    if (event.key === SIGNALS_BROWSER_EXCLUSION_KEY || event.key === null) onChange();
  }
  window.addEventListener("storage", onStorage);
  window.addEventListener(SIGNALS_EXCLUSION_CHANGED, onChange);
  return () => {
    window.removeEventListener("storage", onStorage);
    window.removeEventListener(SIGNALS_EXCLUSION_CHANGED, onChange);
  };
}

export function isSignalsBrowserExcluded() {
  try {
    return localStorage.getItem(SIGNALS_BROWSER_EXCLUSION_KEY) === "1";
  } catch {
    return false;
  }
}

export function setSignalsBrowserExcluded(excluded: boolean) {
  try {
    if (excluded) {
      localStorage.setItem(SIGNALS_BROWSER_EXCLUSION_KEY, "1");
    } else {
      localStorage.removeItem(SIGNALS_BROWSER_EXCLUSION_KEY);
    }
    window.dispatchEvent(new Event(SIGNALS_EXCLUSION_CHANGED));
  } catch {}
}

function safeStorage(storage: Storage, key: string, fallback: string) {
  try {
    const existing = storage.getItem(key);
    if (existing) return existing;
    storage.setItem(key, fallback);
  } catch {}
  return fallback;
}

function clean(value: string | null) {
  return value?.trim().slice(0, 240) || undefined;
}

export function captureAttribution(): SignalAttribution {
  const query = new URLSearchParams(window.location.search);
  let referrerHost: string | undefined;
  try { referrerHost = document.referrer ? new URL(document.referrer).hostname : undefined; } catch {}
  return {
    landingPath: window.location.pathname,
    referrerHost,
    utmSource: clean(query.get("utm_source")),
    utmMedium: clean(query.get("utm_medium")),
    utmCampaign: clean(query.get("utm_campaign")),
    utmContent: clean(query.get("utm_content")),
    metaCampaignId: clean(query.get("campaign_id") ?? query.get("meta_campaign_id")),
    metaAdSetId: clean(query.get("adset_id") ?? query.get("meta_adset_id")),
    metaAdId: clean(query.get("ad_id") ?? query.get("meta_ad_id")),
    creativeHypothesis: clean(query.get("creative_hypothesis") ?? query.get("hypothesis")),
  };
}

function readJson(key: string): SignalAttribution | undefined {
  try { return JSON.parse(localStorage.getItem(key) || "null") || undefined; } catch { return undefined; }
}

export function initializeSignalIdentity() {
  const visitorId = safeStorage(localStorage, VISITOR_KEY, crypto.randomUUID());
  const sessionId = safeStorage(sessionStorage, SESSION_KEY, crypto.randomUUID());
  const attribution = captureAttribution();
  const campaign = attribution.landingPath === "/reader-side"
    ? readerCampaign(new URLSearchParams(window.location.search))
    : undefined;
  const touch = campaign ? { ...attribution, ...campaign } : attribution;
  if (campaign) {
    try {
      localStorage.setItem(READER_CAMPAIGN_STORAGE, JSON.stringify({
        visitorId, campaign: campaign.utmCampaign ?? "", expires: Date.now() + 30 * 86400000,
      }));
    } catch {}
  }
  const firstTouch = readJson(FIRST_TOUCH_KEY) ?? touch;
  try {
    if (!localStorage.getItem(FIRST_TOUCH_KEY)) localStorage.setItem(FIRST_TOUCH_KEY, JSON.stringify(firstTouch));
    localStorage.setItem(LAST_TOUCH_KEY, JSON.stringify(touch));
  } catch {}
  return { visitorId, sessionId, firstTouch, lastTouch: touch };
}

export function readerCampaignForCheckout() {
  try {
    const stored = JSON.parse(localStorage.getItem(READER_CAMPAIGN_STORAGE) || "null");
    if (stored && stored.expires > Date.now()) return { visitorId: stored.visitorId, campaign: stored.campaign };
  } catch {}
  return undefined;
}

export function signalHeaders(surface: "jump-in" | "paid" | "acquisition") {
  const identity = initializeSignalIdentity();
  const isTest = location.hostname === "localhost" || isSignalsBrowserExcluded();
  return {
    "X-Gravitas-Visitor-Id": identity.visitorId,
    "X-Gravitas-Session-Id": identity.sessionId,
    "X-Gravitas-Surface": surface,
    ...(isTest ? { "X-Gravitas-Test": "1" } : {}),
  };
}

export function emitSignal(
  name: SignalName,
  surface: "jump-in" | "paid" | "acquisition",
  properties: Record<string, unknown> = {}
) {
  try {
    trackMetaSignal(name);
    const identity = initializeSignalIdentity();
    const isTest = location.hostname === "localhost" || isSignalsBrowserExcluded();
    void fetch("/api/signals", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      keepalive: true,
      body: JSON.stringify({
        name,
        version: 1,
        ...identity,
        surface,
        properties,
        isTest,
      }),
    }).catch(() => undefined);
  } catch {}
}

export function toSignalIdentifier(value: string, fallback = "unknown") {
  const identifier = value.toLowerCase().trim().replace(/[^a-z0-9._~-]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 80);
  return identifier || fallback;
}
