import type { Metadata, Viewport } from "next";
import { JetBrains_Mono, Space_Grotesk } from "next/font/google";
import "./globals.css";
import EasterEggProvider from "@/EasterEgg/EasterEggProvider";
import AppShell from "@/components/AppShell";
import ServiceWorkerRegistration from "@/components/ServiceWorkerRegistration";
import PWAInstallPrompt from "@/components/PWAInstallPrompt";
import { RESTORE_FOLD } from "@/components/shell/fold";

const spaceGrotesk = Space_Grotesk({
  variable: "--font-space-grotesk",
  subsets: ["latin"],
});

const jetbrainsMono = JetBrains_Mono({
  variable: "--font-jetbrains-mono",
  subsets: ["latin"],
});

const DESCRIPTION = "Your team and agents such as Claude Code answer customers in one inbox. The agent writes, a person approves. Open source, try it without an account.";

export const metadata: Metadata = {
  metadataBase: new URL(process.env.NEXT_PUBLIC_BASE_URL || "https://cliaas.com"),
  title: { default: "CLIaaS: the helpdesk for people and agents", template: "%s | CLIaaS" },
  description: DESCRIPTION,
  openGraph: {
    type: "website", siteName: "CLIaaS", title: "CLIaaS: the helpdesk for people and agents", description: DESCRIPTION,
    images: [{ url: "/og.png", width: 1200, height: 630, alt: "The inbox of CLIaaS: an agent's draft waits for a person" }],
  },
  twitter: { card: "summary_large_image" },
  manifest: "/manifest.json",
  appleWebApp: {
    capable: true,
    statusBarStyle: "default",
    title: "CLIaaS",
  },
};

export const viewport: Viewport = {
  themeColor: "#ffffff",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en" suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: RESTORE_FOLD }} />
      </head>
      <body
        className={`${spaceGrotesk.variable} ${jetbrainsMono.variable} antialiased`}
      >
        <EasterEggProvider>
          <AppShell>{children}</AppShell>
        </EasterEggProvider>
        <ServiceWorkerRegistration />
        <PWAInstallPrompt />
      </body>
    </html>
  );
}
