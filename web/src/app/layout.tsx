import type { Metadata } from "next";
import { Inter, Noto_Serif } from "next/font/google";
import "./globals.css";
import BottomNav from "@/components/BottomNav";
import TopHeader from "@/components/TopHeader";
import DesktopSidebar from "@/components/DesktopSidebar";
import GlobalDock from "@/components/GlobalDock";
import EntryModal from "@/components/EntryModal";
import AddGoalModal from "@/components/AddGoalModal";
import AddInvestmentModal from "@/components/AddInvestmentModal";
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
  title: "Sondera | LifeOS",
  description: "Sondera — premium life and finance management OS.",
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

        {/* ── Auth bootstrap (Supabase session + data sync) ─── */}
        <MotionProvider>
        <AuthProvider>
        <AutoOnboardingWrapper />

        {/* ── Desktop sidebar (fixed, hidden on mobile) ──────── */}
        <DesktopSidebar />

        {/* App shell: full-column on mobile, offset right of sidebar on desktop */}
        <div
          id="app-shell"
          className="relative flex flex-col min-h-dvh bg-transparent md:ml-[252px] md:min-h-screen"
        >
          {/* Wave 16 — Enrichment progress banner (sticky, client-side poll) */}
          <EnrichmentStatusBanner />

          {/* Mobile-only header — sidebar replaces this on desktop */}
          <TopHeader />

          {/* ── Scroll container ─────────────────────────────── */}
          <main
            id="app-main"
            className="flex-1 overflow-y-auto no-scrollbar pb-[calc(env(safe-area-inset-bottom,0px)+112px)] md:pb-0"
          >
            {children}
          </main>

          {/* Mobile-only bottom nav — sidebar replaces this on desktop */}
          <BottomNav />

          {/* Modals — accessible from both layouts */}
          {/* Modals — accessible from both layouts */}
          <EntryModal />
          <AddGoalModal />
          <AddInvestmentModal />
        </div>
        </AuthProvider>
        </MotionProvider>
      </body>
    </html>
  );
}
