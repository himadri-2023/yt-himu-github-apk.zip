import { useEffect, useState } from 'react';
import { Lock, Pause, Play, SkipBack, SkipForward, Unlock } from 'lucide-react';
import { formatDuration } from '../utils/format';

interface ScreenOffOverlayProps {
  open: boolean;
  title: string;
  creator: string;
  isPlaying: boolean;
  currentTime: number;
  duration: number;
  onTogglePlay: () => void;
  onPrev: () => void;
  onNext: () => void;
  onExit: () => void;
}

export function ScreenOffOverlay({
  open,
  title,
  creator,
  isPlaying,
  currentTime,
  duration,
  onTogglePlay,
  onPrev,
  onNext,
  onExit,
}: ScreenOffOverlayProps) {
  const [clock, setClock] = useState(() =>
    new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
  );
  const [controlsVisible, setControlsVisible] = useState(true);

  useEffect(() => {
    if (!open) return;
    const timer = window.setInterval(() => {
      setClock(new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }));
    }, 15_000);
    return () => window.clearInterval(timer);
  }, [open]);

  useEffect(() => {
    if (!open) return;
    setControlsVisible(true);
    const hideTimer = window.setTimeout(() => setControlsVisible(false), 3500);
    return () => window.clearTimeout(hideTimer);
  }, [open]);

  if (!open) return null;

  const reveal = () => {
    setControlsVisible((v) => !v);
  };

  return (
    <div
      className="fixed inset-0 z-[80] flex flex-col items-center justify-between bg-black p-8 text-zinc-400 select-none"
      onClick={reveal}
      role="dialog"
      aria-modal="true"
      aria-label="Screen-off audio mode"
    >
      <div className={`flex w-full max-w-sm items-center justify-between transition-opacity duration-300 ${controlsVisible ? 'opacity-100' : 'opacity-20'}`}>
        <span className="inline-flex items-center gap-1.5 text-xs text-zinc-500">
          <Lock className="h-3.5 w-3.5" />
          OLED Screen Off Mode
        </span>
        <span className="text-xs text-zinc-600 font-mono-nums">Audio continues</span>
      </div>

      <div className="flex flex-col items-center text-center">
        <p className={`font-display text-6xl font-medium tracking-tight font-mono-nums transition-opacity duration-300 ${controlsVisible ? 'text-zinc-200' : 'text-zinc-800'}`}>
          {clock}
        </p>
        <p className={`mt-4 max-w-xs truncate text-sm font-medium transition-opacity duration-300 ${controlsVisible ? 'text-zinc-300' : 'text-zinc-800'}`}>
          {title}
        </p>
        <p className={`mt-1 max-w-xs truncate text-xs transition-opacity duration-300 ${controlsVisible ? 'text-zinc-500' : 'text-zinc-900'}`}>
          {creator}
        </p>
        <p className={`mt-2 text-xs font-mono-nums transition-opacity duration-300 ${controlsVisible ? 'text-zinc-500' : 'text-zinc-900'}`}>
          {formatDuration(currentTime)} / {formatDuration(duration)}
        </p>

        <div
          className={`mt-8 flex items-center gap-6 transition-opacity duration-300 ${
            controlsVisible ? 'opacity-100' : 'opacity-0 pointer-events-none'
          }`}
          onClick={(e) => e.stopPropagation()}
        >
          <button
            type="button"
            onClick={onPrev}
            aria-label="Previous"
            className="flex h-12 w-12 items-center justify-center rounded-full text-zinc-400 hover:bg-zinc-900 hover:text-white"
          >
            <SkipBack className="h-5 w-5" />
          </button>
          <button
            type="button"
            onClick={onTogglePlay}
            aria-label={isPlaying ? 'Pause' : 'Play'}
            className="flex h-16 w-16 items-center justify-center rounded-full border border-zinc-700 bg-zinc-950 text-zinc-100 hover:border-rose-500"
          >
            {isPlaying ? <Pause className="h-7 w-7" /> : <Play className="h-7 w-7 ml-0.5" />}
          </button>
          <button
            type="button"
            onClick={onNext}
            aria-label="Next"
            className="flex h-12 w-12 items-center justify-center rounded-full text-zinc-400 hover:bg-zinc-900 hover:text-white"
          >
            <SkipForward className="h-5 w-5" />
          </button>
        </div>
      </div>

      <button
        type="button"
        onClick={(e) => {
          e.stopPropagation();
          onExit();
        }}
        className={`inline-flex min-h-[48px] items-center gap-2 rounded-full border border-zinc-800 bg-zinc-950 px-6 text-xs font-medium text-zinc-300 hover:border-zinc-600 hover:text-white transition-all duration-300 ${
          controlsVisible ? 'opacity-100' : 'opacity-25'
        }`}
      >
        <Unlock className="h-4 w-4" />
        Wake Screen
      </button>
    </div>
  );
}
