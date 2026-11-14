import type { Metadata } from "next";
import "./globals.css";
// The design system of 2026-11-13 (D-REORG-003), after the base styles: docs/design/LAFTA_DESIGN_SYSTEM.md.
import "./design-system.css";
import { ThemeScript } from "./theme";
import { FormManners } from "./form-manners";

export const metadata: Metadata = {
  title: "لفتة | LAFTA",
  description: "منصة لفتة لإدارة الأعمال",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    // The theme script sets data-theme on <html> before React runs, so the attribute differs from the server render on purpose.
    <html lang="ar" dir="rtl" suppressHydrationWarning>
      <head>
        <ThemeScript />
        <link rel="preconnect" href="https://fonts.googleapis.com" />
        <link rel="preconnect" href="https://fonts.gstatic.com" crossOrigin="" />
        <link
          rel="stylesheet"
          href="https://fonts.googleapis.com/css2?family=Readex+Pro:wght@400;500;600;700&display=swap"
        />
      </head>
      <body>{children}<FormManners /></body>
    </html>
  );
}
