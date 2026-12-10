import { sanitizeAttribution } from "./privacy";

export const READER_CAMPAIGN_STORAGE = "readerSideSignalsCampaignV1";

export function readerCampaign(query: URLSearchParams) {
  const source = query.get("utm_source")?.toLowerCase();
  const medium = query.get("utm_medium")?.toLowerCase();
  const googleClick = ["gclid", "gbraid", "wbraid"].some((key) => {
    const value = query.get(key);
    return value && /^[A-Za-z0-9_-]{1,256}$/.test(value);
  });
  if (!googleClick && (source !== "google" || !["cpc", "ppc", "paidsearch"].includes(medium ?? ""))) return;
  return readerCampaignTouch(query.get("utm_campaign"));
}

export function readerCampaignTouch(campaign: unknown) {
  return sanitizeAttribution({
    landingPath: "/reader-side",
    utmSource: "google",
    utmMedium: "cpc",
    utmCampaign: campaign,
  })!;
}
