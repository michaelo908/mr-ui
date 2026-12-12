import type { MetadataRoute } from "next";
import { answers, answerPath } from "@/lib/answers";

export default function sitemap(): MetadataRoute.Sitemap {
  const origin = "https://www.multirrupt.ai";
  const routes = ["/", "/commercial", "/reader-side", "/multirrupt-answers", "/mind-reading-guide", "/hidden-campaign", "/contact-us"];
  return [...routes, ...answers.map(answerPath)].map((path) => ({ url: new URL(path, origin).href }));
}
