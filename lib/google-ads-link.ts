import { googleAdsMode } from "./google-ads-purchase";

export const GOOGLE_ADS_CONSENT_KEY = "readerSideGoogleAdsConsentV1";
export const GOOGLE_ADS_LINK_KEY = "multirruptGoogleAdsLinkV1";

export function googleAdsLinkToken(reference: string | null | undefined) {
  return reference?.match(/(?:^|_)ads_([0-9a-f]{32})$/)?.[1];
}

export function withGoogleAdsLinkReference(url: string) {
  try {
    if (localStorage.getItem(GOOGLE_ADS_CONSENT_KEY) !== "granted") return url;
    const mode = googleAdsMode(window.location.hostname);
    const link = new URL(url);
    if (!mode || link.origin !== "https://buy.stripe.com" ||
      (mode === "dry-run") !== link.pathname.startsWith("/test_")) return url;

    const token = localStorage.getItem(GOOGLE_ADS_LINK_KEY) || crypto.randomUUID().replaceAll("-", "");
    localStorage.setItem(GOOGLE_ADS_LINK_KEY, token);
    const existing = link.searchParams.get("client_reference_id");
    if (googleAdsLinkToken(existing)) return url;
    link.searchParams.set("client_reference_id", existing ? `${existing}_ads_${token}` : `ads_${token}`);
    return link.href;
  } catch {
    return url;
  }
}
