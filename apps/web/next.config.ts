import type { NextConfig } from "next";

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
        ],
      },
    ];
  },
};

export default nextConfig;
