import type { NextConfig } from "next";

const PUBLIC_CACHE_HEADER = {
  key: "Cache-Control",
  value: "public, max-age=0, s-maxage=3600, stale-while-revalidate=86400",
};

const PUBLIC_PATHS = [
  "/",
  "/products",
  "/products/:path*",
  "/recipes",
  "/recipes/:path*",
  "/our-story",
  "/quality",
  "/guide",
  "/faq",
  "/shipping",
  "/privacy",
  "/terms",
  "/bulk",
  "/contact",
];

const nextConfig: NextConfig = {
  transpilePackages: ["@maharaja/shared"],
  images: { unoptimized: true },
  async redirects() {
    return [
      {
        source: "/become-a-distributor",
        destination: "/contact?topic=distributor",
        permanent: true,
      },
      {
        source: "/distributor",
        destination: "/contact?topic=distributor",
        permanent: true,
      },
      { source: "/saved", destination: "/wishlist", permanent: false },
      { source: "/index.html", destination: "/", permanent: false },
    ];
  },
  async headers() {
    return [
      {
        source: "/((?!api/docs).*)",
        headers: [
          { key: "X-Permitted-Cross-Domain-Policies", value: "none" },
          { key: "X-Content-Type-Options", value: "nosniff" },
          { key: "X-Frame-Options", value: "DENY" },
          {
            key: "Referrer-Policy",
            value: "strict-origin-when-cross-origin",
          },
          {
            key: "Permissions-Policy",
            value: "camera=(), microphone=(), geolocation=()",
          },
          {
            key: "Strict-Transport-Security",
            value: "max-age=31536000; includeSubDomains",
          },
          {
            key: "Content-Security-Policy",
            value:
              "default-src 'self'; base-uri 'self'; script-src 'self' https://challenges.cloudflare.com 'unsafe-inline' https://accounts.google.com/gsi/client; style-src 'self' 'unsafe-inline' https://accounts.google.com/gsi/style; img-src 'self' data: https:; media-src 'self' blob:; font-src 'self'; connect-src 'self' https://accounts.google.com; frame-src https://challenges.cloudflare.com https://accounts.google.com; frame-ancestors 'none'; form-action 'self'; object-src 'none'",
          },
        ],
      },
      ...PUBLIC_PATHS.map((source) => ({
        source,
        headers: [PUBLIC_CACHE_HEADER],
      })),
    ];
  },
};

export default nextConfig;
