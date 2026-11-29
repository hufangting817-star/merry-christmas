export type ThemeId = 'green' | 'pink' | 'blue';

export type TreeStage = 'idle' | 'lit' | 'gift' | 'photo';

export type GesturePose = 'open' | 'both_open' | 'fist' | 'both_fist' | 'pinch' | 'neutral';

export type CameraStatus =
  | 'idle'
  | 'loading'
  | 'active'
  | 'denied'
  | 'unavailable'
  | 'error';

export interface TreeSnapshot {
  theme: ThemeId;
  stage: TreeStage;
  isExpanded: boolean;
  rotationDeg: number;
  hasCustomPhoto: boolean;
}

export interface GestureTelemetry {
  pose: GesturePose;
  handDetected: boolean;
  isRotating: boolean;
  lastActionLabel: string;
}

export const THEME_ORDER: ThemeId[] = ['green', 'pink', 'blue'];

export const THEME_LABELS: Record<ThemeId, string> = {
  green: 'Pine & Gold',
  pink: 'Rose & Gold',
  blue: 'Ice & Silver',
};

export const THEME_SWATCHES: Record<ThemeId, { primary: string; accent: string }> = {
  green: { primary: '#25b553', accent: '#f5c465' },
  pink: { primary: '#e46da0', accent: '#f3b98c' },
  blue: { primary: '#3cb3f5', accent: '#e8f4ff' },
};
