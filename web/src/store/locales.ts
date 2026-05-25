export type Language = "tr" | "en" | "de";

export interface Locale {
  // Navigation — Active Modules
  nav_curator: string;
  nav_profile: string;

  // Curator Tabs
  nav_movies: string;
  nav_series: string;
  nav_music: string;
  nav_books: string;

  // Curator Module
  curator_title: string;
  curator_subtitle: string;

  // Settings & Common
  settings_language: string;
  header_title: string;
  common_tracking: string;
  common_search: string;
  common_loading: string;
  common_signin_google: string;
  common_signout: string;
  common_spotify_connect: string;
  common_spotify_disconnect: string;
}

// ─── TÜRKÇE ───
const tr: Locale = {
  nav_curator: "Küratör",
  nav_profile: "Profil",

  nav_movies: "Filmler",
  nav_series: "Diziler",
  nav_music: "Müzik",
  nav_books: "Kitaplar",

  curator_title: "Küratör",
  curator_subtitle: "Yapay zeka destekli öneriler",

  settings_language: "Dil",
  header_title: "SONDERA",
  common_tracking: "takip",
  common_search: "Ara",
  common_loading: "Yükleniyor…",
  common_signin_google: "Google ile Giriş",
  common_signout: "Çıkış",
  common_spotify_connect: "Spotify Bağla",
  common_spotify_disconnect: "Spotify'ı Ayır",
};

// ─── ENGLISH ───
const en: Locale = {
  nav_curator: "Curator",
  nav_profile: "Profile",

  nav_movies: "Films",
  nav_series: "Series",
  nav_music: "Music",
  nav_books: "Books",

  curator_title: "Curator",
  curator_subtitle: "AI-powered recommendations",

  settings_language: "Language",
  header_title: "SONDERA",
  common_tracking: "tracking",
  common_search: "Search",
  common_loading: "Loading…",
  common_signin_google: "Sign in with Google",
  common_signout: "Sign out",
  common_spotify_connect: "Connect Spotify",
  common_spotify_disconnect: "Disconnect Spotify",
};

// ─── DEUTSCH ───
const de: Locale = {
  nav_curator: "Kurator",
  nav_profile: "Profil",

  nav_movies: "Filme",
  nav_series: "Serien",
  nav_music: "Musik",
  nav_books: "Bücher",

  curator_title: "Kurator",
  curator_subtitle: "KI-gestützte Empfehlungen",

  settings_language: "Sprache",
  header_title: "SONDERA",
  common_tracking: "Verfolgung",
  common_search: "Suchen",
  common_loading: "Wird geladen…",
  common_signin_google: "Mit Google anmelden",
  common_signout: "Abmelden",
  common_spotify_connect: "Spotify verbinden",
  common_spotify_disconnect: "Spotify trennen",
};

export const locales: Record<Language, Locale> = { tr, en, de };
