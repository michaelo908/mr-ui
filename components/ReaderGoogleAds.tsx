"use client";

import { useEffect, useSyncExternalStore } from "react";
import { createPortal } from "react-dom";
import { usePathname, useSearchParams } from "next/navigation";
import { GOOGLE_ADS_CONSENT_KEY, GOOGLE_ADS_LINK_KEY, withGoogleAdsLinkReference } from "@/lib/google-ads-link";
import { GOOGLE_ADS_DESTINATION, GOOGLE_ADS_ID, googleAdsMode, type verifiedGoogleAdsPurchase } from "@/lib/google-ads-purchase";

type Purchase = NonNullable<ReturnType<typeof verifiedGoogleAdsPurchase>>;
type TagWindow = Window & { dataLayer?: unknown[]; gtag?: (...args: unknown[]) => void };
const consentKey = GOOGLE_ADS_CONSENT_KEY;
const clickStorage = "readerSideGoogleAdsClickV1";
const consentChanged = "reader-google-ads-consent-changed";
const clickKeys = ["gclid", "gbraid", "wbraid"];
let configured = false;
const purchaseLinks = new Set([
  "/7sY28tfi4aNN5Pe4yi3AY0p", "/dRmbJ3c5S4ppb9y5Cm3AY0j", "/aFacN7gm82hh0uU1m63AY0m",
  process.env.NEXT_PUBLIC_DAY_PASS_URL ? new URL(process.env.NEXT_PUBLIC_DAY_PASS_URL, "https://buy.stripe.com").pathname : "",
]);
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
    if (value === "denied") {
      localStorage.removeItem(clickStorage);
      localStorage.removeItem(GOOGLE_ADS_LINK_KEY);
    }
    window.dispatchEvent(new Event(consentChanged));
  } catch {}
}

function tagPageLocation() {
  const origin = window.location.origin;
  const page = new URL("/", origin);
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
    return page.href;
  }
  // Re-use the consented landing context if checkout returns before the
  // landing tag finished loading. The conversion event uses the clean site origin.
  try {
    const saved = JSON.parse(localStorage.getItem(clickStorage) || "null");
    if (saved && saved.expires > Date.now()) {
      const landingPage = new URL("/", origin);
      const query = new URLSearchParams(saved.search);
      for (const key of clickKeys) {
        const value = query.get(key);
        if (value && /^[a-zA-Z0-9_-]{1,256}$/.test(value)) landingPage.searchParams.set(key, value);
      }
      return landingPage.href;
    }
  } catch {}
  return page.href;
}

function configureTag(sendPageView = false) {
  const target: TagWindow = window;
  const pageLocation = tagPageLocation();
  const granted = { ad_storage: "granted", ad_user_data: "denied" };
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
    send_page_view: sendPageView,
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
    const tag = configureTag();
    tag?.("event", "conversion", {
      send_to: GOOGLE_ADS_DESTINATION,
      ...purchase,
      page_location: `${window.location.origin}/`,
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

export default function ReaderGoogleAds() {
  const pathname = usePathname();
  const query = useSearchParams();
  const checkout = query.get("ads_checkout") ||
    (pathname === "/audit" ? query.get("checkout") : null) ||
    (pathname?.startsWith("/audit/") ? query.get("pass_checkout") : null);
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
    if (mode === "live") {
      try { configureTag(!checkout); } catch {}
    }
    const abort = new AbortController();
    function verify() {
      try {
        const token = localStorage.getItem(GOOGLE_ADS_LINK_KEY);
        if (!checkout && !token) return;
        void fetch("/api/stripe/conversion", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ checkout, token }),
          signal: abort.signal,
        }).then(async (response) => {
          if (response.status !== 200) return;
          const purchases: Purchase[] = await response.json();
          if (!abort.signal.aborted && preference() === "granted") {
            for (const purchase of purchases) reportPurchase(purchase, mode === "live");
          }
        }).catch(() => undefined);
      } catch {}
    }
    verify();
    window.addEventListener("focus", verify);
    return () => {
      abort.abort();
      window.removeEventListener("focus", verify);
    };
  }, [choice, checkout, mode, pathname, query]);

  useEffect(() => {
    if (!mode || choice !== "granted") return;
    function decorateLink(event: MouseEvent) {
      if (!(event.target instanceof Element)) return;
      const link = event.target.closest<HTMLAnchorElement>("a[href^='https://buy.stripe.com/']");
      if (link && purchaseLinks.has(new URL(link.href).pathname)) {
        const original = link.href;
        link.href = withGoogleAdsLinkReference(original);
        if (link.href !== original) setTimeout(() => { link.href = original; }, 0);
      }
    }
    document.addEventListener("click", decorateLink, true);
    document.addEventListener("auxclick", decorateLink, true);
    return () => {
      document.removeEventListener("click", decorateLink, true);
      document.removeEventListener("auxclick", decorateLink, true);
    };
  }, [choice, mode]);

  if (!mode) return null;
  if (choice === null) {
    return (
      <aside aria-label="Advertising measurement" className="mx-auto max-w-4xl px-5 py-3 text-sm text-neutral-400">
        <p>Allow Google Ads cookies to measure whether ads lead to Multirrupt purchases.</p>
        <button className="mr-4 underline" type="button" onClick={() => consent("granted")}>Allow measurement</button>
        <button className="underline" type="button" onClick={() => consent("denied")}>Decline</button>
      </aside>
    );
  }

  const footer = document.getElementById("site-privacy-preferences");
  if (!footer) return null;

  return createPortal(
    <details className="mx-auto max-w-4xl px-5 py-3 text-sm text-neutral-400">
      <summary className="w-fit cursor-pointer underline">Privacy preferences</summary>
      <button className="mt-2 underline" type="button" onClick={() => consent(choice === "granted" ? "denied" : "granted")}>
        {choice === "granted" ? "Turn off Google Ads measurement" : "Allow Google Ads measurement"}
      </button>
    </details>,
    footer,
  );
}
