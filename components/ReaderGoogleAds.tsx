"use client";

import { useEffect, useSyncExternalStore } from "react";
import { GOOGLE_ADS_DESTINATION, GOOGLE_ADS_ID, googleAdsMode, type verifiedGoogleAdsPurchase } from "@/lib/google-ads-purchase";

type Purchase = NonNullable<ReturnType<typeof verifiedGoogleAdsPurchase>>;
type TagWindow = Window & { dataLayer?: unknown[]; gtag?: (...args: unknown[]) => void };
const consentKey = "readerSideGoogleAdsConsentV1";
const clickStorage = "readerSideGoogleAdsClickV1";
const consentChanged = "reader-google-ads-consent-changed";
const clickKeys = ["gclid", "gbraid", "wbraid"];
let configured = false;
const sentPurchases = new Set<string>();

function preference() {
  try {
    return localStorage.getItem(consentKey);
  } catch {
    return null;
  }
}

function subscribe(notify: () => void) {
  window.addEventListener("storage", notify);
  window.addEventListener(consentChanged, notify);
  return () => {
    window.removeEventListener("storage", notify);
    window.removeEventListener(consentChanged, notify);
  };
}

function consent(value: "granted" | "denied") {
  try {
    localStorage.setItem(consentKey, value);
    if (value === "denied") localStorage.removeItem(clickStorage);
    window.dispatchEvent(new Event(consentChanged));
  } catch {}
}

function tagPageLocation(landing: boolean) {
  const origin = window.location.origin;
  const page = new URL(landing ? "/reader-side" : "/audit", origin);
  if (landing) {
    const query = new URLSearchParams(window.location.search);
    for (const key of clickKeys) {
      const value = query.get(key);
      if (value && /^[a-zA-Z0-9_-]{1,256}$/.test(value)) page.searchParams.set(key, value);
    }
    if (page.search) {
      try {
        localStorage.setItem(clickStorage, JSON.stringify({
          search: page.search,
          expires: Date.now() + 30 * 86400000,
        }));
      } catch {}
    }
  }
  // Re-use the consented landing context if checkout returns before the
  // landing tag finished loading. The conversion event uses the clean audit URL.
  if (!page.search) {
    try {
      const saved = JSON.parse(localStorage.getItem(clickStorage) || "null");
      if (saved && saved.expires > Date.now()) {
        const landingPage = new URL("/reader-side", origin);
        const query = new URLSearchParams(saved.search);
        for (const key of clickKeys) {
          const value = query.get(key);
          if (value && /^[a-zA-Z0-9_-]{1,256}$/.test(value)) landingPage.searchParams.set(key, value);
        }
        return landingPage.href;
      }
    } catch {}
  }
  return page.href;
}

function configureTag(landing: boolean) {
  const target: TagWindow = window;
  const pageLocation = tagPageLocation(landing);
  const granted = { ad_storage: "granted", ad_user_data: "granted" };
  if (configured) {
    target.gtag?.("consent", "update", granted);
    return target.gtag;
  }
  target.dataLayer ??= [];
  target.gtag ??= function () {
    // Google’s tag bootstrap consumes command entries as Arguments objects.
    // eslint-disable-next-line prefer-rest-params
    target.dataLayer?.push(arguments);
  };
  target.gtag("consent", "default", {
    ad_storage: "denied", ad_user_data: "denied", ad_personalization: "denied",
  });
  target.gtag("consent", "update", granted);
  target.gtag("js", new Date());
  target.gtag("config", GOOGLE_ADS_ID, {
    page_location: pageLocation,
    page_referrer: "",
    send_page_view: landing,
    allow_ad_personalization_signals: false,
    allow_google_signals: false,
  });
  const script = document.createElement("script");
  script.id = "reader-side-google-tag";
  script.async = true;
  script.referrerPolicy = "no-referrer";
  script.src = `https://www.googletagmanager.com/gtag/js?id=${GOOGLE_ADS_ID}`;
  script.onerror = () => {
    script.remove();
    configured = false;
  };
  document.head.append(script);
  configured = true;
  return target.gtag;
}

function reportPurchase(purchase: Purchase, live: boolean) {
  const key = `reader-side-google-ads:${purchase.transaction_id}`;
  if (sentPurchases.has(key)) return;
  try {
    if (localStorage.getItem(key)) return;
  } catch {}
  if (live) {
    const tag = configureTag(false);
    tag?.("event", "conversion", {
      send_to: GOOGLE_ADS_DESTINATION,
      ...purchase,
      page_location: `${window.location.origin}/audit`,
      page_referrer: "",
      event_callback: () => {
        try { localStorage.setItem(key, "1"); } catch {}
      },
    });
  } else {
    window.dispatchEvent(new CustomEvent("reader-google-ads-dry-run", { detail: purchase }));
    try { localStorage.setItem(key, "1"); } catch {}
  }
  sentPurchases.add(key);
}

export default function ReaderGoogleAds({ landing = false }: { landing?: boolean }) {
  const choice = useSyncExternalStore(subscribe, preference, () => null);
  const mode = useSyncExternalStore(subscribe, () => googleAdsMode(window.location.hostname), () => null);

  useEffect(() => {
    if (!mode) return;
    if (choice !== "granted") {
      if (configured) {
        (window as TagWindow).gtag?.("consent", "update", {
          ad_storage: "denied", ad_user_data: "denied", ad_personalization: "denied",
        });
      }
      return;
    }
    if (landing) {
      if (mode === "live") {
        try {
          configureTag(true);
        } catch {}
      }
      return;
    }
    const checkout = new URLSearchParams(window.location.search).get("checkout");
    if (!checkout) return;
    const abort = new AbortController();
    void fetch("/api/audit/conversion", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ checkout }),
      signal: abort.signal,
    }).then(async (response) => {
      if (response.status !== 200) return;
      const purchase: Purchase = await response.json();
      if (!abort.signal.aborted && preference() === "granted") reportPurchase(purchase, mode === "live");
    }).catch(() => undefined);
    return () => abort.abort();
  }, [choice, landing, mode]);

  if (!mode) return null;
  return (
    <aside aria-label="Advertising measurement" className="mx-auto max-w-4xl px-5 py-3 text-sm text-neutral-400">
      {choice === null ? (
        <>
          <p>Allow Google Ads cookies to measure whether ads lead to Reader Side purchases.</p>
          <button className="mr-4 underline" type="button" onClick={() => consent("granted")}>Allow measurement</button>
          <button className="underline" type="button" onClick={() => consent("denied")}>Decline</button>
        </>
      ) : (
        <button className="underline" type="button" onClick={() => consent(choice === "granted" ? "denied" : "granted")}>
          {choice === "granted" ? "Turn off Google Ads measurement" : "Allow Google Ads measurement"}
        </button>
      )}
    </aside>
  );
}
