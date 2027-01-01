import { useState } from 'react';
import { Bookmark, Clock, Download, Play, Trash2 } from 'lucide-react';
import type { DownloadRecord, HistoryEntry, MediaCard } from '../types/media';
import { DEFAULT_AUDIO_COVER, formatBytes, formatDuration, formatRelativeDate } from '../utils/format';

interface DownloadsViewProps {
  downloads: DownloadRecord[];
  onClear: () => void;
  onRemove: (id: string) => void;
}

export function DownloadsView({ downloads, onClear, onRemove }: DownloadsViewProps) {
  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4 border-b border-zinc-200 pb-4 dark:border-zinc-800">
        <div>
          <h1 className="font-display text-2xl font-semibold text-zinc-900 dark:text-white">
            Downloads
          </h1>
          <p className="mt-1 text-sm text-zinc-600 dark:text-zinc-400">
            Original-resolution MP4 and MP3 files saved through YT Himu. Downloaded files stay in your device’s Downloads folder.
          </p>
        </div>
        {downloads.length > 0 && (
          <button
            type="button"
            onClick={onClear}
            className="inline-flex min-h-[40px] items-center gap-2 rounded-xl border border-zinc-200 px-3.5 text-xs font-semibold text-zinc-700 hover:bg-zinc-100 dark:border-zinc-800 dark:text-zinc-300 dark:hover:bg-zinc-900"
          >
            Clear History
          </button>
        )}
      </div>

      {downloads.length === 0 ? (
        <div className="rounded-3xl border border-zinc-200 bg-white px-6 py-16 text-center dark:border-zinc-800 dark:bg-zinc-950">
          <Download className="mx-auto h-8 w-8 text-zinc-400" />
          <p className="mt-3 font-display text-lg font-semibold text-zinc-900 dark:text-white">
            No downloads yet
          </p>
          <p className="mt-1 text-sm text-zinc-600 dark:text-zinc-400">
            Tap Download on any video or audio item to save the original MP4 or MP3 file.
          </p>
        </div>
      ) : (
        <div className="divide-y divide-zinc-200 dark:divide-zinc-800">
          {downloads.map((rec) => (
            <div key={rec.id} className="flex items-center justify-between gap-4 py-4">
              <div className="flex min-w-0 items-center gap-3.5">
                <img
                  src={rec.thumbnail || DEFAULT_AUDIO_COVER}
                  alt=""
                  referrerPolicy="no-referrer"
                  className="h-14 w-20 shrink-0 rounded-xl object-cover bg-zinc-200 dark:bg-zinc-900"
                />
                <div className="min-w-0">
                  <p className="truncate text-sm font-semibold text-zinc-900 dark:text-white">
                    {rec.title}
                  </p>
                  <div className="mt-0.5 flex flex-wrap items-center gap-x-1.5 text-xs text-zinc-500 dark:text-zinc-400 font-mono-nums">
                    <span className="font-sans">{rec.label}</span>
                    <span aria-hidden="true">·</span>
                    <span>{formatBytes(rec.sizeBytes)}</span>
                    <span aria-hidden="true">·</span>
                    <span className="font-sans">{formatRelativeDate(rec.downloadedAt)}</span>
                  </div>
                </div>
              </div>

              <div className="flex shrink-0 items-center gap-1.5">
                <a
                  href={rec.downloadUrl}
                  download={rec.fileName}
                  className="inline-flex min-h-[38px] items-center gap-1.5 rounded-xl bg-zinc-900 px-3.5 text-xs font-semibold text-white hover:bg-rose-600 dark:bg-zinc-800 dark:hover:bg-rose-600 transition-colors"
                >
                  <Download className="h-3.5 w-3.5" />
                  <span className="hidden sm:inline">Again</span>
                </a>
                <button
                  type="button"
                  onClick={() => onRemove(rec.id)}
                  aria-label="Remove download record"
                  className="flex h-9 w-9 items-center justify-center rounded-full text-zinc-500 hover:bg-zinc-200 hover:text-zinc-900 dark:text-zinc-400 dark:hover:bg-zinc-800 dark:hover:text-white"
                >
                  <Trash2 className="h-4 w-4" />
                </button>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

interface LibraryViewProps {
  savedItems: MediaCard[];
  history: HistoryEntry[];
  onPlay: (item: MediaCard) => void;
  onToggleSave: (item: MediaCard) => void;
  onClearHistory: () => void;
}

export function LibraryView({
  savedItems,
  history,
  onPlay,
  onToggleSave,
  onClearHistory,
}: LibraryViewProps) {
  const [subTab, setSubTab] = useState<'saved' | 'history'>('saved');

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-zinc-200 pb-4 dark:border-zinc-800">
        <div>
          <h1 className="font-display text-2xl font-semibold text-zinc-900 dark:text-white">
            Library
          </h1>
          <p className="mt-1 text-sm text-zinc-600 dark:text-zinc-400">
            Saved videos, music, and recent listening history stored on this device.
          </p>
        </div>

        <div className="inline-flex items-center gap-1 rounded-xl bg-zinc-100 p-1 dark:bg-zinc-900">
          <button
            type="button"
            onClick={() => setSubTab('saved')}
            className={`inline-flex min-h-[38px] items-center gap-2 rounded-lg px-4 text-xs font-semibold transition-colors ${
              subTab === 'saved'
                ? 'bg-white text-zinc-900 shadow-sm dark:bg-zinc-800 dark:text-white'
                : 'text-zinc-600 dark:text-zinc-400'
            }`}
          >
            <Bookmark className="h-3.5 w-3.5" />
            Saved ({savedItems.length})
          </button>
          <button
            type="button"
            onClick={() => setSubTab('history')}
            className={`inline-flex min-h-[38px] items-center gap-2 rounded-lg px-4 text-xs font-semibold transition-colors ${
              subTab === 'history'
                ? 'bg-white text-zinc-900 shadow-sm dark:bg-zinc-800 dark:text-white'
                : 'text-zinc-600 dark:text-zinc-400'
            }`}
          >
            <Clock className="h-3.5 w-3.5" />
            History ({history.length})
          </button>
        </div>
      </div>

      {subTab === 'saved' ? (
        savedItems.length === 0 ? (
          <div className="rounded-3xl border border-zinc-200 bg-white px-6 py-16 text-center dark:border-zinc-800 dark:bg-zinc-950">
            <Bookmark className="mx-auto h-8 w-8 text-zinc-400" />
            <p className="mt-3 font-display text-lg font-semibold text-zinc-900 dark:text-white">
              Nothing saved yet
            </p>
            <p className="mt-1 text-sm text-zinc-600 dark:text-zinc-400">
              Tap the bookmark icon on any video or track to keep it handy here.
            </p>
          </div>
        ) : (
          <div className="divide-y divide-zinc-200 dark:divide-zinc-800">
            {savedItems.map((item) => (
              <div key={item.id} className="flex items-center justify-between gap-4 py-3.5">
                <button
                  type="button"
                  onClick={() => onPlay(item)}
                  className="flex min-w-0 flex-1 items-center gap-3.5 text-left"
                >
                  <img
                    src={item.thumbnail || DEFAULT_AUDIO_COVER}
                    alt=""
                    referrerPolicy="no-referrer"
                    className="h-14 w-24 shrink-0 rounded-xl object-cover bg-zinc-200 dark:bg-zinc-900"
                  />
                  <div className="min-w-0">
                    <p className="truncate text-sm font-semibold text-zinc-900 dark:text-white">
                      {item.title}
                    </p>
                    <p className="mt-0.5 text-xs text-zinc-500 dark:text-zinc-400">
                      {item.creator} · {item.mediaType === 'audio' ? 'MP3 Audio' : 'MP4 Video'}
                    </p>
                  </div>
                </button>
                <button
                  type="button"
                  onClick={() => onToggleSave(item)}
                  aria-label="Remove bookmark"
                  className="flex h-10 w-10 items-center justify-center rounded-full text-rose-600 hover:bg-rose-500/10"
                >
                  <Bookmark className="h-4 w-4 fill-current" />
                </button>
              </div>
            ))}
          </div>
        )
      ) : history.length === 0 ? (
        <div className="rounded-3xl border border-zinc-200 bg-white px-6 py-16 text-center dark:border-zinc-800 dark:bg-zinc-950">
          <Clock className="mx-auto h-8 w-8 text-zinc-400" />
          <p className="mt-3 font-display text-lg font-semibold text-zinc-900 dark:text-white">
            No watch history yet
          </p>
          <p className="mt-1 text-sm text-zinc-600 dark:text-zinc-400">
            Videos and audio tracks you play will show up here.
          </p>
        </div>
      ) : (
        <div className="space-y-4">
          <div className="flex justify-end">
            <button
              type="button"
              onClick={onClearHistory}
              className="text-xs font-medium text-zinc-500 hover:text-zinc-900 dark:text-zinc-400 dark:hover:text-white"
            >
              Clear Watch History
            </button>
          </div>
          <div className="divide-y divide-zinc-200 dark:divide-zinc-800">
            {history.map((entry) => (
              <button
                key={entry.item.id}
                type="button"
                onClick={() => onPlay(entry.item)}
                className="flex w-full items-center gap-3.5 py-3.5 text-left hover:bg-zinc-100/70 dark:hover:bg-zinc-900/50 rounded-xl px-2 transition-colors"
              >
                <div className="relative h-14 w-24 shrink-0 overflow-hidden rounded-xl bg-zinc-200 dark:bg-zinc-900">
                  <img
                    src={entry.item.thumbnail || DEFAULT_AUDIO_COVER}
                    alt=""
                    referrerPolicy="no-referrer"
                    className="h-full w-full object-cover"
                  />
                  {entry.durationSec > 0 && (
                    <div className="absolute bottom-0 left-0 right-0 h-1 bg-black/50">
                      <div
                        className="h-full bg-rose-600"
                        style={{
                          width: `${Math.min(100, (entry.progressSec / entry.durationSec) * 100)}%`,
                        }}
                      />
                    </div>
                  )}
                </div>
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-semibold text-zinc-900 dark:text-white">
                    {entry.item.title}
                  </p>
                  <p className="mt-0.5 text-xs text-zinc-500 dark:text-zinc-400 font-mono-nums">
                    <span className="font-sans">{entry.item.creator}</span> ·{' '}
                    {formatRelativeDate(entry.watchedAt)}
                    {entry.progressSec > 5 && ` · Resumed ${formatDuration(entry.progressSec)}`}
                  </p>
                </div>
                <Play className="h-4 w-4 shrink-0 text-zinc-400" />
              </button>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
