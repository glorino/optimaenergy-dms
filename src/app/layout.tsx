import type { Metadata, Viewport } from "next";
import { Inter } from "next/font/google";
import "./globals.css";

const inter = Inter({
  subsets: ["latin"],
  variable: "--font-sans",
  display: "swap",
});

export const metadata: Metadata = {
  metadataBase: new URL(
    process.env.NEXT_PUBLIC_APP_URL ?? "https://optimaenergy.vercel.app",
  ),
  title: {
    default: "Optima Energy Resources — Document Management System",
    template: "%s · Optima Energy Resources",
  },
  description:
    "Secure e-Filing and Document Management System for Optima Energy Resources. " +
    "Department-scoped repositories for AGO, PMS and related records with role-based access control.",
  applicationName: "Optima DMS",
  robots: { index: false, follow: false },
  // Favicon set — all generated from the Optima Energy logo
  // (npm run brand:assets). `favicon.ico` is what browsers request first.
  icons: {
    icon: [
      { url: "/favicon.ico", sizes: "any", type: "image/x-icon" },
      { url: "/favicon-32.png", sizes: "32x32", type: "image/png" },
      { url: "/favicon-64.png", sizes: "64x64", type: "image/png" },
      { url: "/icon-maskable.png", sizes: "512x512", type: "image/png" },
    ],
    apple: [{ url: "/apple-touch-icon.png", sizes: "180x180", type: "image/png" }],
    other: [{ rel: "icon", url: "/icon.png", sizes: "512x512", type: "image/png" }],
  },
  // Link preview — WhatsApp, iMessage, Slack, Teams and X all read these tags,
  // so sharing https://optimaenergy.vercel.app shows the company logo card.
  openGraph: {
    type: "website",
    url: "https://optimaenergy.vercel.app",
    siteName: "Optima Energy Resources",
    locale: "en_US",
    title: "Optima Energy Resources — Document Management System",
    description:
      "Secure e-Filing and Document Management System for Optima Energy Resources.",
    images: [
      {
        url: "/og.png",
        width: 1200,
        height: 630,
        alt: "Optima Energy Resources",
      },
    ],
  },
  twitter: {
    card: "summary_large_image",
    title: "Optima Energy Resources — Document Management System",
    description: "Secure e-Filing and Document Management System.",
    images: ["/og.png"],
    creator: "@optimaenergy",
  },
};

export const viewport: Viewport = {
  themeColor: "#000000",
  width: "device-width",
  initialScale: 1,
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className={inter.variable}>
      <body className="min-h-screen font-sans">{children}</body>
    </html>
  );
}
