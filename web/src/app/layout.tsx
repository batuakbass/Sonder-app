import type { Metadata } from "next";
import { Inter, Noto_Serif } from "next/font/google";
import { Suspense } from "react";
import "./globals.css";
import BottomNav from "@/components/BottomNav";
import TopNavBar from "@/components/TopNavBar";
import AuthProvider from "@/components/AuthProvider";
import MotionProvider from "@/components/MotionProvider";
import { AutoOnboardingWrapper } from "@/components/AutoOnboardingWrapper";
import EnrichmentStatusBanner from "@/components/EnrichmentStatusBanner";

const inter = Inter({
  variable: "--font-inter",
  subsets: ["latin"],
});

const notoSerif = Noto_Serif({
  variable: "--font-noto-serif",
  subsets: ["latin"],
});

export const metadata: Metadata = {
  title: "Sondera | Küratör",
  description: "Sondera — kişisel kültür küratörün.",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en" className={`${inter.variable} ${notoSerif.variable}`}>
      <head>
        <link rel="manifest" href="/manifest.json" />
        <meta name="theme-color" content="#0a0a0a" />
        <meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover" />
        <meta name="mobile-web-app-capable" content="yes" />
        <meta name="apple-mobile-web-app-status-bar-style" content="black-translucent" />
        <meta name="apple-mobile-web-app-title" content="Sondera" />
        <link rel="apple-touch-icon" href="/icon-192.png" />
        <link
          href="https://fonts.googleapis.com/css2?family=Material+Symbols+Outlined:wght,FILL@300,0..1&display=swap"
          rel="stylesheet"
        />
        <script
          dangerouslySetInnerHTML={{
            __html: `
              (function() {
                try {
                  const theme = localStorage.getItem('theme') || 'system';
                  if (theme === 'dark' || (theme === 'system' && window.matchMedia('(prefers-color-scheme: dark)').matches)) {
                    document.documentElement.classList.add('dark');
                  } else {
                    document.documentElement.classList.remove('dark');
                  }
                } catch (e) {}
              })()
            `,
          }}
        />
      </head>

      <body
        className="bg-transparent text-text-primary font-sans antialiased min-h-dvh overflow-x-hidden"
        id="app-body"
      >
        {/* ── Background Mesh ────────────────────────────── */}
        <div className="mesh-bg">
          <div className="mesh-blob-3" />
        </div>

        <MotionProvider>
          <AuthProvider>
            <AutoOnboardingWrapper />

            <div
              id="app-shell"
              className="relative flex flex-col min-h-dvh bg-transparent"
            >
              {/* ── Üst nav (PC + mobil) ───────────────────── */}
              <Suspense fallback={<div className="h-14" />}>
                <TopNavBar />
              </Suspense>

              {/* ── Enrichment progress banner ─────────────── */}
              <EnrichmentStatusBanner />

              {/* ── Ana içerik ─────────────────────────────── */}
              <main
                id="app-main"
                className="flex-1 overflow-y-auto no-scrollbar pb-[calc(env(safe-area-inset-bottom,0px)+96px)] md:pb-12"
              >
                {children}
              </main>

              {/* ── Mobil alt nav ──────────────────────────── */}
              <BottomNav />
            </div>
          </AuthProvider>
        </MotionProvider>
      </body>
    </html>
  );
}
