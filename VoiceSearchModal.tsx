import { Mic, MicOff, X } from 'lucide-react';
import type { VoiceLang } from '../types/media';

interface VoiceSearchModalProps {
  open: boolean;
  isSupported: boolean;
  isListening: boolean;
  transcript: string;
  error: string;
  lang: VoiceLang;
  onChangeLang: (lang: VoiceLang) => void;
  onStart: (overrideLang?: VoiceLang) => void;
  onStop: () => void;
  onClose: () => void;
}

export function VoiceSearchModal({
  open,
  isSupported,
  isListening,
  transcript,
  error,
  lang,
  onChangeLang,
  onStart,
  onStop,
  onClose,
}: VoiceSearchModalProps) {
  if (!open) return null;

  const handleSelectLang = (next: VoiceLang) => {
    onChangeLang(next);
    if (isListening) {
      onStop();
      window.setTimeout(() => onStart(next), 120);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
      aria-label="Voice Search"
      onClick={onClose}
    >
      <div
        className="relative w-full max-w-md rounded-3xl border border-zinc-200 bg-white p-6 text-center shadow-2xl dark:border-zinc-800 dark:bg-zinc-950"
        onClick={(e) => e.stopPropagation()}
      >
        <button
          type="button"
          onClick={onClose}
          aria-label="Close voice search"
          className="absolute right-4 top-4 flex h-10 w-10 items-center justify-center rounded-full text-zinc-500 hover:bg-zinc-100 hover:text-zinc-900 dark:text-zinc-400 dark:hover:bg-zinc-800 dark:hover:text-white transition-colors"
        >
          <X className="h-5 w-5" />
        </button>

        <h2 className="font-display text-xl font-semibold text-zinc-900 dark:text-white">
          Voice Search
        </h2>
        <p className="mt-1 text-sm text-zinc-600 dark:text-zinc-400">
          {lang === 'bn-BD' ? 'বাংলায় বলুন — ভিডিও বা গান খুঁজুন' : 'Speak to search videos, movies, or music'}
        </p>

        {/* Interactive language selector */}
        <div className="mx-auto mt-4 inline-flex items-center gap-1 rounded-xl bg-zinc-100 p-1 dark:bg-zinc-900">
          <button
            type="button"
            onClick={() => handleSelectLang('en-US')}
            className={`min-h-[36px] rounded-lg px-4 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 ${
              lang === 'en-US'
                ? 'bg-white text-zinc-900 shadow-sm dark:bg-zinc-800 dark:text-white'
                : 'text-zinc-600 hover:text-zinc-900 dark:text-zinc-400 dark:hover:text-white'
            }`}
          >
            English
          </button>
          <button
            type="button"
            onClick={() => handleSelectLang('bn-BD')}
            className={`min-h-[36px] rounded-lg px-4 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 ${
              lang === 'bn-BD'
                ? 'bg-white text-zinc-900 shadow-sm dark:bg-zinc-800 dark:text-white'
                : 'text-zinc-600 hover:text-zinc-900 dark:text-zinc-400 dark:hover:text-white'
            }`}
          >
            বাংলা
          </button>
        </div>

        {/* Mic trigger + waveform */}
        <div className="mt-8 flex flex-col items-center">
          <button
            type="button"
            disabled={!isSupported}
            onClick={() => (isListening ? onStop() : onStart())}
            aria-label={isListening ? 'Stop listening' : 'Start listening'}
            className={`flex h-24 w-24 items-center justify-center rounded-full transition-transform duration-150 active:scale-95 ${
              !isSupported
                ? 'bg-zinc-200 text-zinc-500 dark:bg-zinc-800 dark:text-zinc-500 cursor-not-allowed'
                : isListening
                  ? 'bg-rose-600 text-white shadow-[0_0_0_12px_rgba(225,29,72,0.18)]'
                  : 'bg-zinc-900 text-white hover:bg-rose-600 dark:bg-zinc-800 dark:hover:bg-rose-600'
            }`}
          >
            {isListening ? <Mic className="h-9 w-9" /> : <MicOff className="h-9 w-9" />}
          </button>

          {isListening && (
            <div className="mt-6 flex h-8 items-end justify-center gap-1.5" aria-hidden="true">
              {[0, 1, 2, 3, 4, 5, 6].map((i) => (
                <span
                  key={i}
                  className="voice-bar w-1.5 rounded-full bg-rose-500"
                  style={{
                    height: `${18 + (i % 3) * 7}px`,
                    animationDelay: `${i * 0.09}s`,
                  }}
                />
              ))}
            </div>
          )}

          <div className="mt-5 min-h-[48px] px-2">
            {error ? (
              <p className="text-sm text-rose-600 dark:text-rose-400">{error}</p>
            ) : transcript ? (
              <p className="font-display text-lg font-medium text-zinc-900 dark:text-white">
                “{transcript}”
              </p>
            ) : (
              <p className="text-sm text-zinc-500 dark:text-zinc-400">
                {isListening
                  ? lang === 'bn-BD'
                    ? 'শুনছি...'
                    : 'Listening...'
                  : 'Tap the microphone button to speak'}
              </p>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
