export type MediaKind = 'video' | 'audio';
export type MediaSource = 'archive' | 'youtube' | 'local' | 'url';
export type AppTab = 'home' | 'music' | 'files' | 'downloads' | 'library';
export type PlayerViewMode = 'expanded' | 'mini' | 'hidden';
export type VoiceLang = 'en-US' | 'bn-BD';

export interface MediaCard {
  id: string;
  title: string;
  creator: string;
  description: string;
  mediaType: MediaKind;
  downloads: number;
  year: string;
  thumbnail: string;
  source: MediaSource;
  subjects: string[];
  itemKind?: 'video' | 'audio' | 'channel';
  durationText?: string;
  viewText?: string;
  subscriberText?: string;
  channelId?: string;
  directUrl?: string;
  mimeType?: string;
  fileSize?: number;
}

export interface MediaStreamFile {
  name: string;
  label: string;
  format: string;
  kind: MediaKind;
  ext: string;
  sizeBytes: number;
  width: number;
  height: number;
  durationSec: number;
  bitrate: string;
  isOriginal: boolean;
  streamUrl: string;
  downloadUrl: string;
}

export interface MediaDetail extends MediaCard {
  license: string;
  videoFiles: MediaStreamFile[];
  audioFiles: MediaStreamFile[];
  defaultStreamUrl: string;
  defaultAudioUrl: string;
}

export interface DownloadRecord {
  id: string;
  mediaId: string;
  title: string;
  creator: string;
  thumbnail: string;
  fileName: string;
  label: string;
  kind: MediaKind;
  ext: string;
  sizeBytes: number;
  downloadUrl: string;
  downloadedAt: number;
}

export interface Playlist {
  id: string;
  name: string;
  createdAt: number;
  items: MediaCard[];
}

export interface HistoryEntry {
  item: MediaCard;
  watchedAt: number;
  progressSec: number;
  durationSec: number;
}
