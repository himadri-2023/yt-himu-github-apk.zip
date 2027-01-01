import { useEffect, useMemo, useState } from 'react';
import { Check, Download, Info, Loader2, Music, Play, Search, X } from 'lucide-react';
import type { DownloadRecord, MediaCard, MediaDetail, MediaStreamFile } from '../types/media';
import { buildSafeFileName } from '../utils/format';

interface DownloadSheetProps {
  open: boolean;
  item: MediaCard | null;
  detail: MediaDetail | null;
  isLoading: boolean;
  onClose: () => void;
  onRecordDownload: (record: DownloadRecord) => void;
  onSearchManually?: (query: string) => void;
}

function cleanArchiveQuery(rawTitle: string): string {
  return rawTitle
    .replace(/[\(\[\{][^\)\]\}]*[\)\]\}]/g, ' ')
    .replace(/\b(official|music|video|audio|lyrical|lyrics|full|song|hd|4k|8k|ft\.?|feat\.?)\b/gi, ' ')
    .split(/[|•—–]/)[0]
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 70);
}

function formatCompactSize(bytes: number): string {
  if (!bytes || bytes <= 0) return '---';
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)}KB`;
  if (bytes < 1024 * 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(2)}MB`;
  return `${(bytes / (1024 * 1024 * 1024)).toFixed(2)}GB`;
}

function parseBitrateNumber(bitrate: string, file?: MediaStreamFile): number {
  const m = bitrate.match(/(\d+)/);
  if (m) return Number(m[1]);
  if (file && file.durationSec > 0 && file.sizeBytes > 0) {
    const kbps = Math.round((file.sizeBytes * 8) / file.durationSec / 1000);
    if (kbps >= 24 && kbps <= 1500) return kbps;
  }
  return 0;
}

function formatAudioOptionTitle(file: MediaStreamFile): { main: string; extLabel: string } {
  const extUpper = (file.ext || 'mp3').toUpperCase();
  const br = parseBitrateNumber(file.bitrate, file);
  if (br > 0) {
    return { main: `${br}K`, extLabel: `(${extUpper})` };
  }
  const lowerFmt = file.format.toLowerCase();
  if (lowerFmt.includes('flac')) return { main: 'LOSSLESS', extLabel: `(${extUpper})` };
  if (lowerFmt.includes('vbr')) return { main: 'Standard', extLabel: `(${extUpper})` };
  if (file.isOriginal) return { main: 'Original', extLabel: `(${extUpper})` };
  return { main: 'Audio', extLabel: `(${extUpper})` };
}

function formatVideoOptionTitle(file: MediaStreamFile): { main: string; extLabel: string } {
  const extUpper =
    file.ext.toLowerCase() === 'webm' ? 'WebM' : (file.ext || 'mp4').toUpperCase();
  const h = file.height || 0;
  const w = file.width || 0;
  if (h >= 2160 || w >= 3840) return { main: '4K HD', extLabel: `(${extUpper})` };
  if (h >= 1440 || w >= 2048) return { main: '2K HD', extLabel: `(${extUpper})` };
  if (h >= 1080 || w >= 1920) return { main: '1080P HD', extLabel: `(${extUpper})` };
  if (h >= 720 || w >= 1280) return { main: '720P HD', extLabel: `(${extUpper})` };
  if (h >= 480 || w >= 854) return { main: '480P', extLabel: `(${extUpper})` };
  if (h >= 360 || w >= 640) return { main: '360P', extLabel: `(${extUpper})` };
  if (h >= 240 || w >= 426) return { main: '240P', extLabel: `(${extUpper})` };
  if (h > 0) return { main: `${h}P`, extLabel: `(${extUpper})` };
  if (file.isOriginal) return { main: 'Original', extLabel: `(${extUpper})` };
  return { main: 'SD', extLabel: `(${extUpper})` };
}

function isIsolatedStemFile(file: MediaStreamFile): boolean {
  return /[-_](lfe|ls|rs|center|left|right|c|l|r)(?:[._-]|$)/i.test(file.name) &&
    /5\.1|surround|stem|dvd/i.test(file.name);
}

function buildCleanAudioOptions(files: MediaStreamFile[], maxOptions = 4): MediaStreamFile[] {
  if (files.length === 0) return [];
  // Prefer full stereo/mix tracks over isolated 5.1 channel stems when available
  const nonStems = files.filter((f) => !isIsolatedStemFile(f));
  const pool = nonStems.length > 0 ? nonStems : files;
  const buckets = new Map<string, MediaStreamFile>();

  for (const file of pool) {
    const ext = (file.ext || 'mp3').toLowerCase();
    const br = parseBitrateNumber(file.bitrate, file);
    const bucketLabel =
      br >= 224 ? '256' : br >= 160 ? '192' : br >= 96 ? '128' : br > 0 ? '48' : file.format.toLowerCase().includes('vbr') ? 'vbr' : 'orig';
    const key = `${ext}:${bucketLabel}`;

    const existing = buckets.get(key);
    if (!existing) {
      buckets.set(key, file);
    } else if (
      (file.isOriginal && !existing.isOriginal) ||
      (file.isOriginal === existing.isOriginal && file.sizeBytes > existing.sizeBytes)
    ) {
      buckets.set(key, file);
    }
  }

  return Array.from(buckets.values())
    .sort((a, b) => {
      const aScore = a.ext === 'mp3' ? 0 : a.ext === 'm4a' ? 1 : 2;
      const bScore = b.ext === 'mp3' ? 0 : b.ext === 'm4a' ? 1 : 2;
      if (aScore !== bScore) return aScore - bScore;
      const aBr = parseBitrateNumber(a.bitrate, a);
      const bBr = parseBitrateNumber(b.bitrate, b);
      if (aBr !== bBr) return aBr - bBr;
      return a.sizeBytes - b.sizeBytes;
    })
    .slice(0, maxOptions);
}

function buildCleanVideoOptions(files: MediaStreamFile[], maxOptions = 8): MediaStreamFile[] {
  if (files.length === 0) return [];
  const buckets = new Map<string, MediaStreamFile>();

  for (const file of files) {
    const labelInfo = formatVideoOptionTitle(file);
    const key = `${labelInfo.main}:${labelInfo.extLabel}`;
    const existing = buckets.get(key);
    if (!existing) {
      buckets.set(key, file);
    } else if (
      (file.isOriginal && !existing.isOriginal) ||
      (file.isOriginal === existing.isOriginal && file.sizeBytes > existing.sizeBytes)
    ) {
      buckets.set(key, file);
    }
  }

  return Array.from(buckets.values())
    .sort((a, b) => {
      const aRank = Math.max(a.height || 0, Math.round((a.width || 0) * 0.5625));
      const bRank = Math.max(b.height || 0, Math.round((b.width || 0) * 0.5625));
      if (aRank !== bRank) return aRank - bRank;
      const aMp4 = a.ext === 'mp4' ? 0 : 1;
      const bMp4 = b.ext === 'mp4' ? 0 : 1;
      if (aMp4 !== bMp4) return aMp4 - bMp4;
      return a.sizeBytes - b.sizeBytes;
    })
    .slice(0, maxOptions);
}

export function DownloadSheet({
  open,
  item,
  detail,
  isLoading,
  onClose,
  onRecordDownload,
  onSearchManually,
}: DownloadSheetProps) {
  const [selectedName, setSelectedName] = useState<string | null>(null);
  const [started, setStarted] = useState(false);

  const [videoMatches, setVideoMatches] = useState<MediaCard[]>([]);
  const [selectedMatchId, setSelectedMatchId] = useState<string | null>(null);
  const [matchVideoDetail, setMatchVideoDetail] = useState<MediaDetail | null>(null);
  const [matchAudioDetail, setMatchAudioDetail] = useState<MediaDetail | null>(null);
  const [matchSearching, setMatchSearching] = useState(false);
  const [matchDetailLoading, setMatchDetailLoading] = useState(false);
  const [matchError, setMatchError] = useState('');

  const isYouTube = item?.source === 'youtube';
  const isLocal = item?.source === 'local' || item?.source === 'url';

  useEffect(() => {
    if (!open) {
      setStarted(false);
      return;
    }
    if (!item || !isYouTube) {
      setVideoMatches([]);
      setSelectedMatchId(null);
      setMatchVideoDetail(null);
      setMatchAudioDetail(null);
      setMatchSearching(false);
      setMatchDetailLoading(false);
      setMatchError('');
      return;
    }

    let cancelled = false;
    const cleaned = cleanArchiveQuery(item.title) || item.title.slice(0, 60);
    const shortWords = cleaned.split(/\s+/).filter(Boolean);
    const shortFallback = shortWords.length > 2 ? shortWords.slice(0, 2).join(' ') : '';

    setMatchSearching(true);
    setMatchError('');
    setVideoMatches([]);
    setSelectedMatchId(null);
    setMatchVideoDetail(null);
    setMatchAudioDetail(null);
    setSelectedName(null);

    Promise.all([
      fetch(`/api/search?q=${encodeURIComponent(cleaned)}&source=archive&type=video&rows=6`)
        .then((r) => (r.ok ? r.json() : { items: [] }))
        .catch(() => ({ items: [] })),
      fetch(`/api/search?q=${encodeURIComponent(cleaned)}&source=archive&type=audio&rows=4`)
        .then((r) => (r.ok ? r.json() : { items: [] }))
        .catch(() => ({ items: [] })),
    ])
      .then(async ([vData, aData]: [{ items?: MediaCard[] }, { items?: MediaCard[] }]) => {
        if (cancelled) return;
        let vItems = (vData.items || []).filter((x) => x.source === 'archive');
        const aItems = (aData.items || []).filter((x) => x.source === 'archive');

        if (vItems.length === 0 && shortFallback) {
          try {
            const fbRes = await fetch(
              `/api/search?q=${encodeURIComponent(shortFallback)}&source=archive&type=video&rows=6`
            );
            if (fbRes.ok && !cancelled) {
              const fbData = (await fbRes.json()) as { items?: MediaCard[] };
              vItems = (fbData.items || []).filter((x) => x.source === 'archive');
            }
          } catch {
            // ignore fallback fetch error
          }
        }
        if (cancelled) return;

        const combined = [...vItems, ...aItems.filter((a) => !vItems.some((v) => v.id === a.id))];
        setVideoMatches(combined);

        if (combined.length === 0) {
          setMatchError('No downloadable open-archive MP3/MP4 copy matched this title.');
          return;
        }

        setSelectedMatchId(combined[0].id);

        if (vItems.length > 0 && aItems.length > 0) {
          fetch(`/api/media/${encodeURIComponent(aItems[0].id)}`)
            .then((r) => (r.ok ? r.json() : null))
            .then((ad: MediaDetail | null) => {
              if (!cancelled && ad) setMatchAudioDetail(ad);
            })
            .catch(() => undefined);
        }
      })
      .finally(() => {
        if (!cancelled) setMatchSearching(false);
      });

    return () => {
      cancelled = true;
    };
  }, [open, item?.id, isYouTube]);

  useEffect(() => {
    if (!open || !isYouTube || !selectedMatchId) return;
    let cancelled = false;
    setMatchDetailLoading(true);
    setMatchVideoDetail(null);
    setSelectedName(null);

    fetch(`/api/media/${encodeURIComponent(selectedMatchId)}`)
      .then((res) => (res.ok ? res.json() : Promise.reject(new Error('Failed'))))
      .then((data: MediaDetail) => {
        if (!cancelled) {
          setMatchVideoDetail(data);
        }
      })
      .catch(() => {
        if (!cancelled) setMatchVideoDetail(null);
      })
      .finally(() => {
        if (!cancelled) setMatchDetailLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [open, isYouTube, selectedMatchId]);

  const activeLoading = isYouTube ? matchSearching || matchDetailLoading : isLoading;
  const activeMetaItem = useMemo(() => {
    if (isYouTube && selectedMatchId) {
      return videoMatches.find((m) => m.id === selectedMatchId) || item;
    }
    return item;
  }, [isYouTube, selectedMatchId, videoMatches, item]);

  const videoOptions = useMemo(() => {
    const raw = isYouTube ? matchVideoDetail?.videoFiles || [] : detail?.videoFiles || [];
    return buildCleanVideoOptions(raw, 8);
  }, [isYouTube, matchVideoDetail, detail]);

  const audioOptions = useMemo(() => {
    if (isYouTube) {
      const fromPrimary = matchVideoDetail?.audioFiles || [];
      const fromBackup = matchAudioDetail?.audioFiles || [];
      return buildCleanAudioOptions(fromPrimary.length > 0 ? fromPrimary : fromBackup, 4);
    }
    return buildCleanAudioOptions(detail?.audioFiles || [], 4);
  }, [isYouTube, matchVideoDetail, matchAudioDetail, detail]);

  useEffect(() => {
    if (videoOptions.length > 0) {
      const preferred =
        videoOptions.find((v) => v.height >= 360 && v.height <= 480 && v.ext === 'mp4') ||
        videoOptions.find((v) => v.ext === 'mp4') ||
        videoOptions[0];
      setSelectedName(preferred.name);
      return;
    }
    if (audioOptions.length > 0) {
      const preferredAudio =
        audioOptions.find((a) => a.ext === 'mp3' && parseBitrateNumber(a.bitrate, a) >= 128) ||
        audioOptions[audioOptions.length - 1];
      setSelectedName(preferredAudio.name);
      return;
    }
    setSelectedName(null);
  }, [videoOptions, audioOptions]);

  const selectedFile = useMemo(() => {
    if (!selectedName) return null;
    return (
      videoOptions.find((v) => v.name === selectedName) ||
      audioOptions.find((a) => a.name === selectedName) ||
      null
    );
  }, [selectedName, videoOptions, audioOptions]);

  if (!open || !item) return null;

  const triggerSelectedDownload = () => {
    if (isLocal) {
      if (!item.directUrl) return;
      const ext = item.mediaType === 'audio' ? 'mp3' : 'mp4';
      const safeName = buildSafeFileName(item.title, ext);
      const link = document.createElement('a');
      link.href = item.directUrl;
      link.download = safeName;
      document.body.appendChild(link);
      link.click();
      link.remove();

      setStarted(true);
      window.setTimeout(() => setStarted(false), 2400);

      onRecordDownload({
        id: `${item.id}-direct-${Date.now()}`,
        mediaId: item.id,
        title: item.title,
        creator: item.creator,
        thumbnail: item.thumbnail,
        fileName: safeName,
        label: item.mediaType === 'audio' ? 'Original Audio' : 'Original Video',
        kind: item.mediaType,
        ext,
        sizeBytes: item.fileSize || 0,
        downloadUrl: item.directUrl,
        downloadedAt: Date.now(),
      });
      return;
    }

    if (!selectedFile) return;
    const targetItem = activeMetaItem || item;
    const ext = selectedFile.ext || (selectedFile.kind === 'audio' ? 'mp3' : 'mp4');
    const safeName = buildSafeFileName(targetItem.title, ext);
    const link = document.createElement('a');
    link.href = selectedFile.downloadUrl;
    link.download = safeName;
    link.rel = 'noopener';
    document.body.appendChild(link);
    link.click();
    window.setTimeout(() => link.remove(), 1200);

    setStarted(true);
    window.setTimeout(() => setStarted(false), 2400);

    onRecordDownload({
      id: `${targetItem.id}-${selectedFile.name}-${Date.now()}`,
      mediaId: targetItem.id,
      title: targetItem.title,
      creator: targetItem.creator,
      thumbnail: targetItem.thumbnail,
      fileName: safeName,
      label: selectedFile.label,
      kind: selectedFile.kind,
      ext,
      sizeBytes: selectedFile.sizeBytes,
      downloadUrl: selectedFile.downloadUrl,
      downloadedAt: Date.now(),
    });
  };

  const canDownload = isLocal ? Boolean(item.directUrl) : Boolean(selectedFile);

  const renderRadioOption = (
    file: MediaStreamFile,
    info: { main: string; extLabel: string }
  ) => {
    const isSelected = selectedName === file.name;
    return (
      <button
        key={file.name}
        type="button"
        role="radio"
        aria-checked={isSelected}
        onClick={() => setSelectedName(file.name)}
        className="flex items-start gap-2.5 -m-1 rounded-xl p-1 text-left transition-colors hover:bg-zinc-50 dark:hover:bg-zinc-800/60"
      >
        <span
          className={`mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full border-2 transition-colors ${
            isSelected ? 'border-[#e62129]' : 'border-zinc-300 dark:border-zinc-600'
          }`}
        >
          {isSelected && <span className="h-2.5 w-2.5 rounded-full bg-[#e62129]" />}
        </span>
        <span className="min-w-0">
          <span
            className={`block truncate text-[15px] leading-tight ${
              isSelected
                ? 'font-bold text-[#e62129]'
                : 'font-semibold text-zinc-800 dark:text-zinc-100'
            }`}
          >
            {info.main}{' '}
            <span
              className={`font-normal ${
                isSelected ? 'text-[#e62129]/90' : 'text-zinc-500 dark:text-zinc-400'
              }`}
            >
              {info.extLabel}
            </span>
          </span>
          <span
            className={`mt-0.5 block text-xs font-mono-nums ${
              isSelected ? 'text-[#e62129]/85' : 'text-zinc-500 dark:text-zinc-400'
            }`}
          >
            {file.kind === 'video' && file.width > 0 && file.height > 0
              ? `${file.width}×${file.height} · ${formatCompactSize(file.sizeBytes)}`
              : formatCompactSize(file.sizeBytes)}
          </span>
        </span>
      </button>
    );
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-black/60 backdrop-blur-sm sm:items-center sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-label="Download quality selector"
      onClick={onClose}
    >
      <div
        className="flex max-h-[88vh] w-full max-w-[420px] flex-col gap-4 p-3 pb-safe sm:p-0"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Main rounded white/dark quality card matching screenshot layout: Music on top, Video below */}
        <div className="flex flex-1 min-h-0 flex-col overflow-hidden rounded-[26px] border border-zinc-200 bg-white shadow-2xl dark:border-zinc-800 dark:bg-zinc-900">
          <div className="flex items-center justify-between gap-3 px-5 pt-4 pb-2">
            <p className="truncate text-xs font-medium text-zinc-500 dark:text-zinc-400">
              {item.title}
            </p>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close download sheet"
              className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-zinc-400 hover:bg-zinc-100 hover:text-zinc-800 dark:hover:bg-zinc-800 dark:hover:text-white"
            >
              <X className="h-4 w-4" />
            </button>
          </div>

          <div className="flex-1 overflow-y-auto px-5 pb-6 pt-1 kino-scroll space-y-6">
            {isLocal ? (
              <section>
                <div className="mb-3.5 flex items-center gap-2.5">
                  <span className="flex h-7 w-7 items-center justify-center rounded-full bg-[#ff4b4b] text-white">
                    {item.mediaType === 'audio' ? (
                      <Music className="h-3.5 w-3.5" />
                    ) : (
                      <Play className="h-3.5 w-3.5 fill-current ml-0.5" />
                    )}
                  </span>
                  <h3 className="text-lg font-bold text-zinc-900 dark:text-white">
                    {item.mediaType === 'audio' ? 'Music' : 'Video'}
                  </h3>
                </div>
                <div className="flex items-start gap-2.5">
                  <span className="mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full border-2 border-[#e62129]">
                    <span className="h-2.5 w-2.5 rounded-full bg-[#e62129]" />
                  </span>
                  <div>
                    <p className="text-[15px] font-bold text-[#e62129]">
                      Original ({item.mediaType === 'audio' ? 'MP3' : 'MP4'})
                    </p>
                    <p className="text-xs text-[#e62129]/85 font-mono-nums">
                      {formatCompactSize(item.fileSize || 0)}
                    </p>
                  </div>
                </div>
              </section>
            ) : activeLoading ? (
              <div className="flex flex-col items-center justify-center py-14 text-zinc-500 dark:text-zinc-400">
                <Loader2 className="h-6 w-6 animate-spin text-[#ff4747]" />
                <p className="mt-3 text-sm">
                  {matchSearching ? 'Checking MP3 & MP4 qualities…' : 'Loading formats…'}
                </p>
              </div>
            ) : isYouTube && matchError ? (
              <div className="py-6 text-center">
                <Info className="mx-auto h-6 w-6 text-zinc-400" />
                <p className="mt-2 text-sm font-medium text-zinc-900 dark:text-white">
                  {matchError}
                </p>
                <p className="mt-1 text-xs text-zinc-500 dark:text-zinc-400">
                  Direct YouTube download is not supported. Search a shorter title or paste a direct link in My Files.
                </p>
                {onSearchManually && (
                  <button
                    type="button"
                    onClick={() => {
                      const q = cleanArchiveQuery(item.title) || item.title;
                      onClose();
                      onSearchManually(q);
                    }}
                    className="mt-4 inline-flex min-h-[40px] items-center gap-2 rounded-full bg-[#ff4747] px-5 text-xs font-bold text-white hover:bg-[#f03838] transition-colors"
                  >
                    <Search className="h-3.5 w-3.5" />
                    Search Catalog
                  </button>
                )}
              </div>
            ) : (
              <>
                {/* Always Top: ♪ Music (MP3 / M4A) */}
                <section>
                  <div className="mb-3.5 flex items-center gap-2.5">
                    <span className="flex h-7 w-7 items-center justify-center rounded-full bg-[#ff4b4b] text-white shadow-sm">
                      <Music className="h-3.5 w-3.5" />
                    </span>
                    <h3 className="text-[19px] font-bold tracking-tight text-zinc-900 dark:text-white">
                      Music
                    </h3>
                  </div>

                  {audioOptions.length > 0 ? (
                    <div className="grid grid-cols-2 gap-x-4 gap-y-4">
                      {audioOptions.map((file) =>
                        renderRadioOption(file, formatAudioOptionTitle(file))
                      )}
                    </div>
                  ) : (
                    <p className="text-xs text-zinc-500 dark:text-zinc-400">
                      No separate MP3 file provided by this source.
                    </p>
                  )}
                </section>

                {/* Always Below: ▶ Video (MP4 / WebM) */}
                <section>
                  <div className="mb-3.5 flex items-center gap-2.5">
                    <span className="flex h-6 w-8 items-center justify-center rounded-md bg-[#ff3b30] text-white shadow-sm">
                      <Play className="h-3 w-3 fill-current ml-0.5" />
                    </span>
                    <h3 className="text-[19px] font-bold tracking-tight text-zinc-900 dark:text-white">
                      Video
                    </h3>
                  </div>

                  {videoOptions.length > 0 ? (
                    <div className="grid grid-cols-2 gap-x-4 gap-y-4">
                      {videoOptions.map((file) =>
                        renderRadioOption(file, formatVideoOptionTitle(file))
                      )}
                    </div>
                  ) : (
                    <p className="text-xs text-zinc-500 dark:text-zinc-400">
                      No open-archive MP4 video available for this item.
                      {isYouTube ? ' Direct YouTube MP4 download is not supported.' : ''}
                    </p>
                  )}
                </section>

                {/* Subtle source switcher kept BELOW Video so Music + Video always stay right at the top */}
                {isYouTube && videoMatches.length > 1 && (
                  <div className="border-t border-zinc-100 pt-3 dark:border-zinc-800">
                    <p className="mb-1.5 text-[11px] text-zinc-400 dark:text-zinc-500">
                      Open-archive copies:
                    </p>
                    <div className="flex gap-1.5 overflow-x-auto no-scrollbar">
                      {videoMatches.slice(0, 5).map((m) => {
                        const isPicked = selectedMatchId === m.id;
                        return (
                          <button
                            key={m.id}
                            type="button"
                            onClick={() => setSelectedMatchId(m.id)}
                            className={`max-w-[165px] shrink-0 truncate rounded-lg border px-2.5 py-1 text-[11px] font-medium transition-colors ${
                              isPicked
                                ? 'border-[#e62129] bg-[#e62129]/10 text-[#e62129]'
                                : 'border-zinc-200 text-zinc-600 hover:border-zinc-400 dark:border-zinc-700 dark:text-zinc-300'
                            }`}
                          >
                            {m.mediaType === 'video' ? 'MP4 · ' : 'MP3 · '}
                            {m.title}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                )}
              </>
            )}
          </div>
        </div>

        {/* Floating Full-Width Red Pill DOWNLOAD Button (exact screenshot aesthetic) */}
        {(canDownload || started) && (
          <div className="flex shrink-0 flex-col items-center gap-2">
            <button
              type="button"
              onClick={triggerSelectedDownload}
              disabled={!canDownload}
              className={`flex h-14 w-full items-center justify-center gap-2.5 rounded-full text-base font-bold tracking-wider text-white shadow-xl transition-all active:scale-[0.99] ${
                started
                  ? 'bg-emerald-600 shadow-emerald-600/30'
                  : 'bg-[#ff4747] hover:bg-[#f03838] shadow-red-500/30'
              }`}
            >
              <span className="flex h-6 w-6 items-center justify-center rounded-full bg-white text-[#ff4747]">
                {started ? (
                  <Check className="h-3.5 w-3.5 text-emerald-600" />
                ) : (
                  <Download className="h-3.5 w-3.5" />
                )}
              </span>
              <span>{started ? 'DOWNLOADING…' : 'DOWNLOAD'}</span>
            </button>
            {!isLocal && selectedFile?.streamUrl && (
              <a
                href={selectedFile.streamUrl}
                target="_blank"
                rel="noopener noreferrer"
                referrerPolicy="no-referrer"
                className="text-xs font-medium text-white/85 underline underline-offset-2 hover:text-white transition-colors"
              >
                File cut short? Open direct full-size link
              </a>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
