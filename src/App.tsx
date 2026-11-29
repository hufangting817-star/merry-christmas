import { useCallback, useEffect, useRef, useState } from 'react';
import { ControlDock } from './components/ControlDock';
import { GestureCameraDock } from './components/GestureCameraDock';
import { ParticleTreeCanvas } from './components/ParticleTreeCanvas';
import { ChristmasPianoPlayer } from './lib/christmasMusic';
import { ChristmasTreeEngine } from './lib/particleTree';
import { TreeSnapshot, TreeStage } from './types/christmas';

const INITIAL_SNAPSHOT: TreeSnapshot = {
  theme: 'green',
  stage: 'idle',
  isExpanded: false,
  rotationDeg: 0,
  hasCustomPhoto: false,
};

export default function App() {
  const engineRef = useRef<ChristmasTreeEngine | null>(null);
  const photoObjectUrlsRef = useRef<string[]>([]);
  const musicPlayerRef = useRef<ChristmasPianoPlayer | null>(null);
  const userPausedMusicRef = useRef(false);
  const [snapshot, setSnapshot] = useState<TreeSnapshot>(INITIAL_SNAPSHOT);
  const [isMusicPlaying, setIsMusicPlaying] = useState(false);

  useEffect(() => {
    const player = new ChristmasPianoPlayer((playing) => {
      setIsMusicPlaying(playing);
    });
    musicPlayerRef.current = player;

    const unlockAndPlay = (e: Event) => {
      const target = e.target as HTMLElement | null;
      if (target?.closest?.('[data-music-toggle]')) return;
      if (userPausedMusicRef.current || player.getIsPlaying()) return;
      void player.start().then((started) => {
        if (started) {
          window.removeEventListener('pointerdown', unlockAndPlay);
          window.removeEventListener('keydown', unlockAndPlay);
        }
      });
    };

    window.addEventListener('pointerdown', unlockAndPlay, { passive: true });
    window.addEventListener('keydown', unlockAndPlay, { passive: true });

    return () => {
      window.removeEventListener('pointerdown', unlockAndPlay);
      window.removeEventListener('keydown', unlockAndPlay);
      player.dispose();
      musicPlayerRef.current = null;
      for (const url of photoObjectUrlsRef.current) {
        URL.revokeObjectURL(url);
      }
      photoObjectUrlsRef.current = [];
    };
  }, []);

  const handleToggleMusic = useCallback(() => {
    const player = musicPlayerRef.current;
    if (!player) return;
    if (player.getIsPlaying()) {
      userPausedMusicRef.current = true;
      player.stop();
    } else {
      userPausedMusicRef.current = false;
      void player.start();
    }
  }, []);

  const handleEngineReady = useCallback((engine: ChristmasTreeEngine | null) => {
    engineRef.current = engine;
  }, []);

  const handleSnapshot = useCallback((next: TreeSnapshot) => {
    setSnapshot((prev) => {
      if (
        prev.theme === next.theme &&
        prev.stage === next.stage &&
        prev.isExpanded === next.isExpanded &&
        prev.rotationDeg === next.rotationDeg &&
        prev.hasCustomPhoto === next.hasCustomPhoto
      ) {
        return prev;
      }
      return next;
    });
  }, []);

  const handleOpenAction = useCallback((): TreeStage => {
    return engineRef.current?.triggerOpenAction() ?? 'idle';
  }, []);

  const handleBothHandsOpen = useCallback((): TreeStage => {
    return engineRef.current?.triggerBothHandsOpen() ?? 'photo';
  }, []);

  const handleSelectPhotoUrls = useCallback((urls: string[]) => {
    const blobs = urls.filter((u) => u.startsWith('blob:'));
    if (urls.length > 1) {
      for (const oldUrl of photoObjectUrlsRef.current) {
        if (!blobs.includes(oldUrl)) {
          URL.revokeObjectURL(oldUrl);
        }
      }
      photoObjectUrlsRef.current = blobs;
    } else if (blobs.length === 1) {
      photoObjectUrlsRef.current.push(blobs[0]);
      while (photoObjectUrlsRef.current.length > 10) {
        const evicted = photoObjectUrlsRef.current.shift();
        if (evicted) URL.revokeObjectURL(evicted);
      }
    }
    engineRef.current?.setCustomPhotoUrls(urls);
  }, []);

  const handleReset = useCallback(() => {
    engineRef.current?.reset(false);
  }, []);

  const handleFullReset = useCallback(() => {
    engineRef.current?.reset(true);
  }, []);

  const handleCycleTheme = useCallback(() => {
    engineRef.current?.cycleTheme();
  }, []);

  const handleRotateTarget = useCallback((angleRad: number) => {
    engineRef.current?.setTargetRotationY(angleRad);
  }, []);

  const getCurrentRotationY = useCallback(() => {
    return engineRef.current?.getRotationY() ?? 0;
  }, []);

  return (
    <main className="relative h-screen w-screen overflow-hidden bg-[#021026]">
      {/* Full-bleed 3D particle Christmas tree */}
      <ParticleTreeCanvas
        onEngineReady={handleEngineReady}
        onSnapshot={handleSnapshot}
      />

      {/* Fixed top-center vintage script heading */}
      <header className="pointer-events-none absolute inset-x-0 top-0 z-10 flex justify-center pt-3 sm:pt-4 px-4">
        <h1
          className="font-christmas-script text-center font-bold tracking-wide text-[#f0c06c] drop-shadow-[0_2px_10px_rgba(240,192,108,0.18)]"
          style={{
            fontSize: 'clamp(2.25rem, 4.6vw, 3.8rem)',
            lineHeight: 1.04,
            textWrap: 'balance',
          }}
        >
          Merry Christmas
        </h1>
      </header>

      {/* Responsive bottom controls: stacked centered on mobile so Gestures is never clipped, aligned bottom bar on desktop */}
      <div className="pointer-events-none fixed inset-x-0 bottom-0 z-20 flex flex-col items-center gap-1.5 px-2 pb-[max(0.625rem,env(safe-area-inset-bottom))] md:block md:p-0">
        <div className="order-1 md:fixed md:bottom-[26px] md:right-3">
          <GestureCameraDock
            onOpenPalm={handleOpenAction}
            onBothHandsOpen={handleBothHandsOpen}
            onFist={handleReset}
            onBothHandsFist={handleFullReset}
            onPinch={handleCycleTheme}
            onRotateTarget={handleRotateTarget}
            getCurrentRotationY={getCurrentRotationY}
          />
        </div>

        <div className="order-2 w-full flex justify-center md:w-auto md:fixed md:bottom-2.5 md:left-1/2 md:-translate-x-1/2">
          <ControlDock
            snapshot={snapshot}
            isMusicPlaying={isMusicPlaying}
            onToggleMusic={handleToggleMusic}
            onOpenAction={handleOpenAction}
            onBothHandsOpen={handleBothHandsOpen}
            onSelectPhotoUrls={handleSelectPhotoUrls}
            onReset={handleReset}
            onFullReset={handleFullReset}
            onCycleTheme={handleCycleTheme}
          />
        </div>
      </div>
    </main>
  );
}
