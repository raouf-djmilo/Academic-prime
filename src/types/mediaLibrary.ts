// Shared types for v44.0 Free Media Library (strict separation: audio MP3 vs video YouTube)

export type MediaKind = 'audio' | 'video';

export type MediaCacheTier = 'R2_FRESH' | 'R2_STALE' | 'FALLBACK';

export interface MediaPodcastShow {
  id: string;
  kind: 'audio';
  title: string;
  publisher: string;
  level: string;
  category: string;
  summary: string;
  sourceUrl?: string;
  artworkUrl?: string;
  isFree: true;
  isExternal: true;
  episodeCount: number;
}

export interface MediaAudioEpisode {
  id: string;
  kind: 'audio';
  showId: string;
  showTitle: string;
  title: string;
  summary: string;
  directAudioUrl: string;
  durationSec: number;
  publishedAt?: string;
  sourceUrl?: string;
  transcriptUrl?: string;
  isFree: true;
  isExternal: true;
}

export interface MediaVideoPlaylist {
  id: string;
  kind: 'video';
  title: string;
  publisher: string;
  level: string;
  category: string;
  summary: string;
  sourceUrl?: string;
  isFree: true;
  isExternal: true;
  videoCount: number;
}

export interface MediaVideoItem {
  id: string;
  kind: 'video';
  playlistId: string;
  playlistTitle: string;
  title: string;
  summary: string;
  videoId: string;
  durationSec: number;
  publishedAt?: string;
  sourceUrl?: string;
  isFree: true;
  isExternal: true;
}

export interface MediaIndexPayload {
  schemaVersion: number;
  generatedAt: string;
  sha256_8: string;
  shows: MediaPodcastShow[];
  audioEpisodes: MediaAudioEpisode[];
  playlists: MediaVideoPlaylist[];
  videoItems: MediaVideoItem[];
}

export interface MediaProgressRecord {
  itemId: string;
  kind: MediaKind;
  title: string;
  collectionTitle: string;
  positionSec: number;
  durationSec: number;
  completed: boolean;
  updatedAt: number;
}

export interface MediaLibraryFetchResult {
  index: MediaIndexPayload;
  tier: MediaCacheTier;
  cachedAt: number | null;
}
