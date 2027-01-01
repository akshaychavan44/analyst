import type { Metadata } from "next";
import { Suspense } from "react";
import { Geist_Mono, Schibsted_Grotesk } from "next/font/google";
import "./globals.css";
import { Tour } from "@/components/Tour";

// Free grotesk that closely matches the landing page's look.
const brand = Schibsted_Grotesk({ variable: "--font-brand", subsets: ["latin"], weight: ["400", "500", "600", "700", "800"] });
const geistMono = Geist_Mono({ variable: "--font-geist-mono", subsets: ["latin"] });

export const metadata: Metadata = {
  title: "AskSheet — your AI MIS analyst",
  description: "Upload Excel or Google Sheets, ask questions in plain English, get tables, charts and Excel reports.",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en" className={`${brand.variable} ${geistMono.variable} h-full antialiased`}>
      <body className="min-h-full flex flex-col bg-canvas text-zinc-900">
        {children}
        {/* Reads the address, which pages with a changing one (/share/…) only know when opened. */}
        <Suspense fallback={null}>
          <Tour />
        </Suspense>
      </body>
    </html>
  );
}
