import { NormalizedLandmark } from '@mediapipe/tasks-vision';
import { Camera, CameraOff, Hand, Loader2 } from 'lucide-react';
import { useCallback, useEffect, useRef, useState } from 'react';
import { HandGestureController } from '../lib/gestureRecognizer';
import { CameraStatus, GesturePose, TreeStage } from '../types/christmas';

interface GestureCameraDockProps {
  onOpenPalm: () => TreeStage;
  onBothHandsOpen: () => TreeStage;
  onFist: () => void;
  onBothHandsFist: () => void;
  onPinch: () => void;
  onRotateTarget: (angleRad: number) => void;
  getCurrentRotationY: () => number;
}

const POSE_STATUS_TEXT: Record<GesturePose, string> = {
  neutral: 'Hand ready',
  open: 'Open Palm',
  both_open: 'Both Open · 5 Photos',
  fist: 'Fist · Reset Pose',
  both_fist: 'Both Fists · Reset Green',
  pinch: '5-Finger Pinch · Theme',
};

const HAND_CONNECTIONS: ReadonlyArray<readonly [number, number]> = [
  [0, 1], [1, 2], [2, 3], [3, 4],
  [0, 5], [5, 6], [6, 7], [7, 8],
  [0, 9], [9, 10], [10, 11], [11, 12],
  [0, 13], [13, 14], [14, 15], [15, 16],
  [0, 17], [17, 18], [18, 19], [19, 20],
  [5, 9], [9, 13], [13, 17],
];

export function GestureCameraDock({
  onOpenPalm,
  onBothHandsOpen,
  onFist,
  onBothHandsFist,
  onPinch,
  onRotateTarget,
  getCurrentRotationY,
}: GestureCameraDockProps) {
  const [status, setStatus] = useState<CameraStatus>('idle');
  const [errorMessage, setErrorMessage] = useState<string>('');
  const [handDetected, setHandDetected] = useState(false);
  const [pose, setPose] = useState<GesturePose>('neutral');
  const [lastTriggerText, setLastTriggerText] = useState<string>('');

  const videoRef = useRef<HTMLVideoElement | null>(null);
  const overlayCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const recognizerRef = useRef<HandGestureController | null>(null);
  const rafRef = useRef<number>(0);
  const lastDetectMsRef = useRef<number>(0);
  const triggerTimerRef = useRef<number>(0);
  const mountedRef = useRef(true);

  const callbacksRef = useRef({
    onOpenPalm,
    onBothHandsOpen,
    onFist,
    onBothHandsFist,
    onPinch,
    onRotateTarget,
    getCurrentRotationY,
  });
  callbacksRef.current = {
    onOpenPalm,
    onBothHandsOpen,
    onFist,
    onBothHandsFist,
    onPinch,
    onRotateTarget,
    getCurrentRotationY,
  };

  const drawLandmarks = useCallback(
    (landmarksList: NormalizedLandmark[][], currentPose: GesturePose) => {
      const canvas = overlayCanvasRef.current;
      if (!canvas) return;
      const ctx = canvas.getContext('2d');
      if (!ctx) return;

      const w = canvas.width;
      const h = canvas.height;
      ctx.clearRect(0, 0, w, h);

      if (landmarksList.length === 0) return;

      const activePose = currentPose !== 'neutral';
      ctx.strokeStyle = activePose
        ? 'rgba(110, 231, 183, 0.85)'
        : 'rgba(245, 210, 135, 0.8)';
      ctx.fillStyle = activePose ? '#6ee7b7' : '#f7d894';
      ctx.lineWidth = 1.5;

      const video = videoRef.current;
      const vw = video?.videoWidth || w;
      const vh = video?.videoHeight || h;
      const scale = Math.max(w / vw, h / vh);
      const drawW = vw * scale;
      const drawH = vh * scale;
      const offsetX = (w - drawW) * 0.5;
      const offsetY = (h - drawH) * 0.5;

      for (const landmarks of landmarksList) {
        ctx.beginPath();
        for (const [startIdx, endIdx] of HAND_CONNECTIONS) {
          const a = landmarks[startIdx];
          const b = landmarks[endIdx];
          if (!a || !b) continue;
          ctx.moveTo(offsetX + (1 - a.x) * drawW, offsetY + a.y * drawH);
          ctx.lineTo(offsetX + (1 - b.x) * drawW, offsetY + b.y * drawH);
        }
        ctx.stroke();

        for (let i = 0; i < landmarks.length; i++) {
          const pt = landmarks[i];
          const isTip = i === 4 || i === 8 || i === 12 || i === 16 || i === 20;
          ctx.beginPath();
          ctx.arc(
            offsetX + (1 - pt.x) * drawW,
            offsetY + pt.y * drawH,
            isTip ? 2.6 : 1.7,
            0,
            Math.PI * 2
          );
          ctx.fill();
        }
      }
    },
    []
  );

  const stopCamera = useCallback(() => {
    cancelAnimationFrame(rafRef.current);
    rafRef.current = 0;
    lastDetectMsRef.current = 0;

    if (streamRef.current) {
      for (const track of streamRef.current.getTracks()) {
        track.stop();
      }
      streamRef.current = null;
    }

    if (videoRef.current) {
      videoRef.current.pause();
      videoRef.current.srcObject = null;
    }

    const canvas = overlayCanvasRef.current;
    if (canvas) {
      const ctx = canvas.getContext('2d');
      ctx?.clearRect(0, 0, canvas.width, canvas.height);
    }

    recognizerRef.current?.resetTracking();

    if (mountedRef.current) {
      setStatus('idle');
      setHandDetected(false);
      setPose('neutral');
      setLastTriggerText('');
    }
  }, []);

  const startLoop = useCallback(() => {
    const tick = () => {
      if (!mountedRef.current) return;
      const video = videoRef.current;
      const recognizer = recognizerRef.current;

      if (
        video &&
        recognizer &&
        !video.paused &&
        video.readyState >= 2 &&
        video.videoWidth > 0 &&
        video.videoHeight > 0
      ) {
        const now = performance.now();
        if (now - lastDetectMsRef.current >= 45) {
          lastDetectMsRef.current = now;
          recognizer.processVideoFrame(video, now);
        }
      }

      rafRef.current = requestAnimationFrame(tick);
    };

    cancelAnimationFrame(rafRef.current);
    rafRef.current = requestAnimationFrame(tick);
  }, []);

  const startCamera = useCallback(async () => {
    if (status === 'loading' || status === 'active') return;

    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      setStatus('unavailable');
      setErrorMessage('Camera unsupported; use bottom controls.');
      return;
    }

    setStatus('loading');
    setErrorMessage('');

    try {
      const showTrigger = (label: string) => {
        setLastTriggerText(label);
        window.clearTimeout(triggerTimerRef.current);
        triggerTimerRef.current = window.setTimeout(() => {
          if (mountedRef.current) setLastTriggerText('');
        }, 2000);
      };

      if (!recognizerRef.current) {
        recognizerRef.current = new HandGestureController({
          onOpenPalm: () => {
            const stage = callbacksRef.current.onOpenPalm();
            if (stage === 'lit') {
              showTrigger('Tree lit');
            } else if (stage === 'gift') {
              showTrigger('Gift revealed');
            }
          },
          onBothHandsOpen: () => {
            callbacksRef.current.onBothHandsOpen();
            showTrigger('5 Photos revealed');
          },
          onFist: () => {
            callbacksRef.current.onFist();
            showTrigger('Pose reset');
          },
          onBothHandsFist: () => {
            callbacksRef.current.onBothHandsFist();
            showTrigger('Reset to green');
          },
          onPinch: () => {
            callbacksRef.current.onPinch();
            showTrigger('Theme switched');
          },
          onRotateTarget: (angle) => {
            callbacksRef.current.onRotateTarget(angle);
          },
          getCurrentRotationY: () => callbacksRef.current.getCurrentRotationY(),
          onFrameUpdate: ({ pose: nextPose, handDetected: detected, landmarksList }) => {
            if (!mountedRef.current) return;
            setHandDetected(detected);
            setPose(nextPose);
            drawLandmarks(landmarksList, nextPose);
          },
        });
      }

      const acquireStream = async (): Promise<MediaStream> => {
        try {
          return await navigator.mediaDevices.getUserMedia({
            video: {
              facingMode: { ideal: 'user' },
              width: { ideal: 480 },
              height: { ideal: 360 },
            },
            audio: false,
          });
        } catch (err) {
          const domErr = err as { name?: string };
          if (
            domErr?.name === 'NotAllowedError' ||
            domErr?.name === 'PermissionDeniedError'
          ) {
            throw err;
          }
          try {
            return await navigator.mediaDevices.getUserMedia({
              video: { facingMode: 'user' },
              audio: false,
            });
          } catch {
            return await navigator.mediaDevices.getUserMedia({
              video: true,
              audio: false,
            });
          }
        }
      };

      const [stream] = await Promise.all([
        acquireStream(),
        recognizerRef.current.init(),
      ]);

      if (!mountedRef.current) {
        stream.getTracks().forEach((t) => t.stop());
        return;
      }

      streamRef.current = stream;
      const video = videoRef.current;
      if (!video) {
        throw new Error('Video element missing');
      }

      video.setAttribute('playsinline', '');
      video.setAttribute('webkit-playsinline', '');
      video.muted = true;
      video.srcObject = stream;
      await video.play();

      setStatus('active');
      setHandDetected(false);
      setPose('neutral');
      startLoop();
    } catch (err) {
      stopCamera();
      if (!mountedRef.current) return;

      const domErr = err as { name?: string };
      if (
        domErr?.name === 'NotAllowedError' ||
        domErr?.name === 'PermissionDeniedError'
      ) {
        setStatus('denied');
        setErrorMessage('Camera permission denied.');
      } else if (
        domErr?.name === 'NotFoundError' ||
        domErr?.name === 'DevicesNotFoundError' ||
        domErr?.name === 'NotReadableError'
      ) {
        setStatus('unavailable');
        setErrorMessage('No camera detected.');
      } else {
        setStatus('error');
        setErrorMessage('Gesture tracking failed.');
      }
    }
  }, [drawLandmarks, startLoop, status, stopCamera]);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      cancelAnimationFrame(rafRef.current);
      window.clearTimeout(triggerTimerRef.current);
      if (streamRef.current) {
        streamRef.current.getTracks().forEach((t) => t.stop());
        streamRef.current = null;
      }
      recognizerRef.current?.dispose();
      recognizerRef.current = null;
    };
  }, []);

  const isActive = status === 'active';
  const isLoading = status === 'loading';
  const hasError =
    status === 'denied' || status === 'unavailable' || status === 'error';

  const statusText = !handDetected ? 'Show hand to camera' : POSE_STATUS_TEXT[pose];

  return (
    <div className="pointer-events-auto flex flex-col items-center md:items-end gap-1.5">
      {/* Live mirrored camera preview with landmark overlay when active; kept inside viewport when idle */}
      <div
        className={
          isActive
            ? 'relative h-[96px] w-[128px] sm:h-[120px] sm:w-[160px] overflow-hidden rounded-lg border border-[#f0c06c]/35 bg-[#041026] shadow-lg shadow-black/55'
            : 'pointer-events-none fixed bottom-0 right-0 h-1 w-1 opacity-[0.001]'
        }
      >
        <video
          ref={videoRef}
          autoPlay
          playsInline
          muted
          aria-hidden="true"
          className="h-full w-full object-cover -scale-x-100"
        />
        {isActive ? (
          <>
            <canvas
              ref={overlayCanvasRef}
              width={160}
              height={120}
              aria-hidden="true"
              className="pointer-events-none absolute inset-0 h-full w-full"
            />
            <div className="pointer-events-none absolute inset-x-0 bottom-0 flex items-center gap-1 bg-gradient-to-t from-black/80 via-black/45 to-transparent px-1.5 py-1 text-[10px] leading-tight text-[#f7d894]">
              <Hand className="h-2.5 w-2.5 shrink-0" aria-hidden="true" />
              <span className="truncate">
                {lastTriggerText || statusText}
              </span>
            </div>
          </>
        ) : null}
      </div>

      {hasError && errorMessage ? (
        <div className="rounded-md border border-white/12 bg-[#071936]/94 px-2 py-1 text-[10px] text-slate-300 shadow-md whitespace-nowrap">
          {errorMessage}
        </div>
      ) : null}

      <button
        type="button"
        onClick={isActive ? stopCamera : startCamera}
        disabled={isLoading}
        className={`inline-flex h-7 items-center gap-1.5 rounded-lg border px-2.5 text-[11px] font-medium leading-none whitespace-nowrap shrink-0 shadow-md shadow-black/40 transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#f0c06c] cursor-pointer disabled:opacity-65 disabled:cursor-wait ${
          isActive
            ? 'border-white/18 bg-[#0c2349]/95 text-slate-100 hover:bg-[#14305f]'
            : 'border-[#f0c06c]/40 bg-[#081d3f]/95 text-[#f7d894] hover:bg-[#0e2a57]'
        }`}
      >
        {isLoading ? (
          <Loader2 className="h-3 w-3 animate-spin shrink-0" aria-hidden="true" />
        ) : isActive ? (
          <CameraOff className="h-3 w-3 shrink-0" aria-hidden="true" />
        ) : (
          <Camera className="h-3 w-3 shrink-0" aria-hidden="true" />
        )}
        <span>{isLoading ? 'Starting...' : isActive ? 'Stop Gestures' : 'Gestures'}</span>
      </button>
    </div>
  );
}
