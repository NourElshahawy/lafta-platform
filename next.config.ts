import type { NextConfig } from "next";

// Browser protections for every page and API answer. No inline-script policy
// here (Next.js needs its own inline scripts); these lines are safe for all pages.
const securityHeaders = [
  // Never shown inside another site's frame (clickjacking); the app frames its own PDF previews.
  { key: "Content-Security-Policy", value: "frame-ancestors 'self'; base-uri 'self'; form-action 'self'; object-src 'none'" },
  { key: "X-Frame-Options", value: "SAMEORIGIN" },
  { key: "X-Content-Type-Options", value: "nosniff" },
  // Links in portal, order and recovery pages carry secrets in the path; never send the path to another site.
  { key: "Referrer-Policy", value: "same-origin" },
  { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=(), payment=()" },
];

const nextConfig: NextConfig = {
  // pg is a Node library; keep it out of the bundler.
  serverExternalPackages: ["pg"],
  poweredByHeader: false,
  experimental: {
    // Invoice and receipt photos are up to 5 MB (checked again in the service).
    serverActions: { bodySizeLimit: "6mb" },
  },
  async headers() {
    return [{ source: "/:path*", headers: securityHeaders }];
  },
  // Expenses and invoice reading moved into the ERP (D-SCOPE-002); old links keep working.
  async redirects() {
    return [{ source: "/app/analytics/documents/:path*", destination: "/app/erp/expenses/:path*", permanent: false }];
  },
};

export default nextConfig;
