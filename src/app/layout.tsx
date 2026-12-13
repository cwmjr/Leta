import type { Metadata } from "next";
import { Geist, Geist_Mono, Space_Grotesk } from "next/font/google";
import { ConfirmProvider } from "@/components/ui/confirm";
import { Toaster } from "@/components/ui/sonner";
import { siteUrl } from "@/lib/env";
import "./globals.css";

const geistSans = Geist({
  variable: "--font-sans",
  subsets: ["latin"],
});

const geistMono = Geist_Mono({
  variable: "--font-geist-mono",
  subsets: ["latin"],
});

// The wordmark and the public site's headlines (`font-display`). The logo is on nearly every page, so it's preloaded.
const spaceGrotesk = Space_Grotesk({
  variable: "--font-space-grotesk",
  subsets: ["latin"],
});

export const metadata: Metadata = {
  // Shared images and links in metadata are made absolute from this.
  metadataBase: new URL(siteUrl()),
  title: { default: "Elassan", template: "%s · Elassan" },
  description:
    "Elassan is a training platform built around each law enforcement agency's own standards. Officers learn report writing, forms and procedures, then apply them in scenarios reviewed by instructors.",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en" className={`${geistSans.variable} ${geistMono.variable} ${spaceGrotesk.variable} h-full antialiased`}>
      <body className="min-h-full flex flex-col">
        <ConfirmProvider>{children}</ConfirmProvider>
        <Toaster theme="light" richColors position="top-right" />
      </body>
    </html>
  );
}
