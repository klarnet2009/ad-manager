import type { Metadata, Viewport } from "next";
import { headers } from "next/headers";
import "./globals.css";
import { ToastProvider } from "../components/ui/Toast";
import { ThemeProvider } from "../components/providers/ThemeProvider";
import { SkipLink, GlobalARIALiveRegions } from "../components/accessibility";

// The per-request CSP nonce (set in proxy.ts middleware) can only be
// injected into Next's <script> tags when pages are dynamically rendered.
// Static prerendering bakes nonce-less scripts at build time, which
// 'strict-dynamic' then blocks. This app's pages are client-rendered shells
// (data is fetched client-side), so opting the whole tree into dynamic
// rendering costs little and is what makes the nonce CSP actually work.
export const dynamic = 'force-dynamic';

export const metadata: Metadata = {
  title: {
    default: "AD Manager",
    template: "%s | AD Manager",
  },
  description: "Web-based administration tool for managing Active Directory users, groups, and security groups",
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  colorScheme: "light dark",
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: "#ffffff" },
    { media: "(prefers-color-scheme: dark)", color: "#0b0f17" },
  ],
};

// Applies an explicit theme pick before first paint; "system" is handled by CSS.
const themeScript = `try{var t=localStorage.getItem('theme');if(t==='light'||t==='dark'){var r=document.documentElement;r.classList.add(t);r.setAttribute('data-theme',t)}}catch(e){}`;

export default async function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  const nonce = (await headers()).get("x-nonce") ?? undefined;

  return (
    <html lang="en" suppressHydrationWarning>
      <head>
        <script nonce={nonce} suppressHydrationWarning dangerouslySetInnerHTML={{ __html: themeScript }} />
      </head>
      <body className="antialiased">
        {/* Skip to main content link for keyboard users */}
        <SkipLink href="#main-content" />

        {/* Global ARIA live regions for screen reader announcements */}
        <GlobalARIALiveRegions />

        <ThemeProvider>
          <ToastProvider>
            {children}
          </ToastProvider>
        </ThemeProvider>
      </body>
    </html>
  );
}
