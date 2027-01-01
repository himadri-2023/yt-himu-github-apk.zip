import 'dotenv/config';
import express from 'express';
import type { Request, Response } from 'express';
import fs from 'fs';
import path from 'path';
import { Readable } from 'stream';
import { pipeline } from 'stream/promises';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT || 3000);
const ARCHIVE_API = 'https://archive.org';
const REQUEST_TIMEOUT_MS = 12000;

interface CacheEntry<T> {
  value: T;
  expiresAt: number;
}

const cache = new Map<string, CacheEntry<unknown>>();
const CACHE_TTL_MS = 5 * 60 * 1000;

function getCached<T>(key: string): T | null {
  const entry = cache.get(key);
  if (!entry) return null;
  if (Date.now() > entry.expiresAt) {
    cache.delete(key);
    return null;
  }
  return entry.value as T;
}

function setCached<T>(key: string, value: T, ttlMs = CACHE_TTL_MS): void {
  if (cache.size > 200) {
    const firstKey = cache.keys().next().value;
    if (firstKey) cache.delete(firstKey);
  }
  cache.set(key, { value, expiresAt: Date.now() + ttlMs });
}

interface ArchiveDoc {
  identifier?: string;
  title?: string | string[];
  creator?: string | string[];
  description?: string | string[];
  mediatype?: string;
  downloads?: number;
  year?: number | string;
  publicdate?: string;
  subject?: string | string[];
}

export interface MediaCardDTO {
  id: string;
  title: string;
  creator: string;
  description: string;
  mediaType: 'video' | 'audio';
  downloads: number;
  year: string;
  thumbnail: string;
  source: 'archive' | 'youtube';
  subjects: string[];
  itemKind?: 'video' | 'audio' | 'channel';
  durationText?: string;
  viewText?: string;
  subscriberText?: string;
  channelId?: string;
}

export interface MediaStreamFileDTO {
  name: string;
  label: string;
  format: string;
  kind: 'video' | 'audio';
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

export interface MediaDetailDTO extends MediaCardDTO {
  license: string;
  videoFiles: MediaStreamFileDTO[];
  audioFiles: MediaStreamFileDTO[];
  defaultStreamUrl: string;
  defaultAudioUrl: string;
}

function toStringValue(value: string | string[] | undefined, fallback = ''): string {
  if (!value) return fallback;
  if (Array.isArray(value)) return value.filter(Boolean).join(', ') || fallback;
  return String(value);
}

function toStringArray(value: string | string[] | undefined): string[] {
  if (!value) return [];
  if (Array.isArray(value)) return value.map((v) => String(v).trim()).filter(Boolean).slice(0, 5);
  return String(value)
    .split(/[,;]/)
    .map((v) => v.trim())
    .filter(Boolean)
    .slice(0, 5);
}

function stripHtml(input: string): string {
  return input
    .replace(/<[^>]*>/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/\s+/g, ' ')
    .trim();
}

function mapArchiveDoc(doc: ArchiveDoc): MediaCardDTO | null {
  const id = String(doc.identifier || '').trim();
  if (!id || !/^[a-zA-Z0-9._-]+$/.test(id)) return null;
  const mediaType = doc.mediatype === 'audio' ? 'audio' : 'video';
  const rawYear = doc.year
    ? String(doc.year)
    : doc.publicdate
      ? String(doc.publicdate).slice(0, 4)
      : '';
  return {
    id,
    title: toStringValue(doc.title, id),
    creator: toStringValue(doc.creator, mediaType === 'audio' ? 'Independent Artist' : 'Public Archive'),
    description: stripHtml(toStringValue(doc.description, '')).slice(0, 260),
    mediaType,
    downloads: Number(doc.downloads || 0),
    year: rawYear,
    thumbnail: `${ARCHIVE_API}/services/img/${encodeURIComponent(id)}`,
    source: 'archive',
    subjects: toStringArray(doc.subject),
  };
}

function sanitizeQueryTerm(input: string): string {
  return input.replace(/["\\()]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 120);
}

function buildCategoryQuery(category: string, type: string): string {
  const videoFilter = '(mediatype:movies AND format:"MPEG4")';
  const audioFilter = '(mediatype:audio AND (format:"VBR MP3" OR format:"MP3" OR format:"Flac"))';
  const baseMedia =
    type === 'video' ? videoFilter : type === 'audio' ? audioFilter : `(${videoFilter} OR ${audioFilter})`;

  switch (category) {
    case 'movies':
      return `${videoFilter} AND (collection:feature_films OR collection:SciFi_Horror OR collection:classic_cinema)`;
    case 'music':
      return `${audioFilter} AND (subject:music OR subject:instrumental OR subject:soundtrack OR subject:acoustic) AND NOT subject:"radio program"`;
    case 'documentary':
      return `${videoFilter} AND (subject:documentary OR subject:history OR subject:nature OR subject:science)`;
    case 'animation':
      return `${videoFilter} AND (subject:animation OR subject:"animated short" OR subject:blender OR collection:animationandcartoons)`;
    case 'space':
      return `${videoFilter} AND (collection:nasa OR subject:nasa OR subject:space OR subject:astronomy)`;
    case 'audiobooks':
      return `${audioFilter} AND (collection:librivoxaudio OR subject:audiobook)`;
    case 'featured':
    default:
      if (type === 'audio') {
        return `${audioFilter} AND (subject:music OR subject:lofi OR subject:ambient OR subject:acoustic)`;
      }
      if (type === 'video') {
        return `${videoFilter} AND (collection:blender OR collection:nasa OR collection:feature_films OR subject:"open movie" OR subject:documentary)`;
      }
      return `((${videoFilter} AND (collection:blender OR collection:nasa OR subject:documentary OR subject:animation)) OR (${audioFilter} AND (subject:music OR subject:ambient OR subject:instrumental)))`;
  }
}

async function fetchJsonWithTimeout(url: string): Promise<Record<string, unknown>> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
  try {
    const res = await fetch(url, {
      signal: controller.signal,
      headers: {
        'User-Agent': 'YT-Himu-PWA/1.0',
        Accept: 'application/json',
      },
    });
    if (!res.ok) {
      throw new Error(`Upstream HTTP ${res.status}`);
    }
    return (await res.json()) as Record<string, unknown>;
  } finally {
    clearTimeout(timer);
  }
}

function encodeArchivePath(fileName: string): string {
  return fileName
    .split('/')
    .map((segment) => encodeURIComponent(segment))
    .join('/');
}

function parseLengthToSeconds(raw: unknown): number {
  if (raw === undefined || raw === null) return 0;
  const s = String(raw).trim();
  if (!s) return 0;
  if (/^\d+(\.\d+)?$/.test(s)) return Math.round(Number(s));
  const parts = s.split(':').map((p) => Number(p));
  if (parts.some((n) => Number.isNaN(n))) return 0;
  if (parts.length === 3) return Math.round(parts[0] * 3600 + parts[1] * 60 + parts[2]);
  if (parts.length === 2) return Math.round(parts[0] * 60 + parts[1]);
  return 0;
}

function inferHeightFromName(name: string, rawHeight: number): number {
  if (rawHeight > 0) return rawHeight;
  const lower = name.toLowerCase();
  if (lower.includes('2160p') || lower.includes('4k')) return 2160;
  if (lower.includes('1440p') || lower.includes('2k')) return 1440;
  if (lower.includes('1080p')) return 1080;
  if (lower.includes('720p')) return 720;
  if (lower.includes('540p')) return 540;
  if (lower.includes('480p')) return 480;
  if (lower.includes('360p')) return 360;
  if (lower.includes('240p')) return 240;
  return 0;
}

function isAllowedArchiveUrl(rawUrl: string): URL | null {
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol !== 'https:') return null;
    const host = parsed.hostname.toLowerCase();
    if (host === 'archive.org' || host.endsWith('.archive.org')) {
      return parsed;
    }
    return null;
  } catch {
    return null;
  }
}

function sanitizeDownloadFilename(raw: string): string {
  const base = raw
    .replace(/[\r\n"]/g, '')
    .replace(/[<>:|?*\\/]/g, '_')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 140);
  return base || 'kinoplay-media';
}

const CURATED_HIGHLIGHTS: MediaCardDTO[] = [
  {
    id: 'BigBuckBunny_124',
    title: 'Big Buck Bunny (Open Movie)',
    creator: 'Blender Foundation',
    description: 'Animated short comedy crafted by the Blender Institute in full open-source resolution.',
    mediaType: 'video',
    downloads: 1850000,
    year: '2008',
    thumbnail: `${ARCHIVE_API}/services/img/BigBuckBunny_124`,
    source: 'archive',
    subjects: ['Animation', 'Open Movie'],
  },
  {
    id: 'Sintel',
    title: 'Sintel — Fantasy Short Film',
    creator: 'Blender Foundation',
    description: 'A lone young woman embarks on a perilous journey in search of a lost dragon companion.',
    mediaType: 'video',
    downloads: 1240000,
    year: '2010',
    thumbnail: `${ARCHIVE_API}/services/img/Sintel`,
    source: 'archive',
    subjects: ['Animation', 'Fantasy'],
  },
  {
    id: 'Tears-of-Steel',
    title: 'Tears of Steel — Sci-Fi Short',
    creator: 'Blender Foundation',
    description: 'Futuristic Amsterdam live-action and VFX short film by Ian Hubert and Blender Institute.',
    mediaType: 'video',
    downloads: 690000,
    year: '2012',
    thumbnail: `${ARCHIVE_API}/services/img/Tears-of-Steel`,
    source: 'archive',
    subjects: ['Sci-Fi', 'VFX'],
  },
  {
    id: 'ElephantsDream',
    title: 'Elephants Dream',
    creator: 'Blender Foundation',
    description: 'The world’s first open movie following Proog and Emo inside a surreal mechanical world.',
    mediaType: 'video',
    downloads: 910000,
    year: '2006',
    thumbnail: `${ARCHIVE_API}/services/img/ElephantsDream`,
    source: 'archive',
    subjects: ['Animation', 'Classic'],
  },
];

async function createApp() {
  const app = express();
  app.disable('x-powered-by');
  app.use(express.json());

  app.get('/api/health', (_req: Request, res: Response) => {
    res.json({ ok: true });
  });

  app.get('/api/trending', async (req: Request, res: Response) => {
    try {
      const category = String(req.query.category || 'featured').toLowerCase();
      const type = String(req.query.type || 'all').toLowerCase();
      const page = Math.max(1, Math.min(20, Number(req.query.page || 1)));
      const rows = Math.max(8, Math.min(36, Number(req.query.rows || 20)));

      const cacheKey = `trending:${category}:${type}:${page}:${rows}`;
      const cached = getCached<{ items: MediaCardDTO[]; total: number }>(cacheKey);
      if (cached) {
        res.json(cached);
        return;
      }

      const query = buildCategoryQuery(category, type);
      const url =
        `${ARCHIVE_API}/advancedsearch.php?q=${encodeURIComponent(query)}` +
        `&fl[]=identifier&fl[]=title&fl[]=creator&fl[]=description&fl[]=mediatype&fl[]=downloads&fl[]=year&fl[]=publicdate&fl[]=subject` +
        `&sort[]=downloads+desc&rows=${rows}&page=${page}&output=json`;

      const data = await fetchJsonWithTimeout(url);
      const responseObj = (data.response || {}) as { docs?: ArchiveDoc[]; numFound?: number };
      const docs = Array.isArray(responseObj.docs) ? responseObj.docs : [];
      const parsed = docs.map(mapArchiveDoc).filter((item): item is MediaCardDTO => item !== null);

      let items = parsed;
      if (category === 'featured' && page === 1 && type !== 'audio') {
        const seen = new Set(CURATED_HIGHLIGHTS.map((c) => c.id));
        const filtered = parsed.filter((item) => !seen.has(item.id));
        items = [...CURATED_HIGHLIGHTS, ...filtered].slice(0, rows);
      }

      const payload = {
        items,
        total: Number(responseObj.numFound || items.length),
      };
      setCached(cacheKey, payload);
      res.json(payload);
    } catch (err) {
      console.error('Trending fetch error:', err instanceof Error ? err.message : err);
      res.json({ items: CURATED_HIGHLIGHTS, total: CURATED_HIGHLIGHTS.length, fallback: true });
    }
  });

  async function searchYouTube(query: string): Promise<{ videos: MediaCardDTO[]; channels: MediaCardDTO[] }> {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
    try {
      const res = await fetch('https://www.youtube.com/youtubei/v1/search?prettyPrint=false', {
        method: 'POST',
        signal: controller.signal,
        headers: {
          'Content-Type': 'application/json',
          'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36',
          Accept: 'application/json',
        },
        body: JSON.stringify({
          context: {
            client: {
              clientName: 'WEB',
              clientVersion: '2.20241201.00.00',
              hl: 'en',
              gl: 'IN',
            },
          },
          query,
        }),
      });
      if (!res.ok) {
        throw new Error(`YouTube HTTP ${res.status}`);
      }
      const data = (await res.json()) as Record<string, unknown>;
      const contents = data.contents as
        | {
            twoColumnSearchResultsRenderer?: {
              primaryContents?: {
                sectionListRenderer?: {
                  contents?: Array<{
                    itemSectionRenderer?: {
                      contents?: Array<Record<string, unknown>>;
                    };
                  }>;
                };
              };
            };
          }
        | undefined;
      const sections = contents?.twoColumnSearchResultsRenderer?.primaryContents?.sectionListRenderer?.contents || [];

      const videos: MediaCardDTO[] = [];
      const channels: MediaCardDTO[] = [];

      const parseYtViewCount = (text: string): number => {
        const digits = text.replace(/[^\d]/g, '');
        return digits ? Number(digits) : 0;
      };

      const normalizeThumb = (rawUrl: string): string => {
        if (!rawUrl) return '';
        if (rawUrl.startsWith('//')) return `https:${rawUrl}`;
        return rawUrl;
      };

      for (const sec of sections) {
        const entries = sec?.itemSectionRenderer?.contents || [];
        for (const entry of entries) {
          const v = entry.videoRenderer as
            | {
                videoId?: string;
                title?: { runs?: Array<{ text?: string }>; simpleText?: string };
                ownerText?: { runs?: Array<{ text?: string }> };
                longBylineText?: { runs?: Array<{ text?: string }> };
                lengthText?: { simpleText?: string };
                viewCountText?: { simpleText?: string; runs?: Array<{ text?: string }> };
                publishedTimeText?: { simpleText?: string };
                thumbnail?: { thumbnails?: Array<{ url?: string }> };
                descriptionSnippet?: { runs?: Array<{ text?: string }> };
              }
            | undefined;
          if (v?.videoId && /^[a-zA-Z0-9_-]{6,20}$/.test(v.videoId)) {
            const title =
              v.title?.runs?.map((r) => r.text || '').join('') || v.title?.simpleText || v.videoId;
            const creator =
              v.ownerText?.runs?.[0]?.text || v.longBylineText?.runs?.[0]?.text || 'YouTube Channel';
            const viewText =
              v.viewCountText?.simpleText ||
              v.viewCountText?.runs?.map((r) => r.text || '').join('') ||
              '';
            const durationText = v.lengthText?.simpleText || '';
            const thumb = `https://i.ytimg.com/vi/${encodeURIComponent(v.videoId)}/hqdefault.jpg`;
            videos.push({
              id: v.videoId,
              title,
              creator,
              description: v.descriptionSnippet?.runs?.map((r) => r.text || '').join('') || '',
              mediaType: 'video',
              downloads: parseYtViewCount(viewText),
              year: v.publishedTimeText?.simpleText || '',
              thumbnail: thumb,
              source: 'youtube',
              itemKind: 'video',
              subjects: ['YouTube'],
              durationText,
              viewText,
            });
          }

          const ch = entry.channelRenderer as
            | {
                channelId?: string;
                title?: { simpleText?: string };
                subscriberCountText?: { simpleText?: string };
                videoCountText?: { simpleText?: string };
                descriptionSnippet?: { runs?: Array<{ text?: string }> };
                thumbnail?: { thumbnails?: Array<{ url?: string }> };
              }
            | undefined;
          if (ch?.channelId && ch.title?.simpleText) {
            const thumbs = ch.thumbnail?.thumbnails || [];
            const rawThumb = thumbs[thumbs.length - 1]?.url || '';
            const subLabel = ch.videoCountText?.simpleText || ch.subscriberCountText?.simpleText || 'Channel';
            channels.push({
              id: `yt-ch-${ch.channelId}`,
              channelId: ch.channelId,
              title: ch.title.simpleText,
              creator: subLabel,
              subscriberText: subLabel,
              description: ch.descriptionSnippet?.runs?.map((r) => r.text || '').join('') || '',
              mediaType: 'video',
              downloads: 0,
              year: '',
              thumbnail: normalizeThumb(rawThumb),
              source: 'youtube',
              itemKind: 'channel',
              subjects: ['Channel'],
            });
          }
        }
      }

      return { videos: videos.slice(0, 24), channels: channels.slice(0, 6) };
    } finally {
      clearTimeout(timer);
    }
  }

  async function searchArchive(rawQ: string, type: string, sort: string, rows: number, page: number) {
    const videoFilter = '(mediatype:movies AND (format:"MPEG4" OR format:"h.264" OR format:"512Kb MPEG4"))';
    const audioFilter = '(mediatype:audio AND (format:"VBR MP3" OR format:"MP3" OR format:"Flac"))';
    const mediaFilter =
      type === 'video' ? videoFilter : type === 'audio' ? audioFilter : `(${videoFilter} OR ${audioFilter})`;

    const qExpr = `(${rawQ}) AND ${mediaFilter}`;
    const sortExpr =
      sort === 'newest' ? 'publicdate+desc' : sort === 'title' ? 'titleSorter+asc' : 'downloads+desc';

    const url =
      `${ARCHIVE_API}/advancedsearch.php?q=${encodeURIComponent(qExpr)}` +
      `&fl[]=identifier&fl[]=title&fl[]=creator&fl[]=description&fl[]=mediatype&fl[]=downloads&fl[]=year&fl[]=publicdate&fl[]=subject` +
      `&sort[]=${sortExpr}&rows=${rows}&page=${page}&output=json`;

    const data = await fetchJsonWithTimeout(url);
    const responseObj = (data.response || {}) as { docs?: ArchiveDoc[]; numFound?: number };
    const docs = Array.isArray(responseObj.docs) ? responseObj.docs : [];
    const items = docs.map(mapArchiveDoc).filter((item): item is MediaCardDTO => item !== null);
    return { items, total: Number(responseObj.numFound || items.length) };
  }

  app.get('/api/search', async (req: Request, res: Response) => {
    try {
      const rawQ = sanitizeQueryTerm(String(req.query.q || ''));
      const type = String(req.query.type || 'all').toLowerCase();
      const source = String(req.query.source || 'all').toLowerCase();
      const sort = String(req.query.sort || 'popular').toLowerCase();
      const page = Math.max(1, Math.min(20, Number(req.query.page || 1)));
      const rows = Math.max(8, Math.min(36, Number(req.query.rows || 24)));

      if (!rawQ) {
        res.status(400).json({ error: 'Search query is required.' });
        return;
      }

      const cacheKey = `search:v2:${rawQ}:${type}:${source}:${sort}:${page}:${rows}`;
      const cached = getCached<{
        items: MediaCardDTO[];
        channels: MediaCardDTO[];
        total: number;
        query: string;
      }>(cacheKey);
      if (cached) {
        res.json(cached);
        return;
      }

      let ytVideos: MediaCardDTO[] = [];
      let ytChannels: MediaCardDTO[] = [];
      let archiveItems: MediaCardDTO[] = [];
      let archiveTotal = 0;

      const wantYouTube = source !== 'archive' && type !== 'audio';
      const wantArchive = source !== 'youtube';

      const tasks: Array<Promise<void>> = [];
      if (wantYouTube) {
        tasks.push(
          searchYouTube(rawQ)
            .then((r) => {
              ytVideos = r.videos;
              ytChannels = r.channels;
            })
            .catch((err) => {
              console.error('YouTube search fallback:', err instanceof Error ? err.message : err);
            })
        );
      }
      if (wantArchive) {
        tasks.push(
          searchArchive(rawQ, type, sort, rows, page)
            .then((r) => {
              archiveItems = r.items;
              archiveTotal = r.total;
            })
            .catch((err) => {
              console.error('Archive search fallback:', err instanceof Error ? err.message : err);
            })
        );
      }

      await Promise.all(tasks);

      let items: MediaCardDTO[] = [];
      if (source === 'youtube') {
        items = ytVideos;
      } else if (source === 'archive') {
        items = archiveItems;
      } else {
        // Put relevant YouTube song/video results first, followed by Archive MP3/MP4 downloadable matches
        items = [...ytVideos, ...archiveItems];
      }

      if (sort === 'title') {
        items = [...items].sort((a, b) => a.title.localeCompare(b.title));
      }

      const payload = {
        items,
        channels: ytChannels,
        total: ytVideos.length + archiveTotal,
        query: rawQ,
      };
      setCached(cacheKey, payload);
      res.json(payload);
    } catch (err) {
      console.error('Search error:', err instanceof Error ? err.message : err);
      res.status(502).json({ error: 'Unable to reach media catalog. Please try again.' });
    }
  });

  function normalizeTitleTokens(title: string): Set<string> {
    const noise = new Set([
      'official', 'video', 'audio', 'lyric', 'lyrics', 'lyrical', 'song', 'songs',
      'full', 'music', 'hd', '4k', '8k', 'new', 'latest', 'status', 'remix',
      'version', 'cover', 'whatsapp', 'reel', 'reels', 'shorts', 'the', 'and',
      'with', 'from', 'feat', 'ft', 'by', 'in', 'of', 'to', 'a', 'an', 'on', 'at',
    ]);
    const cleaned = title
      .toLowerCase()
      .replace(/[\(\[\{][^\)\]\}]*[\)\]\}]/g, ' ')
      .replace(/[^a-z0-9\u0980-\u09ff\s]/g, ' ')
      .split(/\s+/)
      .filter((w) => w.length > 1 && !noise.has(w));
    return new Set(cleaned);
  }

  function isNearDuplicateTitle(aTokens: Set<string>, bTokens: Set<string>): boolean {
    if (aTokens.size === 0 || bTokens.size === 0) return false;
    let overlap = 0;
    for (const token of aTokens) {
      if (bTokens.has(token)) overlap += 1;
    }
    const minSize = Math.min(aTokens.size, bTokens.size);
    return minSize >= 2 && overlap / minSize >= 0.6;
  }

  function diversifyRecommendations(
    candidates: MediaCardDTO[],
    currentTitle: string,
    excludeId: string | Set<string>,
    limit = 18
  ): MediaCardDTO[] {
    const currentTokens = normalizeTitleTokens(currentTitle);
    const seenIds = new Set<string>();
    if (typeof excludeId === 'string') {
      if (excludeId) seenIds.add(excludeId);
    } else {
      for (const id of excludeId) {
        if (id) seenIds.add(id);
      }
    }

    const unique: Array<{ item: MediaCardDTO; tokens: Set<string>; channelKey: string }> = [];
    for (const item of candidates) {
      if (!item.id || seenIds.has(item.id)) continue;
      seenIds.add(item.id);
      const tokens = normalizeTitleTokens(item.title);
      if (isNearDuplicateTitle(currentTokens, tokens)) continue;
      if (unique.some((u) => isNearDuplicateTitle(u.tokens, tokens))) continue;
      unique.push({
        item,
        tokens,
        channelKey: (item.creator || '').toLowerCase().trim(),
      });
    }

    // Pass 1: At most 1 video per channel so every recommendation feels fresh and varied
    const picked: MediaCardDTO[] = [];
    const pickedIds = new Set<string>();
    const channelCounts = new Map<string, number>();

    for (const entry of unique) {
      const count = channelCounts.get(entry.channelKey) || 0;
      if (count >= 1) continue;
      picked.push(entry.item);
      pickedIds.add(entry.item.id);
      channelCounts.set(entry.channelKey, count + 1);
      if (picked.length >= limit) return picked;
    }

    // Pass 2: Allow up to 2 per channel if we still have slots to fill
    for (const entry of unique) {
      if (pickedIds.has(entry.item.id)) continue;
      const count = channelCounts.get(entry.channelKey) || 0;
      if (count >= 2) continue;
      picked.push(entry.item);
      pickedIds.add(entry.item.id);
      channelCounts.set(entry.channelKey, count + 1);
      if (picked.length >= limit) return picked;
    }

    // Pass 3: Fill remaining slots if needed
    for (const entry of unique) {
      if (pickedIds.has(entry.item.id)) continue;
      picked.push(entry.item);
      if (picked.length >= limit) break;
    }

    return picked;
  }

  async function fetchYouTubeWatchNext(videoId: string): Promise<MediaCardDTO[]> {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
    try {
      const res = await fetch('https://www.youtube.com/youtubei/v1/next?prettyPrint=false', {
        method: 'POST',
        signal: controller.signal,
        headers: {
          'Content-Type': 'application/json',
          'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36',
          Accept: 'application/json',
        },
        body: JSON.stringify({
          context: {
            client: {
              clientName: 'WEB',
              clientVersion: '2.20241201.00.00',
              hl: 'en',
              gl: 'IN',
            },
          },
          videoId,
        }),
      });
      if (!res.ok) return [];
      const data = (await res.json()) as Record<string, unknown>;
      const tw = data.contents as
        | {
            twoColumnWatchNextResults?: {
              secondaryResults?: {
                secondaryResults?: {
                  results?: Array<Record<string, unknown>>;
                };
              };
            };
          }
        | undefined;
      const results = tw?.twoColumnWatchNextResults?.secondaryResults?.secondaryResults?.results || [];
      const parsed: MediaCardDTO[] = [];

      for (const entry of results) {
        // Newer YouTube renderer: lockupViewModel
        const lm = entry.lockupViewModel as
          | {
              contentId?: string;
              contentType?: string;
              metadata?: {
                lockupMetadataViewModel?: {
                  title?: { content?: string };
                  metadata?: {
                    contentMetadataViewModel?: {
                      metadataRows?: Array<{
                        metadataParts?: Array<{ text?: { content?: string } }>;
                      }>;
                    };
                  };
                };
              };
              contentImage?: {
                thumbnailViewModel?: {
                  overlays?: Array<{
                    thumbnailBottomOverlayViewModel?: {
                      badges?: Array<{
                        thumbnailBadgeViewModel?: { text?: string };
                      }>;
                    };
                  }>;
                };
              };
            }
          | undefined;

        if (
          lm?.contentId &&
          /^[a-zA-Z0-9_-]{6,20}$/.test(lm.contentId) &&
          (!lm.contentType || lm.contentType === 'LOCKUP_CONTENT_TYPE_VIDEO')
        ) {
          const title = lm.metadata?.lockupMetadataViewModel?.title?.content || '';
          const rows =
            lm.metadata?.lockupMetadataViewModel?.metadata?.contentMetadataViewModel?.metadataRows || [];
          const parts = rows.flatMap((r) =>
            (r.metadataParts || []).map((p) => p.text?.content || '').filter(Boolean)
          );
          const creator = parts[0] || 'YouTube Channel';
          const viewPart = parts[1] || '';
          const yearPart = parts[2] || '';
          const viewText = viewPart ? (viewPart.toLowerCase().includes('view') ? viewPart : `${viewPart} views`) : '';
          const overlays = lm.contentImage?.thumbnailViewModel?.overlays || [];
          const durationText =
            overlays
              .flatMap((o) => o.thumbnailBottomOverlayViewModel?.badges || [])
              .map((b) => b.thumbnailBadgeViewModel?.text || '')
              .find(Boolean) || '';
          if (title) {
            parsed.push({
              id: lm.contentId,
              title,
              creator,
              description: '',
              mediaType: 'video',
              downloads: 0,
              year: yearPart,
              thumbnail: `https://i.ytimg.com/vi/${encodeURIComponent(lm.contentId)}/hqdefault.jpg`,
              source: 'youtube',
              itemKind: 'video',
              subjects: ['YouTube'],
              durationText,
              viewText,
            });
          }
          continue;
        }

        // Legacy YouTube renderer fallback: compactVideoRenderer
        const cv = entry.compactVideoRenderer as
          | {
              videoId?: string;
              title?: { simpleText?: string; runs?: Array<{ text?: string }> };
              longBylineText?: { runs?: Array<{ text?: string }> };
              shortBylineText?: { runs?: Array<{ text?: string }> };
              lengthText?: { simpleText?: string };
              shortViewCountText?: { simpleText?: string };
              viewCountText?: { simpleText?: string };
              publishedTimeText?: { simpleText?: string };
            }
          | undefined;
        if (cv?.videoId && /^[a-zA-Z0-9_-]{6,20}$/.test(cv.videoId)) {
          const title = cv.title?.simpleText || cv.title?.runs?.map((r) => r.text || '').join('') || '';
          if (title) {
            parsed.push({
              id: cv.videoId,
              title,
              creator:
                cv.longBylineText?.runs?.[0]?.text ||
                cv.shortBylineText?.runs?.[0]?.text ||
                'YouTube Channel',
              description: '',
              mediaType: 'video',
              downloads: 0,
              year: cv.publishedTimeText?.simpleText || '',
              thumbnail: `https://i.ytimg.com/vi/${encodeURIComponent(cv.videoId)}/hqdefault.jpg`,
              source: 'youtube',
              itemKind: 'video',
              subjects: ['YouTube'],
              durationText: cv.lengthText?.simpleText || '',
              viewText: cv.shortViewCountText?.simpleText || cv.viewCountText?.simpleText || '',
            });
          }
        }
      }

      return parsed;
    } finally {
      clearTimeout(timer);
    }
  }

  app.get('/api/related', async (req: Request, res: Response) => {
    try {
      const rawTitle = String(req.query.q || '');
      const rawCreator = String(req.query.creator || '');
      const excludeId = String(req.query.excludeId || '').trim();
      const source = String(req.query.source || 'youtube').toLowerCase();
      const type = String(req.query.type || 'video').toLowerCase();

      const cacheKey = `related:v2:${source}:${type}:${excludeId}:${rawTitle.slice(0, 60)}`;
      const cached = getCached<{ items: MediaCardDTO[] }>(cacheKey);
      if (cached) {
        res.json(cached);
        return;
      }

      let rawCandidates: MediaCardDTO[] = [];

      if (source === 'youtube' && excludeId && /^[a-zA-Z0-9_-]{6,20}$/.test(excludeId)) {
        // Real YouTube Watch-Next gives diverse songs/videos of the same genre from different channels!
        rawCandidates = await fetchYouTubeWatchNext(excludeId).catch(() => []);
      }

      if (rawCandidates.length < 8) {
        const lowerMeta = `${rawTitle} ${rawCreator}`.toLowerCase();
        const isGenericCreator =
          !rawCreator ||
          rawCreator === 'Device Storage' ||
          rawCreator === 'Direct Stream' ||
          rawCreator === 'Public Archive' ||
          rawCreator === 'Independent Artist' ||
          rawCreator === 'YouTube Channel';

        if (source === 'archive') {
          let archCat = type === 'audio' ? 'music' : 'movies';
          if (/(blender|bunny|sintel|tears of steel|caminandes|animation|animated|cartoon|3d)/.test(lowerMeta)) {
            archCat = 'animation';
          } else if (/(nasa|apollo|mars|space|planet|earth|moon|galaxy|telescope|hubble|astronomy)/.test(lowerMeta)) {
            archCat = 'space';
          } else if (/(documentary|history|nature|wildlife|science|ocean|world war)/.test(lowerMeta)) {
            archCat = 'documentary';
          } else if (type === 'audio' || /(music|song|acoustic|lofi|jazz|piano|instrumental|ambient)/.test(lowerMeta)) {
            archCat = 'music';
          }

          const archQ = buildCategoryQuery(archCat, type === 'audio' ? 'audio' : 'video');
          const url =
            `${ARCHIVE_API}/advancedsearch.php?q=${encodeURIComponent(archQ)}` +
            `&fl[]=identifier&fl[]=title&fl[]=creator&fl[]=description&fl[]=mediatype&fl[]=downloads&fl[]=year&fl[]=publicdate&fl[]=subject` +
            `&sort[]=downloads+desc&rows=30&page=1&output=json`;
          const archBrowse = await fetchJsonWithTimeout(url)
            .then((d) => {
              const docs = ((d.response || {}) as { docs?: ArchiveDoc[] }).docs || [];
              return docs.map(mapArchiveDoc).filter((x): x is MediaCardDTO => x !== null);
            })
            .catch(() => [] as MediaCardDTO[]);
          rawCandidates = [...rawCandidates, ...archBrowse];
        } else {
          // Broader genre/language fallback so YouTube returns varied channels instead of one label/artist
          const isBangla = /[\u0980-\u09ff]|\b(bangla|bengali|svf|bojhena|bhalobasha|bhalobasa|tumi|ami|kolkata|surinder|esskay)\b/.test(lowerMeta);
          const isHindi = /[\u0900-\u097f]|\b(hindi|bollywood|t-series|yrf|sony music|saregama|zee music|atif|pritam|rahman|arijit|shreya|neha|jubin|armaan|sonu)\b/.test(lowerMeta);
          const fallbackQueries: string[] = [];
          if (isBangla) {
            fallbackQueries.push('latest bengali songs hits', 'bengali romantic songs jukebox');
          } else if (isHindi) {
            fallbackQueries.push('bollywood hit songs playlist', 'hindi romantic songs new');
          } else if (!isGenericCreator) {
            fallbackQueries.push(`${sanitizeQueryTerm(rawCreator)} songs`, sanitizeQueryTerm(`${rawTitle.split(/[|•—–-]/)[0]} similar`));
          } else {
            const topic = sanitizeQueryTerm(rawTitle.split(/[|•—–-]/)[0]);
            if (topic) fallbackQueries.push(`${topic} similar`, topic);
          }

          const settled = await Promise.all(
            fallbackQueries.map((fq) =>
              searchYouTube(fq).catch(() => ({
                videos: [] as MediaCardDTO[],
                channels: [] as MediaCardDTO[],
              }))
            )
          );
          for (const resSet of settled) {
            rawCandidates = [...rawCandidates, ...resSet.videos];
          }
        }
      }

      const items = diversifyRecommendations(rawCandidates, rawTitle, excludeId, 18);
      const payload = { items };
      setCached(cacheKey, payload);
      res.json(payload);
    } catch (err) {
      console.error('Related fetch error:', err instanceof Error ? err.message : err);
      res.json({ items: [] });
    }
  });

  app.get('/api/suggest', async (req: Request, res: Response) => {
    const q = sanitizeQueryTerm(String(req.query.q || '')).slice(0, 80);
    if (!q || q.length < 1) {
      res.json({ suggestions: [] });
      return;
    }

    const cacheKey = `suggest:${q.toLowerCase()}`;
    const cached = getCached<{ suggestions: string[] }>(cacheKey);
    if (cached) {
      res.json(cached);
      return;
    }

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 4000);
    try {
      const url =
        `https://suggestqueries.google.com/complete/search?client=firefox&ds=yt&hl=en&gl=IN&q=${encodeURIComponent(q)}`;
      const upstream = await fetch(url, {
        signal: controller.signal,
        headers: {
          'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36',
          Accept: 'application/json',
        },
      });
      if (!upstream.ok) {
        res.json({ suggestions: [] });
        return;
      }
      const parsed = (await upstream.json()) as unknown;
      const rawList = Array.isArray(parsed) && Array.isArray(parsed[1]) ? parsed[1] : [];
      const suggestions = rawList
        .filter((item): item is string => typeof item === 'string' && item.trim().length > 0)
        .map((s) => s.trim())
        .slice(0, 10);

      const payload = { suggestions };
      setCached(cacheKey, payload, 10 * 60 * 1000);
      res.json(payload);
    } catch {
      res.json({ suggestions: [] });
    } finally {
      clearTimeout(timer);
    }
  });

  app.post('/api/for-you', async (req: Request, res: Response) => {
    try {
      const body = (req.body || {}) as {
        seeds?: unknown;
        videoIds?: unknown;
        excludeIds?: unknown;
        rows?: unknown;
      };
      const rows = Math.max(8, Math.min(32, Number(body.rows || 24)));
      const rawSeeds = Array.isArray(body.seeds) ? body.seeds : [];
      const rawVideoIds = Array.isArray(body.videoIds) ? body.videoIds : [];
      const rawExcludeIds = Array.isArray(body.excludeIds) ? body.excludeIds : [];

      const seeds = Array.from(
        new Set(
          rawSeeds
            .filter((s): s is string => typeof s === 'string')
            .map((s) => sanitizeQueryTerm(s).slice(0, 80))
            .filter((s) => s.length >= 2)
        )
      ).slice(0, 4);

      const videoIds = Array.from(
        new Set(
          rawVideoIds
            .filter((id): id is string => typeof id === 'string')
            .map((id) => id.trim())
            .filter((id) => /^[a-zA-Z0-9_-]{6,20}$/.test(id))
        )
      ).slice(0, 3);

      const excludeSet = new Set(
        rawExcludeIds
          .filter((id): id is string => typeof id === 'string')
          .map((id) => id.trim())
          .filter(Boolean)
          .slice(0, 40)
      );

      if (seeds.length === 0 && videoIds.length === 0) {
        res.json({ items: [], personalized: false });
        return;
      }

      const buckets: MediaCardDTO[][] = [];
      const tasks: Array<Promise<MediaCardDTO[]>> = [];

      for (const vid of videoIds) {
        tasks.push(fetchYouTubeWatchNext(vid).catch(() => []));
      }
      for (const seed of seeds) {
        tasks.push(
          searchYouTube(seed)
            .then((r) => r.videos)
            .catch(() => [])
        );
      }

      const results = await Promise.all(tasks);
      for (const list of results) {
        if (list.length > 0) buckets.push(list);
      }

      // Round-robin interleave so every watched interest / topic gets fair placement on Home
      const interleaved: MediaCardDTO[] = [];
      const maxLen = buckets.reduce((m, b) => Math.max(m, b.length), 0);
      for (let i = 0; i < maxLen; i += 1) {
        for (const bucket of buckets) {
          if (i < bucket.length) {
            interleaved.push(bucket[i]);
          }
        }
      }

      let items = diversifyRecommendations(interleaved, '', excludeSet, rows);
      // If strict exclusion removed too many, relax excludeSet to keep feed rich
      if (items.length < 8) {
        items = diversifyRecommendations(interleaved, '', '', rows);
      }

      res.json({ items, personalized: items.length > 0 });
    } catch (err) {
      console.error('For-you fetch error:', err instanceof Error ? err.message : err);
      res.json({ items: [], personalized: false });
    }
  });

  app.get('/api/media/:identifier', async (req: Request, res: Response) => {
    try {
      const identifier = String(req.params.identifier || '').trim();
      if (!identifier || !/^[a-zA-Z0-9._-]+$/.test(identifier)) {
        res.status(400).json({ error: 'Invalid media identifier.' });
        return;
      }

      const cacheKey = `media:${identifier}`;
      const cached = getCached<MediaDetailDTO>(cacheKey);
      if (cached) {
        res.json(cached);
        return;
      }

      const data = await fetchJsonWithTimeout(`${ARCHIVE_API}/metadata/${encodeURIComponent(identifier)}`);
      const metadata = (data.metadata || {}) as Record<string, unknown>;
      const rawFiles = Array.isArray(data.files) ? (data.files as Array<Record<string, unknown>>) : [];

      const mediaType: 'video' | 'audio' = metadata.mediatype === 'audio' ? 'audio' : 'video';
      const title = toStringValue(metadata.title as string | string[] | undefined, identifier);
      const creator = toStringValue(
        metadata.creator as string | string[] | undefined,
        mediaType === 'audio' ? 'Independent Artist' : 'Public Archive'
      );
      const description = stripHtml(
        toStringValue(metadata.description as string | string[] | undefined, '')
      ).slice(0, 1200);
      const license = toStringValue(
        metadata.licenseurl as string | string[] | undefined,
        'Open Archive / Check Source License'
      );
      const year = metadata.year
        ? String(metadata.year)
        : metadata.publicdate
          ? String(metadata.publicdate).slice(0, 4)
          : '';

      const videoFiles: MediaStreamFileDTO[] = [];
      const audioFiles: MediaStreamFileDTO[] = [];

      for (const file of rawFiles) {
        const name = String(file.name || '').trim();
        if (!name || name.startsWith('__ia_thumb')) continue;
        const lower = name.toLowerCase();
        const isVideo = /\.(mp4|m4v|webm)$/.test(lower);
        const isAudio = /\.(mp3|m4a|ogg|flac)$/.test(lower);
        if (!isVideo && !isAudio) continue;

        const sizeBytes = Number(file.size || 0);
        if (isVideo && sizeBytes > 0 && sizeBytes < 250_000) continue; // skip broken/tiny stubs
        const ext = lower.split('.').pop() || '';
        const format = String(file.format || ext.toUpperCase());
        const sourceType = String(file.source || '').toLowerCase();
        const isOriginal = sourceType === 'original';
        const rawWidth = Number(file.width || 0);
        const rawHeight = Number(file.height || 0);
        const height = isVideo ? inferHeightFromName(name, rawHeight) : 0;
        const width = rawWidth;
        const durationSec = parseLengthToSeconds(file.length);
        const bitrate = file.bitrate ? `${file.bitrate} kbps` : '';

        const streamUrl = `${ARCHIVE_API}/download/${encodeURIComponent(identifier)}/${encodeArchivePath(name)}`;
        const baseName = name.split('/').pop() || `${identifier}.${ext}`;
        const downloadUrl = `/api/download?url=${encodeURIComponent(streamUrl)}&filename=${encodeURIComponent(
          sanitizeDownloadFilename(baseName)
        )}`;

        let label = baseName;
        if (isVideo) {
          const resLabel = height > 0 ? `${height}p` : format;
          label = isOriginal ? `Original MP4 (${resLabel})` : `${resLabel} · ${ext.toUpperCase()}`;
          if (width > 0 && height > 0) {
            label = isOriginal ? `Original ${width}×${height}` : `${width}×${height} ${ext.toUpperCase()}`;
          }
        } else {
          const trackTitle = String(file.title || '').trim();
          const niceName = trackTitle || baseName.replace(/\.[^.]+$/, '').replace(/[_-]+/g, ' ');
          label = bitrate ? `${niceName} (${bitrate})` : niceName;
        }

        const entry: MediaStreamFileDTO = {
          name,
          label,
          format,
          kind: isVideo ? 'video' : 'audio',
          ext,
          sizeBytes,
          width,
          height,
          durationSec,
          bitrate,
          isOriginal,
          streamUrl,
          downloadUrl,
        };

        if (isVideo) {
          videoFiles.push(entry);
        } else {
          audioFiles.push(entry);
        }
      }

      // Prioritize MP4 for universal browser playback, then original/highest resolution
      videoFiles.sort((a, b) => {
        const aMp4 = a.ext === 'mp4' ? 1 : 0;
        const bMp4 = b.ext === 'mp4' ? 1 : 0;
        if (aMp4 !== bMp4) return bMp4 - aMp4;
        if (a.isOriginal !== b.isOriginal) return a.isOriginal ? -1 : 1;
        if (a.height !== b.height) return b.height - a.height;
        return b.sizeBytes - a.sizeBytes;
      });

      // Prioritize MP3 tracks for universal background audio playback
      audioFiles.sort((a, b) => {
        const aMp3 = a.ext === 'mp3' ? 1 : 0;
        const bMp3 = b.ext === 'mp3' ? 1 : 0;
        if (aMp3 !== bMp3) return bMp3 - aMp3;
        if (a.isOriginal !== b.isOriginal) return a.isOriginal ? -1 : 1;
        return a.name.localeCompare(b.name, undefined, { numeric: true });
      });

      const defaultStreamUrl =
        videoFiles.find((f) => f.ext === 'mp4')?.streamUrl ||
        videoFiles[0]?.streamUrl ||
        audioFiles[0]?.streamUrl ||
        '';
      const defaultAudioUrl =
        audioFiles.find((f) => f.ext === 'mp3')?.streamUrl || audioFiles[0]?.streamUrl || defaultStreamUrl;

      const detail: MediaDetailDTO = {
        id: identifier,
        title,
        creator,
        description,
        mediaType: videoFiles.length > 0 ? 'video' : 'audio',
        downloads: Number(metadata.downloads || 0),
        year,
        thumbnail: `${ARCHIVE_API}/services/img/${encodeURIComponent(identifier)}`,
        source: 'archive',
        subjects: toStringArray(metadata.subject as string | string[] | undefined),
        license,
        videoFiles: videoFiles.slice(0, 16),
        audioFiles: audioFiles.slice(0, 40),
        defaultStreamUrl,
        defaultAudioUrl,
      };

      setCached(cacheKey, detail, 10 * 60 * 1000);
      res.json(detail);
    } catch (err) {
      console.error('Media detail error:', err instanceof Error ? err.message : err);
      res.status(502).json({ error: 'Unable to load media stream metadata.' });
    }
  });

  app.all('/api/download', async (req: Request, res: Response) => {
    if (req.method !== 'GET' && req.method !== 'HEAD') {
      res.status(405).json({ error: 'Method not allowed.' });
      return;
    }

    const abortController = new AbortController();
    const cleanupAbort = () => {
      if (!res.writableEnded) {
        abortController.abort();
      }
    };
    res.on('close', cleanupAbort);

    try {
      const rawUrl = String(req.query.url || '');
      const rawFilename = String(req.query.filename || 'kinoplay-media');
      const allowedUrl = isAllowedArchiveUrl(rawUrl);

      if (!allowedUrl) {
        res.status(400).json({ error: 'Only verified HTTPS archive.org media links are allowed.' });
        return;
      }

      const filename = sanitizeDownloadFilename(rawFilename);
      const upstreamHeaders: Record<string, string> = {
        'User-Agent': 'YT-Himu-PWA/1.0',
        'Accept-Encoding': 'identity',
      };
      const rangeHeader = req.headers.range;
      if (typeof rangeHeader === 'string' && /^bytes=\d*-\d*$/.test(rangeHeader.trim())) {
        upstreamHeaders.Range = rangeHeader.trim();
      }

      const upstream = await fetch(allowedUrl.toString(), {
        method: req.method === 'HEAD' ? 'HEAD' : 'GET',
        redirect: 'follow',
        signal: abortController.signal,
        headers: upstreamHeaders,
      });

      if (!upstream.ok && upstream.status !== 206) {
        res.status(upstream.status || 502).json({ error: 'Upstream file download failed.' });
        return;
      }

      let contentType = (upstream.headers.get('content-type') || 'application/octet-stream').toLowerCase();
      // Guard against Archive.org returning an HTML error/rate-limit page (~10KB) disguised as a media download
      if (contentType.includes('text/html') || contentType.includes('application/xhtml')) {
        res.status(502).json({ error: 'Source returned an HTML page instead of a media file.' });
        return;
      }

      const lowerName = filename.toLowerCase();
      if (contentType === 'application/octet-stream' || contentType === 'binary/octet-stream') {
        if (lowerName.endsWith('.mp3')) contentType = 'audio/mpeg';
        else if (lowerName.endsWith('.mp4') || lowerName.endsWith('.m4v')) contentType = 'video/mp4';
        else if (lowerName.endsWith('.m4a')) contentType = 'audio/mp4';
        else if (lowerName.endsWith('.webm')) contentType = 'video/webm';
        else if (lowerName.endsWith('.flac')) contentType = 'audio/flac';
        else if (lowerName.endsWith('.ogg')) contentType = 'audio/ogg';
      }

      const contentLength = upstream.headers.get('content-length');
      const contentRange = upstream.headers.get('content-range');
      const asciiFallback = filename.replace(/[^\x20-\x7E]/g, '_') || 'kinoplay-media';

      res.status(upstream.status === 206 ? 206 : 200);
      res.setHeader('Content-Type', contentType);
      res.setHeader('Accept-Ranges', 'bytes');
      res.setHeader('Cache-Control', 'private, no-store, no-transform');
      res.setHeader('X-Accel-Buffering', 'no');
      res.setHeader('X-Content-Type-Options', 'nosniff');
      res.setHeader(
        'Content-Disposition',
        `attachment; filename="${asciiFallback}"; filename*=UTF-8''${encodeURIComponent(filename)}`
      );
      if (contentLength) {
        res.setHeader('Content-Length', contentLength);
      }
      if (contentRange) {
        res.setHeader('Content-Range', contentRange);
      }

      if (req.method === 'HEAD' || !upstream.body) {
        res.end();
        return;
      }

      res.flushHeaders();
      const nodeStream = Readable.fromWeb(upstream.body as unknown as import('stream/web').ReadableStream);
      await pipeline(nodeStream, res);
    } catch (err) {
      if (abortController.signal.aborted) {
        return;
      }
      if (!res.headersSent) {
        console.error('Download proxy error:', err instanceof Error ? err.message : err);
        res.status(502).json({ error: 'Download stream interrupted.' });
      } else {
        res.destroy();
      }
    } finally {
      res.off('close', cleanupAbort);
    }
  });

  const isProd = process.env.NODE_ENV === 'production';
  if (!isProd) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(__dirname, 'dist');
    if (fs.existsSync(distPath)) {
      app.use(express.static(distPath));
      app.get('*', (_req: Request, res: Response) => {
        res.sendFile(path.join(distPath, 'index.html'));
      });
    }
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`YT Himu server running on http://localhost:${PORT}`);
  });
}

createApp().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
