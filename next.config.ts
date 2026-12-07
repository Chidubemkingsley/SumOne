import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  reactStrictMode: true,
  poweredByHeader: false,
  turbopack: {
    root: __dirname,
    resolveAlias: {
      // @anchor-lang/core's browser bundle has a dead `require("fs")` branch
      // (ANCHOR_WALLET). Alias it for the browser build instead of shipping fs.
      fs: { browser: "./src/lib/shims/empty-fs.ts" },
    },
  },
};

export default nextConfig;
