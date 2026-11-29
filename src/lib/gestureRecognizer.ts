import {
  FilesetResolver,
  HandLandmarker,
  NormalizedLandmark,
} from '@mediapipe/tasks-vision';
import { GesturePose } from '../types/christmas';

export interface GestureCallbacks {
  onOpenPalm: () => void;
  onBothHandsOpen: () => void;
  onFist: () => void;
  onBothHandsFist: () => void;
  onPinch: () => void;
  onRotateTarget: (targetAngleRad: number) => void;
  getCurrentRotationY: () => number;
  onFrameUpdate?: (info: {
    pose: GesturePose;
    handDetected: boolean;
    isRotating: boolean;
    landmarksList: NormalizedLandmark[][];
  }) => void;
}

// Responsive yet deliberate hold durations
const OPEN_HOLD_MS = 280;
const BOTH_OPEN_HOLD_MS = 260;
const FIST_HOLD_MS = 280;
const BOTH_FIST_HOLD_MS = 300;
const PINCH_HOLD_MS = 240;

// Stabilization & anti-crosstalk windows
const GLITCH_GRACE_MS = 180;
const DUAL_GLITCH_GRACE_MS = 240;
const PINCH_REARM_MS = 320;
const OPEN_REARM_MS = 240;
const BOTH_OPEN_REARM_MS = 300;
const ACTION_COOLDOWN_MS = 520;
const POST_NON_OPEN_LOCKOUT_MS = 650;

const ROTATE_DEADZONE_X = 0.022;

function dist2D(
  a: { x: number; y: number },
  b: { x: number; y: number },
  aspect = 1.333
): number {
  const dx = (a.x - b.x) * aspect;
  const dy = a.y - b.y;
  return Math.hypot(dx, dy);
}

interface FingerAnalysis {
  pose: Exclude<GesturePose, 'both_open' | 'both_fist'>;
  isPinching: boolean;
  openLikeForDual: boolean;
  fistLikeForDual: boolean;
  mirroredPalmX: number;
}

function classifyLandmarks(
  lm: NormalizedLandmark[],
  prevSinglePose: Exclude<GesturePose, 'both_open' | 'both_fist'>,
  aspect: number
): FingerAnalysis {
  const wrist = lm[0];
  const palmWidth = Math.max(dist2D(lm[5], lm[17], aspect), 0.025);
  const palmHeight = dist2D(wrist, lm[9], aspect);
  const handScale = Math.max(palmHeight, palmWidth, 0.035);

  const palmCenter = {
    x: (lm[0].x + lm[5].x + lm[9].x + lm[13].x + lm[17].x) / 5,
    y: (lm[0].y + lm[5].y + lm[9].y + lm[13].y + lm[17].y) / 5,
  };

  const checkFinger = (mcpIdx: number, pipIdx: number, tipIdx: number) => {
    const dWristTip = dist2D(wrist, lm[tipIdx], aspect);
    const dWristPip = dist2D(wrist, lm[pipIdx], aspect);
    const dWristMcp = dist2D(wrist, lm[mcpIdx], aspect);
    const dMcpTip = dist2D(lm[mcpIdx], lm[tipIdx], aspect);
    const dMcpPip = dist2D(lm[mcpIdx], lm[pipIdx], aspect);

    // Non-overlapping extended vs curled thresholds tolerant of slight natural tilt
    const extended =
      dWristTip > dWristPip * 1.02 && dMcpTip > dMcpPip * 1.08;
    const curled =
      dWristTip < dWristPip * 0.99 || dMcpTip < dMcpPip * 1.02;
    const tipOverWristMcp = dWristTip / Math.max(dWristMcp, 0.02);
    return { extended, curled, dMcpTip, tipOverWristMcp };
  };

  const index = checkFinger(5, 6, 8);
  const middle = checkFinger(9, 10, 12);
  const ring = checkFinger(13, 14, 16);
  const pinky = checkFinger(17, 18, 20);

  const tip4 = lm[4];
  const tip8 = lm[8];
  const tip12 = lm[12];
  const tip16 = lm[16];
  const tip20 = lm[20];
  const allTips = [tip4, tip8, tip12, tip16, tip20];

  const cx = (tip4.x + tip8.x + tip12.x + tip16.x + tip20.x) / 5;
  const cy = (tip4.y + tip8.y + tip12.y + tip16.y + tip20.y) / 5;
  const centroid = { x: cx, y: cy };

  let sumRadius = 0;
  let maxRadius = 0;
  for (const tip of allTips) {
    const r = dist2D(tip, centroid, aspect) / handScale;
    sumRadius += r;
    if (r > maxRadius) maxRadius = r;
  }
  const meanRadius = sumRadius / 5;

  const meanThumbToFingers =
    (dist2D(tip4, tip8, aspect) +
      dist2D(tip4, tip12, aspect) +
      dist2D(tip4, tip16, aspect) +
      dist2D(tip4, tip20, aspect)) /
    (4 * handScale);

  const indexToPinkySpread = dist2D(tip8, tip20, aspect) / handScale;
  const thumbRatio = dist2D(tip4, lm[17], aspect) / palmWidth;
  const centroidToPalm = dist2D(centroid, palmCenter, aspect) / handScale;
  const centroidToWrist = dist2D(centroid, wrist, aspect) / handScale;

  const extendedMain =
    Number(index.extended) +
    Number(middle.extended) +
    Number(ring.extended) +
    Number(pinky.extended);
  const curledMain =
    Number(index.curled) +
    Number(middle.curled) +
    Number(ring.curled) +
    Number(pinky.curled);

  const mirroredPalmX = 1 - palmCenter.x;

  // 1. 5-Finger Gather Pinch (tips clustered in front of palm, clearly outside palm center unlike a fist)
  const isPinchActive = prevSinglePose === 'pinch';
  const isFiveFingerPinch =
    extendedMain < 4 &&
    meanRadius < (isPinchActive ? 0.48 : 0.41) &&
    maxRadius < (isPinchActive ? 0.72 : 0.62) &&
    meanThumbToFingers < (isPinchActive ? 0.64 : 0.56) &&
    indexToPinkySpread < (isPinchActive ? 0.68 : 0.58) &&
    centroidToPalm > (isPinchActive ? 0.36 : 0.42) &&
    centroidToWrist > (isPinchActive ? 0.96 : 1.05);

  // 2. Fist (fingers curled into palm, distinct from forward-arched pinch cone)
  const fistLikeForDual =
    !isFiveFingerPinch && extendedMain === 0 && curledMain >= 3;

  // 3. Open Palm: clear finger extension + spread (never overlaps pinch/transition)
  const openEntry =
    !isFiveFingerPinch &&
    extendedMain >= 3 &&
    curledMain === 0 &&
    thumbRatio > 0.64 &&
    indexToPinkySpread > 0.46 &&
    meanThumbToFingers > 0.62;
  const openHold =
    !isFiveFingerPinch &&
    extendedMain >= 3 &&
    curledMain <= 1 &&
    thumbRatio > 0.54 &&
    indexToPinkySpread > 0.40;
  const isOpenPalm = prevSinglePose === 'open' ? openHold : openEntry;

  const openLikeForDual =
    !isFiveFingerPinch &&
    extendedMain >= 3 &&
    curledMain <= 1 &&
    thumbRatio > 0.50 &&
    indexToPinkySpread > 0.38;

  if (isFiveFingerPinch) {
    return {
      pose: 'pinch',
      isPinching: true,
      openLikeForDual: false,
      fistLikeForDual: false,
      mirroredPalmX,
    };
  }

  if (fistLikeForDual) {
    return {
      pose: 'fist',
      isPinching: false,
      openLikeForDual: false,
      fistLikeForDual: true,
      mirroredPalmX,
    };
  }

  if (isOpenPalm) {
    return {
      pose: 'open',
      isPinching: false,
      openLikeForDual: true,
      fistLikeForDual: false,
      mirroredPalmX,
    };
  }

  return {
    pose: 'neutral',
    isPinching: false,
    openLikeForDual,
    fistLikeForDual: false,
    mirroredPalmX,
  };
}

export class HandGestureController {
  private landmarker: HandLandmarker | null = null;
  private visionFileset: Awaited<ReturnType<typeof FilesetResolver.forVisionTasks>> | null = null;
  private activeDelegate: 'GPU' | 'CPU' = 'CPU';
  private isSwitchingToCpu = false;
  private callbacks: GestureCallbacks;

  private stablePose: GesturePose = 'neutral';
  private poseStartMs = 0;
  private lastNonNeutralPose: GesturePose = 'neutral';
  private lastNonNeutralMs = 0;
  private lastDualOpenMs = 0;
  private lastDualFistMs = 0;

  private lastActionMs = 0;
  private openLockoutUntilMs = 0;

  private openArmed = true;
  private unopenSinceMs = 0;
  private bothOpenArmed = true;
  private unbothOpenSinceMs = 0;
  private fistFiredForHold = false;
  private bothFistFiredForHold = false;
  private pinchArmed = true;
  private unpinchSinceMs = 0;

  private isRotating = false;
  private anchorPalmX = 0.5;
  private anchorRotationY = 0;
  private smoothedPalmX: number | null = null;

  constructor(callbacks: GestureCallbacks) {
    this.callbacks = callbacks;
  }

  public async init(): Promise<void> {
    if (this.landmarker) return;

    this.visionFileset = await FilesetResolver.forVisionTasks('/mediapipe/wasm');

    // Prefer WASM CPU delegate (XNNPACK SIMD) to avoid WebGL/GPU contention with Three.js Bloom
    try {
      this.landmarker = await HandLandmarker.createFromOptions(this.visionFileset, {
        baseOptions: {
          modelAssetPath: '/mediapipe/hand_landmarker.task',
          delegate: 'CPU',
        },
        runningMode: 'VIDEO',
        numHands: 2,
        minHandDetectionConfidence: 0.38,
        minHandPresenceConfidence: 0.38,
        minTrackingConfidence: 0.38,
      });
      this.activeDelegate = 'CPU';
    } catch {
      this.landmarker = await HandLandmarker.createFromOptions(this.visionFileset, {
        baseOptions: {
          modelAssetPath: '/mediapipe/hand_landmarker.task',
          delegate: 'GPU',
        },
        runningMode: 'VIDEO',
        numHands: 2,
        minHandDetectionConfidence: 0.38,
        minHandPresenceConfidence: 0.38,
        minTrackingConfidence: 0.38,
      });
      this.activeDelegate = 'GPU';
    }
  }

  private async fallbackToCpu(): Promise<void> {
    if (this.isSwitchingToCpu || !this.visionFileset) return;
    this.isSwitchingToCpu = true;
    try {
      this.landmarker?.close();
      this.landmarker = await HandLandmarker.createFromOptions(this.visionFileset, {
        baseOptions: {
          modelAssetPath: '/mediapipe/hand_landmarker.task',
          delegate: 'CPU',
        },
        runningMode: 'VIDEO',
        numHands: 2,
        minHandDetectionConfidence: 0.38,
        minHandPresenceConfidence: 0.38,
        minTrackingConfidence: 0.38,
      });
      this.activeDelegate = 'CPU';
    } catch {
      // Ignore transient fallback error
    } finally {
      this.isSwitchingToCpu = false;
    }
  }

  public resetTracking(): void {
    this.stablePose = 'neutral';
    this.poseStartMs = 0;
    this.lastNonNeutralPose = 'neutral';
    this.lastNonNeutralMs = 0;
    this.lastDualOpenMs = 0;
    this.lastDualFistMs = 0;
    this.lastActionMs = 0;
    this.openLockoutUntilMs = 0;
    this.openArmed = true;
    this.unopenSinceMs = 0;
    this.bothOpenArmed = true;
    this.unbothOpenSinceMs = 0;
    this.fistFiredForHold = false;
    this.bothFistFiredForHold = false;
    this.pinchArmed = true;
    this.unpinchSinceMs = 0;
    this.isRotating = false;
    this.smoothedPalmX = null;
  }

  public processVideoFrame(video: HTMLVideoElement, timestampMs: number): void {
    if (
      !this.landmarker ||
      this.isSwitchingToCpu ||
      video.readyState < 2 ||
      video.videoWidth === 0 ||
      video.videoHeight === 0
    ) {
      return;
    }

    let result;
    try {
      result = this.landmarker.detectForVideo(video, timestampMs);
    } catch {
      if (this.activeDelegate === 'GPU') {
        void this.fallbackToCpu();
      }
      return;
    }
    const landmarksList = result.landmarks ?? [];

    if (landmarksList.length === 0) {
      this.handleNoHand();
      return;
    }

    const aspect =
      video.videoWidth > 0 && video.videoHeight > 0
        ? video.videoWidth / video.videoHeight
        : 4 / 3;

    const prevSinglePose: Exclude<GesturePose, 'both_open' | 'both_fist'> =
      this.stablePose === 'both_open'
        ? 'open'
        : this.stablePose === 'both_fist'
          ? 'fist'
          : this.stablePose;

    const analyses = landmarksList.map((lm) =>
      classifyLandmarks(lm, prevSinglePose, aspect)
    );

    const twoHandsOpen =
      analyses.length >= 2 &&
      analyses[0].openLikeForDual &&
      analyses[1].openLikeForDual;
    const twoHandsFist =
      analyses.length >= 2 &&
      analyses[0].fistLikeForDual &&
      analyses[1].fistLikeForDual;

    let rawPose: GesturePose;
    let activeAnalysis: FingerAnalysis;

    if (twoHandsOpen) {
      rawPose = 'both_open';
      activeAnalysis = analyses[0];
      this.lastDualOpenMs = timestampMs;
    } else if (twoHandsFist) {
      rawPose = 'both_fist';
      activeAnalysis = analyses[0];
      this.lastDualFistMs = timestampMs;
    } else {
      activeAnalysis =
        analyses.find((a) => a.pose === 'pinch') ??
        analyses.find((a) => a.pose === 'fist') ??
        analyses.find((a) => a.pose === 'open') ??
        analyses[0];
      rawPose = activeAnalysis.pose;
    }

    let pose = rawPose;
    if (
      this.stablePose === 'both_open' &&
      (rawPose === 'open' || rawPose === 'neutral') &&
      timestampMs - this.lastDualOpenMs <= DUAL_GLITCH_GRACE_MS
    ) {
      pose = 'both_open';
    } else if (
      this.stablePose === 'both_fist' &&
      (rawPose === 'fist' || rawPose === 'neutral') &&
      timestampMs - this.lastDualFistMs <= DUAL_GLITCH_GRACE_MS
    ) {
      pose = 'both_fist';
    } else if (
      rawPose === 'neutral' &&
      this.lastNonNeutralPose !== 'neutral' &&
      timestampMs - this.lastNonNeutralMs <= GLITCH_GRACE_MS
    ) {
      pose = this.lastNonNeutralPose;
    } else if (rawPose !== 'neutral') {
      this.lastNonNeutralPose = rawPose;
      this.lastNonNeutralMs = timestampMs;
    } else {
      this.lastNonNeutralPose = 'neutral';
    }

    if (this.smoothedPalmX === null) {
      this.smoothedPalmX = activeAnalysis.mirroredPalmX;
    } else {
      this.smoothedPalmX =
        this.smoothedPalmX * 0.72 + activeAnalysis.mirroredPalmX * 0.28;
    }

    if (pose !== 'pinch' && !activeAnalysis.isPinching) {
      if (this.unpinchSinceMs === 0) {
        this.unpinchSinceMs = timestampMs;
      } else if (timestampMs - this.unpinchSinceMs >= PINCH_REARM_MS) {
        this.pinchArmed = true;
      }
    } else {
      this.unpinchSinceMs = 0;
    }

    const anyOpenLike = analyses.some(
      (a) => a.pose === 'open' || a.openLikeForDual
    );
    if (pose !== 'open' && pose !== 'both_open' && !anyOpenLike) {
      if (this.unopenSinceMs === 0) {
        this.unopenSinceMs = timestampMs;
      } else if (timestampMs - this.unopenSinceMs >= OPEN_REARM_MS) {
        this.openArmed = true;
      }
    } else {
      this.unopenSinceMs = 0;
    }

    if (pose !== 'both_open') {
      if (this.unbothOpenSinceMs === 0) {
        this.unbothOpenSinceMs = timestampMs;
      } else if (timestampMs - this.unbothOpenSinceMs >= BOTH_OPEN_REARM_MS) {
        this.bothOpenArmed = true;
      }
    } else {
      this.unbothOpenSinceMs = 0;
    }

    if (pose !== this.stablePose) {
      this.stablePose = pose;
      this.poseStartMs = timestampMs;

      if (pose !== 'open' && pose !== 'both_open') {
        this.isRotating = false;
      }
      if (pose !== 'fist' && pose !== 'both_fist') {
        this.fistFiredForHold = false;
      }
      if (pose !== 'both_fist') {
        this.bothFistFiredForHold = false;
      }
    }

    if (pose === 'open' && timestampMs < this.openLockoutUntilMs) {
      this.poseStartMs = timestampMs;
    }

    const holdDuration = timestampMs - this.poseStartMs;
    const cooldownReady = timestampMs - this.lastActionMs >= ACTION_COOLDOWN_MS;
    const openAllowed =
      cooldownReady && timestampMs >= this.openLockoutUntilMs;

    if (pose === 'both_open') {
      this.openArmed = false;
      this.unopenSinceMs = 0;

      if (this.bothOpenArmed && cooldownReady && holdDuration >= BOTH_OPEN_HOLD_MS) {
        this.bothOpenArmed = false;
        this.lastActionMs = timestampMs;
        this.callbacks.onBothHandsOpen();
      }

      if (!this.bothOpenArmed) {
        this.updateRotation(Math.PI * 1.25);
      } else {
        this.isRotating = false;
      }
    } else if (pose === 'both_fist') {
      this.isRotating = false;
      this.fistFiredForHold = true;
      if (!this.bothFistFiredForHold && cooldownReady && holdDuration >= BOTH_FIST_HOLD_MS) {
        this.bothFistFiredForHold = true;
        this.lastActionMs = timestampMs;
        this.openLockoutUntilMs = timestampMs + POST_NON_OPEN_LOCKOUT_MS;
        this.callbacks.onBothHandsFist();
      }
    } else if (pose === 'pinch') {
      this.isRotating = false;
      if (this.pinchArmed && cooldownReady && holdDuration >= PINCH_HOLD_MS) {
        this.pinchArmed = false;
        this.lastActionMs = timestampMs;
        this.openLockoutUntilMs = timestampMs + POST_NON_OPEN_LOCKOUT_MS;
        this.callbacks.onPinch();
      }
    } else if (pose === 'fist') {
      this.isRotating = false;
      if (!this.fistFiredForHold && cooldownReady && holdDuration >= FIST_HOLD_MS) {
        this.fistFiredForHold = true;
        this.lastActionMs = timestampMs;
        this.openLockoutUntilMs = timestampMs + POST_NON_OPEN_LOCKOUT_MS;
        this.callbacks.onFist();
      }
    } else if (pose === 'open') {
      const secondHandAlsoOpenish =
        analyses.length >= 2 &&
        analyses[0].openLikeForDual &&
        analyses[1].openLikeForDual;

      if (
        this.openArmed &&
        openAllowed &&
        !secondHandAlsoOpenish &&
        holdDuration >= OPEN_HOLD_MS
      ) {
        this.openArmed = false;
        this.unopenSinceMs = 0;
        this.lastActionMs = timestampMs;
        this.callbacks.onOpenPalm();
      }

      if (!this.openArmed) {
        this.updateRotation(Math.PI * 1.15);
      } else {
        this.isRotating = false;
      }
    } else {
      this.isRotating = false;
    }

    this.callbacks.onFrameUpdate?.({
      pose,
      handDetected: true,
      isRotating: this.isRotating,
      landmarksList,
    });
  }

  private updateRotation(sensitivityRad: number): void {
    if (this.smoothedPalmX === null) return;
    if (!this.isRotating) {
      this.isRotating = true;
      this.anchorPalmX = this.smoothedPalmX;
      this.anchorRotationY = this.callbacks.getCurrentRotationY();
      return;
    }

    const rawDelta = this.smoothedPalmX - this.anchorPalmX;
    if (Math.abs(rawDelta) <= ROTATE_DEADZONE_X) return;

    const effectiveDelta =
      rawDelta > 0
        ? rawDelta - ROTATE_DEADZONE_X
        : rawDelta + ROTATE_DEADZONE_X;
    const targetAngle = this.anchorRotationY + effectiveDelta * sensitivityRad;
    this.callbacks.onRotateTarget(targetAngle);
  }

  private handleNoHand(): void {
    this.stablePose = 'neutral';
    this.poseStartMs = 0;
    this.lastNonNeutralPose = 'neutral';
    this.lastNonNeutralMs = 0;
    this.lastDualOpenMs = 0;
    this.lastDualFistMs = 0;
    this.openArmed = true;
    this.unopenSinceMs = 0;
    this.bothOpenArmed = true;
    this.unbothOpenSinceMs = 0;
    this.fistFiredForHold = false;
    this.bothFistFiredForHold = false;
    this.pinchArmed = true;
    this.unpinchSinceMs = 0;
    this.isRotating = false;
    this.smoothedPalmX = null;

    this.callbacks.onFrameUpdate?.({
      pose: 'neutral',
      handDetected: false,
      isRotating: false,
      landmarksList: [],
    });
  }

  public dispose(): void {
    this.landmarker?.close();
    this.landmarker = null;
  }
}
