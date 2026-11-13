import type { Metadata } from "next";
import "./globals.css";
// The design system of 2026-11-13 (D-REORG-003), after the base styles: docs/design/LAFTA_DESIGN_SYSTEM.md.
import "./design-system.css";

export const metadata: Metadata = {
  title: "لفتة | LAFTA",
  description: "منصة لفتة لإدارة الأعمال",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="ar" dir="rtl">
      <head>
        <link rel="preconnect" href="https://fonts.googleapis.com" />
        <link rel="preconnect" href="https://fonts.gstatic.com" crossOrigin="" />
        <link
          rel="stylesheet"
          href="https://fonts.googleapis.com/css2?family=Aref+Ruqaa:wght@700&family=Readex+Pro:wght@400;500;600;700&display=swap"
        />
      </head>
      <body>{children}</body>
    </html>
  );
}
