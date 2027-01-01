import { useState } from 'react';
import { Bookmark, Check, Download, Headphones, Play, Plus } from 'lucide-react';
import type { MediaCard } from '../types/media';
import { DEFAULT_AUDIO_COVER, formatCount } from '../utils/format';

interface MediaCardItemProps {
  item: MediaCard;
  isActive?: boolean;
  isSaved?: boolean;
  onPlay: (item: MediaCard) => void;
  onToggleSave: (item: MediaCard) => void;
  onAddToQueue: (item: MediaCard) => void;
  onOpenDownload?: (item: MediaCard) => void;
}

export function MediaCardItem({
  item,
  isActive = false,
  isSaved = false,
  onPlay,
  onToggleSave,
  onAddToQueue,
  onOpenDownload,
}: MediaCardItemProps) {
  const [imgError, setImgError] = useState(false);
  const [queuedFeedback, setQueuedFeedback] = useState(false);

  const isAudio = item.mediaType === 'audio';
  const fallbackSrc = DEFAULT_AUDIO_COVER;

  const handleQueue = (e: React.MouseEvent) => {
    e.stopPropagation();
    onAddToQueue(item);
    setQueuedFeedback(true);
    window.setTimeout(() => setQueuedFeedback(false), 1400);
  };

  return (
    <article
      className={`group flex flex-col rounded-2xl transition-colors duration-200 ${
        isActive ? 'ring-2 ring-rose-600/80 ring-offset-2 ring-offset-zinc-50 dark:ring-offset-[#09090B]' : ''
      }`}
    >
      <div
        role="button"
        tabIndex={0}
        onClick={() => onPlay(item)}
        onKeyDown={(e) => {
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault();
            onPlay(item);
          }
        }}
        className={`relative w-full overflow-hidden rounded-2xl bg-zinc-200 dark:bg-zinc-900 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-rose-500 ${
          isAudio ? 'aspect-square' : 'aspect-video'
        }`}
      >
        {!imgError && item.thumbnail ? (
          <img
            src={item.thumbnail}
            alt={item.title}
            loading="lazy"
            referrerPolicy="no-referrer"
            onError={() => setImgError(true)}
            className="h-full w-full object-cover transition-transform duration-300 ease-out group-hover:scale-[1.03]"
          />
        ) : (
          <img
            src={fallbackSrc}
            alt={item.title}
            loading="lazy"
            referrerPolicy="no-referrer"
            className="h-full w-full object-cover opacity-90"
          />
        )}

        {/* Measured scrim for crisp overlay legibility */}
        <div className="pointer-events-none absolute inset-0 bg-gradient-to-t from-black/70 via-black/10 to-transparent opacity-80 group-hover:opacity-100 transition-opacity duration-200" />

        {/* Center play affordance on hover/active */}
        <div
          className={`absolute inset-0 flex items-center justify-center transition-opacity duration-200 ${
            isActive ? 'opacity-100' : 'opacity-0 group-hover:opacity-100'
          }`}
        >
          <span className="flex h-12 w-12 items-center justify-center rounded-full bg-rose-600 text-white shadow-lg">
            {isAudio ? <Headphones className="h-5 w-5" /> : <Play className="h-5 w-5 fill-current ml-0.5" />}
          </span>
        </div>

        {/* Clean scrim timestamp/type indicator at bottom-right */}
        <div className="absolute bottom-2.5 right-2.5 rounded-md bg-black/75 px-2 py-0.5 text-[11px] font-medium text-white font-mono-nums backdrop-blur-sm">
          {item.durationText
            ? item.durationText
            : isAudio
              ? 'MP3 Audio'
              : item.source === 'local'
                ? 'Local MP4'
                : 'MP4 Video'}
        </div>
      </div>

      {/* Unboxed clean metadata below thumbnail */}
      <div className="mt-3 flex items-start justify-between gap-2 px-0.5">
        <button
          type="button"
          onClick={() => onPlay(item)}
          className="min-w-0 flex-1 text-left focus-visible:outline-none focus-visible:underline"
        >
          <h3 className="text-[15px] font-semibold leading-snug text-zinc-900 dark:text-zinc-100 line-clamp-2 group-hover:text-rose-600 dark:group-hover:text-rose-400 transition-colors">
            {item.title}
          </h3>
          <div className="mt-1 flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-xs text-zinc-600 dark:text-zinc-400">
            <span className="truncate max-w-[160px]">{item.creator}</span>
            {item.viewText ? (
              <>
                <span aria-hidden="true">·</span>
                <span className="font-mono-nums whitespace-nowrap">{item.viewText}</span>
              </>
            ) : item.downloads > 0 ? (
              <>
                <span aria-hidden="true">·</span>
                <span className="font-mono-nums whitespace-nowrap">{formatCount(item.downloads)}</span>
              </>
            ) : null}
            {item.year && (
              <>
                <span aria-hidden="true">·</span>
                <span className="font-mono-nums whitespace-nowrap">{item.year}</span>
              </>
            )}
          </div>
        </button>

        <div className="flex shrink-0 items-center -mr-1.5">
          <button
            type="button"
            onClick={handleQueue}
            title="Add to queue"
            aria-label="Add to queue"
            className="flex h-10 w-10 items-center justify-center rounded-full text-zinc-500 hover:bg-zinc-200/80 hover:text-zinc-900 dark:text-zinc-400 dark:hover:bg-zinc-800 dark:hover:text-zinc-100 transition-colors"
          >
            {queuedFeedback ? <Check className="h-4 w-4 text-rose-500" /> : <Plus className="h-4 w-4" />}
          </button>
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              onToggleSave(item);
            }}
            title={isSaved ? 'Remove from saved' : 'Save to library'}
            aria-label={isSaved ? 'Remove from saved' : 'Save to library'}
            className={`flex h-10 w-10 items-center justify-center rounded-full transition-colors ${
              isSaved
                ? 'text-rose-600 dark:text-rose-500 hover:bg-rose-500/10'
                : 'text-zinc-500 hover:bg-zinc-200/80 hover:text-zinc-900 dark:text-zinc-400 dark:hover:bg-zinc-800 dark:hover:text-zinc-100'
            }`}
          >
            <Bookmark className={`h-4 w-4 ${isSaved ? 'fill-current' : ''}`} />
          </button>
          {onOpenDownload && item.source === 'archive' && (
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                onOpenDownload(item);
              }}
              title="Download original MP4/MP3"
              aria-label="Download original MP4/MP3"
              className="flex h-10 w-10 items-center justify-center rounded-full text-zinc-500 hover:bg-zinc-200/80 hover:text-zinc-900 dark:text-zinc-400 dark:hover:bg-zinc-800 dark:hover:text-zinc-100 transition-colors"
            >
              <Download className="h-4 w-4" />
            </button>
          )}
        </div>
      </div>
    </article>
  );
}
