import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // Meme/template images are served from Cloudinary by the backend.
  // Feed/editor images render with plain <img> (uncropped), so this only
  // covers any future next/image usage of those assets.
  images: {
    remotePatterns: [
      {
        protocol: "https",
        hostname: "res.cloudinary.com",
        pathname: "/**",
      },
    ],
  },
  experimental: {
    agentFeedback: true,
  },
  cacheComponents: true,
  partialPrefetching: true,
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
