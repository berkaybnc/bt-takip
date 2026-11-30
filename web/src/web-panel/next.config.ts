import type { NextConfig } from "next";

const backendTarget = process.env.BACKEND_INTERNAL_URL || "http://backend:5100";

const nextConfig: NextConfig = {
  async rewrites() {
    return [
      {
        source: "/api/:path*",
        destination: `${backendTarget}/api/:path*`
      },
      {
        source: "/hubs/:path*",
        destination: `${backendTarget}/hubs/:path*`
      }
    ];
  }
};

export default nextConfig;
