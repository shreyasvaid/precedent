import type { Metadata } from "next";
import { Geist, Geist_Mono } from "next/font/google";
import { Suspense } from "react";
import { AppHeader } from "@/components/AppHeader";
import "./globals.css";

const geistSans = Geist({ variable: "--font-geist-sans", subsets: ["latin"] });
const geistMono = Geist_Mono({ variable: "--font-geist-mono", subsets: ["latin"] });

export const metadata: Metadata = {
  title: "Precedent · ClearPath compliance review",
  description: "Marketing compliance review workspace",
};

// Every page reads the persona cookie or the database, so both the header and the
// page render per request inside Suspense boundaries.
export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en" className={`${geistSans.variable} ${geistMono.variable} h-full antialiased`}>
      <body className="min-h-full bg-slate-50 font-sans text-slate-900">
        <Suspense fallback={<div className="h-12 border-b border-slate-200 bg-white" />}>
          <AppHeader />
        </Suspense>
        <Suspense fallback={<p className="mx-auto max-w-6xl px-6 py-8 text-sm text-slate-500">Loading…</p>}>
          {children}
        </Suspense>
      </body>
    </html>
  );
}
