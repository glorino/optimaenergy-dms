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
  icons: {
    icon: [
      { url: "/favicon-32.png", sizes: "32x32", type: "image/png" },
      { url: "/favicon-64.png", sizes: "64x64", type: "image/png" },
    ],
    apple: "/icon.png",
  },
  openGraph: {
    type: "website",
    siteName: "Optima Energy Resources",
    title: "Optima Energy Resources — Document Management System",
    description: "Secure e-Filing and Document Management System.",
    images: [{ url: "/logo.jpeg", width: 1080, height: 533, alt: "Optima Energy Resources" }],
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
