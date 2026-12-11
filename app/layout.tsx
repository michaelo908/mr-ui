import { Suspense } from "react";
import ReaderGoogleAds from "@/components/ReaderGoogleAds";
import type { Metadata } from "next";
import { Geist, Geist_Mono } from "next/font/google";
import LandingSignal from "@/components/LandingSignal";
import MetaPixel from "@/components/MetaPixel";
import "./globals.css";

const geistSans = Geist({
  variable: "--font-geist-sans",
  subsets: ["latin"],
});

const geistMono = Geist_Mono({
  variable: "--font-geist-mono",
  subsets: ["latin"],
});

export const metadata: Metadata = {
  title: "Multirrupt Narrative Intelligence",
  description: "Multirrupt Narrative Intelligence",
  openGraph: {
    title: "Multirrupt Narrative Intelligence",
    description: "Multirrupt Narrative Intelligence",
  },
  twitter: {
    card: "summary",
    title: "Multirrupt Narrative Intelligence",
    description: "Multirrupt Narrative Intelligence",
  },
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en">
      <body
        className={`${geistSans.variable} ${geistMono.variable} antialiased`}
      >
        <LandingSignal />
        <MetaPixel />
        <Suspense><ReaderGoogleAds /></Suspense>
        {children}
        <footer id="site-privacy-preferences" />
      </body>
    </html>
  );
}
