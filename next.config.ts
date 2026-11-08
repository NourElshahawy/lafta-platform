import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // pg is a Node library; keep it out of the bundler.
  serverExternalPackages: ["pg"],
  experimental: {
    // Invoice and receipt photos are up to 5 MB (checked again in the service).
    serverActions: { bodySizeLimit: "6mb" },
  },
};

export default nextConfig;
