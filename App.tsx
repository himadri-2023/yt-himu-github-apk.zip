/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { useCallback, useEffect, useRef, useState } from 'react';
import {
  Bookmark,
  Download,
  FolderOpen,
  Headphones,
  Home,
  Moon,
  Play,
  RefreshCw,
  Search,
  Sun,
} from 'lucide-react';
import { DownloadsView, LibraryView } from './components/DownloadsAndLibraryViews';
import { DownloadSheet } from './components/DownloadSheet';
import { MediaCardItem } from './components/MediaCardItem';
import { MyFilesView } from './components/MyFilesView';
import { OfflineIndicator } from './components/OfflineIndicator';
import { PersistentPlayer } from './components/PersistentPlayer';
import { ScreenOffOverlay } from './components/ScreenOffOverlay';
import { SearchBar } from './components/SearchBar';
import { VoiceSearchModal } from './components/VoiceSearchModal';
import { useLocalStorage } from './hooks/useLocalStorage';
import { useVoiceSearch } from './hooks/useVoiceSearch';
import type {
  AppTab,
  DownloadRecord,
  HistoryEntry,
  MediaCard,
  MediaDetail,
  PlayerViewMode,
} from './types/media';
import { DEFAULT_AUDIO_COVER } from './utils/format';

const VIDEO_CATEGORIES = [
  { id: 'foryou', label: 'For You' },
  { id: 'featured', label: 'Featured' },
  { id: 'movies', label: 'Movies' },
  { id: 'animation', label: 'Animation' },
  { id: 'documentary', label: 'Documentary' },
  { id: 'space', label: 'Space & Science' },
] as const;

const MUSIC_CATEGORIES = [
  { id: 'music', label: 'Music' },
  { id: 'featured', label: 'Ambient & Lo-Fi' },
  { id: 'audiobooks', label: 'Audio Books' },
] as const;

const GENERIC_CREATORS = new Set([
  '',
  'Device Storage',
  'Direct Stream',
  'Public Archive',
  'Independent Artist',
  'YouTube Channel',
  'Unknown',
]);

function hasStoredTaste(): boolean {
  try {
    const rawH = window.localStorage.getItem('kinoplay-history');
    if (rawH) {
      const parsed = JSON.parse(rawH) as unknown;
      if (Array.isArray(parsed) && parsed.length > 0) return true;
    }
    const rawS = window.localStorage.getItem('kinoplay-recent-searches');
    if (rawS) {
      const parsed = JSON.parse(rawS) as unknown;
      if (Array.isArray(parsed) && parsed.length > 0) return true;
    }
  } catch {
    // ignore storage read error
  }
  return false;
}

function buildTasteProfile(history: HistoryEntry[], recentSearches: string[]) {
  const videoIds: string[] = [];
  const seenVid = new Set<string>();
  const excludeIds: string[] = [];
  const seenExcl = new Set<string>();
  const seedScore = new Map<string, number>();

  const bumpSeed = (raw: string, weight: number) => {
    const cleaned = raw.replace(/\s+/g, ' ').trim();
    if (!cleaned || cleaned.length < 2) return;
    const key = cleaned.toLowerCase();
    seedScore.set(key, (seedScore.get(key) || 0) + weight);
  };

  // Preserve original casing for display/query
  const seedDisplay = new Map<string, string>();
  const recordSeed = (raw: string, weight: number) => {
    const cleaned = raw.replace(/\s+/g, ' ').trim();
    if (!cleaned || cleaned.length < 2) return;
    const key = cleaned.toLowerCase();
    if (!seedDisplay.has(key)) seedDisplay.set(key, cleaned);
    bumpSeed(cleaned, weight);
  };

  history.slice(0, 20).forEach((entry, idx) => {
    const recencyWeight = Math.max(1, 10 - Math.floor(idx / 2));
    const item = entry.item;
    if (item.id && !seenExcl.has(item.id) && excludeIds.length < 14) {
      seenExcl.add(item.id);
      excludeIds.push(item.id);
    }
    if (
      item.source === 'youtube' &&
      /^[a-zA-Z0-9_-]{6,20}$/.test(item.id) &&
      !seenVid.has(item.id) &&
      videoIds.length < 3
    ) {
      seenVid.add(item.id);
      videoIds.push(item.id);
    }
    if (item.creator && !GENERIC_CREATORS.has(item.creator)) {
      recordSeed(item.creator, recencyWeight + 2);
    }
    const shortTitle = item.title.split(/[|•—–:\(\[]/)[0]?.trim() || '';
    if (shortTitle.length >= 4 && shortTitle.length <= 45 && item.source !== 'local') {
      recordSeed(shortTitle, Math.max(1, Math.floor(recencyWeight / 2)));
    }
  });

  recentSearches.slice(0, 6).forEach((q, idx) => {
    recordSeed(q, Math.max(3, 12 - idx * 2));
  });

  const seeds = Array.from(seedScore.entries())
    .sort((a, b) => b[1] - a[1])
    .slice(0, 4)
    .map(([key]) => seedDisplay.get(key) || key);

  return { seeds, videoIds, excludeIds };
}

export default function App() {
  const [darkMode, setDarkMode] = useLocalStorage<boolean>('kinoplay-theme-dark', true);
  const [savedItems, setSavedItems] = useLocalStorage<MediaCard[]>('kinoplay-saved', []);
  const [history, setHistory] = useLocalStorage<HistoryEntry[]>('kinoplay-history', []);
  const [downloads, setDownloads] = useLocalStorage<DownloadRecord[]>('kinoplay-downloads', []);
  const [recentSearches, setRecentSearches] = useLocalStorage<string[]>('kinoplay-recent-searches', []);
  const [autoplayNext, setAutoplayNext] = useLocalStorage<boolean>('kinoplay-autoplay-next', true);

  const [activeTab, setActiveTab] = useState<AppTab>('home');
  const [videoCategory, setVideoCategory] = useState<string>(() =>
    hasStoredTaste() ? 'foryou' : 'featured'
  );
  const [musicCategory, setMusicCategory] = useState<string>('music');
  const [isPersonalizedFeed, setIsPersonalizedFeed] = useState<boolean>(false);

  // Feed / Search state
  const [feedItems, setFeedItems] = useState<MediaCard[]>([]);
  const [feedLoading, setFeedLoading] = useState<boolean>(false);
  const [feedError, setFeedError] = useState<string>('');
  const [searchInput, setSearchInput] = useState<string>('');
  const [activeSearchQuery, setActiveSearchQuery] = useState<string>('');
  const [searchFilterType, setSearchFilterType] = useState<'all' | 'video' | 'audio'>('all');
  const [searchSource, setSearchSource] = useState<'all' | 'youtube' | 'archive'>('all');
  const [searchSort, setSearchSort] = useState<'popular' | 'newest' | 'title'>('popular');
  const [searchResults, setSearchResults] = useState<MediaCard[]>([]);
  const [searchChannels, setSearchChannels] = useState<MediaCard[]>([]);
  const [searchTotal, setSearchTotal] = useState<number>(0);
  const [searchLoading, setSearchLoading] = useState<boolean>(false);
  const [searchError, setSearchError] = useState<string>('');

  // Local session files & direct links
  const [localItems, setLocalItems] = useState<MediaCard[]>([]);
  const objectUrlsRef = useRef<string[]>([]);

  // Player & Queue state
  const [currentItem, setCurrentItem] = useState<MediaCard | null>(null);
  const [detailCache, setDetailCache] = useState<Record<string, MediaDetail>>({});
  const [detailLoading, setDetailLoading] = useState<boolean>(false);
  const [detailError, setDetailError] = useState<string>('');
  const [playerViewMode, setPlayerViewMode] = useState<PlayerViewMode>('hidden');
  const [queue, setQueue] = useState<MediaCard[]>([]);
  const [relatedItems, setRelatedItems] = useState<MediaCard[]>([]);
  const [relatedLoading, setRelatedLoading] = useState<boolean>(false);

  // Modals / Overlays
  const [voiceModalOpen, setVoiceModalOpen] = useState<boolean>(false);
  const [downloadTarget, setDownloadTarget] = useState<MediaCard | null>(null);
  const [downloadDetail, setDownloadDetail] = useState<MediaDetail | null>(null);
  const [downloadLoading, setDownloadLoading] = useState<boolean>(false);
  const [screenOffOpen, setScreenOffOpen] = useState<boolean>(false);
  const [playerSync, setPlayerSync] = useState({
    isPlaying: false,
    currentTime: 0,
    duration: 0,
    title: '',
    creator: '',
    togglePlay: () => {},
  });

  const searchInputRef = useRef<HTMLInputElement | null>(null);

  // Sync Tailwind v4 class-based dark mode
  useEffect(() => {
    document.documentElement.classList.toggle('dark', darkMode);
    const metaTheme = document.querySelector('meta[name="theme-color"]');
    if (metaTheme) {
      metaTheme.setAttribute('content', darkMode ? '#09090B' : '#F8F9FA');
    }
  }, [darkMode]);

  // Revoke object URLs on unmount
  useEffect(() => {
    return () => {
      for (const url of objectUrlsRef.current) {
        URL.revokeObjectURL(url);
      }
    };
  }, []);

  // Keyboard shortcut `/` to focus search
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (target && ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName)) return;
      if (e.key === '/') {
        e.preventDefault();
        searchInputRef.current?.focus();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  const executeSearch = useCallback(
    async (
      queryText: string,
      type = searchFilterType,
      sort = searchSort,
      source = searchSource
    ) => {
      const trimmed = queryText.trim();
      if (!trimmed) return;
      setActiveSearchQuery(trimmed);
      setSearchInput(trimmed);
      setSearchLoading(true);
      setSearchError('');
      setRecentSearches((prev) => [trimmed, ...prev.filter((q) => q !== trimmed)].slice(0, 8));
      setActiveTab('home');

      try {
        const res = await fetch(
          `/api/search?q=${encodeURIComponent(trimmed)}&type=${type}&source=${source}&sort=${sort}&rows=24`
        );
        if (!res.ok) throw new Error('Search request failed');
        const data = (await res.json()) as {
          items?: MediaCard[];
          channels?: MediaCard[];
          total?: number;
        };
        setSearchResults(data.items || []);
        setSearchChannels(data.channels || []);
        setSearchTotal(data.total || 0);
      } catch {
        setSearchError('Could not load search results. Check your connection and try again.');
        setSearchResults([]);
        setSearchChannels([]);
      } finally {
        setSearchLoading(false);
      }
    },
    [searchFilterType, searchSort, searchSource, setRecentSearches]
  );

  // Voice search hook (EN + বাংলা)
  const voice = useVoiceSearch((finalText) => {
    setVoiceModalOpen(false);
    executeSearch(finalText);
  });

  const historyRef = useRef(history);
  const recentSearchesRef = useRef(recentSearches);
  useEffect(() => {
    historyRef.current = history;
  }, [history]);
  useEffect(() => {
    recentSearchesRef.current = recentSearches;
  }, [recentSearches]);

  // Load personalized For You feed or category feed for Home / Music tabs
  const loadFeed = useCallback(async () => {
    if (activeTab !== 'home' && activeTab !== 'music') return;
    setFeedLoading(true);
    setFeedError('');
    try {
      const cat = activeTab === 'music' ? musicCategory : videoCategory;
      const type = activeTab === 'music' ? 'audio' : 'video';

      if (activeTab === 'home' && cat === 'foryou') {
        const profile = buildTasteProfile(historyRef.current, recentSearchesRef.current);
        if (profile.seeds.length > 0 || profile.videoIds.length > 0) {
          const res = await fetch('/api/for-you', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              seeds: profile.seeds,
              videoIds: profile.videoIds,
              excludeIds: profile.excludeIds,
              rows: 24,
            }),
          });
          if (res.ok) {
            const data = (await res.json()) as { items?: MediaCard[]; personalized?: boolean };
            if (data.personalized && Array.isArray(data.items) && data.items.length > 0) {
              setFeedItems(data.items);
              setIsPersonalizedFeed(true);
              return;
            }
          }
        }
        // Fallback to featured if user has no history yet or personalized fetch returned empty
        setIsPersonalizedFeed(false);
        const res = await fetch('/api/trending?category=featured&type=video&rows=20');
        if (!res.ok) throw new Error('Failed to load feed');
        const data = (await res.json()) as { items?: MediaCard[] };
        setFeedItems(data.items || []);
        return;
      }

      setIsPersonalizedFeed(false);
      const res = await fetch(`/api/trending?category=${encodeURIComponent(cat)}&type=${type}&rows=20`);
      if (!res.ok) throw new Error('Failed to load feed');
      const data = (await res.json()) as { items?: MediaCard[] };
      setFeedItems(data.items || []);
    } catch {
      setFeedError('Unable to reach the media catalog right now.');
    } finally {
      setFeedLoading(false);
    }
  }, [activeTab, videoCategory, musicCategory]);

  useEffect(() => {
    if ((activeTab === 'home' && !activeSearchQuery) || activeTab === 'music') {
      loadFeed();
    }
  }, [activeTab, videoCategory, musicCategory, activeSearchQuery, loadFeed]);

  // Re-run active search when filter, source, or sort changes
  useEffect(() => {
    if (activeSearchQuery && activeTab === 'home') {
      executeSearch(activeSearchQuery, searchFilterType, searchSort, searchSource);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [searchFilterType, searchSort, searchSource]);

  const fetchMediaDetail = useCallback(
    async (item: MediaCard): Promise<MediaDetail | null> => {
      if (item.source !== 'archive') return null;
      if (detailCache[item.id]) return detailCache[item.id];
      const res = await fetch(`/api/media/${encodeURIComponent(item.id)}`);
      if (!res.ok) throw new Error('Failed to load streams');
      const data = (await res.json()) as MediaDetail;
      setDetailCache((prev) => ({ ...prev, [item.id]: data }));
      return data;
    },
    [detailCache]
  );

  const handlePlayItem = useCallback(
    async (item: MediaCard) => {
      setCurrentItem(item);
      setPlayerViewMode('expanded');
      setDetailError('');

      setQueue((prev) => (prev.some((q) => q.id === item.id) ? prev : [item, ...prev]));
      setHistory((prev) => [
        { item, watchedAt: Date.now(), progressSec: 0, durationSec: 0 },
        ...prev.filter((h) => h.item.id !== item.id),
      ].slice(0, 40));

      // Fetch matching / related videos to scroll underneath the pinned player
      setRelatedItems([]);
      setRelatedLoading(true);
      fetch(
        `/api/related?q=${encodeURIComponent(item.title)}&creator=${encodeURIComponent(item.creator)}&excludeId=${encodeURIComponent(item.id)}&source=${encodeURIComponent(item.source)}&type=${encodeURIComponent(item.mediaType)}`
      )
        .then((r) => (r.ok ? r.json() : { items: [] }))
        .then((data: { items?: MediaCard[] }) => {
          setRelatedItems(data.items || []);
        })
        .catch(() => {
          setRelatedItems([]);
        })
        .finally(() => {
          setRelatedLoading(false);
        });

      if (item.source === 'archive') {
        setDetailLoading(true);
        try {
          await fetchMediaDetail(item);
        } catch {
          setDetailError('Unable to fetch stream metadata for this item.');
        } finally {
          setDetailLoading(false);
        }
      }
    },
    [fetchMediaDetail, setHistory]
  );

  const handleOpenDownload = useCallback(
    async (item: MediaCard) => {
      setDownloadTarget(item);
      if (item.source !== 'archive') {
        setDownloadDetail(null);
        setDownloadLoading(false);
        return;
      }
      if (detailCache[item.id]) {
        setDownloadDetail(detailCache[item.id]);
        setDownloadLoading(false);
        return;
      }
      setDownloadDetail(null);
      setDownloadLoading(true);
      try {
        const fetched = await fetchMediaDetail(item);
        setDownloadDetail(fetched);
      } catch {
        setDownloadDetail(null);
      } finally {
        setDownloadLoading(false);
      }
    },
    [detailCache, fetchMediaDetail]
  );

  const handleToggleSave = useCallback(
    (item: MediaCard) => {
      setSavedItems((prev) =>
        prev.some((s) => s.id === item.id)
          ? prev.filter((s) => s.id !== item.id)
          : [item, ...prev]
      );
    },
    [setSavedItems]
  );

  const handleAddToQueue = useCallback((item: MediaCard) => {
    setQueue((prev) => (prev.some((q) => q.id === item.id) ? prev : [...prev, item]));
  }, []);

  const handleRemoveFromQueue = useCallback((id: string) => {
    setQueue((prev) => prev.filter((q) => q.id !== id));
  }, []);

  const handleNextTrack = useCallback(() => {
    if (!currentItem) return;
    if (queue.length > 1) {
      const idx = queue.findIndex((q) => q.id === currentItem.id);
      const next = queue[(idx + 1) % queue.length];
      if (next && next.id !== currentItem.id) {
        handlePlayItem(next);
        return;
      }
    }
    if (relatedItems.length > 0) {
      handlePlayItem(relatedItems[0]);
    }
  }, [currentItem, queue, relatedItems, handlePlayItem]);

  const handlePrevTrack = useCallback(() => {
    if (!currentItem || queue.length <= 1) return;
    const idx = queue.findIndex((q) => q.id === currentItem.id);
    const prev = queue[(idx - 1 + queue.length) % queue.length];
    if (prev) handlePlayItem(prev);
  }, [currentItem, queue, handlePlayItem]);

  const handleProgressPersist = useCallback(
    (item: MediaCard, progressSec: number, durationSec: number) => {
      setHistory((prev) =>
        prev.map((entry) =>
          entry.item.id === item.id
            ? { ...entry, watchedAt: Date.now(), progressSec, durationSec }
            : entry
        )
      );
    },
    [setHistory]
  );

  const handleAddLocalFiles = (files: FileList) => {
    const added: MediaCard[] = [];
    Array.from(files).forEach((file) => {
      const url = URL.createObjectURL(file);
      objectUrlsRef.current.push(url);
      const isAudio =
        file.type.startsWith('audio/') || /\.(mp3|m4a|ogg|wav|flac)$/i.test(file.name);
      const title = file.name.replace(/\.[^.]+$/, '');
      added.push({
        id: `local-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
        title,
        creator: 'Device Storage',
        description: 'Playing locally from your device without uploading.',
        mediaType: isAudio ? 'audio' : 'video',
        downloads: 0,
        year: '',
        thumbnail: DEFAULT_AUDIO_COVER,
        source: 'local',
        subjects: ['Local'],
        directUrl: url,
        mimeType: file.type,
        fileSize: file.size,
      });
    });
    if (added.length > 0) {
      setLocalItems((prev) => [...added, ...prev]);
      handlePlayItem(added[0]);
    }
  };

  const handleAddDirectUrl = (url: string, title: string, kind: 'video' | 'audio') => {
    const item: MediaCard = {
      id: `url-${Date.now()}`,
      title,
      creator: 'Direct Stream',
      description: url,
      mediaType: kind,
      downloads: 0,
      year: '',
      thumbnail: DEFAULT_AUDIO_COVER,
      source: 'url',
      subjects: ['Direct'],
      directUrl: url,
    };
    setLocalItems((prev) => [item, ...prev]);
    handlePlayItem(item);
  };

  const handleRemoveLocal = (id: string) => {
    setLocalItems((prev) => prev.filter((item) => item.id !== id));
    if (currentItem?.id === id) {
      setPlayerViewMode('hidden');
      setCurrentItem(null);
    }
  };

  const savedIdSet = new Set(savedItems.map((s) => s.id));
  const navItems: Array<{ id: AppTab; label: string; icon: typeof Home }> = [
    { id: 'home', label: 'Explore', icon: Home },
    { id: 'music', label: 'Music', icon: Headphones },
    { id: 'files', label: 'My Files', icon: FolderOpen },
    { id: 'downloads', label: 'Downloads', icon: Download },
    { id: 'library', label: 'Library', icon: Bookmark },
  ];

  const isShowingSearch = activeTab === 'home' && Boolean(activeSearchQuery);
  const displayedItems = isShowingSearch ? searchResults : feedItems;
  const displayedLoading = isShowingSearch ? searchLoading : feedLoading;
  const displayedError = isShowingSearch ? searchError : feedError;

  const openVoiceSearch = () => {
    voice.clearError();
    setVoiceModalOpen(true);
    if (voice.isSupported) {
      voice.start();
    }
  };

  return (
    <div className="min-h-screen bg-zinc-50 text-zinc-900 dark:bg-[#09090B] dark:text-zinc-100">
      {/* Clean 3-Zone Top Bar — wide search bar with clickable magnifying glass button */}
      <header className="sticky top-0 z-30 border-b border-zinc-200 bg-zinc-50/90 backdrop-blur-md dark:border-zinc-800/80 dark:bg-[#09090B]/90">
        <div className="mx-auto flex h-16 max-w-[1600px] items-center justify-between gap-3 px-3 sm:gap-6 sm:px-6">
          {/* Zone 1: Single-element brand wordmark */}
          <button
            type="button"
            onClick={() => {
              setActiveTab('home');
              setActiveSearchQuery('');
              setSearchChannels([]);
              setSearchInput('');
              const hasTaste = historyRef.current.length > 0 || recentSearchesRef.current.length > 0;
              if (hasTaste) {
                if (videoCategory === 'foryou') {
                  loadFeed();
                } else {
                  setVideoCategory('foryou');
                }
              }
            }}
            className="flex items-center gap-2 font-display text-lg font-bold tracking-tight text-zinc-900 dark:text-white whitespace-nowrap shrink-0"
          >
            <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-rose-600 text-white">
              <Play className="h-4 w-4 fill-current ml-0.5" />
            </span>
            <span className="hidden sm:inline">YT Himu</span>
          </button>

          {/* Zone 2: Wide Typed + Autocomplete Suggestions + Magnifying Glass + Voice Search Bar */}
          <SearchBar
            value={searchInput}
            inputRef={searchInputRef}
            recentSearches={recentSearches}
            onChange={setSearchInput}
            onSubmit={(query) => executeSearch(query)}
            onClear={() => {
              setSearchInput('');
              setActiveSearchQuery('');
              setSearchChannels([]);
              if (historyRef.current.length > 0 || recentSearchesRef.current.length > 0) {
                setVideoCategory('foryou');
              }
            }}
            onOpenVoice={openVoiceSearch}
          />

          {/* Zone 3: Theme toggle only (Get App removed) */}
          <div className="flex items-center shrink-0">
            <button
              type="button"
              onClick={() => setDarkMode((d) => !d)}
              aria-label={darkMode ? 'Switch to light theme' : 'Switch to dark theme'}
              className="flex h-10 w-10 items-center justify-center rounded-xl border border-zinc-200 bg-white text-zinc-700 hover:bg-zinc-100 dark:border-zinc-800 dark:bg-zinc-950 dark:text-zinc-300 dark:hover:bg-zinc-900 transition-colors"
            >
              {darkMode ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
            </button>
          </div>
        </div>
      </header>

      {/* Main Responsive Shell: Desktop Sidebar + Full-Width Content Canvas */}
      <div className="mx-auto flex max-w-[1600px]">
        <aside className="hidden lg:flex lg:w-56 lg:shrink-0 lg:flex-col lg:sticky lg:top-16 lg:h-[calc(100vh-4rem)] lg:border-r lg:border-zinc-200 dark:lg:border-zinc-800/80 lg:px-3 lg:py-5">
          <nav className="space-y-1" aria-label="Main navigation">
            {navItems.map(({ id, label, icon: Icon }) => {
              const active = activeTab === id;
              return (
                <button
                  key={id}
                  type="button"
                  onClick={() => setActiveTab(id)}
                  className={`flex w-full min-h-[44px] items-center gap-3 rounded-xl px-3.5 text-sm font-medium transition-colors whitespace-nowrap ${
                    active
                      ? 'bg-rose-600/12 text-rose-600 dark:text-rose-400 font-semibold'
                      : 'text-zinc-600 hover:bg-zinc-200/60 hover:text-zinc-900 dark:text-zinc-400 dark:hover:bg-zinc-900 dark:hover:text-zinc-100'
                  }`}
                >
                  <Icon className="h-4.5 w-4.5 shrink-0" />
                  <span>{label}</span>
                </button>
              );
            })}
          </nav>

          {/* Quiet concise playback capabilities summary */}
          <div className="mt-auto border-t border-zinc-200 pt-4 px-2 dark:border-zinc-800/80">
            <p className="text-xs font-medium text-zinc-700 dark:text-zinc-300">Ad-Free Playback</p>
            <p className="mt-1 text-xs leading-relaxed text-zinc-500 dark:text-zinc-400">
              Floating Pop-Up PiP, screen-off audio, voice search, and original MP3/MP4 downloads.
            </p>
          </div>
        </aside>

        {/* Scrollable Content Area */}
        <main
          className={`min-w-0 flex-1 px-4 py-6 sm:px-6 ${
            playerViewMode === 'mini' ? 'pb-40 lg:pb-28' : 'pb-24 lg:pb-12'
          }`}
        >
          {(activeTab === 'home' || activeTab === 'music') && (
            <div className="space-y-6">
              {/* Header + Category / Filter Strip */}
              <div className="flex flex-col gap-4">
                {isShowingSearch ? (
                  <div className="space-y-5">
                    <div className="flex flex-wrap items-end justify-between gap-4 border-b border-zinc-200 pb-4 dark:border-zinc-800">
                      <div>
                        <h1 className="font-display text-2xl font-semibold text-zinc-900 dark:text-white">
                          Results for “{activeSearchQuery}”
                        </h1>
                        <p className="mt-1 text-xs text-zinc-500 dark:text-zinc-400 font-mono-nums">
                          {searchLoading ? 'Searching…' : `${searchTotal.toLocaleString()} matching items`}
                        </p>
                      </div>

                      <div className="flex flex-wrap items-center gap-2">
                        <div className="inline-flex items-center gap-1 rounded-xl bg-zinc-200/70 p-1 dark:bg-zinc-900">
                          {(
                            [
                              { id: 'all', label: 'All Sources' },
                              { id: 'youtube', label: 'YouTube' },
                              { id: 'archive', label: 'MP3/MP4' },
                            ] as const
                          ).map((s) => (
                            <button
                              key={s.id}
                              type="button"
                              onClick={() => setSearchSource(s.id)}
                              className={`min-h-[34px] rounded-lg px-3 text-xs font-semibold transition-colors whitespace-nowrap ${
                                searchSource === s.id
                                  ? 'bg-white text-zinc-900 shadow-sm dark:bg-zinc-800 dark:text-white'
                                  : 'text-zinc-600 dark:text-zinc-400'
                              }`}
                            >
                              {s.label}
                            </button>
                          ))}
                        </div>

                        {searchSource !== 'youtube' && (
                          <div className="inline-flex items-center gap-1 rounded-xl bg-zinc-200/70 p-1 dark:bg-zinc-900">
                            {(['all', 'video', 'audio'] as const).map((t) => (
                              <button
                                key={t}
                                type="button"
                                onClick={() => setSearchFilterType(t)}
                                className={`min-h-[34px] rounded-lg px-3 text-xs font-semibold transition-colors whitespace-nowrap ${
                                  searchFilterType === t
                                    ? 'bg-white text-zinc-900 shadow-sm dark:bg-zinc-800 dark:text-white'
                                    : 'text-zinc-600 dark:text-zinc-400'
                                }`}
                              >
                                {t === 'audio' ? 'Audio' : t === 'video' ? 'Video' : 'All'}
                              </button>
                            ))}
                          </div>
                        )}

                        <select
                          value={searchSort}
                          onChange={(e) => setSearchSort(e.target.value as 'popular' | 'newest' | 'title')}
                          aria-label="Sort results"
                          className="h-[42px] rounded-xl border border-zinc-200 bg-white px-3 text-xs font-medium text-zinc-800 dark:border-zinc-800 dark:bg-zinc-950 dark:text-zinc-200"
                        >
                          <option value="popular">Most Popular</option>
                          <option value="newest">Newest</option>
                          <option value="title">Title A–Z</option>
                        </select>

                        <button
                          type="button"
                          onClick={() => {
                            setActiveSearchQuery('');
                            setSearchChannels([]);
                            setSearchInput('');
                            if (historyRef.current.length > 0 || recentSearchesRef.current.length > 0) {
                              setVideoCategory('foryou');
                            }
                          }}
                          className="inline-flex min-h-[42px] items-center rounded-xl border border-zinc-200 px-3 text-xs font-medium text-zinc-700 hover:bg-zinc-100 dark:border-zinc-800 dark:text-zinc-300 dark:hover:bg-zinc-900"
                        >
                          Clear
                        </button>
                      </div>
                    </div>

                    {/* Matched YouTube Channels Row */}
                    {!searchLoading && searchChannels.length > 0 && searchSource !== 'archive' && (
                      <div className="space-y-2.5">
                        <h2 className="text-sm font-semibold text-zinc-700 dark:text-zinc-300">
                          Channels
                        </h2>
                        <div className="flex gap-3 overflow-x-auto no-scrollbar pb-1">
                          {searchChannels.map((ch) => (
                            <button
                              key={ch.id}
                              type="button"
                              onClick={() => executeSearch(ch.title, 'all', 'popular', 'youtube')}
                              className="flex min-w-[220px] shrink-0 items-center gap-3 rounded-2xl border border-zinc-200 bg-white p-3 text-left hover:border-rose-500 transition-colors dark:border-zinc-800 dark:bg-zinc-950 dark:hover:border-rose-500"
                            >
                              <img
                                src={ch.thumbnail || DEFAULT_AUDIO_COVER}
                                alt={ch.title}
                                referrerPolicy="no-referrer"
                                className="h-12 w-12 shrink-0 rounded-full object-cover bg-zinc-200 dark:bg-zinc-900"
                              />
                              <div className="min-w-0">
                                <p className="truncate text-sm font-semibold text-zinc-900 dark:text-white">
                                  {ch.title}
                                </p>
                                <p className="truncate text-xs text-zinc-500 dark:text-zinc-400">
                                  {ch.subscriberText || 'View videos'}
                                </p>
                              </div>
                            </button>
                          ))}
                        </div>
                      </div>
                    )}
                  </div>
                ) : (
                  <div className="flex flex-col gap-3">
                    <div className="flex items-end justify-between gap-4">
                      <h1 className="font-display text-2xl font-semibold tracking-tight text-zinc-900 dark:text-white sm:text-3xl">
                        {activeTab === 'music'
                          ? 'Ad-Free Music & Audio'
                          : videoCategory === 'foryou' && isPersonalizedFeed
                            ? 'Recommended For You'
                            : 'Explore Videos'}
                      </h1>
                      {activeTab === 'home' && videoCategory === 'foryou' && isPersonalizedFeed && (
                        <button
                          type="button"
                          onClick={loadFeed}
                          disabled={feedLoading}
                          title="Refresh recommendations"
                          aria-label="Refresh recommendations"
                          className="inline-flex h-9 items-center gap-1.5 rounded-xl border border-zinc-200 bg-white px-3 text-xs font-medium text-zinc-700 hover:bg-zinc-100 disabled:opacity-50 dark:border-zinc-800 dark:bg-zinc-950 dark:text-zinc-300 dark:hover:bg-zinc-900 transition-colors shrink-0"
                        >
                          <RefreshCw className={`h-3.5 w-3.5 ${feedLoading ? 'animate-spin' : ''}`} />
                          <span className="hidden sm:inline">Refresh</span>
                        </button>
                      )}
                    </div>

                    {/* Interactive Category Filter Buttons */}
                    <div className="flex items-center gap-2 overflow-x-auto no-scrollbar pb-1">
                      {(activeTab === 'music'
                        ? MUSIC_CATEGORIES
                        : history.length > 0 || recentSearches.length > 0
                          ? VIDEO_CATEGORIES
                          : VIDEO_CATEGORIES.filter((c) => c.id !== 'foryou')
                      ).map((cat) => {
                        const isActive =
                          activeTab === 'music'
                            ? musicCategory === cat.id
                            : videoCategory === cat.id;
                        return (
                          <button
                            key={cat.id}
                            type="button"
                            onClick={() =>
                              activeTab === 'music'
                                ? setMusicCategory(cat.id)
                                : setVideoCategory(cat.id)
                            }
                            className={`min-h-[38px] rounded-xl px-4 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 ${
                              isActive
                                ? 'bg-zinc-900 text-white dark:bg-rose-600 dark:text-white'
                                : 'bg-zinc-200/70 text-zinc-700 hover:bg-zinc-300/70 dark:bg-zinc-900 dark:text-zinc-300 dark:hover:bg-zinc-800'
                            }`}
                          >
                            {cat.label}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                )}

                {/* Recent searches (interactive quick buttons) */}
                {activeTab === 'home' && !isShowingSearch && recentSearches.length > 0 && (
                  <div className="flex items-center gap-2 overflow-x-auto no-scrollbar">
                    <span className="shrink-0 text-xs text-zinc-500 dark:text-zinc-400">Recent:</span>
                    {recentSearches.map((q) => (
                      <button
                        key={q}
                        type="button"
                        onClick={() => executeSearch(q)}
                        className="min-h-[32px] rounded-lg border border-zinc-200 bg-white px-3 text-xs text-zinc-700 hover:border-rose-500 hover:text-rose-600 dark:border-zinc-800 dark:bg-zinc-950 dark:text-zinc-300 dark:hover:border-rose-500 dark:hover:text-rose-400 transition-colors whitespace-nowrap shrink-0"
                      >
                        {q}
                      </button>
                    ))}
                  </div>
                )}
              </div>

              {/* Error State */}
              {displayedError && (
                <div className="flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-rose-500/30 bg-rose-500/10 p-4">
                  <p className="text-sm text-rose-700 dark:text-rose-300">{displayedError}</p>
                  <button
                    type="button"
                    onClick={() =>
                      isShowingSearch ? executeSearch(activeSearchQuery) : loadFeed()
                    }
                    className="inline-flex min-h-[38px] items-center gap-1.5 rounded-xl bg-rose-600 px-3.5 text-xs font-semibold text-white hover:bg-rose-500"
                  >
                    <RefreshCw className="h-3.5 w-3.5" />
                    Retry
                  </button>
                </div>
              )}

              {/* Loading Skeletons */}
              {displayedLoading ? (
                <div
                  className={`grid gap-6 ${
                    activeTab === 'music'
                      ? 'grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5'
                      : 'grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4'
                  }`}
                >
                  {Array.from({ length: 8 }).map((_, i) => (
                    <div key={i} className="animate-pulse">
                      <div
                        className={`w-full rounded-2xl bg-zinc-200 dark:bg-zinc-900 ${
                          activeTab === 'music' ? 'aspect-square' : 'aspect-video'
                        }`}
                      />
                      <div className="mt-3 h-4 w-3/4 rounded bg-zinc-200 dark:bg-zinc-900" />
                      <div className="mt-2 h-3 w-1/2 rounded bg-zinc-200 dark:bg-zinc-900" />
                    </div>
                  ))}
                </div>
              ) : displayedItems.length === 0 ? (
                <div className="rounded-3xl border border-zinc-200 bg-white px-6 py-16 text-center dark:border-zinc-800 dark:bg-zinc-950">
                  <Search className="mx-auto h-8 w-8 text-zinc-400" />
                  <p className="mt-3 font-display text-lg font-semibold text-zinc-900 dark:text-white">
                    No matching media found
                  </p>
                  <p className="mt-1 text-sm text-zinc-600 dark:text-zinc-400">
                    Try a different keyword, switch between Video and Audio, or open your own MP3/MP4 files.
                  </p>
                </div>
              ) : (
                <div
                  className={`grid gap-6 ${
                    activeTab === 'music'
                      ? 'grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5'
                      : 'grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4'
                  }`}
                >
                  {displayedItems.map((item) => (
                    <MediaCardItem
                      key={item.id}
                      item={item}
                      isActive={currentItem?.id === item.id}
                      isSaved={savedIdSet.has(item.id)}
                      onPlay={handlePlayItem}
                      onToggleSave={handleToggleSave}
                      onAddToQueue={handleAddToQueue}
                      onOpenDownload={handleOpenDownload}
                    />
                  ))}
                </div>
              )}
            </div>
          )}

          {activeTab === 'files' && (
            <MyFilesView
              localItems={localItems}
              activeId={currentItem?.id}
              onAddLocalFiles={handleAddLocalFiles}
              onAddDirectUrl={handleAddDirectUrl}
              onPlay={handlePlayItem}
              onRemoveLocal={handleRemoveLocal}
            />
          )}

          {activeTab === 'downloads' && (
            <DownloadsView
              downloads={downloads}
              onClear={() => setDownloads([])}
              onRemove={(id) => setDownloads((prev) => prev.filter((d) => d.id !== id))}
            />
          )}

          {activeTab === 'library' && (
            <LibraryView
              savedItems={savedItems}
              history={history}
              onPlay={handlePlayItem}
              onToggleSave={handleToggleSave}
              onClearHistory={() => {
                setHistory([]);
                if (recentSearchesRef.current.length === 0 && videoCategory === 'foryou') {
                  setVideoCategory('featured');
                }
              }}
            />
          )}
        </main>
      </div>

      {/* Fixed Mobile Bottom Tab Navigation (Compact thumb zone <= 15% mobile viewport cap) */}
      <nav
        aria-label="Mobile navigation"
        className="fixed bottom-0 left-0 right-0 z-30 border-t border-zinc-200 bg-white/95 backdrop-blur-md pb-safe dark:border-zinc-800 dark:bg-zinc-950/95 lg:hidden"
      >
        <div className="grid h-16 grid-cols-5 items-center">
          {navItems.map(({ id, label, icon: Icon }) => {
            const active = activeTab === id;
            return (
              <button
                key={id}
                type="button"
                onClick={() => setActiveTab(id)}
                className={`flex min-h-[44px] flex-col items-center justify-center gap-0.5 transition-colors ${
                  active ? 'text-rose-600 dark:text-rose-400' : 'text-zinc-500 dark:text-zinc-400'
                }`}
              >
                <Icon className="h-5 w-5" />
                <span className="text-[10px] font-medium tracking-tight">{label}</span>
              </button>
            );
          })}
        </div>
      </nav>

      {/* Persistent Video & Audio Player (Expanded or Floating Pop-Up Mini Mode) */}
      <PersistentPlayer
        currentItem={currentItem}
        detail={currentItem ? detailCache[currentItem.id] || null : null}
        isLoadingDetail={detailLoading}
        detailError={detailError}
        viewMode={playerViewMode}
        queue={queue}
        relatedItems={relatedItems}
        relatedLoading={relatedLoading}
        isSaved={currentItem ? savedIdSet.has(currentItem.id) : false}
        autoplayNext={autoplayNext}
        onToggleAutoplayNext={() => setAutoplayNext((prev) => !prev)}
        onSetViewMode={setPlayerViewMode}
        onClosePlayer={() => {
          setPlayerViewMode('hidden');
          setCurrentItem(null);
        }}
        onNextTrack={handleNextTrack}
        onPrevTrack={handlePrevTrack}
        onPlayFromQueue={handlePlayItem}
        onRemoveFromQueue={handleRemoveFromQueue}
        onToggleSave={handleToggleSave}
        onOpenDownload={handleOpenDownload}
        onOpenScreenOff={() => setScreenOffOpen(true)}
        onPlaybackSync={setPlayerSync}
        onProgressPersist={handleProgressPersist}
      />

      {/* Voice Search Modal (English + Bengali) */}
      <VoiceSearchModal
        open={voiceModalOpen}
        isSupported={voice.isSupported}
        isListening={voice.isListening}
        transcript={voice.transcript}
        error={voice.error}
        lang={voice.lang}
        onChangeLang={voice.setLang}
        onStart={voice.start}
        onStop={voice.stop}
        onClose={() => {
          voice.stop();
          setVoiceModalOpen(false);
        }}
      />

      {/* Original-Resolution MP4 / MP3 Download Sheet */}
      <DownloadSheet
        open={Boolean(downloadTarget)}
        item={downloadTarget}
        detail={downloadDetail}
        isLoading={downloadLoading}
        onClose={() => setDownloadTarget(null)}
        onRecordDownload={(rec) => setDownloads((prev) => [rec, ...prev].slice(0, 50))}
        onSearchManually={(query) => {
          setPlayerViewMode('mini');
          setSearchSource('archive');
          setSearchFilterType('all');
          executeSearch(query, 'all', 'popular', 'archive');
        }}
      />

      {/* Pure Black OLED Screen-Off Pocket Lock Mode */}
      <ScreenOffOverlay
        open={screenOffOpen}
        title={playerSync.title || currentItem?.title || ''}
        creator={playerSync.creator || currentItem?.creator || ''}
        isPlaying={playerSync.isPlaying}
        currentTime={playerSync.currentTime}
        duration={playerSync.duration}
        onTogglePlay={playerSync.togglePlay}
        onPrev={handlePrevTrack}
        onNext={handleNextTrack}
        onExit={() => setScreenOffOpen(false)}
      />

      {/* Offline Banner */}
      <OfflineIndicator />
    </div>
  );
}
