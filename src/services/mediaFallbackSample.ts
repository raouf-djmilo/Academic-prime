// Lazy-loaded offline Free Media directory fallback (v44.3)
// - Dynamically imported ONLY when both VITE_MEDIA_INDEX_URL and ./media-index.json are unreachable with an empty cache
// - Official educational links only: zero non-educational demo videos and zero bytes in index.js
import type { MediaIndexPayload } from '../types/mediaLibrary';

export const FALLBACK_MEDIA_INDEX: MediaIndexPayload = {
  schemaVersion: 1,
  generatedAt: '2026-12-29T00:00:00.000Z',
  sha256_8: 'offline',
  shows: [
    {
      id: 'bbc-6-min-english',
      kind: 'audio',
      title: 'BBC 6 Minute English',
      publisher: 'BBC Learning English',
      level: 'B1–B2',
      category: 'listening',
      summary:
        'Concise six-minute discussions highlighting practical academic and everyday English vocabulary.',
      sourceUrl: 'https://www.bbc.co.uk/learningenglish/english/features/6-minute-english',
      isFree: true,
      isExternal: true,
      episodeCount: 1,
    },
    {
      id: 'ielts-speaking-success',
      kind: 'audio',
      title: 'IELTS Speaking for Success',
      publisher: 'Success with IELTS',
      level: 'B2–C1',
      category: 'speaking',
      summary:
        'Natural speaking answers, collocations, and topic ideas tailored for IELTS Speaking Parts 1–3.',
      sourceUrl: 'https://successwithielts.com/',
      isFree: true,
      isExternal: true,
      episodeCount: 1,
    },
  ],
  audioEpisodes: [
    {
      id: 'offline-bbc-6min-dir',
      kind: 'audio',
      showId: 'bbc-6-min-english',
      showTitle: 'BBC 6 Minute English',
      title: '6 Minute English · Official Podcast Directory',
      summary:
        'You appear to be offline. Reconnect and tap refresh to load playable episodes, or open the official BBC page directly.',
      directAudioUrl: '',
      durationSec: 360,
      sourceUrl: 'https://www.bbc.co.uk/learningenglish/english/features/6-minute-english',
      transcriptUrl: 'https://www.bbc.co.uk/learningenglish/english/features/6-minute-english',
      isFree: true,
      isExternal: true,
    },
    {
      id: 'offline-ielts-sp-dir',
      kind: 'audio',
      showId: 'ielts-speaking-success',
      showTitle: 'IELTS Speaking for Success',
      title: 'Speaking for Success · Official Episode Library',
      summary:
        'Reconnect and tap refresh to load playable episodes, or visit the official library for full IELTS speaking shows.',
      directAudioUrl: '',
      durationSec: 1200,
      sourceUrl: 'https://successwithielts.com/',
      isFree: true,
      isExternal: true,
    },
  ],
  playlists: [
    {
      id: 'bbc-6min-video-playlist',
      kind: 'video',
      title: '6 Minute English Video Playlist',
      publisher: 'BBC Learning English',
      level: 'B1–B2',
      category: 'listening',
      summary:
        'Curated public YouTube playlist for short visual listening practice. Reconnect to load individual lesson clips.',
      sourceUrl: 'https://www.youtube.com/playlist?list=PLcetZ6gSk96-FECmH9l7Vlx5VDigvgZpt',
      isFree: true,
      isExternal: true,
      videoCount: 0,
    },
    {
      id: 'bbc-pronunciation-playlist',
      kind: 'video',
      title: 'English Pronunciation Workshop',
      publisher: 'BBC Learning English',
      level: 'A2–B2',
      category: 'speaking',
      summary:
        'Short public clips focusing on stress, intonation, and connected speech for clearer spoken answers.',
      sourceUrl: 'https://www.youtube.com/playlist?list=PLcetZ6gSk96-GbYhcN0KkEgSYJJv0ARqY',
      isFree: true,
      isExternal: true,
      videoCount: 0,
    },
  ],
  videoItems: [],
};
