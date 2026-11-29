import {
  Gift,
  Image as ImageIcon,
  ImagePlus,
  Music,
  Palette,
  RotateCcw,
  Sparkles,
  VolumeX,
} from 'lucide-react';
import { ChangeEvent, useRef } from 'react';
import {
  THEME_LABELS,
  THEME_SWATCHES,
  TreeSnapshot,
} from '../types/christmas';

interface ControlDockProps {
  snapshot: TreeSnapshot;
  isMusicPlaying: boolean;
  onToggleMusic: () => void;
  onOpenAction: () => void;
  onBothHandsOpen: () => void;
  onSelectPhotoUrls: (urls: string[]) => void;
  onReset: () => void;
  onFullReset: () => void;
  onCycleTheme: () => void;
}

export function ControlDock({
  snapshot,
  isMusicPlaying,
  onToggleMusic,
  onOpenAction,
  onBothHandsOpen,
  onSelectPhotoUrls,
  onReset,
  onFullReset,
  onCycleTheme,
}: ControlDockProps) {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const swatch = THEME_SWATCHES[snapshot.theme];
  const themeLabel = THEME_LABELS[snapshot.theme];

  const primaryLabel =
    snapshot.stage === 'idle'
      ? 'Expand'
      : snapshot.stage === 'lit'
        ? 'Gift Box'
        : snapshot.stage === 'gift'
          ? 'Open Photo'
          : 'Photo Open';

  const handlePrimaryClick = () => {
    if (snapshot.stage === 'gift' || snapshot.stage === 'photo') {
      onBothHandsOpen();
    } else {
      onOpenAction();
    }
  };

  const handleFileChange = (e: ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files ?? []).slice(0, 5);
    if (files.length === 0) return;
    const urls = files.map((file) => URL.createObjectURL(file));
    onSelectPhotoUrls(urls);
    e.target.value = '';
  };

  return (
    <div className="pointer-events-auto flex max-w-full flex-col items-center gap-1">
      <div className="flex flex-wrap items-center justify-center gap-1 rounded-lg border border-white/14 bg-[#071936]/92 p-1 shadow-md shadow-black/40">
        <button
          type="button"
          onClick={handlePrimaryClick}
          aria-pressed={snapshot.stage !== 'idle'}
          className={`inline-flex h-7 items-center gap-1 rounded-md px-2 sm:px-2.5 text-[11px] font-medium leading-none whitespace-nowrap shrink-0 transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#f0c06c] cursor-pointer ${
            snapshot.stage !== 'idle'
              ? 'bg-[#f0c06c]/20 text-[#f7d894] border border-[#f0c06c]/40'
              : 'text-slate-100 hover:bg-white/10 border border-transparent'
          }`}
        >
          {snapshot.stage === 'idle' ? (
            <Sparkles className="h-3 w-3 shrink-0" aria-hidden="true" />
          ) : snapshot.stage === 'lit' ? (
            <Gift className="h-3 w-3 shrink-0" aria-hidden="true" />
          ) : (
            <ImageIcon className="h-3 w-3 shrink-0" aria-hidden="true" />
          )}
          <span>{primaryLabel}</span>
        </button>

        <button
          type="button"
          onClick={() => fileInputRef.current?.click()}
          className={`inline-flex h-7 items-center gap-1 rounded-md border px-2 sm:px-2.5 text-[11px] font-medium leading-none whitespace-nowrap shrink-0 transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#f0c06c] cursor-pointer ${
            snapshot.hasCustomPhoto
              ? 'border-[#f0c06c]/35 bg-[#f0c06c]/14 text-[#f7d894] hover:bg-[#f0c06c]/22'
              : 'border-transparent text-slate-100 hover:bg-white/10'
          }`}
        >
          <ImagePlus className="h-3 w-3 shrink-0" aria-hidden="true" />
          <span>{snapshot.hasCustomPhoto ? 'Change Photos' : 'Add Photos'}</span>
        </button>
        <input
          ref={fileInputRef}
          type="file"
          accept="image/*"
          multiple
          onChange={handleFileChange}
          className="hidden"
          aria-label="Choose up to 5 holiday memory photos"
        />

        <button
          type="button"
          onClick={onReset}
          className="inline-flex h-7 items-center gap-1 rounded-md border border-transparent px-2 sm:px-2.5 text-[11px] font-medium leading-none text-slate-100 whitespace-nowrap shrink-0 transition-colors hover:bg-white/10 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#f0c06c] cursor-pointer"
        >
          <RotateCcw className="h-3 w-3 shrink-0" aria-hidden="true" />
          <span>Reset</span>
        </button>

        <button
          type="button"
          onClick={onCycleTheme}
          className="inline-flex h-7 items-center gap-1.5 rounded-md border border-transparent px-2 sm:px-2.5 text-[11px] font-medium leading-none text-slate-100 whitespace-nowrap shrink-0 transition-colors hover:bg-white/10 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#f0c06c] cursor-pointer"
        >
          <span
            className="h-2 w-2 rounded-full shrink-0 border border-white/30"
            style={{ backgroundColor: swatch.primary }}
            aria-hidden="true"
          />
          <Palette className="h-3 w-3 shrink-0 text-slate-300" aria-hidden="true" />
          <span>Theme</span>
        </button>

        <button
          type="button"
          data-music-toggle="true"
          onClick={onToggleMusic}
          aria-pressed={isMusicPlaying}
          className={`inline-flex h-7 items-center gap-1 rounded-md border px-2 sm:px-2.5 text-[11px] font-medium leading-none whitespace-nowrap shrink-0 transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#f0c06c] cursor-pointer ${
            isMusicPlaying
              ? 'border-[#f0c06c]/40 bg-[#f0c06c]/18 text-[#f7d894]'
              : 'border-transparent text-slate-200 hover:bg-white/10'
          }`}
        >
          {isMusicPlaying ? (
            <Music className="h-3 w-3 shrink-0" aria-hidden="true" />
          ) : (
            <VolumeX className="h-3 w-3 shrink-0 text-slate-400" aria-hidden="true" />
          )}
          <span>Music</span>
        </button>
      </div>

      <div className="flex items-center gap-1.5 text-[10px] text-slate-400 whitespace-nowrap">
        <span>{themeLabel}</span>
        {snapshot.theme !== 'green' ? (
          <>
            <span aria-hidden="true">·</span>
            <button
              type="button"
              onClick={onFullReset}
              className="text-[#f5d287] hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#f0c06c] cursor-pointer"
            >
              Reset to Green
            </button>
          </>
        ) : null}
        <span aria-hidden="true">·</span>
        <span>Drag to rotate</span>
      </div>
    </div>
  );
}
