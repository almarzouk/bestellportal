import "@fontsource-variable/inter";
import "./globals.css";
import type { Metadata, Viewport } from "next";
import { DemoBanner } from "@/components/app/demo-banner";
import { Providers } from "./providers";

export const metadata: Metadata = {
  title: { default: "BestellPortal · Nordgroß Gastrobedarf", template: "%s · BestellPortal" },
  description: "B2B-Bestellportal für Gastronomie, Hotellerie und Gemeinschaftsverpflegung.",
  manifest: "/manifest.webmanifest",
  icons: { icon: "/favicon.svg" },
  robots: { index: false, follow: false },
};

export const viewport: Viewport = {
  themeColor: "#0b6b62",
  width: "device-width",
  initialScale: 1,
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="de">
      <body className="min-h-dvh">
        <a href="#inhalt" className="sr-only focus:not-sr-only focus:fixed focus:top-2 focus:left-2 focus:z-50 focus:rounded-lg focus:bg-card focus:px-3 focus:py-2 focus:shadow">
          Zum Inhalt springen
        </a>
        <Providers>
          <DemoBanner />
          {children}
        </Providers>
      </body>
    </html>
  );
}
