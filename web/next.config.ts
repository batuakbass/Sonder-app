import type { NextConfig } from "next";
import withPWAInit from "@ducanh2912/next-pwa";

const withPWA = withPWAInit({
  dest: "public",
  disable: process.env.NODE_ENV === "development",
  register: true,
  cacheOnFrontEndNav: true,
  aggressiveFrontEndNavCaching: true,
  reloadOnOnline: true,
  workboxOptions: {
    skipWaiting: true,
    clientsClaim: true,
    cleanupOutdatedCaches: true,
    runtimeCaching: [
      // TMDB poster ve backdrop görselleri — cache-first, uzun TTL
      {
        urlPattern: /^https:\/\/image\.tmdb\.org\/.*/i,
        handler: "CacheFirst",
        options: {
          cacheName: "tmdb-images",
          expiration: { maxEntries: 300, maxAgeSeconds: 60 * 60 * 24 * 30 },
        },
      },
      // Google Books kapakları
      {
        urlPattern: /^https:\/\/books\.google\.com\/books\/.*/i,
        handler: "CacheFirst",
        options: {
          cacheName: "book-covers",
          expiration: { maxEntries: 200, maxAgeSeconds: 60 * 60 * 24 * 30 },
        },
      },
      // Deezer / Spotify CDN
      {
        urlPattern: /^https:\/\/(i\.scdn\.co|e-cdn-images\.dzcdn\.net)\/.*/i,
        handler: "CacheFirst",
        options: {
          cacheName: "music-art",
          expiration: { maxEntries: 200, maxAgeSeconds: 60 * 60 * 24 * 30 },
        },
      },
      // Dicebear avatar
      {
        urlPattern: /^https:\/\/api\.dicebear\.com\/.*/i,
        handler: "CacheFirst",
        options: {
          cacheName: "avatars",
          expiration: { maxEntries: 50, maxAgeSeconds: 60 * 60 * 24 * 7 },
        },
      },
      // Google Fonts / Material Symbols
      {
        urlPattern: /^https:\/\/fonts\.(googleapis|gstatic)\.com\/.*/i,
        handler: "CacheFirst",
        options: {
          cacheName: "google-fonts",
          expiration: { maxEntries: 30, maxAgeSeconds: 60 * 60 * 24 * 365 },
        },
      },
      // Supabase data — network-first, kısa cache fallback
      {
        urlPattern: /^https:\/\/.*\.supabase\.co\/rest\/.*/i,
        handler: "NetworkFirst",
        options: {
          cacheName: "supabase-rest",
          networkTimeoutSeconds: 5,
          expiration: { maxEntries: 60, maxAgeSeconds: 60 * 60 * 24 },
        },
      },
      // Next.js statik chunk'lar
      {
        urlPattern: /\/_next\/static\/.*/i,
        handler: "CacheFirst",
        options: {
          cacheName: "next-static",
          expiration: { maxEntries: 200, maxAgeSeconds: 60 * 60 * 24 * 30 },
        },
      },
      // Statik resimler
      {
        urlPattern: /\.(png|jpg|jpeg|svg|webp|gif|ico)$/i,
        handler: "CacheFirst",
        options: {
          cacheName: "static-images",
          expiration: { maxEntries: 100, maxAgeSeconds: 60 * 60 * 24 * 30 },
        },
      },
    ],
  },
});

const nextConfig: NextConfig = {
  allowedDevOrigins: ["127.0.0.1"],
  turbopack: {},
  // 2026-05-21: next/image artık external src için remotePatterns gerektiriyor.
  // Bu config eksikse `/movies/[tmdbId]` ve `/series/[tmdbId]` sayfaları
  // TMDB poster/backdrop'larını render ederken hata atıyordu.
  images: {
    remotePatterns: [
      { protocol: "https", hostname: "image.tmdb.org" },
      { protocol: "https", hostname: "books.google.com" },
      { protocol: "https", hostname: "i.scdn.co" },
      { protocol: "https", hostname: "e-cdn-images.dzcdn.net" },
      { protocol: "https", hostname: "api.dicebear.com" },
      { protocol: "https", hostname: "lh3.googleusercontent.com" },
    ],
  },
};

export default withPWA(nextConfig);
