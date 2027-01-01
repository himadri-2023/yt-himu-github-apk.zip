import { useRef, useState } from 'react';
import { FolderOpen, Headphones, Link2, Play, Trash2, UploadCloud, Video } from 'lucide-react';
import type { MediaCard } from '../types/media';
import { CINEMA_BANNER_IMG, DEFAULT_AUDIO_COVER, formatBytes } from '../utils/format';

interface MyFilesViewProps {
  localItems: MediaCard[];
  activeId?: string;
  onAddLocalFiles: (files: FileList) => void;
  onAddDirectUrl: (url: string, title: string, kind: 'video' | 'audio') => void;
  onPlay: (item: MediaCard) => void;
  onRemoveLocal: (id: string) => void;
}

export function MyFilesView({
  localItems,
  activeId,
  onAddLocalFiles,
  onAddDirectUrl,
  onPlay,
  onRemoveLocal,
}: MyFilesViewProps) {
  const inputRef = useRef<HTMLInputElement | null>(null);
  const [dragging, setDragging] = useState(false);
  const [urlInput, setUrlInput] = useState('');
  const [titleInput, setTitleInput] = useState('');
  const [urlKind, setUrlKind] = useState<'video' | 'audio'>('video');
  const [urlError, setUrlError] = useState('');

  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault();
    setDragging(false);
    if (e.dataTransfer.files && e.dataTransfer.files.length > 0) {
      onAddLocalFiles(e.dataTransfer.files);
    }
  };

  const handleUrlSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setUrlError('');
    const trimmed = urlInput.trim();
    if (!trimmed) {
      setUrlError('Paste a direct MP4 or MP3 link.');
      return;
    }
    try {
      const parsed = new URL(trimmed);
      if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
        setUrlError('Link must start with https:// or http://');
        return;
      }
      const fallbackTitle =
        parsed.pathname.split('/').pop()?.replace(/\.[^.]+$/, '').replace(/[_-]+/g, ' ') ||
        'Direct Media Stream';
      onAddDirectUrl(trimmed, titleInput.trim() || fallbackTitle, urlKind);
      setUrlInput('');
      setTitleInput('');
    } catch {
      setUrlError('Please enter a valid URL.');
    }
  };

  return (
    <div className="space-y-8">
      {/* Editorial Hero Banner */}
      <section className="relative overflow-hidden rounded-3xl bg-zinc-950 text-white">
        <img
          src={CINEMA_BANNER_IMG}
          alt="Screening room backdrop"
          className="h-56 w-full object-cover opacity-70 sm:h-64"
        />
        <div className="absolute inset-0 bg-gradient-to-t from-black/90 via-black/45 to-black/20" />
        <div className="absolute inset-0 flex flex-col justify-end p-6 sm:p-8">
          <h1 className="font-display text-2xl font-semibold tracking-tight sm:text-3xl [text-wrap:balance]">
            Play Your Own MP3 &amp; MP4 Files
          </h1>
          <p className="mt-2 max-w-xl text-sm text-zinc-300 leading-relaxed">
            Open videos or music stored on your phone or computer with zero uploads. Enjoy ad-free pop-up PiP, OLED screen-off playback, and instant lock-screen controls offline.
          </p>
        </div>
      </section>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2 items-stretch">
        {/* Dropzone / Local File Picker */}
        <div
          onDragOver={(e) => {
            e.preventDefault();
            setDragging(true);
          }}
          onDragLeave={() => setDragging(false)}
          onDrop={handleDrop}
          className={`flex flex-col items-center justify-center rounded-3xl border-2 border-dashed p-8 text-center transition-colors ${
            dragging
              ? 'border-rose-500 bg-rose-500/10'
              : 'border-zinc-300 bg-white dark:border-zinc-800 dark:bg-zinc-950'
          }`}
        >
          <input
            ref={inputRef}
            type="file"
            accept="video/*,audio/*,.mp4,.mp3,.m4a,.webm,.ogg,.wav"
            multiple
            className="hidden"
            onChange={(e) => {
              if (e.target.files && e.target.files.length > 0) {
                onAddLocalFiles(e.target.files);
                e.target.value = '';
              }
            }}
          />
          <div className="flex h-14 w-14 items-center justify-center rounded-2xl bg-rose-600/10 text-rose-600 dark:text-rose-400">
            <UploadCloud className="h-7 w-7" />
          </div>
          <h2 className="mt-4 font-display text-lg font-semibold text-zinc-900 dark:text-white">
            Open Device Files
          </h2>
          <p className="mt-1.5 max-w-xs text-sm text-zinc-600 dark:text-zinc-400">
            Drop MP4, MP3, WebM, M4A, or WAV files here — plays locally right in your browser.
          </p>
          <button
            type="button"
            onClick={() => inputRef.current?.click()}
            className="mt-5 inline-flex min-h-[44px] items-center gap-2 rounded-xl bg-rose-600 px-5 text-sm font-semibold text-white hover:bg-rose-500 transition-colors"
          >
            <FolderOpen className="h-4 w-4" />
            Choose Files
          </button>
        </div>

        {/* Direct Stream URL Form */}
        <form
          onSubmit={handleUrlSubmit}
          className="flex flex-col justify-between rounded-3xl border border-zinc-200 bg-white p-6 dark:border-zinc-800 dark:bg-zinc-950"
        >
          <div>
            <div className="flex items-center gap-2.5">
              <Link2 className="h-5 w-5 text-rose-600 dark:text-rose-400" />
              <h2 className="font-display text-lg font-semibold text-zinc-900 dark:text-white">
                Play Direct Media Link
              </h2>
            </div>
            <p className="mt-1 text-sm text-zinc-600 dark:text-zinc-400">
              Paste any direct <span className="font-mono-nums">.mp4</span> or <span className="font-mono-nums">.mp3</span> URL to stream ad-free with pop-up and background audio controls.
            </p>

            <div className="mt-4 space-y-3">
              <input
                type="url"
                value={urlInput}
                onChange={(e) => setUrlInput(e.target.value)}
                placeholder="https://example.com/video.mp4"
                className="w-full min-h-[44px] rounded-xl border border-zinc-200 bg-zinc-50 px-3.5 text-sm text-zinc-900 placeholder:text-zinc-500 focus:border-rose-500 focus:outline-none dark:border-zinc-800 dark:bg-zinc-900 dark:text-white"
              />
              <input
                type="text"
                value={titleInput}
                onChange={(e) => setTitleInput(e.target.value)}
                placeholder="Optional title"
                className="w-full min-h-[44px] rounded-xl border border-zinc-200 bg-zinc-50 px-3.5 text-sm text-zinc-900 placeholder:text-zinc-500 focus:border-rose-500 focus:outline-none dark:border-zinc-800 dark:bg-zinc-900 dark:text-white"
              />
              <div className="inline-flex items-center gap-1 rounded-xl bg-zinc-100 p-1 dark:bg-zinc-900">
                <button
                  type="button"
                  onClick={() => setUrlKind('video')}
                  className={`inline-flex min-h-[36px] items-center gap-1.5 rounded-lg px-3.5 text-xs font-semibold transition-colors ${
                    urlKind === 'video'
                      ? 'bg-white text-zinc-900 shadow-sm dark:bg-zinc-800 dark:text-white'
                      : 'text-zinc-600 dark:text-zinc-400'
                  }`}
                >
                  <Video className="h-3.5 w-3.5" />
                  Video
                </button>
                <button
                  type="button"
                  onClick={() => setUrlKind('audio')}
                  className={`inline-flex min-h-[36px] items-center gap-1.5 rounded-lg px-3.5 text-xs font-semibold transition-colors ${
                    urlKind === 'audio'
                      ? 'bg-white text-zinc-900 shadow-sm dark:bg-zinc-800 dark:text-white'
                      : 'text-zinc-600 dark:text-zinc-400'
                  }`}
                >
                  <Headphones className="h-3.5 w-3.5" />
                  Audio MP3
                </button>
              </div>
              {urlError && <p className="text-xs text-rose-600 dark:text-rose-400">{urlError}</p>}
            </div>
          </div>

          <button
            type="submit"
            className="mt-5 w-full min-h-[44px] rounded-xl bg-zinc-900 text-sm font-semibold text-white hover:bg-rose-600 dark:bg-zinc-800 dark:hover:bg-rose-600 transition-colors"
          >
            Play Stream
          </button>
        </form>
      </div>

      {/* Loaded Files List */}
      <section>
        <div className="flex items-center justify-between border-b border-zinc-200 pb-3 dark:border-zinc-800">
          <h2 className="font-display text-lg font-semibold text-zinc-900 dark:text-white">
            Your Session Files ({localItems.length})
          </h2>
        </div>
        {localItems.length === 0 ? (
          <p className="py-10 text-center text-sm text-zinc-500 dark:text-zinc-400">
            No local files added yet. Pick any MP3 or MP4 above to play offline with pop-up and screen-off controls.
          </p>
        ) : (
          <div className="divide-y divide-zinc-200 dark:divide-zinc-800">
            {localItems.map((item) => {
              const isActive = item.id === activeId;
              return (
                <div
                  key={item.id}
                  className="flex items-center justify-between gap-4 py-3.5"
                >
                  <button
                    type="button"
                    onClick={() => onPlay(item)}
                    className="flex min-w-0 flex-1 items-center gap-3.5 text-left"
                  >
                    <div className="relative h-12 w-16 shrink-0 overflow-hidden rounded-xl bg-zinc-200 dark:bg-zinc-900">
                      <img
                        src={item.thumbnail || DEFAULT_AUDIO_COVER}
                        alt=""
                        className="h-full w-full object-cover"
                      />
                      <span className="absolute inset-0 flex items-center justify-center bg-black/40 text-white">
                        <Play className="h-4 w-4 fill-current" />
                      </span>
                    </div>
                    <div className="min-w-0">
                      <p className={`truncate text-sm font-semibold ${isActive ? 'text-rose-600 dark:text-rose-400' : 'text-zinc-900 dark:text-white'}`}>
                        {item.title}
                      </p>
                      <p className="mt-0.5 text-xs text-zinc-500 font-mono-nums">
                        {item.mediaType.toUpperCase()}
                        {item.fileSize ? ` · ${formatBytes(item.fileSize)}` : ''}
                        {' · '}
                        {item.source === 'local' ? 'Device file' : 'Direct link'}
                      </p>
                    </div>
                  </button>

                  <button
                    type="button"
                    onClick={() => onRemoveLocal(item.id)}
                    aria-label="Remove file"
                    className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full text-zinc-500 hover:bg-zinc-200 hover:text-zinc-900 dark:text-zinc-400 dark:hover:bg-zinc-800 dark:hover:text-white"
                  >
                    <Trash2 className="h-4 w-4" />
                  </button>
                </div>
              );
            })}
          </div>
        )}
      </section>
    </div>
  );
}
