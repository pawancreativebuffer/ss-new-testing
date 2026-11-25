import type { NextConfig } from "next";

// Validate environment variables at build time (throws early on misconfig).
import "./src/config/env";

const nextConfig: NextConfig = {
  reactStrictMode: true,

  async redirects() {
    return [
      /* The goals overview became the Assessments page; old links land there
         before anything renders. */
      {
        source: "/goal-assessment/overview",
        destination: "/goal-assessment",
        permanent: false,
      },
      /* Fundraising has no index of its own — the section opens on its live
         events. Answered here rather than by a page that redirects: a page's
         `redirect()` after the portal layout has begun streaming tripped
         React's hook check in the router on every visit. */
      {
        source: "/fundraising",
        destination: "/fundraising/live-events",
        permanent: false,
      },
      {
        source: "/fundraising/events",
        destination: "/fundraising/live-events",
        permanent: false,
      },
    ];
  },

  // Surface the migration source-of-truth at build time.
  poweredByHeader: false,
  output: "standalone",

  // Pin the workspace root to this project (a stray parent lockfile otherwise makes
  // Turbopack infer the wrong root). `import.meta.dirname` requires Node 20.11+.
  turbopack: {
    root: import.meta.dirname,
  },

  // Dev only: allow the dev server to be reached over these origins (LAN IPs, etc.).
  // Next.js blocks cross-origin requests to dev assets by default — without this, pages
  // opened via a non-localhost host fail to hydrate, so forms fall back to native (GET)
  // submits and Server Actions don't run. Add your machine's LAN IP(s) here.
  allowedDevOrigins: [
    "172.30.240.1",
    "172.16.16.35",
    "http://18.119.11.31:3000/",
    // VS Code devtunnel host (dev only). The subdomain changes when the tunnel is
    // recreated — update this, or use a persistent named tunnel to keep it stable.
    "93xz394x-3000.inc1.devtunnels.ms",
  ],

  experimental: {
    // Production (`next start`) Server Actions enforce a CSRF check: the request Origin
    // must match the server host, else the action returns a 500. Behind a reverse proxy /
    // tunnel (VS Code devtunnels, ngrok, etc.) the forwarded host differs, so the proxy
    // host(s) must be allowlisted here. NOTE: `allowedDevOrigins` above is dev-only and
    // does NOT cover this. Add tunnel/proxy hosts as needed.
    // `*` matches one label, `**` matches any depth (same rules as image remotePatterns),
    // so use `**` to cover `<id>-<port>.<region>.devtunnels.ms` regardless of region.
    serverActions: {
      // VS Code devtunnels rewrite the request `Origin` header to `localhost:3000`
      // (while leaving `x-forwarded-host` as the tunnel host), so the Origin that
      // Next's CSRF check sees is `localhost:3000` — NOT `*.devtunnels.ms`. That
      // exact host:port must be allowlisted or every Server Action over the tunnel
      // returns "Invalid Server Actions request". `**.devtunnels.ms` is kept for
      // tunnels/proxies that forward the real Origin (e.g. ngrok).
      allowedOrigins: [
        // Production.
        "ss.creativebuffer.com",
        "localhost:3000",
        "**.devtunnels.ms",
      ],
    },
  },

  images: {
    remotePatterns: [
      {
        protocol: "https",
        hostname:
          "superschool-164397838027-us-east-2-an.s3.us-east-2.amazonaws.com",
      },
      {
        protocol: "https",
        hostname: "*.s3.us-east-2.amazonaws.com",
      },
      {
        protocol: "https",
        hostname: "*.amazonaws.com",
      },
    ],
  },

  async rewrites() {
    return [
      {
        source: "/uploads/:path*",
        destination: "/api/uploads/:path*",
      },
      {
        source: "/storage/:path*",
        destination: "/api/uploads/storage/:path*",
      },
    ];
  },
};

export default nextConfig;
