import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // Development only: 127.0.0.1 has none of localhost's cookies, so it shows public links as a visitor sees them.
  allowedDevOrigins: ["127.0.0.1"],
  cacheComponents: true,
  partialPrefetching: true,
  // Loaded from node_modules at runtime rather than bundled: pdf.js starts its own worker module,
  // and both read files relative to their package.
  serverExternalPackages: ["pdfjs-dist", "mammoth"],
  // pdf.js imports its worker by a path it works out at runtime, so the build can't see that the file is needed and
  // leaves it out of the deployment. Without it every PDF fails to read, though only once deployed.
  outputFileTracingIncludes: {
    "/*": ["./node_modules/pdfjs-dist/legacy/build/pdf.worker.mjs"],
  },
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
};

export default nextConfig;
