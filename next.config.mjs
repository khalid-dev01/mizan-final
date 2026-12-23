/** @type {import('next').NextConfig} */
const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL?.trim();
let supabaseHostname = "";
try {
  if (supabaseUrl) supabaseHostname = new URL(supabaseUrl).hostname;
} catch {
  supabaseHostname = "";
}

const remotePatterns = supabaseHostname
  ? [{ protocol: "https", hostname: supabaseHostname }]
  : [];

// FX calls go to Frankfurter (lib/currency.ts). Add a custom endpoint origin
// from NEXT_PUBLIC_FX_ENDPOINT when one is configured.
const fxEndpoint =
  process.env.NEXT_PUBLIC_FX_ENDPOINT?.trim() || "https://api.frankfurter.dev/v1/latest";
let fxOrigin = "https://api.frankfurter.dev";
try {
  fxOrigin = new URL(fxEndpoint).origin;
} catch {
  fxOrigin = "https://api.frankfurter.dev";
}

const connectSrc = Array.from(
  new Set([
    "'self'",
    "https://*.supabase.co",
    "wss://*.supabase.co",
    "https://api.frankfurter.dev",
    fxOrigin,
  ]),
).join(" ");

const csp = [
  "default-src 'self'",
  "script-src 'self' 'unsafe-inline' 'unsafe-eval'",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob: https://*.supabase.co",
  "font-src 'self' data:",
  `connect-src ${connectSrc}`,
  "worker-src 'self' blob:",
  "manifest-src 'self'",
  "frame-ancestors 'none'",
  "base-uri 'self'",
  "form-action 'self'",
].join("; ");

const securityHeaders = [
  { key: "X-Frame-Options", value: "DENY" },
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  { key: "Cross-Origin-Opener-Policy", value: "same-origin" },
  { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=()" },
  { key: "Strict-Transport-Security", value: "max-age=63072000; includeSubDomains; preload" },
  { key: "Content-Security-Policy", value: csp },
];

const nextConfig = {
  reactStrictMode: true,
  poweredByHeader: false,
  images: {
    remotePatterns,
  },
  async headers() {
    return [
      {
        source: "/:path*",
        headers: securityHeaders,
      },
      {
        source: "/manifest.webmanifest",
        headers: [{ key: "Content-Type", value: "application/manifest+json" }],
      },
      {
        // The service worker must never be served from cache.
        source: "/sw.js",
        headers: [
          { key: "Cache-Control", value: "public, max-age=0, must-revalidate" },
          { key: "Service-Worker-Allowed", value: "/" },
        ],
      },
    ];
  },
};

export default nextConfig;