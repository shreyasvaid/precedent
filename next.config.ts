import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  cacheComponents: true,
  partialPrefetching: true,
  poweredByHeader: false,
  // The demo reset reads the seed's banner image from disk at run time.
  outputFileTracingIncludes: {
    "/api/demo/reset": ["./scripts/fixtures/banner.png"],
  },
  experimental: {
    // Room for one uploaded image (MAX_IMAGE_BYTES) plus the form fields. The
    // browser also checks the size before uploading (NewAssetForm).
    serverActions: { bodySizeLimit: Number(process.env.MAX_IMAGE_BYTES ?? 1_000_000) * 2 },
  },
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
  // Basic hardening. No other site may frame the app (clickjacking on the
  // Approve button), browsers mustn't guess content types, and referrers don't
  // leak asset URLs to other sites.
  async headers() {
    return [
      {
        source: "/:path*",
        headers: [
          { key: "Content-Security-Policy", value: "frame-ancestors 'none'; base-uri 'self'; form-action 'self'; object-src 'none'" },
          { key: "X-Frame-Options", value: "DENY" },
          { key: "X-Content-Type-Options", value: "nosniff" },
          { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
        ],
      },
      {
        // Uploaded images: nothing may run, even if a browser were tricked into
        // rendering the bytes as a document. Listed after the general rule so
        // this Content-Security-Policy wins for this path.
        source: "/api/versions/:id/image",
        headers: [{ key: "Content-Security-Policy", value: "default-src 'none'; sandbox; frame-ancestors 'none'" }],
      },
    ];
  },
};

export default nextConfig;
