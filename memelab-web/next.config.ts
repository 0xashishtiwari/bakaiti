import type { NextConfig } from "next";

/**
 * Backend-for-frontend proxy: browser API calls go same-origin to
 * /api/v1/* (see lib/api/client.ts) and are rewritten here to the API
 * origin. This keeps the httpOnly session cookie first-party — calling
 * the Render API cross-origin makes it a third-party cookie, which
 * browsers drop unless SameSite=None; Secure (and Safari drops it
 * regardless), causing spurious 401s / "logged out on reload".
 *
 * Origin resolution: API_PROXY_ORIGIN (server-only) if set, else
 * NEXT_PUBLIC_API_URL with any /api/v1 suffix stripped. Both set and
 * unset forms ("https://<api>.onrender.com") work.
 */
function apiProxyOrigin(): string {
  const raw = process.env.API_PROXY_ORIGIN ?? process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:4000";
  const trimmed = raw
    .trim()
    .replace(/\/+$/, "")
    .replace(/\/api\/v1$/, "")
    .replace(/\/api$/, "");
  try {
    const url = new URL(trimmed);
    return `${url.protocol}//${url.host}`;
  } catch {
    return "http://localhost:4000";
  }
}

const nextConfig: NextConfig = {
  async rewrites() {
    return {
      beforeFiles: [
        {
          source: "/api/:path*",
          destination: `${apiProxyOrigin()}/api/:path*`,
        },
      ],
    };
  },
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
