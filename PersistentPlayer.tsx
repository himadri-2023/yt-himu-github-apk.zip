import { useEffect, useMemo, useRef, useState } from 'react';
import {
  Check,
  ChevronDown,
  Download,
  Headphones,
  ListMusic,
  Maximize2,
  Minimize2,
  Moon,
  Pause,
  PictureInPicture2,
  Play,
  RotateCcw,
  RotateCw,
  Send,
  Share2,
  SkipBack,
  SkipForward,
  SlidersHorizontal,
  ThumbsUp,
  Trash2,
  Video,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import { useLocalStorage } from '../hooks/useLocalStorage';
import type { MediaCard, MediaDetail, MediaStreamFile, PlayerViewMode } from '../types/media';
import { DEFAULT_AUDIO_COVER, formatBytes, formatCount, formatDuration } from '../utils/format';

interface PlayerComment {
  id: string;
  text: string;
  createdAt: number;
}

const AVATAR_COLORS = [
  'bg-rose-600',
  'bg-sky-600',
  'bg-emerald-600',
  'bg-amber-600',
  'bg-violet-600',
  'bg-teal-600',
  'bg-indigo-600',
  'bg-pink-600',
];

function getChannelAvatarClass(name: string): string {
  let hash = 0;
  for (let i = 0; i < name.length; i += 1) {
    hash = (hash * 31 + name.charCodeAt(i)) | 0;
  }
  return AVATAR_COLORS[Math.abs(hash) % AVATAR_COLORS.length];
}

function getChannelInitial(name: string): string {
  const cleaned = (name || 'C').replace(/^@/, '').trim();
  return (cleaned[0] || 'C').toUpperCase();
}

interface PersistentPlayerProps {
  currentItem: MediaCard | null;
  detail: MediaDetail | null;
  isLoadingDetail: boolean;
  detailError: string;
  viewMode: PlayerViewMode;
  queue: MediaCard[];
  relatedItems: MediaCard[];
  relatedLoading: boolean;
  isSaved: boolean;
  autoplayNext: boolean;
  onToggleAutoplayNext: () => void;
  onSetViewMode: (mode: PlayerViewMode) => void;
  onClosePlayer: () => void;
  onNextTrack: () => void;
  onPrevTrack: () => void;
  onPlayFromQueue: (item: MediaCard) => void;
  onRemoveFromQueue: (id: string) => void;
  onToggleSave: (item: MediaCard) => void;
  onOpenDownload: (item: MediaCard) => void;
  onOpenScreenOff: () => void;
  onPlaybackSync: (state: {
    isPlaying: boolean;
    currentTime: number;
    duration: number;
    title: string;
    creator: string;
    togglePlay: () => void;
  }) => void;
  onProgressPersist: (item: MediaCard, progressSec: number, durationSec: number) => void;
}

const SPEED_OPTIONS = [0.75, 1, 1.25, 1.5, 2];

export function PersistentPlayer({
  currentItem,
  detail,
  isLoadingDetail,
  detailError,
  viewMode,
  queue,
  relatedItems,
  relatedLoading,
  isSaved,
  autoplayNext,
  onToggleAutoplayNext,
  onSetViewMode,
  onClosePlayer,
  onNextTrack,
  onPrevTrack,
  onPlayFromQueue,
  onRemoveFromQueue,
  onToggleSave,
  onOpenDownload,
  onOpenScreenOff,
  onPlaybackSync,
  onProgressPersist,
}: PersistentPlayerProps) {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const stageRef = useRef<HTMLDivElement | null>(null);
  const scrollAreaRef = useRef<HTMLDivElement | null>(null);
  const lastSavedRef = useRef(0);
  const dragStartYRef = useRef<number | null>(null);
  const dragStartTimeRef = useRef<number>(0);

  const [audioOnly, setAudioOnly] = useState(false);
  const [selectedVideoIdx, setSelectedVideoIdx] = useState(0);
  const [selectedAudioIdx, setSelectedAudioIdx] = useState(0);
  const [isPlaying, setIsPlaying] = useState(false);
  const [isBuffering, setIsBuffering] = useState(false);
  const [playbackError, setPlaybackError] = useState('');
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [volume, setVolume] = useState(1);
  const [muted, setMuted] = useState(false);
  const [speed, setSpeed] = useState(1);
  const [isPiPActive, setIsPiPActive] = useState(false);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [showSettingsMenu, setShowSettingsMenu] = useState(false);
  const [sideTab, setSideTab] = useState<'related' | 'queue' | 'tracks'>('related');
  const [pendingSeek, setPendingSeek] = useState<number | null>(null);
  const [imgErr, setImgErr] = useState(false);
  const [dragY, setDragY] = useState(0);
  const [isDragging, setIsDragging] = useState(false);
  const [descExpanded, setDescExpanded] = useState(false);
  const [commentsExpanded, setCommentsExpanded] = useState(false);
  const [commentDraft, setCommentDraft] = useState('');
  const [copiedShare, setCopiedShare] = useState(false);
  const [likedIds, setLikedIds] = useLocalStorage<string[]>('kinoplay-likes', []);
  const [commentsMap, setCommentsMap] = useLocalStorage<Record<string, PlayerComment[]>>(
    'kinoplay-comments',
    {}
  );

  // Reset per-item state when switching media
  useEffect(() => {
    if (!currentItem) return;
    setSelectedVideoIdx(0);
    setSelectedAudioIdx(0);
    setCurrentTime(0);
    setDuration(0);
    setPlaybackError('');
    setShowSettingsMenu(false);
    setImgErr(false);
    setDragY(0);
    setIsDragging(false);
    setDescExpanded(false);
    setCommentsExpanded(false);
    setCommentDraft('');
    setCopiedShare(false);
    setAudioOnly(currentItem.mediaType === 'audio');
    setSideTab(currentItem.mediaType === 'audio' ? 'tracks' : 'related');
    scrollAreaRef.current?.scrollTo({ top: 0, behavior: 'smooth' });
  }, [currentItem?.id]);

  // Switch to tracks tab automatically if an archive audio album has multiple tracks
  useEffect(() => {
    if (detail && detail.audioFiles.length > 1 && detail.videoFiles.length === 0) {
      setSideTab('tracks');
    }
  }, [detail]);

  const activeVideoFile: MediaStreamFile | null = useMemo(() => {
    if (!detail || detail.videoFiles.length === 0) return null;
    return detail.videoFiles[selectedVideoIdx] || detail.videoFiles[0];
  }, [detail, selectedVideoIdx]);

  const activeAudioFile: MediaStreamFile | null = useMemo(() => {
    if (!detail || detail.audioFiles.length === 0) return null;
    return detail.audioFiles[selectedAudioIdx] || detail.audioFiles[0];
  }, [detail, selectedAudioIdx]);

  const hasVideoSource = Boolean(
    currentItem?.source === 'local' || currentItem?.source === 'url'
      ? currentItem?.mediaType === 'video' && currentItem?.directUrl
      : activeVideoFile?.streamUrl
  );

  const effectiveAudioOnly = audioOnly || !hasVideoSource;

  const activeSrc = useMemo(() => {
    if (!currentItem) return '';
    if (currentItem.source === 'local' || currentItem.source === 'url') {
      return currentItem.directUrl || '';
    }
    if (effectiveAudioOnly) {
      return activeAudioFile?.streamUrl || activeVideoFile?.streamUrl || detail?.defaultAudioUrl || '';
    }
    return activeVideoFile?.streamUrl || detail?.defaultStreamUrl || '';
  }, [currentItem, effectiveAudioOnly, activeAudioFile, activeVideoFile, detail]);

  const displayTitle =
    effectiveAudioOnly && activeAudioFile && (detail?.audioFiles.length || 0) > 1
      ? activeAudioFile.label
      : currentItem?.title || '';

  const posterUrl = !imgErr && currentItem?.thumbnail ? currentItem.thumbnail : DEFAULT_AUDIO_COVER;

  const getActiveMediaEl = (): HTMLMediaElement | null =>
    effectiveAudioOnly ? audioRef.current : videoRef.current;

  const togglePlay = () => {
    const el = getActiveMediaEl();
    if (!el || !activeSrc) return;
    if (el.paused) {
      setPlaybackError('');
      el.play().catch(() => {
        setPlaybackError('Tap play again to start playback.');
      });
    } else {
      el.pause();
    }
  };

  const seekBy = (delta: number) => {
    const el = getActiveMediaEl();
    if (!el) return;
    const target = Math.max(0, Math.min(el.duration || duration || 0, el.currentTime + delta));
    el.currentTime = target;
    setCurrentTime(target);
  };

  const handleSeek = (value: number) => {
    const el = getActiveMediaEl();
    if (!el) return;
    el.currentTime = value;
    setCurrentTime(value);
  };

  // Keep active media element volume/speed synchronized
  useEffect(() => {
    const els = [videoRef.current, audioRef.current];
    for (const el of els) {
      if (!el) continue;
      el.volume = muted ? 0 : volume;
      el.muted = muted;
      el.playbackRate = speed;
    }
  }, [volume, muted, speed, effectiveAudioOnly, activeSrc]);

  // Handle seamless switch between video and audio-only mode or quality change
  const switchAudioMode = (toAudio: boolean) => {
    if (!hasVideoSource && !toAudio) return;
    const currentEl = getActiveMediaEl();
    const resumeAt = currentEl ? currentEl.currentTime : currentTime;
    const shouldResumePlay = currentEl ? !currentEl.paused : isPlaying;
    if (currentEl && !currentEl.paused) {
      currentEl.pause();
    }
    setPendingSeek(resumeAt);
    setAudioOnly(toAudio);
    if (shouldResumePlay) {
      window.setTimeout(() => {
        const nextEl = toAudio ? audioRef.current : videoRef.current;
        nextEl?.play().catch(() => undefined);
      }, 150);
    }
  };

  const switchQuality = (idx: number) => {
    const el = getActiveMediaEl();
    if (el) {
      setPendingSeek(el.currentTime);
    }
    setSelectedVideoIdx(idx);
    setShowSettingsMenu(false);
  };

  // Load new media source cleanly
  useEffect(() => {
    if (!currentItem || !activeSrc) return;
    const activeEl = effectiveAudioOnly ? audioRef.current : videoRef.current;
    const inactiveEl = effectiveAudioOnly ? videoRef.current : audioRef.current;
    if (inactiveEl && !inactiveEl.paused) {
      inactiveEl.pause();
    }
    if (!activeEl) return;

    if (activeEl.src !== activeSrc) {
      activeEl.src = activeSrc;
      activeEl.load();
    }

    activeEl.play().catch(() => {
      setIsPlaying(false);
    });
  }, [activeSrc, effectiveAudioOnly, currentItem?.id]);

  // Native Picture-in-Picture support
  useEffect(() => {
    const v = videoRef.current;
    if (!v) return;
    const onEnter = () => setIsPiPActive(true);
    const onLeave = () => setIsPiPActive(false);
    v.addEventListener('enterpictureinpicture', onEnter);
    v.addEventListener('leavepictureinpicture', onLeave);
    return () => {
      v.removeEventListener('enterpictureinpicture', onEnter);
      v.removeEventListener('leavepictureinpicture', onLeave);
    };
  }, [currentItem?.id, effectiveAudioOnly]);

  const handleTogglePiP = async () => {
    if (effectiveAudioOnly && hasVideoSource) {
      switchAudioMode(false);
      window.setTimeout(async () => {
        const v = videoRef.current;
        if (v && 'requestPictureInPicture' in v && document.pictureInPictureEnabled) {
          try {
            await v.requestPictureInPicture();
          } catch {
            onSetViewMode('mini');
          }
        } else {
          onSetViewMode('mini');
        }
      }, 250);
      return;
    }

    const v = videoRef.current;
    if (v && !effectiveAudioOnly && document.pictureInPictureEnabled) {
      try {
        if (document.pictureInPictureElement) {
          await document.exitPictureInPicture();
        } else {
          await v.requestPictureInPicture();
        }
        return;
      } catch {
        // Fallback to in-app floating pop-up player
      }
    }
    onSetViewMode(viewMode === 'mini' ? 'expanded' : 'mini');
  };

  // Fullscreen sync
  useEffect(() => {
    const onFsChange = () => {
      setIsFullscreen(Boolean(document.fullscreenElement));
    };
    document.addEventListener('fullscreenchange', onFsChange);
    return () => document.removeEventListener('fullscreenchange', onFsChange);
  }, []);

  const handleToggleFullscreen = async () => {
    if (!stageRef.current) return;
    try {
      if (document.fullscreenElement) {
        await document.exitFullscreen();
      } else {
        await stageRef.current.requestFullscreen();
      }
    } catch {
      // Ignore fullscreen denial
    }
  };

  // Media Session API for real lock-screen / screen-off controls
  useEffect(() => {
    if (!currentItem || !('mediaSession' in navigator)) return;
    try {
      navigator.mediaSession.metadata = new MediaMetadata({
        title: displayTitle,
        artist: currentItem.creator,
        album: 'YT Himu Ad-Free Player',
        artwork: [
          { src: posterUrl, sizes: '512x512', type: 'image/jpeg' },
          { src: '/pwa-192x192.png', sizes: '192x192', type: 'image/png' },
        ],
      });
      navigator.mediaSession.setActionHandler('play', () => {
        getActiveMediaEl()?.play().catch(() => undefined);
      });
      navigator.mediaSession.setActionHandler('pause', () => {
        getActiveMediaEl()?.pause();
      });
      navigator.mediaSession.setActionHandler('seekbackward', () => seekBy(-10));
      navigator.mediaSession.setActionHandler('seekforward', () => seekBy(10));
      navigator.mediaSession.setActionHandler('previoustrack', onPrevTrack);
      navigator.mediaSession.setActionHandler('nexttrack', onNextTrack);
      navigator.mediaSession.setActionHandler('seekto', (details) => {
        if (details.seekTime !== undefined) handleSeek(details.seekTime);
      });
    } catch {
      // Ignore unsupported handlers
    }
  }, [currentItem?.id, displayTitle, posterUrl, effectiveAudioOnly, onNextTrack, onPrevTrack]);

  // Sync state outward for ScreenOffOverlay
  useEffect(() => {
    if (!currentItem) return;
    onPlaybackSync({
      isPlaying,
      currentTime,
      duration,
      title: displayTitle,
      creator: currentItem.creator,
      togglePlay,
    });
  }, [isPlaying, currentTime, duration, displayTitle, currentItem?.id]);

  // Common HTML5 media handlers
  const mediaHandlers = (kind: 'video' | 'audio') => ({
    onPlay: () => {
      if ((kind === 'audio') === effectiveAudioOnly) {
        setIsPlaying(true);
        setPlaybackError('');
      }
    },
    onPause: () => {
      if ((kind === 'audio') === effectiveAudioOnly) {
        setIsPlaying(false);
      }
    },
    onWaiting: () => {
      if ((kind === 'audio') === effectiveAudioOnly) setIsBuffering(true);
    },
    onCanPlay: () => {
      if ((kind === 'audio') === effectiveAudioOnly) setIsBuffering(false);
    },
    onLoadedMetadata: (e: React.SyntheticEvent<HTMLMediaElement>) => {
      if ((kind === 'audio') !== effectiveAudioOnly) return;
      const el = e.currentTarget;
      setDuration(el.duration || 0);
      if (pendingSeek !== null && el.duration > pendingSeek) {
        el.currentTime = pendingSeek;
        setCurrentTime(pendingSeek);
        setPendingSeek(null);
      }
    },
    onTimeUpdate: (e: React.SyntheticEvent<HTMLMediaElement>) => {
      if ((kind === 'audio') !== effectiveAudioOnly || !currentItem) return;
      const t = e.currentTarget.currentTime;
      const d = e.currentTarget.duration || 0;
      setCurrentTime(t);
      if (d && d !== duration) setDuration(d);
      if (Math.abs(t - lastSavedRef.current) > 8) {
        lastSavedRef.current = t;
        onProgressPersist(currentItem, t, d);
      }
    },
    onEnded: () => {
      if ((kind === 'audio') !== effectiveAudioOnly) return;
      if (!autoplayNext) return;
      // Auto-advance multi-track album if applicable
      if (effectiveAudioOnly && detail && selectedAudioIdx + 1 < detail.audioFiles.length) {
        setSelectedAudioIdx((prev) => prev + 1);
      } else {
        onNextTrack();
      }
    },
    onError: () => {
      if ((kind === 'audio') !== effectiveAudioOnly) return;
      if (activeSrc) {
        setIsBuffering(false);
        setPlaybackError('This stream could not be decoded. Try switching quality or Audio mode.');
      }
    },
  });

  if (!currentItem || viewMode === 'hidden') return null;

  const progressPct = duration > 0 ? Math.min(100, (currentTime / duration) * 100) : 0;
  const isMini = viewMode === 'mini';
  const isYouTube = currentItem.source === 'youtube';
  const ytEmbedUrl = isYouTube
    ? `https://www.youtube-nocookie.com/embed/${encodeURIComponent(currentItem.id)}?autoplay=1&rel=0&modestbranding=1&playsinline=1`
    : '';

  // Smooth pull/swipe-down gesture to minimize into floating pop-up player
  const handleDragStart = (e: React.PointerEvent<HTMLElement>) => {
    if (isMini) return;
    const target = e.target as HTMLElement | null;
    if (target?.closest('button, a, input, iframe')) return;
    dragStartYRef.current = e.clientY;
    dragStartTimeRef.current = performance.now();
    setIsDragging(true);
    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {
      // Ignore pointer capture errors
    }
  };

  const handleDragMove = (e: React.PointerEvent<HTMLElement>) => {
    if (isMini || dragStartYRef.current === null) return;
    const delta = e.clientY - dragStartYRef.current;
    if (delta > 0) {
      setDragY(delta);
    } else {
      setDragY(0);
    }
  };

  const handleDragEnd = (e: React.PointerEvent<HTMLElement>) => {
    if (isMini || dragStartYRef.current === null) return;
    const delta = e.clientY - dragStartYRef.current;
    const elapsed = Math.max(1, performance.now() - dragStartTimeRef.current);
    const velocity = delta / elapsed;
    dragStartYRef.current = null;
    setIsDragging(false);

    if (delta > 110 || (delta > 45 && velocity > 0.65)) {
      setDragY(0);
      onSetViewMode('mini');
    } else {
      setDragY(0);
    }
  };

  const expandedTransformStyle: React.CSSProperties | undefined = !isMini
    ? {
        transform:
          dragY > 0
            ? `translate3d(0, ${dragY}px, 0) scale(${Math.max(0.88, 1 - dragY / 1600)})`
            : 'translate3d(0, 0, 0)',
        transition: isDragging ? 'none' : 'transform 220ms cubic-bezier(0.16, 1, 0.3, 1)',
        borderRadius: dragY > 8 ? '24px' : '0px',
      }
    : undefined;

  return (
    <>
      {/* Persistent Audio Element for seamless screen-off background playback */}
      {!isYouTube && (
        <audio
          ref={audioRef}
          preload="auto"
          playsInline
          className="hidden"
          {...mediaHandlers('audio')}
        />
      )}

      <div
        style={expandedTransformStyle}
        className={
          isMini
            ? 'fixed bottom-16 left-0 right-0 z-40 border-t border-zinc-200 bg-white/95 backdrop-blur-md shadow-2xl dark:border-zinc-800 dark:bg-zinc-950/95 lg:bottom-5 lg:left-auto lg:right-5 lg:w-[360px] lg:rounded-2xl lg:border'
            : 'fixed inset-0 z-40 flex flex-col overflow-hidden bg-zinc-50 dark:bg-[#09090B] shadow-2xl'
        }
        role={isMini ? 'region' : 'dialog'}
        aria-label={isMini ? 'Mini floating player' : 'Media player'}
      >
        {/* Top draggable handle bar — swipe down gesture works without verbose text */}
        {!isMini && (
          <div
            onPointerDown={handleDragStart}
            onPointerMove={handleDragMove}
            onPointerUp={handleDragEnd}
            onPointerCancel={handleDragEnd}
            className="flex-none select-none touch-none bg-zinc-50/95 px-3 pt-1.5 pb-1 backdrop-blur-md dark:bg-[#09090B]/95 sm:px-5 cursor-grab active:cursor-grabbing"
          >
            <div className="mx-auto mb-1 h-1 w-9 rounded-full bg-zinc-300 dark:bg-zinc-700" aria-hidden="true" />
            <div className="flex items-center justify-between gap-3">
              <button
                type="button"
                onClick={() => onSetViewMode('mini')}
                aria-label="Minimize to pop-up"
                title="Minimize"
                className="flex h-8 w-8 items-center justify-center rounded-full text-zinc-600 hover:bg-zinc-200/70 hover:text-zinc-900 dark:text-zinc-300 dark:hover:bg-zinc-800 dark:hover:text-white transition-colors"
              >
                <ChevronDown className="h-5 w-5" />
              </button>

              <div className="flex items-center gap-1.5 shrink-0">
                {!isYouTube && (
                  <button
                    type="button"
                    onClick={onOpenScreenOff}
                    title="Dim screen for background listening"
                    aria-label="Screen off mode"
                    className="inline-flex h-8 items-center gap-1.5 rounded-full border border-zinc-200 bg-white px-2.5 text-xs font-medium text-zinc-700 hover:border-zinc-400 dark:border-zinc-800 dark:bg-zinc-900 dark:text-zinc-300 dark:hover:border-zinc-700 transition-colors whitespace-nowrap shrink-0"
                  >
                    <Moon className="h-3.5 w-3.5" />
                    <span className="hidden sm:inline">Screen Off</span>
                  </button>
                )}
                <button
                  type="button"
                  onClick={onClosePlayer}
                  aria-label="Close player"
                  className="flex h-8 w-8 items-center justify-center rounded-full text-zinc-500 hover:bg-zinc-200/80 hover:text-zinc-900 dark:text-zinc-400 dark:hover:bg-zinc-800 dark:hover:text-white transition-colors"
                >
                  <X className="h-5 w-5" />
                </button>
              </div>
            </div>
          </div>
        )}

        {/* Thin progress bar at top of mini pop-up */}
        {isMini && (
          <div className="h-0.5 w-full bg-zinc-200 dark:bg-zinc-800 lg:rounded-t-2xl overflow-hidden">
            <div className="h-full bg-rose-600" style={{ width: `${progressPct}%` }} />
          </div>
        )}

        <div
          className={
            isMini
              ? 'flex items-center gap-3 px-3 py-2'
              : 'flex-1 min-h-0 flex flex-col overflow-hidden lg:mx-auto lg:grid lg:w-full lg:max-w-[1440px] lg:grid-cols-[minmax(0,1fr)_370px] lg:gap-6 lg:px-6 lg:py-4'
          }
        >
          {/* Primary Media Column: Pinned video on top + scrollable info & matching videos below */}
          <div
            className={
              isMini
                ? 'flex min-w-0 flex-1 items-center gap-3'
                : 'flex flex-col flex-1 min-h-0 min-w-0 overflow-hidden'
            }
          >
            <div
              ref={stageRef}
              onPointerDown={!isMini && !isYouTube ? handleDragStart : undefined}
              onPointerMove={!isMini && !isYouTube ? handleDragMove : undefined}
              onPointerUp={!isMini && !isYouTube ? handleDragEnd : undefined}
              onPointerCancel={!isMini && !isYouTube ? handleDragEnd : undefined}
              onClick={isMini ? () => onSetViewMode('expanded') : undefined}
              className={
                isMini
                  ? 'relative h-12 w-20 shrink-0 overflow-hidden rounded-xl bg-black cursor-pointer'
                  : 'relative flex-none aspect-video w-full lg:max-h-[58vh] overflow-hidden bg-black shadow-xl lg:rounded-2xl touch-pan-x'
              }
            >
              {isYouTube ? (
                <iframe
                  key={currentItem.id}
                  src={ytEmbedUrl}
                  title={displayTitle}
                  allow="autoplay; encrypted-media; picture-in-picture; fullscreen"
                  allowFullScreen
                  referrerPolicy="strict-origin-when-cross-origin"
                  className="h-full w-full border-0"
                />
              ) : (
                <video
                  ref={videoRef}
                  playsInline
                  poster={posterUrl}
                  onClick={isMini ? undefined : togglePlay}
                  className={`h-full w-full cursor-pointer ${
                    isMini ? 'object-cover' : 'object-contain'
                  } ${effectiveAudioOnly ? 'hidden' : 'block'}`}
                  {...mediaHandlers('video')}
                />
              )}

              {!isYouTube && effectiveAudioOnly && (
                <div
                  onClick={isMini ? undefined : togglePlay}
                  className={
                    isMini
                      ? 'h-full w-full'
                      : 'relative flex h-full w-full cursor-pointer flex-col items-center justify-center overflow-hidden bg-zinc-950 p-6 text-center'
                  }
                >
                  {isMini ? (
                    <img
                      src={posterUrl}
                      alt={displayTitle}
                      referrerPolicy="no-referrer"
                      onError={() => setImgErr(true)}
                      className="h-full w-full object-cover"
                    />
                  ) : (
                    <>
                      <img
                        src={posterUrl}
                        alt=""
                        aria-hidden="true"
                        referrerPolicy="no-referrer"
                        onError={() => setImgErr(true)}
                        className="absolute inset-0 h-full w-full object-cover opacity-25 blur-2xl scale-110"
                      />
                      <div className="relative z-10 flex flex-col items-center">
                        <img
                          src={posterUrl}
                          alt={displayTitle}
                          referrerPolicy="no-referrer"
                          onError={() => setImgErr(true)}
                          className="h-32 w-32 rounded-2xl object-cover shadow-2xl ring-1 ring-white/10 sm:h-40 sm:w-40"
                        />
                        <p className="mt-4 max-w-md truncate font-display text-lg font-semibold text-white">
                          {displayTitle}
                        </p>
                        <p className="mt-1 text-xs text-zinc-300">
                          Audio-Only Mode · Screen-off playback ready
                        </p>
                      </div>
                    </>
                  )}
                </div>
              )}

              {!isMini && (isLoadingDetail || isBuffering) && !playbackError && !detailError && (
                <div className="pointer-events-none absolute inset-0 flex items-center justify-center bg-black/40">
                  <div className="h-10 w-10 animate-spin rounded-full border-2 border-white/30 border-t-rose-500" />
                </div>
              )}

              {!isMini && (playbackError || detailError) && (
                <div className="absolute inset-0 flex flex-col items-center justify-center bg-black/80 p-6 text-center">
                  <p className="max-w-md text-sm text-zinc-200">{playbackError || detailError}</p>
                  {hasVideoSource && !effectiveAudioOnly && (
                    <button
                      type="button"
                      onClick={() => switchAudioMode(true)}
                      className="mt-4 rounded-xl bg-rose-600 px-4 py-2 text-xs font-semibold text-white hover:bg-rose-500"
                    >
                      Try Audio-Only Mode
                    </button>
                  )}
                </div>
              )}

              {!isMini && isPiPActive && (
                <div className="absolute inset-0 flex flex-col items-center justify-center bg-zinc-950/90 text-white">
                  <PictureInPicture2 className="h-8 w-8 text-rose-500" />
                  <p className="mt-2 text-sm font-medium">Playing in floating pop-up window</p>
                </div>
              )}
            </div>

            {/* Mini Player Info + Inline Actions */}
            {isMini ? (
              <button
                type="button"
                onClick={() => onSetViewMode('expanded')}
                className="min-w-0 flex-1 text-left"
              >
                <p className="truncate text-sm font-semibold text-zinc-900 dark:text-white">
                  {displayTitle}
                </p>
                <p className="truncate text-xs text-zinc-500 dark:text-zinc-400 font-mono-nums">
                  <span className="font-sans">{currentItem.creator}</span>
                  {isYouTube ? ' · Pop-Up' : ` · ${formatDuration(currentTime)}`}
                </p>
              </button>
            ) : (
              <div
                ref={scrollAreaRef}
                className="flex-1 min-h-0 overflow-y-auto kino-scroll px-4 pb-8 pt-3 lg:px-0 lg:pt-4"
              >
                {/* Clean Custom Control Bar (HTML5 media only; YouTube embed uses its native controls) */}
                {!isYouTube && (
                <div className="mb-4 rounded-2xl border border-zinc-200 bg-white p-4 dark:border-zinc-800/80 dark:bg-zinc-950">
                  <div className="flex items-center gap-3">
                    <span className="w-12 text-right text-xs text-zinc-600 dark:text-zinc-400 font-mono-nums">
                      {formatDuration(currentTime)}
                    </span>
                    <div className="relative flex-1 flex items-center">
                      <input
                        type="range"
                        min={0}
                        max={duration || 100}
                        step={0.5}
                        value={Math.min(currentTime, duration || 100)}
                        onChange={(e) => handleSeek(Number(e.target.value))}
                        aria-label="Seek timeline"
                        className="kino-range w-full"
                        style={{
                          background: `linear-gradient(to right, #e11d48 ${progressPct}%, rgba(113,113,122,0.3) ${progressPct}%)`,
                          borderRadius: '9999px',
                          height: '4px',
                        }}
                      />
                    </div>
                    <span className="w-12 text-xs text-zinc-600 dark:text-zinc-400 font-mono-nums">
                      {formatDuration(duration)}
                    </span>
                  </div>

                  <div className="mt-3 flex flex-wrap items-center justify-between gap-3">
                    <div className="flex items-center gap-1 sm:gap-2">
                      <button
                        type="button"
                        onClick={onPrevTrack}
                        aria-label="Previous"
                        className="flex h-10 w-10 items-center justify-center rounded-full text-zinc-700 hover:bg-zinc-100 dark:text-zinc-300 dark:hover:bg-zinc-800"
                      >
                        <SkipBack className="h-4 w-4" />
                      </button>
                      <button
                        type="button"
                        onClick={() => seekBy(-10)}
                        aria-label="Rewind 10 seconds"
                        className="flex h-10 w-10 items-center justify-center rounded-full text-zinc-700 hover:bg-zinc-100 dark:text-zinc-300 dark:hover:bg-zinc-800"
                      >
                        <RotateCcw className="h-4 w-4" />
                      </button>
                      <button
                        type="button"
                        onClick={togglePlay}
                        aria-label={isPlaying ? 'Pause' : 'Play'}
                        className="flex h-12 w-12 items-center justify-center rounded-full bg-rose-600 text-white shadow-md hover:bg-rose-500 transition-colors"
                      >
                        {isPlaying ? <Pause className="h-5 w-5" /> : <Play className="h-5 w-5 ml-0.5 fill-current" />}
                      </button>
                      <button
                        type="button"
                        onClick={() => seekBy(10)}
                        aria-label="Forward 10 seconds"
                        className="flex h-10 w-10 items-center justify-center rounded-full text-zinc-700 hover:bg-zinc-100 dark:text-zinc-300 dark:hover:bg-zinc-800"
                      >
                        <RotateCw className="h-4 w-4" />
                      </button>
                      <button
                        type="button"
                        onClick={onNextTrack}
                        aria-label="Next"
                        className="flex h-10 w-10 items-center justify-center rounded-full text-zinc-700 hover:bg-zinc-100 dark:text-zinc-300 dark:hover:bg-zinc-800"
                      >
                        <SkipForward className="h-4 w-4" />
                      </button>

                      <div className="ml-2 hidden items-center gap-2 sm:flex">
                        <button
                          type="button"
                          onClick={() => setMuted((m) => !m)}
                          aria-label={muted ? 'Unmute' : 'Mute'}
                          className="flex h-9 w-9 items-center justify-center rounded-full text-zinc-600 hover:bg-zinc-100 dark:text-zinc-400 dark:hover:bg-zinc-800"
                        >
                          {muted || volume === 0 ? <VolumeX className="h-4 w-4" /> : <Volume2 className="h-4 w-4" />}
                        </button>
                        <input
                          type="range"
                          min={0}
                          max={1}
                          step={0.05}
                          value={muted ? 0 : volume}
                          onChange={(e) => {
                            setVolume(Number(e.target.value));
                            setMuted(false);
                          }}
                          aria-label="Volume"
                          className="kino-range w-20"
                          style={{
                            background: `linear-gradient(to right, #e11d48 ${(muted ? 0 : volume) * 100}%, rgba(113,113,122,0.3) ${(muted ? 0 : volume) * 100}%)`,
                            borderRadius: '9999px',
                            height: '4px',
                          }}
                        />
                      </div>
                    </div>

                    <div className="relative flex items-center gap-1.5">
                      {hasVideoSource && (
                        <button
                          type="button"
                          onClick={() => switchAudioMode(!effectiveAudioOnly)}
                          className={`inline-flex min-h-[38px] items-center gap-1.5 rounded-xl px-3 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 ${
                            effectiveAudioOnly
                              ? 'bg-rose-600 text-white'
                              : 'bg-zinc-100 text-zinc-800 hover:bg-zinc-200 dark:bg-zinc-900 dark:text-zinc-200 dark:hover:bg-zinc-800'
                          }`}
                        >
                          {effectiveAudioOnly ? <Video className="h-3.5 w-3.5" /> : <Headphones className="h-3.5 w-3.5" />}
                          <span>{effectiveAudioOnly ? 'Video' : 'Audio'}</span>
                        </button>
                      )}

                      <button
                        type="button"
                        onClick={handleTogglePiP}
                        title="Pop-up Picture-in-Picture"
                        className="inline-flex min-h-[38px] items-center gap-1.5 rounded-xl bg-zinc-100 px-3 text-xs font-semibold text-zinc-800 hover:bg-zinc-200 dark:bg-zinc-900 dark:text-zinc-200 dark:hover:bg-zinc-800 transition-colors whitespace-nowrap shrink-0"
                      >
                        <PictureInPicture2 className="h-3.5 w-3.5" />
                        <span className="hidden sm:inline">Pop-Up</span>
                      </button>

                      <button
                        type="button"
                        onClick={() => setShowSettingsMenu((s) => !s)}
                        aria-label="Playback settings"
                        className="flex h-[38px] w-[38px] items-center justify-center rounded-xl bg-zinc-100 text-zinc-800 hover:bg-zinc-200 dark:bg-zinc-900 dark:text-zinc-200 dark:hover:bg-zinc-800 transition-colors"
                      >
                        <SlidersHorizontal className="h-4 w-4" />
                      </button>

                      {!effectiveAudioOnly && (
                        <button
                          type="button"
                          onClick={handleToggleFullscreen}
                          aria-label={isFullscreen ? 'Exit fullscreen' : 'Fullscreen'}
                          className="flex h-[38px] w-[38px] items-center justify-center rounded-xl bg-zinc-100 text-zinc-800 hover:bg-zinc-200 dark:bg-zinc-900 dark:text-zinc-200 dark:hover:bg-zinc-800 transition-colors"
                        >
                          {isFullscreen ? <Minimize2 className="h-4 w-4" /> : <Maximize2 className="h-4 w-4" />}
                        </button>
                      )}

                      {showSettingsMenu && (
                        <div className="absolute bottom-12 right-0 z-30 w-64 rounded-2xl border border-zinc-200 bg-white p-3 shadow-2xl dark:border-zinc-800 dark:bg-zinc-950">
                          <p className="px-2 pb-1.5 text-xs font-semibold text-zinc-500 dark:text-zinc-400">
                            Speed
                          </p>
                          <div className="flex flex-wrap gap-1 px-1 pb-2.5 border-b border-zinc-200 dark:border-zinc-800">
                            {SPEED_OPTIONS.map((sp) => (
                              <button
                                key={sp}
                                type="button"
                                onClick={() => {
                                  setSpeed(sp);
                                  setShowSettingsMenu(false);
                                }}
                                className={`rounded-lg px-2.5 py-1.5 text-xs font-mono-nums transition-colors ${
                                  speed === sp
                                    ? 'bg-rose-600 text-white'
                                    : 'text-zinc-700 hover:bg-zinc-100 dark:text-zinc-300 dark:hover:bg-zinc-800'
                                }`}
                              >
                                {sp}x
                              </button>
                            ))}
                          </div>

                          {!effectiveAudioOnly && detail && detail.videoFiles.length > 0 && (
                            <div className="pt-2.5">
                              <p className="px-2 pb-1.5 text-xs font-semibold text-zinc-500 dark:text-zinc-400">
                                Resolution
                              </p>
                              <div className="max-h-40 overflow-y-auto space-y-0.5">
                                {detail.videoFiles.map((vf, idx) => (
                                  <button
                                    key={vf.name}
                                    type="button"
                                    onClick={() => switchQuality(idx)}
                                    className={`flex w-full items-center justify-between rounded-lg px-2 py-1.5 text-left text-xs transition-colors ${
                                      selectedVideoIdx === idx
                                        ? 'bg-rose-600/15 font-semibold text-rose-600 dark:text-rose-400'
                                        : 'text-zinc-700 hover:bg-zinc-100 dark:text-zinc-300 dark:hover:bg-zinc-800'
                                    }`}
                                  >
                                    <span className="truncate pr-2">{vf.label}</span>
                                    <span className="shrink-0 font-mono-nums text-[11px] opacity-75">
                                      {formatBytes(vf.sizeBytes)}
                                    </span>
                                  </button>
                                ))}
                              </div>
                            </div>
                          )}
                        </div>
                      )}
                    </div>
                  </div>
                </div>
                )}

                {/* YouTube-Style Title, Collapsible Description, Channel Row & Comments Card */}
                {(() => {
                  const fullDescription = (detail?.description || currentItem.description || '').trim();
                  const isLiked = likedIds.includes(currentItem.id);
                  const itemComments = commentsMap[currentItem.id] || [];
                  const shareUrl = isYouTube
                    ? `https://www.youtube.com/watch?v=${encodeURIComponent(currentItem.id)}`
                    : currentItem.source === 'archive'
                      ? `https://archive.org/details/${encodeURIComponent(currentItem.id)}`
                      : window.location.href;

                  const toggleLike = () => {
                    setLikedIds((prev) =>
                      prev.includes(currentItem.id)
                        ? prev.filter((id) => id !== currentItem.id)
                        : [currentItem.id, ...prev]
                    );
                  };

                  const handleShare = async () => {
                    try {
                      if (navigator.share) {
                        await navigator.share({ title: displayTitle, url: shareUrl });
                        return;
                      }
                    } catch {
                      // fallback to copy
                    }
                    try {
                      await navigator.clipboard.writeText(shareUrl);
                      setCopiedShare(true);
                      window.setTimeout(() => setCopiedShare(false), 2000);
                    } catch {
                      // ignore clipboard denial
                    }
                  };

                  const handleAddComment = (e: React.FormEvent) => {
                    e.preventDefault();
                    const text = commentDraft.trim();
                    if (!text) return;
                    const entry: PlayerComment = {
                      id: `c-${Date.now()}`,
                      text,
                      createdAt: Date.now(),
                    };
                    setCommentsMap((prev) => ({
                      ...prev,
                      [currentItem.id]: [entry, ...(prev[currentItem.id] || [])],
                    }));
                    setCommentDraft('');
                    setCommentsExpanded(true);
                  };

                  const handleDeleteComment = (commentId: string) => {
                    setCommentsMap((prev) => ({
                      ...prev,
                      [currentItem.id]: (prev[currentItem.id] || []).filter((c) => c.id !== commentId),
                    }));
                  };

                  return (
                    <div className="space-y-3 pt-1">
                      {/* Title + inline ...more meta line (hidden description by default) */}
                      <div>
                        <button
                          type="button"
                          onClick={() => setDescExpanded((v) => !v)}
                          className="w-full text-left"
                        >
                          <h1
                            className={`font-display text-[17px] font-bold leading-snug text-zinc-900 dark:text-white sm:text-xl ${
                              descExpanded ? '' : 'line-clamp-2'
                            }`}
                          >
                            {displayTitle}
                          </h1>
                          <div className="mt-1 flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-xs text-zinc-600 dark:text-zinc-400">
                            <span className="font-medium text-zinc-700 dark:text-zinc-300">
                              {currentItem.creator}
                            </span>
                            {currentItem.viewText ? (
                              <>
                                <span aria-hidden="true">·</span>
                                <span className="font-mono-nums">{currentItem.viewText}</span>
                              </>
                            ) : currentItem.downloads > 0 ? (
                              <>
                                <span aria-hidden="true">·</span>
                                <span className="font-mono-nums">{formatCount(currentItem.downloads)}</span>
                              </>
                            ) : null}
                            {currentItem.year && (
                              <>
                                <span aria-hidden="true">·</span>
                                <span className="font-mono-nums">{currentItem.year}</span>
                              </>
                            )}
                            {!descExpanded && (
                              <span className="ml-1 font-semibold text-zinc-900 dark:text-white">
                                ...more
                              </span>
                            )}
                          </div>
                        </button>

                        {descExpanded && (
                          <div className="mt-2.5 rounded-2xl bg-zinc-100 p-3.5 text-xs leading-relaxed text-zinc-700 dark:bg-zinc-900 dark:text-zinc-300">
                            {fullDescription ? (
                              <p className="whitespace-pre-line">{fullDescription}</p>
                            ) : (
                              <p className="text-zinc-500 dark:text-zinc-400">
                                {isYouTube
                                  ? `${displayTitle} · ${currentItem.creator}`
                                  : 'No description provided for this item.'}
                              </p>
                            )}
                            <button
                              type="button"
                              onClick={() => setDescExpanded(false)}
                              className="mt-2.5 text-xs font-semibold text-zinc-900 dark:text-white hover:underline"
                            >
                              Show less
                            </button>
                          </div>
                        )}
                      </div>

                      {/* Channel Icon + Channel Name (Left) & Like / Share / Download (Right) */}
                      <div className="flex items-center justify-between gap-2 py-0.5">
                        <div className="flex min-w-0 items-center gap-2.5">
                          <span
                            className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-sm font-bold text-white shadow-sm ${getChannelAvatarClass(
                              currentItem.creator
                            )}`}
                            aria-hidden="true"
                          >
                            {getChannelInitial(currentItem.creator)}
                          </span>
                          <span className="truncate text-sm font-semibold text-zinc-900 dark:text-white">
                            {currentItem.creator}
                          </span>
                        </div>

                        <div className="flex shrink-0 items-center gap-1">
                          <button
                            type="button"
                            onClick={toggleLike}
                            aria-label={isLiked ? 'Unlike video' : 'Like video'}
                            aria-pressed={isLiked}
                            title={isLiked ? 'Liked' : 'Like'}
                            className={`flex h-9 w-9 items-center justify-center rounded-full transition-colors ${
                              isLiked
                                ? 'bg-rose-600/15 text-rose-600 dark:text-rose-400'
                                : 'text-zinc-700 hover:bg-zinc-200/80 dark:text-zinc-200 dark:hover:bg-zinc-800'
                            }`}
                          >
                            <ThumbsUp className={`h-[18px] w-[18px] ${isLiked ? 'fill-current' : ''}`} />
                          </button>

                          <button
                            type="button"
                            onClick={handleShare}
                            aria-label="Share video"
                            title={copiedShare ? 'Link copied' : 'Share'}
                            className="flex h-9 w-9 items-center justify-center rounded-full text-zinc-700 hover:bg-zinc-200/80 dark:text-zinc-200 dark:hover:bg-zinc-800 transition-colors"
                          >
                            {copiedShare ? (
                              <Check className="h-[18px] w-[18px] text-emerald-500" />
                            ) : (
                              <Share2 className="h-[18px] w-[18px]" />
                            )}
                          </button>

                          <button
                            type="button"
                            onClick={() => onOpenDownload(currentItem)}
                            aria-label="Download"
                            title="Download"
                            className="flex h-9 w-9 items-center justify-center rounded-full text-zinc-700 hover:bg-zinc-200/80 dark:text-zinc-200 dark:hover:bg-zinc-800 transition-colors"
                          >
                            <Download className="h-[18px] w-[18px]" />
                          </button>
                        </div>
                      </div>

                      {/* Compact YouTube-style Comments Card (local per-video comments) */}
                      <div className="rounded-2xl bg-zinc-100 p-3 dark:bg-zinc-900">
                        <button
                          type="button"
                          onClick={() => setCommentsExpanded((v) => !v)}
                          className="flex w-full items-center justify-between text-left"
                        >
                          <span className="text-[13px] font-semibold text-zinc-900 dark:text-white">
                            Comments
                            {itemComments.length > 0 && (
                              <span className="ml-1.5 font-normal text-zinc-500 dark:text-zinc-400 font-mono-nums">
                                {itemComments.length}
                              </span>
                            )}
                          </span>
                          <ChevronDown
                            className={`h-4 w-4 text-zinc-500 transition-transform ${
                              commentsExpanded ? 'rotate-180' : ''
                            }`}
                          />
                        </button>

                        <form onSubmit={handleAddComment} className="mt-2.5 flex items-center gap-2">
                          <span
                            className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-emerald-600 text-[11px] font-bold text-white"
                            aria-hidden="true"
                          >
                            Y
                          </span>
                          <input
                            type="text"
                            value={commentDraft}
                            onFocus={() => setCommentsExpanded(true)}
                            onChange={(e) => setCommentDraft(e.target.value)}
                            placeholder="Comment..."
                            aria-label="Write a comment"
                            className="h-8 flex-1 min-w-0 rounded-full bg-zinc-200/80 px-3 text-xs text-zinc-900 placeholder:text-zinc-500 focus:outline-none focus:ring-1 focus:ring-rose-500 dark:bg-zinc-800 dark:text-zinc-100 dark:placeholder:text-zinc-400"
                          />
                          {commentDraft.trim() && (
                            <button
                              type="submit"
                              aria-label="Post comment"
                              className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-rose-600 text-white hover:bg-rose-500 transition-colors"
                            >
                              <Send className="h-3.5 w-3.5" />
                            </button>
                          )}
                        </form>

                        {commentsExpanded && itemComments.length > 0 && (
                          <div className="mt-3 space-y-2.5 border-t border-zinc-200 pt-2.5 dark:border-zinc-800">
                            {itemComments.map((c) => (
                              <div key={c.id} className="flex items-start justify-between gap-2">
                                <div className="flex min-w-0 items-start gap-2">
                                  <span
                                    className="mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-emerald-600 text-[10px] font-bold text-white"
                                    aria-hidden="true"
                                  >
                                    Y
                                  </span>
                                  <p className="text-xs leading-relaxed text-zinc-800 dark:text-zinc-200 break-words">
                                    {c.text}
                                  </p>
                                </div>
                                <button
                                  type="button"
                                  onClick={() => handleDeleteComment(c.id)}
                                  aria-label="Delete comment"
                                  className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-zinc-400 hover:bg-zinc-200 hover:text-zinc-700 dark:hover:bg-zinc-800 dark:hover:text-zinc-200"
                                >
                                  <Trash2 className="h-3 w-3" />
                                </button>
                              </div>
                            ))}
                          </div>
                        )}
                      </div>
                    </div>
                  );
                })()}

                {/* Full-Width YouTube-Style Related Videos below with Autoplay toggle */}
                <section className="mt-4 pt-3 border-t border-zinc-200/80 dark:border-zinc-800/80">
                  <div className="mb-3 flex items-center justify-between gap-3">
                    <h2 className="font-display text-sm font-semibold text-zinc-900 dark:text-white">
                      Up next
                    </h2>
                    <button
                      type="button"
                      onClick={onToggleAutoplayNext}
                      role="switch"
                      aria-checked={autoplayNext}
                      className="inline-flex items-center gap-2 text-xs font-medium text-zinc-600 hover:text-zinc-900 dark:text-zinc-400 dark:hover:text-zinc-200 transition-colors whitespace-nowrap"
                    >
                      <span>Autoplay</span>
                      <span
                        aria-hidden="true"
                        className={`relative inline-flex h-4 w-7 items-center rounded-full transition-colors ${
                          autoplayNext ? 'bg-rose-600' : 'bg-zinc-300 dark:bg-zinc-700'
                        }`}
                      >
                        <span
                          className={`inline-block h-3 w-3 rounded-full bg-white shadow transition-transform ${
                            autoplayNext ? 'translate-x-3.5' : 'translate-x-0.5'
                          }`}
                        />
                      </span>
                    </button>
                  </div>

                  {relatedLoading ? (
                    <div className="space-y-4">
                      {Array.from({ length: 4 }).map((_, i) => (
                        <div key={i} className="animate-pulse">
                          <div className="aspect-video w-[calc(100%+2rem)] -mx-4 sm:w-full sm:mx-0 sm:rounded-2xl bg-zinc-200 dark:bg-zinc-900" />
                          <div className="mt-2.5 flex gap-3">
                            <div className="h-9 w-9 shrink-0 rounded-full bg-zinc-200 dark:bg-zinc-900" />
                            <div className="flex-1 space-y-2 py-1">
                              <div className="h-3.5 w-5/6 rounded bg-zinc-200 dark:bg-zinc-900" />
                              <div className="h-3 w-1/2 rounded bg-zinc-200 dark:bg-zinc-900" />
                            </div>
                          </div>
                        </div>
                      ))}
                    </div>
                  ) : relatedItems.length === 0 ? (
                    <p className="py-4 text-sm text-zinc-500 dark:text-zinc-400">
                      No matching videos found yet.
                    </p>
                  ) : (
                    <div className="space-y-5 lg:grid lg:grid-cols-2 lg:gap-5 lg:space-y-0">
                      {relatedItems.map((rel) => (
                        <button
                          key={rel.id}
                          type="button"
                          onClick={() => onPlayFromQueue(rel)}
                          className="group block w-full text-left"
                        >
                          <div className="relative -mx-4 aspect-video overflow-hidden bg-zinc-200 dark:bg-zinc-900 sm:mx-0 sm:rounded-2xl">
                            <img
                              src={rel.thumbnail || DEFAULT_AUDIO_COVER}
                              alt={rel.title}
                              loading="lazy"
                              referrerPolicy="no-referrer"
                              className="h-full w-full object-cover transition-transform duration-200 group-hover:scale-[1.02]"
                            />
                            <span className="absolute bottom-2 right-2 rounded bg-black/80 px-1.5 py-0.5 text-[11px] font-medium text-white font-mono-nums">
                              {rel.durationText || (rel.mediaType === 'audio' ? 'MP3' : 'Video')}
                            </span>
                          </div>
                          <div className="mt-2.5 flex items-start gap-2.5">
                            <span
                              className={`mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-xs font-bold text-white ${getChannelAvatarClass(
                                rel.creator
                              )}`}
                              aria-hidden="true"
                            >
                              {getChannelInitial(rel.creator)}
                            </span>
                            <div className="min-w-0 flex-1">
                              <p className="line-clamp-2 text-sm font-semibold leading-snug text-zinc-900 group-hover:text-rose-600 dark:text-zinc-100 dark:group-hover:text-rose-400 transition-colors">
                                {rel.title}
                              </p>
                              <div className="mt-0.5 flex flex-wrap items-center gap-x-1.5 text-xs text-zinc-500 dark:text-zinc-400 font-mono-nums">
                                <span className="font-sans truncate max-w-[160px]">{rel.creator}</span>
                                {rel.viewText ? (
                                  <>
                                    <span aria-hidden="true">·</span>
                                    <span>{rel.viewText}</span>
                                  </>
                                ) : rel.downloads > 0 ? (
                                  <>
                                    <span aria-hidden="true">·</span>
                                    <span>{formatCount(rel.downloads)}</span>
                                  </>
                                ) : null}
                                {rel.year && (
                                  <>
                                    <span aria-hidden="true">·</span>
                                    <span>{rel.year}</span>
                                  </>
                                )}
                              </div>
                            </div>
                          </div>
                        </button>
                      ))}
                    </div>
                  )}
                </section>
              </div>
            )}
          </div>

          {isMini ? (
            <div className="flex shrink-0 items-center gap-0.5">
              {!isYouTube && (
                <button
                  type="button"
                  onClick={togglePlay}
                  aria-label={isPlaying ? 'Pause' : 'Play'}
                  className="flex h-10 w-10 items-center justify-center rounded-full text-zinc-900 hover:bg-zinc-100 dark:text-white dark:hover:bg-zinc-800"
                >
                  {isPlaying ? <Pause className="h-5 w-5" /> : <Play className="h-5 w-5 fill-current ml-0.5" />}
                </button>
              )}
              <button
                type="button"
                onClick={onNextTrack}
                aria-label="Next track"
                className="hidden h-9 w-9 items-center justify-center rounded-full text-zinc-600 hover:bg-zinc-100 dark:text-zinc-300 dark:hover:bg-zinc-800 sm:flex"
              >
                <SkipForward className="h-4 w-4" />
              </button>
              <button
                type="button"
                onClick={onClosePlayer}
                aria-label="Close mini player"
                className="flex h-9 w-9 items-center justify-center rounded-full text-zinc-500 hover:bg-zinc-100 hover:text-zinc-900 dark:text-zinc-400 dark:hover:bg-zinc-800 dark:hover:text-white"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
          ) : (
            <aside className="hidden lg:flex lg:flex-col lg:min-h-0 lg:overflow-hidden rounded-2xl border border-zinc-200 bg-white p-4 dark:border-zinc-800/80 dark:bg-zinc-950">
              <div className="flex flex-none items-center gap-1 rounded-xl bg-zinc-100 p-1 dark:bg-zinc-900">
                <button
                  type="button"
                  onClick={() => setSideTab('related')}
                  className={`flex-1 inline-flex min-h-[36px] items-center justify-center gap-1 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap ${
                    sideTab === 'related'
                      ? 'bg-white text-zinc-900 shadow-sm dark:bg-zinc-800 dark:text-white'
                      : 'text-zinc-600 hover:text-zinc-900 dark:text-zinc-400 dark:hover:text-white'
                  }`}
                >
                  Related
                </button>
                <button
                  type="button"
                  onClick={() => setSideTab('queue')}
                  className={`flex-1 inline-flex min-h-[36px] items-center justify-center gap-1 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap ${
                    sideTab === 'queue'
                      ? 'bg-white text-zinc-900 shadow-sm dark:bg-zinc-800 dark:text-white'
                      : 'text-zinc-600 hover:text-zinc-900 dark:text-zinc-400 dark:hover:text-white'
                  }`}
                >
                  <ListMusic className="h-3.5 w-3.5" />
                  Queue ({queue.length})
                </button>
                {detail && detail.audioFiles.length > 0 && (
                  <button
                    type="button"
                    onClick={() => setSideTab('tracks')}
                    className={`flex-1 inline-flex min-h-[36px] items-center justify-center gap-1 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap ${
                      sideTab === 'tracks'
                        ? 'bg-white text-zinc-900 shadow-sm dark:bg-zinc-800 dark:text-white'
                        : 'text-zinc-600 hover:text-zinc-900 dark:text-zinc-400 dark:hover:text-white'
                    }`}
                  >
                    <Headphones className="h-3.5 w-3.5" />
                    MP3 ({detail.audioFiles.length})
                  </button>
                )}
              </div>

              <div className="mt-3 flex-1 min-h-0 overflow-y-auto kino-scroll divide-y divide-zinc-100 dark:divide-zinc-900">
                {sideTab === 'related' ? (
                  relatedLoading ? (
                    <div className="space-y-3 py-2">
                      {Array.from({ length: 6 }).map((_, i) => (
                        <div key={i} className="flex animate-pulse gap-2.5">
                          <div className="h-14 w-24 shrink-0 rounded-lg bg-zinc-200 dark:bg-zinc-900" />
                          <div className="flex-1 space-y-1.5 py-1">
                            <div className="h-3 w-full rounded bg-zinc-200 dark:bg-zinc-900" />
                            <div className="h-2.5 w-2/3 rounded bg-zinc-200 dark:bg-zinc-900" />
                          </div>
                        </div>
                      ))}
                    </div>
                  ) : relatedItems.length === 0 ? (
                    <p className="py-10 text-center text-sm text-zinc-500 dark:text-zinc-400">
                      No matching videos found yet.
                    </p>
                  ) : (
                    relatedItems.map((rel) => (
                      <button
                        key={rel.id}
                        type="button"
                        onClick={() => onPlayFromQueue(rel)}
                        className="group flex w-full items-start gap-2.5 py-2.5 px-1.5 text-left rounded-xl hover:bg-zinc-100 dark:hover:bg-zinc-900 transition-colors"
                      >
                        <div className="relative h-14 w-24 shrink-0 overflow-hidden rounded-lg bg-zinc-200 dark:bg-zinc-800">
                          <img
                            src={rel.thumbnail || DEFAULT_AUDIO_COVER}
                            alt=""
                            loading="lazy"
                            referrerPolicy="no-referrer"
                            className="h-full w-full object-cover"
                          />
                          {rel.durationText && (
                            <span className="absolute bottom-1 right-1 rounded bg-black/80 px-1 py-0.5 text-[9px] font-medium text-white font-mono-nums">
                              {rel.durationText}
                            </span>
                          )}
                        </div>
                        <div className="min-w-0 flex-1">
                          <p className="line-clamp-2 text-xs font-semibold leading-snug text-zinc-900 group-hover:text-rose-600 dark:text-zinc-100 dark:group-hover:text-rose-400">
                            {rel.title}
                          </p>
                          <p className="mt-0.5 truncate text-[11px] text-zinc-500 dark:text-zinc-400">
                            {rel.creator}
                          </p>
                        </div>
                      </button>
                    ))
                  )
                ) : sideTab === 'tracks' && detail ? (
                  detail.audioFiles.map((track, idx) => {
                    const active = effectiveAudioOnly && selectedAudioIdx === idx;
                    return (
                      <button
                        key={track.name}
                        type="button"
                        onClick={() => {
                          setSelectedAudioIdx(idx);
                          setAudioOnly(true);
                          setPendingSeek(0);
                        }}
                        className={`flex w-full items-center justify-between gap-3 py-3 px-2 text-left transition-colors hover:bg-zinc-100/80 dark:hover:bg-zinc-900 rounded-lg ${
                          active ? 'bg-rose-600/10' : ''
                        }`}
                      >
                        <div className="min-w-0">
                          <p className={`truncate text-sm font-medium ${active ? 'text-rose-600 dark:text-rose-400' : 'text-zinc-900 dark:text-zinc-100'}`}>
                            {idx + 1}. {track.label}
                          </p>
                          <p className="mt-0.5 text-xs text-zinc-500 font-mono-nums">
                            {track.ext.toUpperCase()} · {formatBytes(track.sizeBytes)}
                          </p>
                        </div>
                        {track.durationSec > 0 && (
                          <span className="shrink-0 text-xs text-zinc-500 font-mono-nums">
                            {formatDuration(track.durationSec)}
                          </span>
                        )}
                      </button>
                    );
                  })
                ) : queue.length === 0 ? (
                  <p className="py-10 text-center text-sm text-zinc-500 dark:text-zinc-400">
                    Your queue is empty. Tap + on any video or song to queue it next.
                  </p>
                ) : (
                  queue.map((qItem) => {
                    const active = qItem.id === currentItem.id;
                    return (
                      <div
                        key={qItem.id}
                        className={`flex items-center gap-3 py-2.5 px-1.5 rounded-xl transition-colors ${
                          active ? 'bg-rose-600/10' : 'hover:bg-zinc-100 dark:hover:bg-zinc-900'
                        }`}
                      >
                        <button
                          type="button"
                          onClick={() => onPlayFromQueue(qItem)}
                          className="flex min-w-0 flex-1 items-center gap-3 text-left"
                        >
                          <img
                            src={qItem.thumbnail || DEFAULT_AUDIO_COVER}
                            alt=""
                            referrerPolicy="no-referrer"
                            className="h-12 w-16 shrink-0 rounded-lg object-cover bg-zinc-200 dark:bg-zinc-800"
                          />
                          <div className="min-w-0">
                            <p className={`truncate text-sm font-medium ${active ? 'text-rose-600 dark:text-rose-400' : 'text-zinc-900 dark:text-zinc-100'}`}>
                              {qItem.title}
                            </p>
                            <p className="truncate text-xs text-zinc-500">{qItem.creator}</p>
                          </div>
                        </button>
                        {!active && (
                          <button
                            type="button"
                            onClick={() => onRemoveFromQueue(qItem.id)}
                            aria-label="Remove from queue"
                            className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-zinc-400 hover:bg-zinc-200 hover:text-zinc-700 dark:hover:bg-zinc-800 dark:hover:text-zinc-200"
                          >
                            <X className="h-3.5 w-3.5" />
                          </button>
                        )}
                      </div>
                    );
                  })
                )}
              </div>
            </aside>
          )}
        </div>
      </div>
    </>
  );
}
