import type { Metadata, Viewport } from "next";
import { IBM_Plex_Sans_Arabic, Plus_Jakarta_Sans } from "next/font/google";
import type { ReactNode } from "react";
import { Providers } from "@/components/providers";
import "./globals.css";

const jakarta = Plus_Jakarta_Sans({
  subsets: ["latin"],
  weight: ["400", "700"],
  display: "swap",
  variable: "--font-jakarta",
});

const plexArabic = IBM_Plex_Sans_Arabic({
  subsets: ["arabic"],
  weight: ["400", "600"],
  display: "swap",
  variable: "--font-plex-arabic",
});

const APP_URL = process.env.NEXT_PUBLIC_APP_URL || "https://mizan-final.vercel.app";

export const metadata: Metadata = {
  metadataBase: new URL(APP_URL),
  title: {
    default: "MIZAN — Money, in balance",
    template: "%s · MIZAN",
  },
  description:
    "A personal and shared co-living finance OS: private wallet, household ledgers with fair ceiling rounding, receipts, two-step settlements and an immutable audit trail.",
  applicationName: "MIZAN",
  manifest: "/manifest.webmanifest",
  appleWebApp: {
    capable: true,
    title: "MIZAN",
    statusBarStyle: "black-translucent",
  },
  icons: {
    icon: [{ url: "/icons/icon-192.png", sizes: "192x192", type: "image/png" }],
    apple: [{ url: "/icons/apple-touch-icon.png", sizes: "180x180" }],
  },
  formatDetection: { telephone: false },
  openGraph: {
    title: "MIZAN — Money, in balance",
    description: "نظام مالي شخصي ومشترك للعيش المشترك: محفظة خاصة، دفاتر منزلية، إيصالات وتسوية على مرحلتين مع سجل تدقيق غير قابل للتعديل.",
    url: APP_URL,
    siteName: "MIZAN",
    images: [{ url: "/icons/icon-512.png", width: 512, height: 512, alt: "MIZAN" }],
    locale: "ar",
    type: "website",
  },
  twitter: {
    card: "summary",
    title: "MIZAN — Money, in balance",
    description: "نظام مالي شخصي ومشترك للعيش المشترك.",
    images: ["/icons/icon-512.png"],
  },
  verification: {
    google: "S8STQy7EQVPuOn_zpgxiCJq0saUohAT1aZyhZ4OFBrU",
  },
  other: {
    "mobile-web-app-capable": "yes",
  },
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
  themeColor: [
    { media: "(prefers-color-scheme: dark)", color: "#06090e" },
    { media: "(prefers-color-scheme: light)", color: "#f4f6f8" },
  ],
};

const themeBootstrap = `
(function () {
  try {
    var raw = localStorage.getItem('mizan.state.v2');
    var state = raw ? JSON.parse(raw) : {};
    var prefsRaw = localStorage.getItem('mizan.prefs.v1');
    var prefsFile = prefsRaw ? JSON.parse(prefsRaw) : {};
    var prefs = (state && state.preferences) || prefsFile.preferences || {};
    var theme = prefs.theme || 'dark';
    var locale = prefs.locale || 'en';
    var light = theme === 'light' || (theme === 'system' && window.matchMedia('(prefers-color-scheme: light)').matches);
    document.documentElement.classList.toggle('light', light);
    document.documentElement.lang = locale;
    document.documentElement.dir = locale === 'ar' ? 'rtl' : 'ltr';
  } catch (error) {}
})();
`;

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html
      lang="en"
      dir="ltr"
      className={`${jakarta.variable} ${plexArabic.variable}`}
      suppressHydrationWarning
    >
      <head>
        <script dangerouslySetInnerHTML={{ __html: themeBootstrap }} />
      </head>
      <body className="relative antialiased" suppressHydrationWarning>
        <Providers>{children}</Providers>
      </body>
    </html>
  );
}
