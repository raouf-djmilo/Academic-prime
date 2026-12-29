// Lazy-loaded Free Media starter fallback (v44.0)
// - Dynamically imported ONLY when VITE_MEDIA_INDEX_URL is unset or unreachable with empty cache
// - Zero bytes in index.js and zero bytes in initial CoursesHub chunk
// - Zero full copyrighted transcripts; official external source links only
import type { MediaIndexPayload } from '../types/mediaLibrary';

export const FALLBACK_MEDIA_INDEX: MediaIndexPayload = {
  schemaVersion: 1,
  generatedAt: '2026-12-29T00:00:00.000Z',
  sha256_8: 'fallback',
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
      id: 'starter-bbc-6min-01',
      kind: 'audio',
      showId: 'bbc-6-min-english',
      showTitle: 'BBC 6 Minute English',
      title: '6 Minute English · Official Feed Directory',
      summary:
        'Starter placeholder until the live R2 media-index.json is connected. Open the official BBC page for current MP3 episodes and transcripts.',
      directAudioUrl: '',
      durationSec: 360,
      sourceUrl: 'https://www.bbc.co.uk/learningenglish/english/features/6-minute-english',
      transcriptUrl: 'https://www.bbc.co.uk/learningenglish/english/features/6-minute-english',
      isFree: true,
      isExternal: true,
    },
    {
      id: 'starter-ielts-sp-01',
      kind: 'audio',
      showId: 'ielts-speaking-success',
      showTitle: 'IELTS Speaking for Success',
      title: 'Speaking for Success · Official Episode Library',
      summary:
        'Starter placeholder until the weekly R2 media index is uploaded. Browse the official site directly for full audio episodes.',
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
        'Curated public YouTube playlist for short visual listening practice. Plays inside the lightweight facade only when tapped.',
      sourceUrl: 'https://www.youtube.com/playlist?list=PLcetZ6gSk96-FECmH9l7Vlx5VDigvgZpt',
      isFree: true,
      isExternal: true,
      videoCount: 1,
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
      videoCount: 1,
    },
  ],
  videoItems: [
    {
      id: 'starter-yt-bbc-guide',
      kind: 'video',
      playlistId: 'bbc-6min-video-playlist',
      playlistTitle: '6 Minute English Video Playlist',
      title: 'Sample Video Player Preview (Lite Facade)',
      summary:
        'Verify the zero-preload YouTube facade player and local completion tracking before uploading your R2 playlist index.',
      videoId: 'aqz-KE-bpKQ',
      durationSec: 596,
      sourceUrl: 'https://www.youtube.com/playlist?list=PLcetZ6gSk96-FECmH9l7Vlx5VDigvgZpt',
      isFree: true,
      isExternal: true,
    },
    {
      id: 'starter-yt-pron-guide',
      kind: 'video',
      playlistId: 'bbc-pronunciation-playlist',
      playlistTitle: 'English Pronunciation Workshop',
      title: 'YouTube Player API Demo Reference',
      summary:
        'Demonstrates single-active-player switching: tapping Play here closes any other open video facade.',
      videoId: 'M7lc1UVf-VE',
      durationSec: 420,
      sourceUrl: 'https://www.youtube.com/playlist?list=PLcetZ6gSk96-GbYhcN0KkEgSYJJv0ARqY',
      isFree: true,
      isExternal: true,
    },
  ],
};
