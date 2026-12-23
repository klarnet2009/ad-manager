import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // Enable standalone output for Docker production builds
  output: 'standalone',
  poweredByHeader: false,
  turbopack: {
    root: __dirname,
  },
  // Explicitly mark native / non-trace-friendly server-only packages so
  // Next.js doesn't bundle them. better-sqlite3 ships a native binding;
  // node-powershell only loads on hosts that actually have PowerShell — the
  // audit code lazy-imports it under a feature flag (see ENABLE_WINRM).
  serverExternalPackages: ['better-sqlite3', 'node-powershell'],
  experimental: {
    scrollRestoration: true,
  },
};

export default nextConfig;
