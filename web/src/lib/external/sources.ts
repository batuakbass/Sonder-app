export const EXTERNAL_SOURCES = [
  'tmdb',
  'spotify',
  'lastfm',
  'musicbrainz',
  'acousticbrainz',
  'openlibrary',
  'deezer',
  'gemini',
  'trakt',
  'omdb',
  'wikipedia',
  'discogs',
  'listenbrainz',
  'googlebooks',
] as const;

export type ExternalSource = typeof EXTERNAL_SOURCES[number];
