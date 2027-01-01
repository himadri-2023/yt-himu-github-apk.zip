import { type RefObject, useEffect, useRef, useState } from 'react';
import { ArrowUpLeft, Clock, Mic, Search, X } from 'lucide-react';

interface SuggestionEntry {
  text: string;
  kind: 'recent' | 'predict';
}

interface SearchBarProps {
  value: string;
  inputRef: RefObject<HTMLInputElement | null>;
  recentSearches: string[];
  onChange: (next: string) => void;
  onSubmit: (query: string) => void;
  onClear: () => void;
  onOpenVoice: () => void;
}

function renderPredictedText(suggestion: string, query: string) {
  const trimmed = query.trim();
  if (!trimmed) return <span>{suggestion}</span>;
  const lowerS = suggestion.toLowerCase();
  const lowerQ = trimmed.toLowerCase();
  if (lowerS.startsWith(lowerQ)) {
    const matched = suggestion.slice(0, trimmed.length);
    const rest = suggestion.slice(trimmed.length);
    return (
      <span>
        <span className="font-normal text-zinc-600 dark:text-zinc-300">{matched}</span>
        <span className="font-semibold text-zinc-900 dark:text-white">{rest}</span>
      </span>
    );
  }
  return <span className="font-medium text-zinc-900 dark:text-zinc-100">{suggestion}</span>;
}

export function SearchBar({
  value,
  inputRef,
  recentSearches,
  onChange,
  onSubmit,
  onClear,
  onOpenVoice,
}: SearchBarProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const [open, setOpen] = useState(false);
  const [predictions, setPredictions] = useState<string[]>([]);
  const [activeIndex, setActiveIndex] = useState(-1);
  const abortRef = useRef<AbortController | null>(null);

  // Close dropdown on click outside
  useEffect(() => {
    const handlePointerDown = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setOpen(false);
        setActiveIndex(-1);
      }
    };
    document.addEventListener('mousedown', handlePointerDown);
    return () => document.removeEventListener('mousedown', handlePointerDown);
  }, []);

  // Debounced live YouTube title/query suggestions
  useEffect(() => {
    const trimmed = value.trim();
    if (!trimmed) {
      abortRef.current?.abort();
      setPredictions([]);
      setActiveIndex(-1);
      return;
    }

    const timer = window.setTimeout(async () => {
      abortRef.current?.abort();
      const controller = new AbortController();
      abortRef.current = controller;
      try {
        const res = await fetch(`/api/suggest?q=${encodeURIComponent(trimmed)}`, {
          signal: controller.signal,
        });
        if (!res.ok) return;
        const data = (await res.json()) as { suggestions?: string[] };
        if (!controller.signal.aborted) {
          setPredictions(Array.isArray(data.suggestions) ? data.suggestions : []);
          setActiveIndex(-1);
        }
      } catch {
        // Ignore aborted or transient suggestion failures
      }
    }, 150);

    return () => {
      window.clearTimeout(timer);
    };
  }, [value]);

  const trimmedValue = value.trim();
  const lowerValue = trimmedValue.toLowerCase();

  const entries: SuggestionEntry[] = [];
  const seen = new Set<string>();

  if (!trimmedValue) {
    for (const q of recentSearches.slice(0, 6)) {
      const key = q.toLowerCase();
      if (!seen.has(key)) {
        seen.add(key);
        entries.push({ text: q, kind: 'recent' });
      }
    }
  } else {
    // Matching recent searches first (up to 2)
    let recentAdded = 0;
    for (const q of recentSearches) {
      const key = q.toLowerCase();
      if (key.includes(lowerValue) && !seen.has(key)) {
        seen.add(key);
        entries.push({ text: q, kind: 'recent' });
        recentAdded += 1;
        if (recentAdded >= 2) break;
      }
    }
    // Live YouTube predictions
    for (const p of predictions) {
      const key = p.toLowerCase();
      if (!seen.has(key)) {
        seen.add(key);
        entries.push({ text: p, kind: 'predict' });
        if (entries.length >= 9) break;
      }
    }
  }

  const showDropdown = open && entries.length > 0;

  const commitSearch = (query: string) => {
    const q = query.trim();
    if (!q) return;
    setOpen(false);
    setActiveIndex(-1);
    inputRef.current?.blur();
    onSubmit(q);
  };

  return (
    <div ref={containerRef} className="relative flex flex-1 min-w-0 items-center">
      <form
        onSubmit={(e) => {
          e.preventDefault();
          if (activeIndex >= 0 && entries[activeIndex]) {
            commitSearch(entries[activeIndex].text);
          } else {
            commitSearch(value);
          }
        }}
        className="relative flex w-full min-w-0 items-center"
        role="search"
      >
        <input
          ref={inputRef}
          type="text"
          value={value}
          onFocus={() => setOpen(true)}
          onChange={(e) => {
            onChange(e.target.value);
            setOpen(true);
          }}
          onKeyDown={(e) => {
            if (!showDropdown) return;
            if (e.key === 'ArrowDown') {
              e.preventDefault();
              setActiveIndex((prev) => (prev + 1) % entries.length);
            } else if (e.key === 'ArrowUp') {
              e.preventDefault();
              setActiveIndex((prev) => (prev <= 0 ? entries.length - 1 : prev - 1));
            } else if (e.key === 'Escape') {
              setOpen(false);
              setActiveIndex(-1);
            }
          }}
          placeholder="Search songs, YouTubers, channels…"
          aria-label="Search songs, YouTubers, or channels"
          aria-autocomplete="list"
          aria-expanded={showDropdown}
          autoComplete="off"
          className="h-11 w-full rounded-2xl border border-zinc-200 bg-white pl-4 pr-28 text-sm text-zinc-900 placeholder:text-zinc-500 focus:border-rose-500 focus:outline-none dark:border-zinc-800 dark:bg-zinc-950 dark:text-zinc-100 sm:pr-32 sm:text-[15px]"
        />
        <div className="absolute right-1.5 flex items-center gap-1">
          {value && (
            <button
              type="button"
              onClick={() => {
                onClear();
                setPredictions([]);
                setActiveIndex(-1);
                inputRef.current?.focus();
              }}
              aria-label="Clear search"
              className="flex h-8 w-8 items-center justify-center rounded-full text-zinc-400 hover:bg-zinc-100 hover:text-zinc-700 dark:hover:bg-zinc-800 dark:hover:text-zinc-200 transition-colors"
            >
              <X className="h-4 w-4" />
            </button>
          )}
          <button
            type="submit"
            title="Search"
            aria-label="Search"
            className="flex h-8 w-10 items-center justify-center rounded-xl bg-rose-600 text-white hover:bg-rose-500 transition-colors sm:w-11"
          >
            <Search className="h-4 w-4" />
          </button>
          <button
            type="button"
            onClick={() => {
              setOpen(false);
              onOpenVoice();
            }}
            title="Voice search (English / বাংলা)"
            aria-label="Voice search"
            className="flex h-8 w-8 items-center justify-center rounded-xl text-zinc-600 hover:bg-zinc-100 hover:text-rose-600 dark:text-zinc-300 dark:hover:bg-zinc-800 dark:hover:text-rose-400 transition-colors"
          >
            <Mic className="h-4 w-4" />
          </button>
        </div>
      </form>

      {showDropdown && (
        <ul
          role="listbox"
          aria-label="Search suggestions"
          className="absolute left-0 right-0 top-[calc(100%+6px)] z-50 overflow-hidden rounded-2xl border border-zinc-200 bg-white py-1.5 shadow-xl shadow-black/15 dark:border-zinc-800 dark:bg-zinc-950 dark:shadow-black/50"
        >
          {entries.map((entry, idx) => {
            const active = idx === activeIndex;
            return (
              <li
                key={`${entry.kind}-${entry.text}`}
                role="option"
                aria-selected={active}
                className={`flex items-center transition-colors ${
                  active
                    ? 'bg-zinc-100 dark:bg-zinc-900'
                    : 'hover:bg-zinc-100/80 dark:hover:bg-zinc-900/70'
                }`}
              >
                <button
                  type="button"
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={() => commitSearch(entry.text)}
                  className="flex min-h-[42px] flex-1 min-w-0 items-center gap-3 px-3.5 py-2 text-left text-sm"
                >
                  {entry.kind === 'recent' ? (
                    <Clock className="h-4 w-4 shrink-0 text-zinc-400" />
                  ) : (
                    <Search className="h-4 w-4 shrink-0 text-zinc-400" />
                  )}
                  <span className="truncate">
                    {entry.kind === 'predict'
                      ? renderPredictedText(entry.text, value)
                      : entry.text}
                  </span>
                </button>
                <button
                  type="button"
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={() => {
                    onChange(entry.text);
                    inputRef.current?.focus();
                  }}
                  aria-label={`Use suggestion ${entry.text}`}
                  title="Fill in search bar"
                  className="flex h-9 w-9 shrink-0 items-center justify-center mr-1.5 rounded-lg text-zinc-400 hover:bg-zinc-200/70 hover:text-zinc-700 dark:hover:bg-zinc-800 dark:hover:text-zinc-200 transition-colors"
                >
                  <ArrowUpLeft className="h-4 w-4" />
                </button>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
