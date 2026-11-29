import { useEffect, useRef, useState } from 'react';
import {
  ChristmasTreeEngine,
  ParticleVisualConfig,
} from '../lib/particleTree';
import { TreeSnapshot } from '../types/christmas';

const TREE_VISUAL_CONFIG: ParticleVisualConfig = {
  bloomStrength: 0.42,
  bloomRadius: 0.42,
  bloomThreshold: 0.56,
  dofFocusOffset: -0.45,
  dofMaxBlurScale: 0.22,
};

interface ParticleTreeCanvasProps {
  onEngineReady: (engine: ChristmasTreeEngine | null) => void;
  onSnapshot: (snapshot: TreeSnapshot) => void;
}

export function ParticleTreeCanvas({
  onEngineReady,
  onSnapshot,
}: ParticleTreeCanvasProps) {
  const mountRef = useRef<HTMLDivElement | null>(null);
  const engineRef = useRef<ChristmasTreeEngine | null>(null);
  const onEngineReadyRef = useRef(onEngineReady);
  const onSnapshotRef = useRef(onSnapshot);

  const [contextLost, setContextLost] = useState(false);
  const [webglError, setWebglError] = useState(false);

  // Keep latest callbacks in refs so canvas mount never re-runs
  onEngineReadyRef.current = onEngineReady;
  onSnapshotRef.current = onSnapshot;

  useEffect(() => {
    const container = mountRef.current;
    if (!container) return;

    let engine: ChristmasTreeEngine | null = null;
    try {
      engine = new ChristmasTreeEngine(
        container,
        (snap) => {
          onSnapshotRef.current(snap);
        },
        TREE_VISUAL_CONFIG
      );
      engineRef.current = engine;
      onEngineReadyRef.current(engine);
    } catch {
      setWebglError(true);
      onEngineReadyRef.current(null);
      return;
    }

    const canvas = engine.getCanvas();
    const handleContextLost = (e: Event) => {
      e.preventDefault();
      setContextLost(true);
    };
    const handleContextRestored = () => {
      setContextLost(false);
    };

    canvas.addEventListener('webglcontextlost', handleContextLost);
    canvas.addEventListener('webglcontextrestored', handleContextRestored);

    // Pointer drag horizontal rotation in tree area
    let dragging = false;
    let lastClientX = 0;

    const handlePointerDown = (e: PointerEvent) => {
      if (e.button !== 0 && e.pointerType === 'mouse') return;
      dragging = true;
      lastClientX = e.clientX;
      canvas.setPointerCapture(e.pointerId);
      canvas.style.cursor = 'grabbing';
    };

    const handlePointerMove = (e: PointerEvent) => {
      if (!dragging || !engineRef.current) return;
      const dx = e.clientX - lastClientX;
      lastClientX = e.clientX;
      const halfWidth = Math.max(window.innerWidth * 0.5, 240);
      const deltaAngle = (dx / halfWidth) * (Math.PI * 0.75);
      engineRef.current.addRotationDelta(deltaAngle);
    };

    const handlePointerUp = (e: PointerEvent) => {
      if (!dragging) return;
      dragging = false;
      if (canvas.hasPointerCapture(e.pointerId)) {
        canvas.releasePointerCapture(e.pointerId);
      }
      canvas.style.cursor = 'grab';
    };

    canvas.style.cursor = 'grab';
    canvas.style.touchAction = 'none';
    canvas.addEventListener('pointerdown', handlePointerDown);
    canvas.addEventListener('pointermove', handlePointerMove);
    canvas.addEventListener('pointerup', handlePointerUp);
    canvas.addEventListener('pointercancel', handlePointerUp);

    return () => {
      canvas.removeEventListener('webglcontextlost', handleContextLost);
      canvas.removeEventListener('webglcontextrestored', handleContextRestored);
      canvas.removeEventListener('pointerdown', handlePointerDown);
      canvas.removeEventListener('pointermove', handlePointerMove);
      canvas.removeEventListener('pointerup', handlePointerUp);
      canvas.removeEventListener('pointercancel', handlePointerUp);
      engine?.dispose();
      engineRef.current = null;
      onEngineReadyRef.current(null);
    };
  }, []);

  return (
    <div className="relative w-full h-full">
      <div
        ref={mountRef}
        className="w-full h-full"
        aria-label="3D Particle Christmas Tree canvas, drag horizontally to rotate"
      />
      {(contextLost || webglError) && (
        <div className="absolute inset-0 flex items-center justify-center bg-[#021026] text-slate-200 p-6 text-center">
          <div className="max-w-sm space-y-2">
            <p className="text-base font-medium text-[#f0c06c]">
              {webglError ? 'WebGL 3D rendering is unavailable in this browser' : 'Restoring 3D canvas'}
            </p>
            <p className="text-sm text-slate-400">
              Please enable hardware acceleration or refresh the page.
            </p>
          </div>
        </div>
      )}
    </div>
  );
}
