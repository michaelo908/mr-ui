import type { Metadata } from "next";

const title = "7 Mind-Reading Tricks for Landing Pages | Free Reader Side Guide";
const description = "Discover seven practical ways to see your landing page through your visitor’s eyes and make its message clearer and more engaging.";
const url = "https://www.multirrupt.ai/mind-reading-guide";
const image = "https://www.multirrupt.ai/mind-reading-guide-share.jpg";

export const metadata: Metadata = {
  title,
  description,
  alternates: { canonical: url },
  openGraph: {
    type: "website",
    url,
    title,
    description,
    siteName: "Reader Side by Multirrupt",
    images: [{ url: image, width: 1200, height: 630, alt: "Free guide: 7 Mind-Reading Tricks for Landing Pages" }],
  },
  twitter: { card: "summary_large_image", title, description, images: [image] },
};

export default function GuideLayout({ children }: { children: React.ReactNode }) {
  return children;
}
