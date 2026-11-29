import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { CUSTOM_PHOTO_URL, CUSTOM_PHOTO_URLS } from '../config/photoConfig';
import { THEME_ORDER, ThemeId, TreeSnapshot, TreeStage } from '../types/christmas';

// Pre-allocated scratch objects for zero-GC animation loop
const _themeVec = new THREE.Vector3(1, 0, 0);
const _tmpColorA = new THREE.Color();
const _tmpColorB = new THREE.Color();

export interface ParticleVisualConfig {
  bloomStrength: number;
  bloomRadius: number;
  bloomThreshold: number;
  dofFocusOffset: number;
  dofMaxBlurScale: number;
}

export const DEFAULT_VISUAL_CONFIG: ParticleVisualConfig = {
  bloomStrength: 0.42,
  bloomRadius: 0.42,
  bloomThreshold: 0.56,
  dofFocusOffset: -0.45,
  dofMaxBlurScale: 0.22,
};

function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function easeOutCubic(x: number): number {
  const t = Math.max(0, Math.min(1, x));
  return 1 - Math.pow(1 - t, 3);
}

function easeInOutCubic(x: number): number {
  const t = Math.max(0, Math.min(1, x));
  return t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
}

function easeOutBack(x: number): number {
  const t = Math.max(0, Math.min(1, x));
  const c1 = 1.70158;
  const c3 = c1 + 1;
  return 1 + c3 * Math.pow(t - 1, 3) + c1 * Math.pow(t - 1, 2);
}

function normalizeAngleSigned(rad: number): number {
  const twoPi = Math.PI * 2;
  let a = ((rad + Math.PI) % twoPi + twoPi) % twoPi - Math.PI;
  if (a < -Math.PI) a += twoPi;
  return a;
}

function themeToWeights(theme: ThemeId): [number, number, number] {
  if (theme === 'green') return [1, 0, 0];
  if (theme === 'pink') return [0, 1, 0];
  return [0, 0, 1];
}

export function createPointSpriteTexture(maxAnisotropy = 4): THREE.CanvasTexture {
  const size = 128;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');

  if (ctx) {
    const half = size / 2;
    const grad = ctx.createRadialGradient(half, half, 0, half, half, half);
    grad.addColorStop(0.0, 'rgba(255, 255, 255, 1.0)');
    grad.addColorStop(0.28, 'rgba(255, 255, 255, 0.92)');
    grad.addColorStop(0.52, 'rgba(255, 255, 255, 0.36)');
    grad.addColorStop(0.78, 'rgba(255, 255, 255, 0.06)');
    grad.addColorStop(1.0, 'rgba(255, 255, 255, 0.0)');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, size, size);
  }

  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = maxAnisotropy;
  texture.generateMipmaps = true;
  texture.minFilter = THREE.LinearMipmapLinearFilter;
  texture.magFilter = THREE.LinearFilter;
  texture.needsUpdate = true;
  return texture;
}

export function createSnowflakeCrystalTexture(maxAnisotropy = 4): THREE.CanvasTexture {
  const size = 128;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');

  if (ctx) {
    const cx = size / 2;
    const cy = size / 2;
    const armLen = size * 0.43;

    ctx.translate(cx, cy);
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.98)';
    ctx.lineCap = 'round';
    ctx.shadowColor = 'rgba(220, 240, 255, 0.78)';
    ctx.shadowBlur = 5;

    for (let i = 0; i < 6; i++) {
      ctx.save();
      ctx.rotate((i * Math.PI) / 3);

      ctx.lineWidth = 3.5;
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.lineTo(0, -armLen);
      ctx.stroke();

      ctx.lineWidth = 2.5;
      for (const frac of [0.38, 0.62, 0.84]) {
        const y = -armLen * frac;
        const bLen = armLen * (frac === 0.38 ? 0.30 : frac === 0.62 ? 0.23 : 0.14);
        ctx.beginPath();
        ctx.moveTo(0, y);
        ctx.lineTo(-bLen * 0.74, y - bLen * 0.68);
        ctx.moveTo(0, y);
        ctx.lineTo(bLen * 0.74, y - bLen * 0.68);
        ctx.stroke();
      }

      ctx.restore();
    }

    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    ctx.arc(0, 0, 4.5, 0, Math.PI * 2);
    ctx.fill();
  }

  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = maxAnisotropy;
  texture.generateMipmaps = true;
  texture.minFilter = THREE.LinearMipmapLinearFilter;
  texture.magFilter = THREE.LinearFilter;
  texture.needsUpdate = true;
  return texture;
}

interface DefaultPhotoStyle {
  topColor: string;
  midColor: string;
  botColor: string;
  accentColor: string;
  bokehWarm: string;
  title: string;
  subtitle: string;
}

const DEFAULT_PHOTO_STYLES: DefaultPhotoStyle[] = [
  {
    topColor: '#071b3b',
    midColor: '#0f2c59',
    botColor: '#1a2748',
    accentColor: '#f5d287',
    bokehWarm: 'rgba(255, 224, 150, 0.34)',
    title: 'Merry Christmas',
    subtitle: 'Starlight Eve · 01 / 05',
  },
  {
    topColor: '#082038',
    midColor: '#123e66',
    botColor: '#1e3554',
    accentColor: '#b7e8ff',
    bokehWarm: 'rgba(180, 232, 255, 0.34)',
    title: 'Winter Snowfall',
    subtitle: 'Silent Night · 02 / 05',
  },
  {
    topColor: '#240b24',
    midColor: '#4a183b',
    botColor: '#2d1532',
    accentColor: '#f6c3a4',
    bokehWarm: 'rgba(255, 194, 214, 0.34)',
    title: 'Rose & Gold',
    subtitle: 'Holiday Glow · 03 / 05',
  },
  {
    topColor: '#072219',
    midColor: '#0e4230',
    botColor: '#182b2e',
    accentColor: '#f4cc75',
    bokehWarm: 'rgba(255, 214, 128, 0.36)',
    title: 'Pine & Candlelight',
    subtitle: 'Cozy Hearth · 04 / 05',
  },
  {
    topColor: '#091530',
    midColor: '#1b2c5e',
    botColor: '#25264a',
    accentColor: '#e2efff',
    bokehWarm: 'rgba(216, 232, 255, 0.34)',
    title: 'Midnight Frost',
    subtitle: 'Winter Wishes · 05 / 05',
  },
];

/**
 * Generates 5 distinct festive Polaroid textures so the 5-card circular carousel
 * works immediately out-of-the-box with zero 404s until replaced by user photos.
 */
function createDefaultHolidayPhotoTexture(
  slotIndex: number,
  maxAnisotropy = 4
): THREE.CanvasTexture {
  const style = DEFAULT_PHOTO_STYLES[slotIndex % DEFAULT_PHOTO_STYLES.length];
  const w = 768;
  const h = 960;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');

  if (ctx) {
    const bgGrad = ctx.createLinearGradient(0, 0, 0, h);
    bgGrad.addColorStop(0, style.topColor);
    bgGrad.addColorStop(0.55, style.midColor);
    bgGrad.addColorStop(1, style.botColor);
    ctx.fillStyle = bgGrad;
    ctx.fillRect(0, 0, w, h);

    const rng = mulberry32(122599 + slotIndex * 7919);
    for (let i = 0; i < 40; i++) {
      const bx = rng() * w;
      const by = rng() * h * 0.78;
      const br = 12 + rng() * 48;
      const g = ctx.createRadialGradient(bx, by, 0, bx, by, br);
      const warm = rng() < 0.65;
      g.addColorStop(0, warm ? style.bokehWarm : 'rgba(210, 236, 255, 0.24)');
      g.addColorStop(1, 'rgba(255, 255, 255, 0)');
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.arc(bx, by, br, 0, Math.PI * 2);
      ctx.fill();
    }

    ctx.fillStyle = 'rgba(235, 244, 255, 0.14)';
    ctx.beginPath();
    ctx.moveTo(0, h);
    ctx.quadraticCurveTo(w * 0.35, h * 0.76, w, h * 0.84);
    ctx.lineTo(w, h);
    ctx.closePath();
    ctx.fill();

    ctx.strokeStyle = style.accentColor;
    ctx.globalAlpha = 0.55;
    ctx.lineWidth = 3;
    ctx.strokeRect(36, 36, w - 72, h - 72);
    ctx.globalAlpha = 1;

    ctx.save();
    ctx.translate(w / 2, h * 0.39);
    ctx.strokeStyle = style.accentColor;
    ctx.lineWidth = 4;
    ctx.lineCap = 'round';
    for (let i = 0; i < 6; i++) {
      ctx.save();
      ctx.rotate((i * Math.PI) / 3 + slotIndex * 0.18);
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.lineTo(0, -76);
      ctx.moveTo(0, -44);
      ctx.lineTo(-18, -60);
      ctx.moveTo(0, -44);
      ctx.lineTo(18, -60);
      ctx.stroke();
      ctx.restore();
    }
    ctx.restore();

    ctx.fillStyle = style.accentColor;
    ctx.textAlign = 'center';
    ctx.font = 'italic 600 54px Georgia, serif';
    ctx.fillText(style.title, w / 2, h * 0.59);

    ctx.fillStyle = 'rgba(240, 246, 255, 0.90)';
    ctx.font = '500 28px "Plus Jakarta Sans", sans-serif';
    ctx.fillText(style.subtitle, w / 2, h * 0.68);

    ctx.fillStyle = 'rgba(210, 226, 245, 0.70)';
    ctx.font = '400 21px "Plus Jakarta Sans", sans-serif';
    ctx.fillText('Move palm left/right to scroll · Add Photos', w / 2, h * 0.76);
  }

  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = maxAnisotropy;
  texture.needsUpdate = true;
  return texture;
}

const PALETTE = {
  canopy: {
    green: [
      new THREE.Color('#094a24'),
      new THREE.Color('#138a3b'),
      new THREE.Color('#2bd15b'),
      new THREE.Color('#75ff88'),
      new THREE.Color('#f4fff6'),
    ],
    pink: [
      new THREE.Color('#5a183c'),
      new THREE.Color('#b43474'),
      new THREE.Color('#f06ba6'),
      new THREE.Color('#ffc2df'),
      new THREE.Color('#fff5f9'),
    ],
    blue: [
      new THREE.Color('#0b356e'),
      new THREE.Color('#1578cc'),
      new THREE.Color('#3ec6ff'),
      new THREE.Color('#a3f0ff'),
      new THREE.Color('#f5fbff'),
    ],
  },
  garland: {
    green: [new THREE.Color('#f2bc52'), new THREE.Color('#ffeba8')],
    pink: [new THREE.Color('#f2b285'), new THREE.Color('#ffe5d0')],
    blue: [new THREE.Color('#d8ecff'), new THREE.Color('#ffffff')],
  },
  star: {
    green: [new THREE.Color('#f5c25b'), new THREE.Color('#fff0ba')],
    pink: [new THREE.Color('#f4b88c'), new THREE.Color('#ffe9d6')],
    blue: [new THREE.Color('#deeeff'), new THREE.Color('#ffffff')],
  },
  giftBody: {
    green: new THREE.Color('#0d592e'),
    pink: new THREE.Color('#b82a6b'),
    blue: new THREE.Color('#1363bd'),
  },
  giftRibbon: {
    green: new THREE.Color('#f3c15c'),
    pink: new THREE.Color('#f5ba8e'),
    blue: new THREE.Color('#e6f2ff'),
  },
};

const TREE_VERTEX_SHADER = /* glsl */ `
  attribute float aSize;
  attribute float aSeed;
  attribute float aNormHeight;
  attribute float aRole; // 0 = canopy, 1 = garland, 2 = star, 3 = ground gift body, 4 = ground gift ribbon/bow
  attribute vec3 aExpandOffset;
  attribute vec3 aScatterTarget;
  attribute vec3 aColor0;
  attribute vec3 aColor1;
  attribute vec3 aColor2;

  uniform float uTime;
  uniform float uPixelRatio;
  uniform float uViewportHeight;
  uniform float uCameraDist;
  uniform float uDofFocusOffset;
  uniform float uDofMaxBlurScale;
  uniform float uExpand;
  uniform float uLightWave;
  uniform float uScatter;
  uniform vec3 uThemeWeights;

  varying vec3 vColor;
  varying float vBrightness;
  varying float vDofBlur;
  varying float vRole;

  void main() {
    vec3 baseColor = aColor0 * uThemeWeights.x + aColor1 * uThemeWeights.y + aColor2 * uThemeWeights.z;
    vColor = baseColor;
    vRole = aRole;

    vec3 expandedPos = position + aExpandOffset * uExpand;

    float orbitAngle = uScatter * (0.45 + aSeed * 0.9) + uTime * 0.28 * uScatter;
    float c = cos(orbitAngle);
    float s = sin(orbitAngle);
    vec3 scatterSwirled = vec3(
      aScatterTarget.x * c - aScatterTarget.z * s,
      aScatterTarget.y + sin(uTime * 0.9 + aSeed * 31.0) * 0.24 * uScatter,
      aScatterTarget.x * s + aScatterTarget.z * c
    );
    vec3 pos = mix(expandedPos, scatterSwirled, uScatter);

    float twinkle = 0.91 + 0.09 * sin(uTime * 2.4 + aSeed * 43.0);
    float sizeFactor = 1.0;
    float brightness = 1.0;

    if (aRole < 0.5) {
      brightness = mix(0.84, 1.32, uExpand) * twinkle;
      brightness = mix(brightness, 1.06 * twinkle, uScatter);
      sizeFactor = mix(1.0, 1.08, uExpand);
    } else if (aRole < 1.5) {
      float waveProgress = clamp((uLightWave - 0.05) / 0.72, 0.0, 1.0);
      float localLit = smoothstep(aNormHeight - 0.14, aNormHeight + 0.04, waveProgress * 1.16 - 0.03);
      brightness = mix(0.46, 1.68, localLit) * (0.94 + 0.06 * sin(uTime * 3.0 + aSeed * 25.0));
      brightness = mix(brightness, 1.20, uScatter);
      sizeFactor = mix(0.88, 1.24, localLit);
    } else if (aRole < 2.5) {
      float starLit = smoothstep(0.68, 0.98, uLightWave);
      brightness = mix(0.54, 1.75, starLit) * (0.94 + 0.06 * sin(uTime * 3.5 + aSeed * 19.0));
      brightness = mix(brightness, 1.25, uScatter);
      sizeFactor = mix(0.92, 1.22, starLit);
    } else if (aRole < 3.5) {
      // Ground gift box body: crisp & visible on start, warm glow when lit, fades/swirls softly on scatter
      brightness = mix(0.94, 1.18, uExpand) * (0.95 + 0.05 * sin(uTime * 2.0 + aSeed * 29.0));
      brightness = mix(brightness, 0.75 * twinkle, uScatter);
      sizeFactor = mix(1.0, 1.05, uExpand);
    } else {
      // Ground gift box ribbons & bows: champagne/gold/silver highlight
      brightness = mix(1.16, 1.52, uExpand) * (0.94 + 0.06 * sin(uTime * 2.8 + aSeed * 37.0));
      brightness = mix(brightness, 0.95 * twinkle, uScatter);
      sizeFactor = mix(1.02, 1.12, uExpand);
    }

    vBrightness = brightness;

    vec4 mvPosition = modelViewMatrix * vec4(pos, 1.0);
    gl_Position = projectionMatrix * mvPosition;

    float viewDist = max(-mvPosition.z, 1.0);
    float focalDist = uCameraDist + uDofFocusOffset;
    float coc = smoothstep(1.8, 5.6, abs(viewDist - focalDist));
    vDofBlur = coc;

    float viewScale = (uViewportHeight / 900.0) * (uCameraDist / viewDist);
    float dofSizeBoost = 1.0 + coc * uDofMaxBlurScale;
    gl_PointSize = clamp(aSize * sizeFactor * dofSizeBoost * uPixelRatio * viewScale * 2.30, 1.7 * uPixelRatio, 24.0);
  }
`;

const TREE_FRAGMENT_SHADER = /* glsl */ `
  uniform sampler2D uSpriteMap;

  varying vec3 vColor;
  varying float vBrightness;
  varying float vDofBlur;
  varying float vRole;

  void main() {
    vec2 centered = gl_PointCoord - vec2(0.5);
    float d = length(centered) * 2.0;
    if (d > 1.0) discard;

    float spriteAlpha = texture2D(uSpriteMap, gl_PointCoord).a;

    float crispCore = smoothstep(0.72, 0.22, d);
    float softEdge = pow(max(0.0, 1.0 - d), 2.4) * 0.30;
    float focusedShape = max(crispCore * 0.95, spriteAlpha * 0.85);
    float bokehShape = spriteAlpha * 0.65 + softEdge * 0.35;
    float shape = mix(focusedShape, bokehShape, vDofBlur);

    float dofOpacity = mix(1.0, 0.52, vDofBlur);
    float maxAlpha = (vRole < 0.5 || (vRole > 2.5 && vRole < 3.5)) ? 0.82 : 0.96;
    float alpha = clamp(shape * clamp(vBrightness, 0.24, 1.16) * dofOpacity, 0.0, maxAlpha);

    float hotCore = smoothstep(0.46, 0.0, d) * max(vBrightness - 0.85, 0.0) * (vRole > 0.5 ? 0.52 : 0.26);
    vec3 color = vColor * (0.72 + 0.45 * vBrightness) + vec3(hotCore);

    gl_FragColor = vec4(color * alpha, alpha);
  }
`;

const BG_SNOW_VERTEX_SHADER = /* glsl */ `
  attribute float aSize;
  attribute float aSeed;
  attribute float aSpeed;
  attribute float aSwayAmp;
  attribute float aKind; // 0 = dense snow dots, 1 = undulating bottom snow wave, 2 = large heavy crystal snowflake, 3 = large plush winter snow orb

  uniform float uTime;
  uniform float uPixelRatio;
  uniform float uViewportHeight;
  uniform float uCameraDist;

  varying float vAlpha;
  varying float vRotation;
  varying float vKind;
  varying float vSoft;

  void main() {
    vKind = aKind;
    vec3 pos = position;

    if (aKind < 0.5 || aKind > 1.5) {
      // Heavy winter snowfall continuously drifting & swaying in background
      float spanY = 17.0;
      float yBottom = -7.5;
      pos.y = mod(position.y - uTime * aSpeed - yBottom, spanY) + yBottom;
      pos.x += sin(uTime * (0.42 + aSeed * 0.36) + aSeed * 37.0) * aSwayAmp;
      pos.z += cos(uTime * 0.30 + aSeed * 23.0) * (aSwayAmp * 0.35);
    } else {
      float wave = sin(position.x * 0.50 + uTime * 0.68 + aSeed * 6.28) * 0.28
                 + cos(position.z * 0.65 - uTime * 0.50 + aSeed * 3.14) * 0.16;
      pos.y += wave;
      pos.x += sin(uTime * 0.32 + aSeed * 19.0) * 0.16;
    }

    vec4 mvPosition = modelViewMatrix * vec4(pos, 1.0);
    gl_Position = projectionMatrix * mvPosition;

    float viewDist = max(-mvPosition.z, 2.0);
    float twinkle = 0.78 + 0.22 * sin(uTime * 1.5 + aSeed * 53.0);
    float edgeFade = (aKind < 0.5 || aKind > 1.5)
      ? smoothstep(-7.5, -5.6, pos.y) * smoothstep(9.5, 7.6, pos.y)
      : 1.0;

    float baseOpacity = aKind > 2.5 ? 0.62 : aKind > 1.5 ? 0.88 : 0.74;
    vAlpha = twinkle * edgeFade * baseOpacity;
    vRotation = aSeed * 6.283185 + uTime * (0.28 + aSeed * 0.42);
    vSoft = aKind > 2.5 ? 1.0 : 0.32;

    float viewScale = (uViewportHeight / 900.0) * (uCameraDist / viewDist);
    gl_PointSize = clamp(aSize * uPixelRatio * viewScale * 3.1, 1.8 * uPixelRatio, 44.0);
  }
`;

const BG_SNOW_FRAGMENT_SHADER = /* glsl */ `
  uniform sampler2D uSpriteMap;
  uniform sampler2D uCrystalMap;

  varying float vAlpha;
  varying float vRotation;
  varying float vKind;
  varying float vSoft;

  void main() {
    float texAlpha = 0.0;

    if (vKind > 1.5 && vKind < 2.5) {
      vec2 uv = gl_PointCoord - vec2(0.5);
      float c = cos(vRotation);
      float s = sin(vRotation);
      vec2 rotUv = vec2(uv.x * c - uv.y * s, uv.x * s + uv.y * c) + vec2(0.5);
      if (rotUv.x < 0.0 || rotUv.x > 1.0 || rotUv.y < 0.0 || rotUv.y > 1.0) discard;
      texAlpha = texture2D(uCrystalMap, rotUv).a;
    } else {
      vec2 centered = gl_PointCoord - vec2(0.5);
      float d = length(centered) * 2.0;
      if (d > 1.0) discard;
      float spriteA = texture2D(uSpriteMap, gl_PointCoord).a;
      float crisp = smoothstep(0.86, 0.24, d);
      texAlpha = mix(max(spriteA * 0.88, crisp * 0.84), spriteA * 0.82, vSoft);
    }

    float finalAlpha = clamp(texAlpha * vAlpha, 0.0, 0.86);
    if (finalAlpha < 0.01) discard;

    vec3 snowWhite = vec3(0.96, 0.99, 1.0);
    gl_FragColor = vec4(snowWhite * finalAlpha, finalAlpha);
  }
`;

interface ParticleArrays {
  positions: number[];
  expandOffsets: number[];
  scatterTargets: number[];
  sizes: number[];
  seeds: number[];
  normHeights: number[];
  roles: number[];
  color0: number[];
  color1: number[];
  color2: number[];
}

function pushParticle(
  arr: ParticleArrays,
  pos: [number, number, number],
  expandOffset: [number, number, number],
  scatterTarget: [number, number, number],
  size: number,
  seed: number,
  normHeight: number,
  role: number,
  c0: THREE.Color,
  c1: THREE.Color,
  c2: THREE.Color
) {
  arr.positions.push(pos[0], pos[1], pos[2]);
  arr.expandOffsets.push(expandOffset[0], expandOffset[1], expandOffset[2]);
  arr.scatterTargets.push(scatterTarget[0], scatterTarget[1], scatterTarget[2]);
  arr.sizes.push(size);
  arr.seeds.push(seed);
  arr.normHeights.push(normHeight);
  arr.roles.push(role);
  arr.color0.push(c0.r, c0.g, c0.b);
  arr.color1.push(c1.r, c1.g, c1.b);
  arr.color2.push(c2.r, c2.g, c2.b);
}

function buildTreeGeometry(arr: ParticleArrays): THREE.BufferGeometry {
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(arr.positions, 3));
  geo.setAttribute('aExpandOffset', new THREE.Float32BufferAttribute(arr.expandOffsets, 3));
  geo.setAttribute('aScatterTarget', new THREE.Float32BufferAttribute(arr.scatterTargets, 3));
  geo.setAttribute('aSize', new THREE.Float32BufferAttribute(arr.sizes, 1));
  geo.setAttribute('aSeed', new THREE.Float32BufferAttribute(arr.seeds, 1));
  geo.setAttribute('aNormHeight', new THREE.Float32BufferAttribute(arr.normHeights, 1));
  geo.setAttribute('aRole', new THREE.Float32BufferAttribute(arr.roles, 1));
  geo.setAttribute('aColor0', new THREE.Float32BufferAttribute(arr.color0, 3));
  geo.setAttribute('aColor1', new THREE.Float32BufferAttribute(arr.color1, 3));
  geo.setAttribute('aColor2', new THREE.Float32BufferAttribute(arr.color2, 3));
  geo.computeBoundingSphere();
  return geo;
}

function createEmptyArrays(): ParticleArrays {
  return {
    positions: [],
    expandOffsets: [],
    scatterTargets: [],
    sizes: [],
    seeds: [],
    normHeights: [],
    roles: [],
    color0: [],
    color1: [],
    color2: [],
  };
}

function computeScatterTarget(
  x: number,
  y: number,
  z: number,
  rng: () => number
): [number, number, number] {
  const baseAngle = Math.atan2(z, x) + (rng() - 0.5) * 1.25;
  const r = 3.3 + Math.pow(rng(), 0.72) * 5.8;
  const sy = THREE.MathUtils.clamp(y * 0.92 + (rng() - 0.5) * 3.0, -3.6, 4.5);
  return [Math.cos(baseAngle) * r, sy, Math.sin(baseAngle) * r];
}

function outerRadiusAtY(y: number): number {
  const hNorm = THREE.MathUtils.clamp((3.35 - y) / 6.7, 0, 1);
  return 0.05 + 3.15 * Math.pow(hNorm, 0.90);
}

function generateCanopyGeometry(rng: () => number): THREE.BufferGeometry {
  const arr = createEmptyArrays();

  // Ultra-rich 22 overlapping tiers for abundant, crisp particle foliage (~23,000+ particles)
  const tierCount = 22;
  const yBottom = -2.88;
  const yTop = 2.94;

  for (let tier = 0; tier < tierCount; tier++) {
    const tNorm = tier / (tierCount - 1);
    const tierBaseY = THREE.MathUtils.lerp(yBottom, yTop, tNorm);
    const tierMaxR = outerRadiusAtY(tierBaseY);
    const boughsInTier = Math.round(THREE.MathUtils.lerp(17, 7, tNorm));
    const tierPhase = tier * 2.39996323;
    const tierDroop = THREE.MathUtils.lerp(0.74, 0.22, tNorm);

    for (let b = 0; b < boughsInTier; b++) {
      const boughAngle =
        tierPhase + (b / boughsInTier) * Math.PI * 2 + (rng() - 0.5) * 0.22;
      const boughLength = tierMaxR * (0.90 + rng() * 0.16);
      const particlesPerBough = Math.round(THREE.MathUtils.lerp(106, 40, tNorm));
      const boughStartY = tierBaseY + (rng() - 0.5) * 0.22;

      for (let p = 0; p < particlesPerBough; p++) {
        const u = Math.pow(rng(), 0.74);
        const rCenter = u * boughLength;

        const curveY =
          boughStartY -
          tierDroop * 0.78 * Math.pow(u, 1.15) +
          tierDroop * 0.22 * Math.pow(u, 2.8);

        const lateralEnvelope =
          (1.0 - u * 0.80) * THREE.MathUtils.lerp(0.42, 0.14, tNorm);
        const sideSign = rng() < 0.5 ? -1 : 1;
        const lateralDist = Math.pow(rng(), 0.68) * lateralEnvelope * sideSign;
        const vertSpread = (rng() - 0.5) * lateralEnvelope * 0.64;

        const radial = Math.max(0.04, rCenter - Math.abs(lateralDist) * 0.18);
        const cosA = Math.cos(boughAngle);
        const sinA = Math.sin(boughAngle);
        const perpX = -sinA;
        const perpZ = cosA;

        const x = cosA * radial + perpX * lateralDist;
        const z = sinA * radial + perpZ * lateralDist;
        const y = curveY + vertSpread;

        const expandFactor = 0.175;
        const ex = x * expandFactor;
        const ez = z * expandFactor;
        const ey = (0.05 + u * 0.10) * (1.0 - tNorm * 0.35);

        const roll = rng();
        let shadeIdx: number;
        let size: number;

        if (roll < 0.04) {
          shadeIdx = 4;
          size = 1.38 + rng() * 0.56;
        } else {
          const lightBias =
            u * 0.62 + (vertSpread > 0 ? 0.18 : 0.0) + rng() * 0.36;
          if (lightBias < 0.30) shadeIdx = 0;
          else if (lightBias < 0.56) shadeIdx = 1;
          else if (lightBias < 0.82) shadeIdx = 2;
          else shadeIdx = 3;

          const sizeRoll = rng();
          if (sizeRoll < 0.50) {
            size = 0.62 + rng() * 0.36;
          } else if (sizeRoll < 0.88) {
            size = 0.98 + rng() * 0.38;
          } else {
            size = 1.36 + rng() * 0.44;
          }
        }

        const normH = THREE.MathUtils.clamp((y + 3.4) / 6.8, 0, 1);

        pushParticle(
          arr,
          [x, y, z],
          [ex, ey, ez],
          computeScatterTarget(x, y, z, rng),
          size,
          rng(),
          normH,
          0,
          PALETTE.canopy.green[shadeIdx],
          PALETTE.canopy.pink[shadeIdx],
          PALETTE.canopy.blue[shadeIdx]
        );
      }
    }
  }

  // Dense inner conical core particles for deep silhouette body
  for (let i = 0; i < 1600; i++) {
    const hNorm = Math.pow(rng(), 0.72);
    const y = THREE.MathUtils.lerp(2.85, -3.05, hNorm);
    const maxR = outerRadiusAtY(y) * 0.78;
    const r = Math.pow(rng(), 0.55) * maxR;
    const angle = rng() * Math.PI * 2;
    const x = Math.cos(angle) * r;
    const z = Math.sin(angle) * r;

    const shadeIdx = rng() < 0.38 ? 0 : rng() < 0.75 ? 1 : 2;
    const size = 0.65 + rng() * 0.52;

    pushParticle(
      arr,
      [x, y, z],
      [x * 0.14, 0.04, z * 0.14],
      computeScatterTarget(x, y, z, rng),
      size,
      rng(),
      THREE.MathUtils.clamp((y + 3.4) / 6.8, 0, 1),
      0,
      PALETTE.canopy.green[shadeIdx],
      PALETTE.canopy.pink[shadeIdx],
      PALETTE.canopy.blue[shadeIdx]
    );
  }

  for (let i = 0; i < 560; i++) {
    const u = rng();
    const y = THREE.MathUtils.lerp(2.75, 3.46, u);
    const maxR = THREE.MathUtils.lerp(0.56, 0.04, u);
    const r = Math.pow(rng(), 0.65) * maxR;
    const angle = rng() * Math.PI * 2;
    const x = Math.cos(angle) * r;
    const z = Math.sin(angle) * r;

    const shadeIdx =
      rng() < 0.05 ? 4 : Math.min(3, Math.floor((u * 0.45 + rng() * 0.65) * 4));
    const size = shadeIdx === 4 ? 1.32 : 0.72 + rng() * 0.74;

    pushParticle(
      arr,
      [x, y, z],
      [x * 0.16, 0.06, z * 0.16],
      computeScatterTarget(x, y, z, rng),
      size,
      rng(),
      THREE.MathUtils.clamp((y + 3.4) / 6.8, 0, 1),
      0,
      PALETTE.canopy.green[shadeIdx],
      PALETTE.canopy.pink[shadeIdx],
      PALETTE.canopy.blue[shadeIdx]
    );
  }

  return buildTreeGeometry(arr);
}

function generateGarlandGeometry(rng: () => number): THREE.BufferGeometry {
  const arr = createEmptyArrays();
  const count = 340;
  const turns = 3.75;
  const yMin = -3.02;
  const yMax = 2.98;

  for (let i = 0; i < count; i++) {
    const t = i / (count - 1);
    const y = THREE.MathUtils.lerp(yMin, yMax, t);
    const baseR = outerRadiusAtY(y) * 0.97;
    const theta = t * turns * Math.PI * 2 + 0.72;
    const sag = Math.sin(t * turns * Math.PI * 4) * 0.05;

    const x = Math.cos(theta) * baseR;
    const z = Math.sin(theta) * baseR;
    const posY = y + sag;

    const expandFactor = 0.175;
    const ex = x * expandFactor;
    const ez = z * expandFactor;
    const ey = 0.05;

    const shadeIdx = i % 3 === 0 ? 1 : 0;
    const size = shadeIdx === 1 ? 2.05 : 1.68;

    pushParticle(
      arr,
      [x, posY, z],
      [ex, ey, ez],
      computeScatterTarget(x, posY, z, rng),
      size,
      rng(),
      t,
      1,
      PALETTE.garland.green[shadeIdx],
      PALETTE.garland.pink[shadeIdx],
      PALETTE.garland.blue[shadeIdx]
    );

    const jitterR = baseR + (rng() - 0.5) * 0.20;
    const jitterT = theta + (rng() - 0.5) * 0.13;
    const sx = Math.cos(jitterT) * jitterR;
    const sz = Math.sin(jitterT) * jitterR;
    const sy = posY + (rng() - 0.5) * 0.14;
    pushParticle(
      arr,
      [sx, sy, sz],
      [sx * expandFactor, ey, sz * expandFactor],
      computeScatterTarget(sx, sy, sz, rng),
      0.98,
      rng(),
      t,
      1,
      PALETTE.garland.green[1],
      PALETTE.garland.pink[1],
      PALETTE.garland.blue[1]
    );
  }

  return buildTreeGeometry(arr);
}

function generateStarGeometry(rng: () => number): THREE.BufferGeometry {
  const arr = createEmptyArrays();
  const centerY = 3.84;
  const outerR = 0.45;
  const innerR = 0.185;

  const verts: Array<[number, number]> = [];
  for (let i = 0; i < 10; i++) {
    const angle = Math.PI / 2 + (i * Math.PI) / 5;
    const r = i % 2 === 0 ? outerR : innerR;
    verts.push([Math.cos(angle) * r, Math.sin(angle) * r]);
  }

  const addDot = (
    x: number,
    y: number,
    z: number,
    bright: boolean,
    sizeScale = 1.0
  ) => {
    const shadeIdx = bright ? 1 : 0;
    pushParticle(
      arr,
      [x, centerY + y, z],
      [0, 0.08, 0],
      computeScatterTarget(x, centerY + y, z, rng),
      (bright ? 1.5 : 1.16) * sizeScale,
      rng(),
      1.0,
      2,
      PALETTE.star.green[shadeIdx],
      PALETTE.star.pink[shadeIdx],
      PALETTE.star.blue[shadeIdx]
    );
  };

  for (let i = 0; i < 10; i++) {
    const a = verts[i];
    const b = verts[(i + 1) % 10];
    const steps = 12;
    for (let s = 0; s < steps; s++) {
      const f = s / steps;
      const x = THREE.MathUtils.lerp(a[0], b[0], f);
      const y = THREE.MathUtils.lerp(a[1], b[1], f);
      addDot(x, y, 0.032, s === 0 && i % 2 === 0, 1.05);
      addDot(x, y, -0.032, false, 0.85);
    }
  }

  for (let i = 0; i < 10; i++) {
    const v = verts[i];
    const steps = i % 2 === 0 ? 8 : 5;
    for (let s = 1; s < steps; s++) {
      const f = s / steps;
      const zPeak = 0.072 * (1 - f);
      addDot(v[0] * f, v[1] * f, zPeak, s === 1, 0.94);
      addDot(v[0] * f, v[1] * f, -zPeak, false, 0.82);
    }
  }

  // Fill inner facets of the 5-pointed star with crisp particles
  for (let i = 0; i < 10; i++) {
    const a = verts[i];
    const b = verts[(i + 1) % 10];
    for (let r = 0; r < 4; r++) {
      const rf = (r + 1) / 5;
      for (let t = 0; t < 3; t++) {
        const tf = (t + 0.5) / 3;
        const px = THREE.MathUtils.lerp(a[0], b[0], tf) * rf;
        const py = THREE.MathUtils.lerp(a[1], b[1], tf) * rf;
        addDot(px, py, 0.015 * (1 - rf), r === 0, 0.84);
      }
    }
  }

  addDot(0, 0, 0.06, true, 1.25);
  addDot(0, 0, -0.06, true, 1.08);

  return buildTreeGeometry(arr);
}

interface GroundGiftSpec {
  cx: number;
  floorY: number;
  cz: number;
  w: number;
  h: number;
  d: number;
  rotY: number;
  gBody: [THREE.Color, THREE.Color];
  pBody: [THREE.Color, THREE.Color];
  bBody: [THREE.Color, THREE.Color];
  gRibbon: THREE.Color;
  pRibbon: THREE.Color;
  bRibbon: THREE.Color;
}

/**
 * Generates an abundant Western Christmas pile of 12 dense, sharply recognizable
 * particle gift boxes (complete with overhanging lids, crossed ribbons, and 3D particle bows)
 * flanking both the left and right sides of the tree base right on initial load.
 */
function generateGroundGiftsGeometry(rng: () => number): THREE.BufferGeometry {
  const arr = createEmptyArrays();

  const redBody: [THREE.Color, THREE.Color] = [
    new THREE.Color('#b81f35'),
    new THREE.Color('#f04860'),
  ];
  const emeraldBody: [THREE.Color, THREE.Color] = [
    new THREE.Color('#137a3e'),
    new THREE.Color('#2cd16b'),
  ];
  const royalBlueBody: [THREE.Color, THREE.Color] = [
    new THREE.Color('#184f9e'),
    new THREE.Color('#4793f5'),
  ];
  const champagneBody: [THREE.Color, THREE.Color] = [
    new THREE.Color('#9c702d'),
    new THREE.Color('#e3b464'),
  ];

  const roseDark: [THREE.Color, THREE.Color] = [
    new THREE.Color('#8c1e53'),
    new THREE.Color('#e3599b'),
  ];
  const blushPink: [THREE.Color, THREE.Color] = [
    new THREE.Color('#b33b72'),
    new THREE.Color('#ff8ec2'),
  ];
  const plumBody: [THREE.Color, THREE.Color] = [
    new THREE.Color('#5c194a'),
    new THREE.Color('#ba4ca0'),
  ];

  const iceNavy: [THREE.Color, THREE.Color] = [
    new THREE.Color('#113b75'),
    new THREE.Color('#358be6'),
  ];
  const frostCyan: [THREE.Color, THREE.Color] = [
    new THREE.Color('#136599'),
    new THREE.Color('#4fc8fa'),
  ];
  const slateSilver: [THREE.Color, THREE.Color] = [
    new THREE.Color('#39649c'),
    new THREE.Color('#99cdf5'),
  ];

  const goldRibbon = new THREE.Color('#ffd97d');
  const rubyRibbon = new THREE.Color('#ff5e78');
  const roseGoldRibbon = new THREE.Color('#ffcfb0');
  const silverRibbon = new THREE.Color('#f0f8ff');

  const yFloor = -3.30;

  const specs: GroundGiftSpec[] = [
    // --- Left side gift pile (6 boxes, including stacked box) ---
    {
      cx: -3.28,
      floorY: yFloor,
      cz: 0.35,
      w: 1.06,
      h: 0.86,
      d: 1.06,
      rotY: 0.34,
      gBody: redBody,
      pBody: roseDark,
      bBody: iceNavy,
      gRibbon: goldRibbon,
      pRibbon: roseGoldRibbon,
      bRibbon: silverRibbon,
    },
    {
      cx: -3.24,
      floorY: yFloor + 0.88,
      cz: 0.33,
      w: 0.62,
      h: 0.48,
      d: 0.62,
      rotY: 0.78,
      gBody: emeraldBody,
      pBody: blushPink,
      bBody: frostCyan,
      gRibbon: goldRibbon,
      pRibbon: silverRibbon,
      bRibbon: silverRibbon,
    },
    {
      cx: -4.48,
      floorY: yFloor,
      cz: -0.15,
      w: 0.78,
      h: 1.18,
      d: 0.78,
      rotY: -0.28,
      gBody: royalBlueBody,
      pBody: plumBody,
      bBody: slateSilver,
      gRibbon: goldRibbon,
      pRibbon: roseGoldRibbon,
      bRibbon: silverRibbon,
    },
    {
      cx: -2.28,
      floorY: yFloor,
      cz: 0.98,
      w: 0.90,
      h: 0.52,
      d: 0.74,
      rotY: 0.22,
      gBody: champagneBody,
      pBody: blushPink,
      bBody: frostCyan,
      gRibbon: rubyRibbon,
      pRibbon: roseGoldRibbon,
      bRibbon: silverRibbon,
    },
    {
      cx: -4.92,
      floorY: yFloor,
      cz: 0.76,
      w: 0.82,
      h: 0.68,
      d: 0.82,
      rotY: 0.52,
      gBody: emeraldBody,
      pBody: roseDark,
      bBody: iceNavy,
      gRibbon: goldRibbon,
      pRibbon: roseGoldRibbon,
      bRibbon: silverRibbon,
    },
    {
      cx: -3.92,
      floorY: yFloor,
      cz: -0.92,
      w: 0.88,
      h: 0.74,
      d: 0.88,
      rotY: -0.44,
      gBody: redBody,
      pBody: plumBody,
      bBody: slateSilver,
      gRibbon: goldRibbon,
      pRibbon: silverRibbon,
      bRibbon: silverRibbon,
    },

    // --- Right side gift pile (6 boxes, including stacked box) ---
    {
      cx: 3.30,
      floorY: yFloor,
      cz: 0.40,
      w: 1.08,
      h: 0.88,
      d: 1.08,
      rotY: -0.36,
      gBody: emeraldBody,
      pBody: blushPink,
      bBody: frostCyan,
      gRibbon: goldRibbon,
      pRibbon: roseGoldRibbon,
      bRibbon: silverRibbon,
    },
    {
      cx: 3.26,
      floorY: yFloor + 0.90,
      cz: 0.38,
      w: 0.64,
      h: 0.50,
      d: 0.64,
      rotY: -0.74,
      gBody: redBody,
      pBody: roseDark,
      bBody: iceNavy,
      gRibbon: goldRibbon,
      pRibbon: silverRibbon,
      bRibbon: silverRibbon,
    },
    {
      cx: 4.50,
      floorY: yFloor,
      cz: -0.12,
      w: 0.78,
      h: 1.20,
      d: 0.78,
      rotY: 0.30,
      gBody: champagneBody,
      pBody: plumBody,
      bBody: slateSilver,
      gRibbon: rubyRibbon,
      pRibbon: roseGoldRibbon,
      bRibbon: silverRibbon,
    },
    {
      cx: 2.30,
      floorY: yFloor,
      cz: 0.96,
      w: 0.90,
      h: 0.54,
      d: 0.74,
      rotY: -0.24,
      gBody: redBody,
      pBody: roseDark,
      bBody: iceNavy,
      gRibbon: goldRibbon,
      pRibbon: roseGoldRibbon,
      bRibbon: silverRibbon,
    },
    {
      cx: 4.94,
      floorY: yFloor,
      cz: 0.72,
      w: 0.84,
      h: 0.68,
      d: 0.84,
      rotY: -0.54,
      gBody: royalBlueBody,
      pBody: blushPink,
      bBody: frostCyan,
      gRibbon: goldRibbon,
      pRibbon: roseGoldRibbon,
      bRibbon: silverRibbon,
    },
    {
      cx: 3.94,
      floorY: yFloor,
      cz: -0.90,
      w: 0.88,
      h: 0.74,
      d: 0.88,
      rotY: 0.42,
      gBody: emeraldBody,
      pBody: plumBody,
      bBody: iceNavy,
      gRibbon: goldRibbon,
      pRibbon: silverRibbon,
      bRibbon: silverRibbon,
    },
  ];

  for (const box of specs) {
    const cosY = Math.cos(box.rotY);
    const sinY = Math.sin(box.rotY);
    const hw = box.w * 0.5;
    const hd = box.d * 0.5;
    const lidOver = 1.07;
    const lidY = box.h * 0.80;
    const ribbonHalf = Math.min(box.w, box.d) * 0.115;

    const addBoxPoint = (
      lx: number,
      ly: number,
      lz: number,
      isRibbon: boolean,
      bright: boolean,
      size: number
    ) => {
      const wx = box.cx + lx * cosY - lz * sinY;
      const wz = box.cz + lx * sinY + lz * cosY;
      const wy = box.floorY + ly;

      // Keep gift box & ribbon colors constant using the Green Christmas Tree palette
      const c0 = isRibbon ? box.gRibbon : box.gBody[bright ? 1 : 0];

      pushParticle(
        arr,
        [wx, wy, wz],
        [wx * 0.06, 0.03, wz * 0.06],
        computeScatterTarget(wx, wy, wz, rng),
        size,
        rng(),
        0.05,
        isRibbon ? 4 : 3,
        c0,
        c0,
        c0
      );
    };

    const addLine = (
      x0: number,
      y0: number,
      z0: number,
      x1: number,
      y1: number,
      z1: number,
      steps: number,
      isRibbon: boolean,
      size: number
    ) => {
      for (let i = 0; i <= steps; i++) {
        const f = i / steps;
        addBoxPoint(
          THREE.MathUtils.lerp(x0, x1, f),
          THREE.MathUtils.lerp(y0, y1, f),
          THREE.MathUtils.lerp(z0, z1, f),
          isRibbon,
          true,
          size
        );
      }
    };

    // 1. Razor-sharp edges of box base & overhanging lid
    const eSteps = 16;
    const corners: Array<[number, number]> = [
      [-hw, -hd],
      [hw, -hd],
      [hw, hd],
      [-hw, hd],
    ];
    for (let i = 0; i < 4; i++) {
      const [ax, az] = corners[i];
      const [bx, bz] = corners[(i + 1) % 4];
      addLine(ax, 0, az, bx, 0, bz, eSteps, false, 1.04);
      addLine(ax, 0, az, ax, lidY, az, eSteps, false, 1.04);
      // Lid bottom & top overhang edges
      addLine(ax * lidOver, lidY, az * lidOver, bx * lidOver, lidY, bz * lidOver, eSteps, false, 1.08);
      addLine(ax * lidOver, box.h, az * lidOver, bx * lidOver, box.h, bz * lidOver, eSteps, false, 1.12);
      addLine(ax * lidOver, lidY, az * lidOver, ax * lidOver, box.h, az * lidOver, 6, false, 1.08);
    }

    // 2. Dense side faces (body + lid band) with ribbon stripe highlighting
    const uCount = 10;
    const vCount = 9;
    for (let s = 0; s < 4; s++) {
      const [ax, az] = corners[s];
      const [bx, bz] = corners[(s + 1) % 4];
      for (let iu = 0; iu < uCount; iu++) {
        const u = (iu + 0.5) / uCount;
        const onRibbon = Math.abs(u - 0.5) * (s % 2 === 0 ? box.w : box.d) < ribbonHalf;
        for (let iv = 0; iv < vCount; iv++) {
          const v = (iv + 0.5) / vCount;
          const y = v * box.h;
          const scale = y >= lidY ? lidOver : 1.0;
          const px = THREE.MathUtils.lerp(ax, bx, u) * scale + (rng() - 0.5) * 0.015;
          const pz = THREE.MathUtils.lerp(az, bz, u) * scale + (rng() - 0.5) * 0.015;
          const py = y + (rng() - 0.5) * 0.015;
          addBoxPoint(
            px,
            py,
            pz,
            onRibbon,
            onRibbon || y >= lidY || rng() < 0.25,
            onRibbon ? 1.18 : 0.82 + rng() * 0.25
          );
        }
      }
    }

    // 3. Dense lid top face + crisp crossed ribbon bands
    const topU = 9;
    const topV = 9;
    for (let ix = 0; ix < topU; ix++) {
      const ux = (ix + 0.5) / topU - 0.5;
      for (let iz = 0; iz < topV; iz++) {
        const uz = (iz + 0.5) / topV - 0.5;
        const px = ux * box.w * lidOver;
        const pz = uz * box.d * lidOver;
        const onRibbon =
          Math.abs(px) < ribbonHalf || Math.abs(pz) < ribbonHalf;
        addBoxPoint(
          px,
          box.h + 0.01,
          pz,
          onRibbon,
          true,
          onRibbon ? 1.22 : 0.84 + rng() * 0.24
        );
      }
    }

    // 4. 3D Particle Bow on top of the lid (4 loops + bright center knot)
    const bowRadius = Math.min(box.w, box.d) * 0.22;
    for (let loop = 0; loop < 4; loop++) {
      const la = loop * (Math.PI * 0.5) + Math.PI * 0.25;
      const lCos = Math.cos(la);
      const lSin = Math.sin(la);
      const steps = 16;
      for (let k = 0; k < steps; k++) {
        const t = (k / steps) * Math.PI * 2;
        const rad = bowRadius * (0.5 + 0.5 * Math.sin(t * 0.5));
        const loopX = lCos * rad;
        const loopZ = lSin * rad;
        const loopY = box.h + 0.05 + Math.sin(t * 0.5) * (bowRadius * 0.58);
        addBoxPoint(loopX, loopY, loopZ, true, true, 1.22);
      }
    }
    for (let k = 0; k < 8; k++) {
      const angle = (k / 8) * Math.PI * 2;
      addBoxPoint(
        Math.cos(angle) * 0.04,
        box.h + 0.07,
        Math.sin(angle) * 0.04,
        true,
        true,
        1.32
      );
    }
  }

  return buildTreeGeometry(arr);
}

interface MeteorState {
  active: boolean;
  elapsed: number;
  duration: number;
  cooldown: number;
  startX: number;
  startY: number;
  z: number;
  dirX: number;
  dirY: number;
  speed: number;
  length: number;
  thickness: number;
}

interface MeteorField {
  mesh: THREE.Mesh;
  geometry: THREE.BufferGeometry;
  material: THREE.ShaderMaterial;
  update: (dt: number) => void;
}

const METEOR_VERTEX_SHADER = /* glsl */ `
  attribute float aOpacity;
  varying vec2 vUv;
  varying float vOpacity;

  void main() {
    vUv = uv;
    vOpacity = aOpacity;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

const METEOR_FRAGMENT_SHADER = /* glsl */ `
  varying vec2 vUv;
  varying float vOpacity;

  void main() {
    if (vOpacity <= 0.005) discard;

    // vUv.x: 0.0 = tail tip, 1.0 = bright star head
    float distCenter = abs(vUv.y - 0.5) * 2.0;
    float coreBeam = exp(-distCenter * distCenter * 12.0);
    float tailTrail = pow(clamp(vUv.x, 0.0, 1.0), 2.5);
    float headSpot = exp(-pow((1.0 - vUv.x) * 14.0, 2.0)) * exp(-distCenter * distCenter * 3.8);

    float intensity = (coreBeam * tailTrail * 0.72 + headSpot * 1.15) * vOpacity;
    if (intensity < 0.01) discard;

    vec3 tailColor = vec3(0.78, 0.90, 1.0);
    vec3 headColor = vec3(1.0, 0.97, 0.88);
    vec3 col = mix(tailColor, headColor, clamp(vUv.x * 1.1, 0.0, 1.0));

    gl_FragColor = vec4(col * intensity, clamp(intensity, 0.0, 0.96));
  }
`;

/**
 * Creates 16 staggered background shooting stars (meteors) gliding smoothly in one
 * consistent direction (upper-right to lower-left) across the sky behind the tree (z <= -5.5).
 */
function createMeteorField(rng: () => number): MeteorField {
  const count = 16;
  const positions = new Float32Array(count * 4 * 3);
  const uvs = new Float32Array(count * 4 * 2);
  const opacities = new Float32Array(count * 4);
  const indices: number[] = [];

  for (let i = 0; i < count; i++) {
    const uvBase = i * 8;
    // Quad vertices: 0=tail-top, 1=tail-bot, 2=head-top, 3=head-bot
    uvs[uvBase] = 0;
    uvs[uvBase + 1] = 1;
    uvs[uvBase + 2] = 0;
    uvs[uvBase + 3] = 0;
    uvs[uvBase + 4] = 1;
    uvs[uvBase + 5] = 1;
    uvs[uvBase + 6] = 1;
    uvs[uvBase + 7] = 0;

    const vBase = i * 4;
    indices.push(vBase, vBase + 1, vBase + 2, vBase + 2, vBase + 1, vBase + 3);
  }

  const geometry = new THREE.BufferGeometry();
  const posAttr = new THREE.BufferAttribute(positions, 3);
  posAttr.setUsage(THREE.DynamicDrawUsage);
  const opAttr = new THREE.BufferAttribute(opacities, 1);
  opAttr.setUsage(THREE.DynamicDrawUsage);

  geometry.setAttribute('position', posAttr);
  geometry.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
  geometry.setAttribute('aOpacity', opAttr);
  geometry.setIndex(indices);
  geometry.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, 1, -7.5), 28);

  const material = new THREE.ShaderMaterial({
    vertexShader: METEOR_VERTEX_SHADER,
    fragmentShader: METEOR_FRAGMENT_SHADER,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
  });

  const mesh = new THREE.Mesh(geometry, material);
  mesh.name = 'background-shooting-stars';
  mesh.renderOrder = -3;
  mesh.frustumCulled = false;

  const states: MeteorState[] = [];
  const spawnMeteor = (m: MeteorState, initialDelay: number) => {
    // Uniform direction: upper-right toward lower-left with subtle natural variance
    const angle = -(Math.PI - (0.32 + rng() * 0.12));
    m.dirX = Math.cos(angle);
    m.dirY = Math.sin(angle);
    // Wide distribution across left, center behind tree, and right horizon
    m.startX = -8.0 + rng() * 28.0;
    m.startY = -0.2 + rng() * 7.6;
    m.z = -5.5 - rng() * 6.0;
    m.speed = 7.6 + rng() * 5.8;
    m.length = 2.5 + rng() * 2.4;
    m.thickness = 0.072 + rng() * 0.055;
    m.duration = 0.72 + rng() * 0.58;
    m.elapsed = 0;
    m.cooldown = initialDelay;
    m.active = initialDelay <= 0;
  };

  for (let i = 0; i < count; i++) {
    const m: MeteorState = {
      active: false,
      elapsed: 0,
      duration: 1,
      cooldown: 0,
      startX: 0,
      startY: 0,
      z: -7,
      dirX: -0.92,
      dirY: -0.38,
      speed: 10,
      length: 3,
      thickness: 0.1,
    };
    spawnMeteor(m, i < 3 ? i * 0.25 : 0.4 + rng() * 2.5);
    states.push(m);
  }

  const update = (dt: number) => {
    for (let i = 0; i < count; i++) {
      const m = states[i];
      const vBase = i * 4;
      const pBase = vBase * 3;

      if (!m.active) {
        m.cooldown -= dt;
        if (m.cooldown <= 0) {
          m.active = true;
          m.elapsed = 0;
        } else {
          opacities[vBase] = 0;
          opacities[vBase + 1] = 0;
          opacities[vBase + 2] = 0;
          opacities[vBase + 3] = 0;
          continue;
        }
      }

      m.elapsed += dt;
      if (m.elapsed >= m.duration) {
        spawnMeteor(m, 0.25 + rng() * 2.1);
        opacities[vBase] = 0;
        opacities[vBase + 1] = 0;
        opacities[vBase + 2] = 0;
        opacities[vBase + 3] = 0;
        continue;
      }

      const progress = m.elapsed / m.duration;
      const fade = Math.sin(progress * Math.PI);
      const opacity = Math.pow(fade, 0.7) * 0.92;

      const headX = m.startX + m.dirX * m.speed * m.elapsed;
      const headY = m.startY + m.dirY * m.speed * m.elapsed;
      const curLen = m.length * (0.45 + 0.55 * Math.min(1, progress * 2.4));
      const tailX = headX - m.dirX * curLen;
      const tailY = headY - m.dirY * curLen;

      const perpX = -m.dirY * m.thickness;
      const perpY = m.dirX * m.thickness;

      // 0: tail top
      positions[pBase] = tailX + perpX;
      positions[pBase + 1] = tailY + perpY;
      positions[pBase + 2] = m.z;
      // 1: tail bot
      positions[pBase + 3] = tailX - perpX;
      positions[pBase + 4] = tailY - perpY;
      positions[pBase + 5] = m.z;
      // 2: head top
      positions[pBase + 6] = headX + perpX;
      positions[pBase + 7] = headY + perpY;
      positions[pBase + 8] = m.z;
      // 3: head bot
      positions[pBase + 9] = headX - perpX;
      positions[pBase + 10] = headY - perpY;
      positions[pBase + 11] = m.z;

      opacities[vBase] = opacity;
      opacities[vBase + 1] = opacity;
      opacities[vBase + 2] = opacity;
      opacities[vBase + 3] = opacity;
    }

    posAttr.needsUpdate = true;
    opAttr.needsUpdate = true;
  };

  return { mesh, geometry, material, update };
}

/**
 * Dense, heavily textured Global Background Snowfall System strictly behind the tree (z <= -2.3):
 * - 2,600 drifting white micro/medium snow flakes across the entire backdrop
 * - 1,400 undulating snow drift ribbon particles beneath & flanking the tree
 * - 185 large 6-pointed crystalline snowflakes (size 4.2 - 8.2) for dramatic winter heavy snow
 * - 140 large soft plush snow orbs for spatial depth
 */
function generateBackgroundSnowGeometry(rng: () => number): THREE.BufferGeometry {
  const positions: number[] = [];
  const sizes: number[] = [];
  const seeds: number[] = [];
  const speeds: number[] = [];
  const swayAmps: number[] = [];
  const kinds: number[] = [];

  const pushFlake = (
    x: number,
    y: number,
    z: number,
    size: number,
    speed: number,
    swayAmp: number,
    kind: number
  ) => {
    positions.push(x, y, z);
    sizes.push(size);
    seeds.push(rng());
    speeds.push(speed);
    swayAmps.push(swayAmp);
    kinds.push(kind);
  };

  // 1. Dense small/medium falling snow particles behind tree
  for (let i = 0; i < 1800; i++) {
    const x = (rng() - 0.5) * 34.0;
    const y = -7.5 + rng() * 17.0;
    const z = -2.5 - rng() * 9.5;
    const size = 0.65 + Math.pow(rng(), 1.35) * 1.45;
    const speed = 0.28 + rng() * 0.62;
    const swayAmp = 0.20 + rng() * 0.42;
    pushFlake(x, y, z, size, speed, swayAmp, 0);
  }

  // 2. Lush snow-drift wave beneath & beside the tree base
  for (let i = 0; i < 950; i++) {
    const t = rng();
    const x = THREE.MathUtils.lerp(-15.5, 15.5, t);
    const band = i % 3;
    const z = -3.4 + Math.sin(x * 0.36 + band) * 1.3 - rng() * 2.8;
    const baseY = -3.55 - Math.abs(x) * 0.04 + Math.cos(x * 0.45 + band) * 0.40;
    const y = baseY + (rng() - 0.5) * 1.05;
    const size = 0.78 + rng() * 1.35;
    pushFlake(x, y, z, size, 0, 0.16, 1);
  }

  // 3. Large 6-pointed heavy-snowfall crystal snowflakes
  for (let i = 0; i < 130; i++) {
    const x = (rng() - 0.5) * 30.0;
    const y = -7.5 + rng() * 17.0;
    const z = -2.35 - rng() * 6.2;
    const size = 4.0 + rng() * 3.6;
    const speed = 0.32 + rng() * 0.55;
    const swayAmp = 0.30 + rng() * 0.48;
    pushFlake(x, y, z, size, speed, swayAmp, 2);
  }

  // 4. Large plush heavy snow orbs for winter blizzard depth
  for (let i = 0; i < 95; i++) {
    const x = (rng() - 0.5) * 32.0;
    const y = -7.5 + rng() * 17.0;
    const z = -3.0 - rng() * 7.5;
    const size = 3.4 + rng() * 3.5;
    const speed = 0.24 + rng() * 0.46;
    const swayAmp = 0.28 + rng() * 0.42;
    pushFlake(x, y, z, size, speed, swayAmp, 3);
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('aSize', new THREE.Float32BufferAttribute(sizes, 1));
  geo.setAttribute('aSeed', new THREE.Float32BufferAttribute(seeds, 1));
  geo.setAttribute('aSpeed', new THREE.Float32BufferAttribute(speeds, 1));
  geo.setAttribute('aSwayAmp', new THREE.Float32BufferAttribute(swayAmps, 1));
  geo.setAttribute('aKind', new THREE.Float32BufferAttribute(kinds, 1));
  geo.computeBoundingSphere();
  return geo;
}

interface GiftBoxRig {
  group: THREE.Group;
  bodyMaterial: THREE.MeshPhysicalMaterial;
  ribbonMaterial: THREE.MeshStandardMaterial;
  geometries: THREE.BufferGeometry[];
  materials: THREE.Material[];
}

interface PhotoCardSlot {
  cardGroup: THREE.Group;
  angle: number;
  photoMaterial: THREE.MeshBasicMaterial;
  photoTexture: THREE.Texture;
}

interface PhotoCarouselRig {
  group: THREE.Group;
  trimMaterial: THREE.MeshStandardMaterial;
  cards: PhotoCardSlot[];
  geometries: THREE.BufferGeometry[];
  materials: THREE.Material[];
}

function createRoundedBoxGeometry(
  width: number,
  height: number,
  depth: number,
  radius: number,
  bevel: number
): THREE.BufferGeometry {
  const w = width - bevel * 2;
  const d = depth - bevel * 2;
  const hw = w / 2;
  const hd = d / 2;
  const r = Math.min(radius, hw * 0.45, hd * 0.45);

  const shape = new THREE.Shape();
  shape.moveTo(-hw + r, -hd);
  shape.lineTo(hw - r, -hd);
  shape.quadraticCurveTo(hw, -hd, hw, -hd + r);
  shape.lineTo(hw, hd - r);
  shape.quadraticCurveTo(hw, hd, hw - r, hd);
  shape.lineTo(-hw + r, hd);
  shape.quadraticCurveTo(-hw, hd, -hw, hd - r);
  shape.lineTo(-hw, -hd + r);
  shape.quadraticCurveTo(-hw, -hd, -hw + r, -hd);

  const extrudeDepth = Math.max(0.05, height - bevel * 2);
  const geo = new THREE.ExtrudeGeometry(shape, {
    depth: extrudeDepth,
    bevelEnabled: true,
    bevelThickness: bevel,
    bevelSize: bevel,
    bevelSegments: 4,
    curveSegments: 6,
  });
  geo.rotateX(-Math.PI / 2);
  geo.center();
  return geo;
}

function createGiftBoxRig(): GiftBoxRig {
  const group = new THREE.Group();
  group.name = 'christmas-gift-box';
  group.visible = false;
  group.scale.setScalar(0.001);

  const geometries: THREE.BufferGeometry[] = [];
  const materials: THREE.Material[] = [];

  const bodyMaterial = new THREE.MeshPhysicalMaterial({
    color: PALETTE.giftBody.green.clone(),
    roughness: 0.56,
    metalness: 0.14,
    clearcoat: 0.22,
    clearcoatRoughness: 0.42,
  });

  const ribbonMaterial = new THREE.MeshStandardMaterial({
    color: PALETTE.giftRibbon.green.clone(),
    roughness: 0.20,
    metalness: 0.85,
    emissive: PALETTE.giftRibbon.green.clone(),
    emissiveIntensity: 0.18,
  });

  materials.push(bodyMaterial, ribbonMaterial);

  const bodyGeo = createRoundedBoxGeometry(2.15, 1.65, 2.15, 0.14, 0.06);
  geometries.push(bodyGeo);
  const bodyMesh = new THREE.Mesh(bodyGeo, bodyMaterial);
  bodyMesh.position.y = -0.18;
  group.add(bodyMesh);

  const lidGeo = createRoundedBoxGeometry(2.34, 0.42, 2.34, 0.16, 0.05);
  geometries.push(lidGeo);
  const lidMesh = new THREE.Mesh(lidGeo, bodyMaterial);
  lidMesh.position.y = 0.72;
  group.add(lidMesh);

  const bandAGeo = new THREE.BoxGeometry(0.32, 1.72, 2.22);
  const bandBGeo = new THREE.BoxGeometry(2.22, 1.72, 0.32);
  geometries.push(bandAGeo, bandBGeo);
  const bandA = new THREE.Mesh(bandAGeo, ribbonMaterial);
  bandA.position.y = -0.16;
  const bandB = new THREE.Mesh(bandBGeo, ribbonMaterial);
  bandB.position.y = -0.16;
  group.add(bandA, bandB);

  const lidBandAGeo = new THREE.BoxGeometry(0.34, 0.46, 2.40);
  const lidBandBGeo = new THREE.BoxGeometry(2.40, 0.46, 0.34);
  geometries.push(lidBandAGeo, lidBandBGeo);
  const lidBandA = new THREE.Mesh(lidBandAGeo, ribbonMaterial);
  lidBandA.position.y = 0.73;
  const lidBandB = new THREE.Mesh(lidBandBGeo, ribbonMaterial);
  lidBandB.position.y = 0.73;
  group.add(lidBandA, lidBandB);

  const knotGeo = new THREE.SphereGeometry(0.20, 18, 14);
  geometries.push(knotGeo);
  const knotMesh = new THREE.Mesh(knotGeo, ribbonMaterial);
  knotMesh.scale.set(1.15, 0.82, 1.15);
  knotMesh.position.y = 1.03;
  group.add(knotMesh);

  const loopGeo = new THREE.TorusGeometry(0.32, 0.085, 12, 28);
  geometries.push(loopGeo);
  const loopAngles = [0, Math.PI / 2, Math.PI, (Math.PI * 3) / 2];
  for (const angle of loopAngles) {
    const loopPivot = new THREE.Group();
    loopPivot.position.y = 1.06;
    loopPivot.rotation.y = angle + Math.PI / 4;

    const loopMesh = new THREE.Mesh(loopGeo, ribbonMaterial);
    loopMesh.position.set(0.28, 0.14, 0);
    loopMesh.rotation.z = -0.42;
    loopMesh.scale.set(1.15, 0.75, 0.65);
    loopPivot.add(loopMesh);
    group.add(loopPivot);
  }

  const tailCurveL = new THREE.CatmullRomCurve3([
    new THREE.Vector3(-0.08, 1.02, 0.08),
    new THREE.Vector3(-0.42, 1.04, 0.44),
    new THREE.Vector3(-0.68, 0.96, 0.78),
  ]);
  const tailCurveR = new THREE.CatmullRomCurve3([
    new THREE.Vector3(0.08, 1.02, 0.08),
    new THREE.Vector3(0.45, 1.03, 0.40),
    new THREE.Vector3(0.72, 0.96, 0.74),
  ]);
  const tailLGeo = new THREE.TubeGeometry(tailCurveL, 14, 0.06, 8, false);
  const tailRGeo = new THREE.TubeGeometry(tailCurveR, 14, 0.06, 8, false);
  geometries.push(tailLGeo, tailRGeo);
  const tailL = new THREE.Mesh(tailLGeo, ribbonMaterial);
  const tailR = new THREE.Mesh(tailRGeo, ribbonMaterial);
  tailL.scale.set(1, 0.45, 1);
  tailR.scale.set(1, 0.45, 1);
  group.add(tailL, tailR);

  return { group, bodyMaterial, ribbonMaterial, geometries, materials };
}

/**
 * Builds a 5-card circular 3D Polaroid carousel revealed when BOTH hands open together.
 * Moving palm(s) left/right rotates the ring smoothly so all 5 photos can be browsed.
 */
function createPhotoCarouselRig(maxAnisotropy: number): PhotoCarouselRig {
  const group = new THREE.Group();
  group.name = 'christmas-photo-carousel';
  group.visible = false;
  group.scale.setScalar(0.001);

  const geometries: THREE.BufferGeometry[] = [];
  const materials: THREE.Material[] = [];

  const cardMat = new THREE.MeshPhysicalMaterial({
    color: '#faf6ee',
    roughness: 0.45,
    metalness: 0.05,
    clearcoat: 0.15,
  });

  const trimMaterial = new THREE.MeshStandardMaterial({
    color: PALETTE.giftRibbon.green.clone(),
    roughness: 0.22,
    metalness: 0.85,
    emissive: PALETTE.giftRibbon.green.clone(),
    emissiveIntensity: 0.16,
  });

  materials.push(cardMat, trimMaterial);

  const backingGeo = createRoundedBoxGeometry(2.35, 0.08, 2.95, 0.11, 0.025);
  backingGeo.rotateX(Math.PI / 2);
  const rimGeo = createRoundedBoxGeometry(2.46, 0.06, 3.06, 0.13, 0.025);
  rimGeo.rotateX(Math.PI / 2);
  const photoGeo = new THREE.PlaneGeometry(2.02, 2.44);
  geometries.push(backingGeo, rimGeo, photoGeo);

  const cardCount = 5;
  const radius = 3.25;
  const cards: PhotoCardSlot[] = [];

  for (let i = 0; i < cardCount; i++) {
    const angle = (i * Math.PI * 2) / cardCount;
    const cardGroup = new THREE.Group();
    cardGroup.position.set(Math.sin(angle) * radius, 0, Math.cos(angle) * radius);
    cardGroup.rotation.y = angle;

    const backingMesh = new THREE.Mesh(backingGeo, cardMat);
    const rimMesh = new THREE.Mesh(rimGeo, trimMaterial);
    rimMesh.position.z = -0.02;

    const defaultTex = createDefaultHolidayPhotoTexture(i, maxAnisotropy);
    const photoMaterial = new THREE.MeshBasicMaterial({ map: defaultTex });
    materials.push(photoMaterial);

    const frontPhotoMesh = new THREE.Mesh(photoGeo, photoMaterial);
    frontPhotoMesh.position.set(0, 0.11, 0.052);

    const backPhotoMesh = new THREE.Mesh(photoGeo, photoMaterial);
    backPhotoMesh.position.set(0, 0.11, -0.062);
    backPhotoMesh.rotation.y = Math.PI;

    cardGroup.add(backingMesh, rimMesh, frontPhotoMesh, backPhotoMesh);
    group.add(cardGroup);

    cards.push({
      cardGroup,
      angle,
      photoMaterial,
      photoTexture: defaultTex,
    });
  }

  return {
    group,
    trimMaterial,
    cards,
    geometries,
    materials,
  };
}

interface BokehBackdropData {
  geometry: THREE.BufferGeometry;
  material: THREE.PointsMaterial;
  points: THREE.Points;
}

function createWhiteBokehLayer(
  rng: () => number,
  spriteMap: THREE.Texture
): BokehBackdropData {
  const count = 88;
  const positions = new Float32Array(count * 3);

  for (let i = 0; i < count; i++) {
    positions[i * 3] = (rng() - 0.5) * 30.0;
    positions[i * 3 + 1] = -6.5 + rng() * 14.5;
    positions[i * 3 + 2] = -3.8 - rng() * 7.5;
  }

  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geometry.computeBoundingSphere();

  const material = new THREE.PointsMaterial({
    color: '#ffffff',
    size: 0.48,
    map: spriteMap,
    transparent: true,
    opacity: 0.28,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    sizeAttenuation: true,
  });

  const points = new THREE.Points(geometry, material);
  points.name = 'white-bokeh-atmosphere';
  points.renderOrder = -2;

  return { geometry, material, points };
}

export class ChristmasTreeEngine {
  private container: HTMLElement;
  private renderer: THREE.WebGLRenderer;
  private composer: EffectComposer | null = null;
  private bloomPass: UnrealBloomPass | null = null;
  private scene: THREE.Scene;
  private camera: THREE.PerspectiveCamera;
  private treeGroup: THREE.Group;
  private treeMaterial: THREE.ShaderMaterial;
  private snowMaterial: THREE.ShaderMaterial;
  private spriteTexture: THREE.CanvasTexture;
  private crystalTexture: THREE.CanvasTexture;
  private bokehLayer: BokehBackdropData;
  private meteorField: MeteorField;
  private giftBox: GiftBoxRig;
  private photoCarousel: PhotoCarouselRig;
  private hasCustomPhoto = false;
  private geometries: THREE.BufferGeometry[] = [];
  private envRT: THREE.WebGLRenderTarget | null = null;
  private isSoftwareGl: boolean;
  private visualConfig: ParticleVisualConfig;
  private frameId = 0;
  private disposed = false;
  private lastTimeMs = 0;

  // Logical state: idle -> lit (1st open) -> gift (2nd open) | photo (both hands open)
  private currentTheme: ThemeId = 'green';
  private stage: TreeStage = 'idle';

  // Stage 1: Expand & Light animation state (900ms)
  private expandValue = 0;
  private lightWaveValue = 0;
  private expandAnimActive = false;
  private expandAnimElapsed = 0;
  private expandAnimStartExpand = 0;
  private expandAnimStartLight = 0;
  private readonly EXPAND_DURATION = 0.9;

  // Stage 2: Scatter particles & Gift Box reveal (1100ms)
  private scatterValue = 0;
  private giftRevealValue = 0;
  private giftAnimActive = false;
  private giftAnimElapsed = 0;
  private giftAnimStartScatter = 0;
  private giftAnimStartReveal = 0;
  private readonly GIFT_DURATION = 1.1;

  // Stage 3: Two-Hand Open Photo reveal (950ms)
  private photoRevealValue = 0;
  private photoAnimActive = false;
  private photoAnimElapsed = 0;
  private photoAnimStartScatter = 0;
  private photoAnimStartGift = 0;
  private photoAnimStartPhoto = 0;
  private readonly PHOTO_DURATION = 0.95;

  // Color transition state (450ms)
  private colorWeights: [number, number, number] = [1, 0, 0];
  private colorAnimActive = false;
  private colorAnimElapsed = 0;
  private colorAnimDuration = 0.45;
  private colorStartWeights: [number, number, number] = [1, 0, 0];
  private colorTargetWeights: [number, number, number] = [1, 0, 0];

  // Reset transition state (750ms)
  private resetAnimActive = false;
  private resetAnimElapsed = 0;
  private readonly RESET_DURATION = 0.75;
  private resetStartExpand = 0;
  private resetStartLight = 0;
  private resetStartScatter = 0;
  private resetStartGiftReveal = 0;
  private resetStartPhotoReveal = 0;
  private resetStartRotY = 0;
  private resetStartColors: [number, number, number] = [1, 0, 0];

  // Rotation tracking state
  private currentRotY = 0;
  private targetRotY = 0;

  private onSnapshot?: (snap: TreeSnapshot) => void;
  private lastSnapshotTime = 0;

  constructor(
    container: HTMLElement,
    onSnapshot?: (snap: TreeSnapshot) => void,
    config: Partial<ParticleVisualConfig> = {}
  ) {
    this.container = container;
    this.onSnapshot = onSnapshot;
    this.visualConfig = { ...DEFAULT_VISUAL_CONFIG, ...config };

    this.isSoftwareGl = (() => {
      const probe = document.createElement('canvas').getContext('webgl2');
      if (!probe) return true;
      const ext = probe.getExtension('WEBGL_debug_renderer_info');
      const param = ext ? ext.UNMASKED_RENDERER_WEBGL : probe.RENDERER;
      const gpu = String(probe.getParameter(param));
      probe.getExtension('WEBGL_lose_context')?.loseContext();
      return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
    })();

    this.renderer = new THREE.WebGLRenderer({
      antialias: !this.isSoftwareGl,
      powerPreference: 'high-performance',
      alpha: false,
    });
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.05;

    const width = container.clientWidth || window.innerWidth;
    const height = container.clientHeight || window.innerHeight;
    const pixelRatio = this.isSoftwareGl
      ? 1
      : Math.min(window.devicePixelRatio || 1, width < 768 ? 1.25 : 1.5);
    this.renderer.setPixelRatio(pixelRatio);
    this.renderer.setSize(width, height);
    this.renderer.domElement.style.display = 'block';
    this.renderer.domElement.style.width = '100%';
    this.renderer.domElement.style.height = '100%';
    container.appendChild(this.renderer.domElement);

    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color('#021026');
    this.scene.fog = new THREE.FogExp2('#021026', 0.011);

    const pmremGenerator = new THREE.PMREMGenerator(this.renderer);
    this.envRT = pmremGenerator.fromScene(new RoomEnvironment(), 0.04);
    this.scene.environment = this.envRT.texture;
    pmremGenerator.dispose();

    const hemiLight = new THREE.HemisphereLight('#90b8f0', '#020c1d', 0.78);
    this.scene.add(hemiLight);
    const keyLight = new THREE.DirectionalLight('#ffe6be', 1.25);
    keyLight.position.set(4, 7, 8);
    this.scene.add(keyLight);
    const rimLight = new THREE.DirectionalLight('#7cc2ff', 0.55);
    rimLight.position.set(-5, 4, -6);
    this.scene.add(rimLight);

    this.camera = new THREE.PerspectiveCamera(40, width / height, 0.1, 100);
    const camDist = this.computeCameraDistance(width, height);
    this.camera.position.set(0, 0.25, camDist);
    this.camera.lookAt(0, 0.25, 0);

    const maxAniso = Math.min(this.renderer.capabilities.getMaxAnisotropy(), 8);
    this.spriteTexture = createPointSpriteTexture(maxAniso);
    this.crystalTexture = createSnowflakeCrystalTexture(maxAniso);

    this.treeMaterial = new THREE.ShaderMaterial({
      vertexShader: TREE_VERTEX_SHADER,
      fragmentShader: TREE_FRAGMENT_SHADER,
      uniforms: {
        uTime: { value: 0 },
        uPixelRatio: { value: pixelRatio },
        uViewportHeight: { value: height },
        uCameraDist: { value: camDist },
        uDofFocusOffset: { value: this.visualConfig.dofFocusOffset },
        uDofMaxBlurScale: { value: this.visualConfig.dofMaxBlurScale },
        uExpand: { value: 0 },
        uLightWave: { value: 0 },
        uScatter: { value: 0 },
        uThemeWeights: { value: new THREE.Vector3(1, 0, 0) },
        uSpriteMap: { value: this.spriteTexture },
      },
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });

    this.snowMaterial = new THREE.ShaderMaterial({
      vertexShader: BG_SNOW_VERTEX_SHADER,
      fragmentShader: BG_SNOW_FRAGMENT_SHADER,
      uniforms: {
        uTime: { value: 0 },
        uPixelRatio: { value: pixelRatio },
        uViewportHeight: { value: height },
        uCameraDist: { value: camDist },
        uSpriteMap: { value: this.spriteTexture },
        uCrystalMap: { value: this.crystalTexture },
      },
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });

    const rng = mulberry32(20261225);
    this.treeGroup = new THREE.Group();
    this.treeGroup.position.y = 0.04;

    const canopyGeo = generateCanopyGeometry(rng);
    const garlandGeo = generateGarlandGeometry(rng);
    const starGeo = generateStarGeometry(rng);
    const groundGiftsGeo = generateGroundGiftsGeometry(rng);
    const snowGeo = generateBackgroundSnowGeometry(rng);
    this.geometries.push(canopyGeo, garlandGeo, starGeo, groundGiftsGeo, snowGeo);

    const canopyPoints = new THREE.Points(canopyGeo, this.treeMaterial);
    const garlandPoints = new THREE.Points(garlandGeo, this.treeMaterial);
    const starPoints = new THREE.Points(starGeo, this.treeMaterial);
    const groundGiftsPoints = new THREE.Points(groundGiftsGeo, this.treeMaterial);
    const snowPoints = new THREE.Points(snowGeo, this.snowMaterial);

    canopyPoints.name = 'tree-canopy';
    garlandPoints.name = 'tree-garland';
    starPoints.name = 'tree-star';
    groundGiftsPoints.name = 'tree-ground-gifts';
    snowPoints.name = 'background-snowfall';
    snowPoints.renderOrder = -1;

    this.bokehLayer = createWhiteBokehLayer(rng, this.spriteTexture);
    this.geometries.push(this.bokehLayer.geometry);

    this.meteorField = createMeteorField(rng);
    this.geometries.push(this.meteorField.geometry);

    this.giftBox = createGiftBoxRig();
    this.giftBox.group.position.set(0, -0.15, 0);

    this.photoCarousel = createPhotoCarouselRig(maxAniso);
    this.photoCarousel.group.position.set(0, 0.08, 0);

    for (let i = 0; i < 5; i++) {
      const configuredUrl = CUSTOM_PHOTO_URLS[i] ?? (i === 0 ? CUSTOM_PHOTO_URL : null);
      if (configuredUrl) {
        this.setCustomPhotoUrl(configuredUrl, i);
      }
    }

    this.treeGroup.add(
      canopyPoints,
      garlandPoints,
      starPoints,
      groundGiftsPoints,
      this.giftBox.group,
      this.photoCarousel.group
    );
    this.scene.add(this.meteorField.mesh);
    this.scene.add(this.bokehLayer.points);
    this.scene.add(snowPoints);
    this.scene.add(this.treeGroup);

    if (!this.isSoftwareGl) {
      const renderTarget = new THREE.WebGLRenderTarget(
        Math.max(1, Math.floor(width * pixelRatio)),
        Math.max(1, Math.floor(height * pixelRatio)),
        {
          type: THREE.HalfFloatType,
          samples: 0,
        }
      );
      this.composer = new EffectComposer(this.renderer, renderTarget);
      this.composer.setPixelRatio(pixelRatio);
      this.composer.setSize(width, height);

      const renderPass = new RenderPass(this.scene, this.camera);
      this.bloomPass = new UnrealBloomPass(
        new THREE.Vector2(width, height),
        this.visualConfig.bloomStrength,
        this.visualConfig.bloomRadius,
        this.visualConfig.bloomThreshold
      );
      const outputPass = new OutputPass();

      this.composer.addPass(renderPass);
      this.composer.addPass(this.bloomPass);
      this.composer.addPass(outputPass);

      this.renderer.compile(this.scene, this.camera);
    }

    window.addEventListener('resize', this.handleResize);
    this.lastTimeMs = performance.now();
    this.emitSnapshot(true);
    this.scheduleNextFrame();
  }

  private computeCameraDistance(width: number, height: number): number {
    const aspect = width / Math.max(height, 1);
    if (aspect < 1.15) {
      return THREE.MathUtils.clamp(14.3 / Math.max(aspect, 0.56), 14.3, 22.8);
    }
    return 14.3;
  }

  public getCanvas(): HTMLCanvasElement {
    return this.renderer.domElement;
  }

  public getRotationY(): number {
    return this.currentRotY;
  }

  public getSnapshot(): TreeSnapshot {
    const deg = Math.round(THREE.MathUtils.radToDeg(normalizeAngleSigned(this.currentRotY)));
    return {
      theme: this.currentTheme,
      stage: this.stage,
      isExpanded: this.stage !== 'idle',
      rotationDeg: deg,
      hasCustomPhoto: this.hasCustomPhoto,
    };
  }

  public setCustomPhotoUrl(url: string, slotIndex?: number): void {
    const targetSlot =
      slotIndex !== undefined
        ? ((slotIndex % 5) + 5) % 5
        : ((Math.round(-this.currentRotY / ((Math.PI * 2) / 5)) % 5) + 5) % 5;

    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => {
      if (this.disposed) return;

      const targetW = 900;
      const targetH = 1080;
      const canvas = document.createElement('canvas');
      canvas.width = targetW;
      canvas.height = targetH;
      const ctx = canvas.getContext('2d');

      let tex: THREE.Texture;
      if (ctx && img.naturalWidth > 0 && img.naturalHeight > 0) {
        const srcAspect = img.naturalWidth / img.naturalHeight;
        const dstAspect = targetW / targetH;
        let sx = 0;
        let sy = 0;
        let sw = img.naturalWidth;
        let sh = img.naturalHeight;

        if (srcAspect > dstAspect) {
          sw = img.naturalHeight * dstAspect;
          sx = (img.naturalWidth - sw) * 0.5;
        } else {
          sh = img.naturalWidth / dstAspect;
          sy = (img.naturalHeight - sh) * 0.5;
        }

        ctx.drawImage(img, sx, sy, sw, sh, 0, 0, targetW, targetH);
        tex = new THREE.CanvasTexture(canvas);
      } else {
        tex = new THREE.Texture(img);
      }

      tex.colorSpace = THREE.SRGBColorSpace;
      tex.anisotropy = Math.min(this.renderer.capabilities.getMaxAnisotropy(), 8);
      tex.needsUpdate = true;

      const slot = this.photoCarousel.cards[targetSlot];
      const oldTex = slot.photoTexture;
      slot.photoTexture = tex;
      slot.photoMaterial.map = tex;
      slot.photoMaterial.needsUpdate = true;
      oldTex.dispose();

      this.hasCustomPhoto = true;
      this.emitSnapshot(true);
    };
    img.src = url;
  }

  public setCustomPhotoUrls(urls: string[]): void {
    if (urls.length === 0) return;
    if (urls.length === 1) {
      this.setCustomPhotoUrl(urls[0]);
      return;
    }
    const count = Math.min(urls.length, this.photoCarousel.cards.length);
    for (let i = 0; i < count; i++) {
      this.setCustomPhotoUrl(urls[i], i);
    }
  }

  /**
   * Single-hand Open Palm progression:
   * 1st Open Palm -> Lights up & expands canopy (idle -> lit)
   * 2nd Open Palm -> Scatters tree particles & reveals 3D Gift Box (lit -> gift)
   */
  public triggerOpenAction(): TreeStage {
    if (this.stage === 'idle' || this.resetAnimActive) {
      this.expand();
      return 'lit';
    }
    if (this.stage === 'lit') {
      this.revealGift();
      return 'gift';
    }
    return this.stage;
  }

  /**
   * Two-Hand Open Gesture ("两只手一起打开"):
   * Disperses particles (if not yet scattered), recedes gift box, and unveils the Photo Card!
   */
  public triggerBothHandsOpen(): TreeStage {
    this.revealPhoto();
    return 'photo';
  }

  public expand(): void {
    if (this.stage !== 'idle' && !this.resetAnimActive) return;

    this.resetAnimActive = false;
    this.giftAnimActive = false;
    this.photoAnimActive = false;
    this.stage = 'lit';
    this.expandAnimActive = true;
    this.expandAnimElapsed = 0;
    this.expandAnimStartExpand = this.expandValue;
    this.expandAnimStartLight = this.lightWaveValue;
    this.emitSnapshot(true);
  }

  public revealGift(): void {
    if (this.stage === 'gift' && !this.resetAnimActive) return;

    this.resetAnimActive = false;
    this.expandAnimActive = false;
    this.photoAnimActive = false;
    this.stage = 'gift';
    this.expandValue = 1;
    this.lightWaveValue = 1;
    this.photoRevealValue = 0;
    this.photoCarousel.group.visible = false;

    this.giftAnimActive = true;
    this.giftAnimElapsed = 0;
    this.giftAnimStartScatter = this.scatterValue;
    this.giftAnimStartReveal = this.giftRevealValue;
    this.giftBox.group.visible = true;
    this.emitSnapshot(true);
  }

  public revealPhoto(): void {
    if (this.stage === 'photo' && !this.resetAnimActive) return;

    this.resetAnimActive = false;
    this.expandAnimActive = false;
    this.giftAnimActive = false;
    this.stage = 'photo';
    this.expandValue = 1;
    this.lightWaveValue = 1;

    this.photoAnimActive = true;
    this.photoAnimElapsed = 0;
    this.photoAnimStartScatter = this.scatterValue;
    this.photoAnimStartGift = this.giftRevealValue;
    this.photoAnimStartPhoto = this.photoRevealValue;
    this.photoCarousel.group.visible = true;
    this.emitSnapshot(true);
  }

  public reset(resetTheme = false): void {
    this.expandAnimActive = false;
    this.giftAnimActive = false;
    this.photoAnimActive = false;
    this.colorAnimActive = false;

    this.stage = 'idle';
    if (resetTheme) {
      this.currentTheme = 'green';
    }

    this.resetAnimActive = true;
    this.resetAnimElapsed = 0;
    this.resetStartExpand = this.expandValue;
    this.resetStartLight = this.lightWaveValue;
    this.resetStartScatter = this.scatterValue;
    this.resetStartGiftReveal = this.giftRevealValue;
    this.resetStartPhotoReveal = this.photoRevealValue;
    this.resetStartRotY = normalizeAngleSigned(this.currentRotY);
    this.currentRotY = this.resetStartRotY;
    this.targetRotY = 0;
    this.resetStartColors = [...this.colorWeights];
    this.colorTargetWeights = resetTheme
      ? [1, 0, 0]
      : themeToWeights(this.currentTheme);

    this.emitSnapshot(true);
  }

  public cycleTheme(): ThemeId {
    const idx = THEME_ORDER.indexOf(this.currentTheme);
    const nextTheme = THEME_ORDER[(idx + 1) % THEME_ORDER.length];
    this.setTheme(nextTheme);
    return nextTheme;
  }

  public setTheme(nextTheme: ThemeId): void {
    if (this.resetAnimActive) {
      this.resetAnimActive = false;
    }
    if (this.currentTheme === nextTheme && !this.colorAnimActive) return;

    this.currentTheme = nextTheme;
    this.colorAnimActive = true;
    this.colorAnimElapsed = 0;
    this.colorAnimDuration = 0.45;
    this.colorStartWeights = [...this.colorWeights];
    this.colorTargetWeights = themeToWeights(nextTheme);
    this.emitSnapshot(true);
  }

  public setTargetRotationY(angleRad: number): void {
    if (this.resetAnimActive) {
      this.resetAnimActive = false;
    }
    this.targetRotY = angleRad;
  }

  public addRotationDelta(deltaRad: number): void {
    if (this.resetAnimActive) {
      this.resetAnimActive = false;
    }
    this.targetRotY += deltaRad;
  }

  private emitSnapshot(force = false): void {
    if (!this.onSnapshot) return;
    const now = performance.now();
    if (!force && now - this.lastSnapshotTime < 120) return;
    this.lastSnapshotTime = now;
    this.onSnapshot(this.getSnapshot());
  }

  private updateThemeMaterials(): void {
    const [w0, w1, w2] = this.colorWeights;

    // Gesture-revealed center Gift Box matches the active Christmas tree theme color
    const bg = PALETTE.giftBody.green;
    const bp = PALETTE.giftBody.pink;
    const bb = PALETTE.giftBody.blue;
    _tmpColorA.setRGB(
      bg.r * w0 + bp.r * w1 + bb.r * w2,
      bg.g * w0 + bp.g * w1 + bb.g * w2,
      bg.b * w0 + bp.b * w1 + bb.b * w2
    );

    const rg = PALETTE.giftRibbon.green;
    const rp = PALETTE.giftRibbon.pink;
    const rb = PALETTE.giftRibbon.blue;
    _tmpColorB.setRGB(
      rg.r * w0 + rp.r * w1 + rb.r * w2,
      rg.g * w0 + rp.g * w1 + rb.g * w2,
      rg.b * w0 + rp.b * w1 + rb.b * w2
    );

    this.giftBox.bodyMaterial.color.copy(_tmpColorA);
    this.giftBox.ribbonMaterial.color.copy(_tmpColorB);
    this.giftBox.ribbonMaterial.emissive.copy(_tmpColorB);

    this.photoCarousel.trimMaterial.color.copy(_tmpColorB);
    this.photoCarousel.trimMaterial.emissive.copy(_tmpColorB);
  }

  private handleResize = (): void => {
    if (this.disposed) return;
    const width = this.container.clientWidth || window.innerWidth;
    const height = this.container.clientHeight || window.innerHeight;
    const pixelRatio = this.isSoftwareGl
      ? 1
      : Math.min(window.devicePixelRatio || 1, width < 768 ? 1.25 : 1.5);
    const camDist = this.computeCameraDistance(width, height);

    this.camera.aspect = width / height;
    this.camera.position.z = camDist;
    this.camera.updateProjectionMatrix();

    this.renderer.setPixelRatio(pixelRatio);
    this.renderer.setSize(width, height);

    if (this.composer) {
      this.composer.setPixelRatio(pixelRatio);
      this.composer.setSize(width, height);
    }
    if (this.bloomPass) {
      this.bloomPass.resolution.set(width, height);
    }

    this.treeMaterial.uniforms.uPixelRatio.value = pixelRatio;
    this.treeMaterial.uniforms.uViewportHeight.value = height;
    this.treeMaterial.uniforms.uCameraDist.value = camDist;

    this.snowMaterial.uniforms.uPixelRatio.value = pixelRatio;
    this.snowMaterial.uniforms.uViewportHeight.value = height;
    this.snowMaterial.uniforms.uCameraDist.value = camDist;
  };

  private tick = (): void => {
    if (this.disposed) return;

    const now = performance.now();
    const dt = Math.min((now - this.lastTimeMs) / 1000, 0.1);
    this.lastTimeMs = now;
    let colorsDirty = false;

    if (this.resetAnimActive) {
      this.resetAnimElapsed += dt;
      const p = easeInOutCubic(this.resetAnimElapsed / this.RESET_DURATION);

      this.expandValue = THREE.MathUtils.lerp(this.resetStartExpand, 0, p);
      this.lightWaveValue = THREE.MathUtils.lerp(this.resetStartLight, 0, p);
      this.scatterValue = THREE.MathUtils.lerp(this.resetStartScatter, 0, p);
      this.giftRevealValue = THREE.MathUtils.lerp(this.resetStartGiftReveal, 0, p);
      this.photoRevealValue = THREE.MathUtils.lerp(this.resetStartPhotoReveal, 0, p);
      this.currentRotY = THREE.MathUtils.lerp(this.resetStartRotY, 0, p);
      this.targetRotY = this.currentRotY;

      this.colorWeights[0] = THREE.MathUtils.lerp(
        this.resetStartColors[0],
        this.colorTargetWeights[0],
        p
      );
      this.colorWeights[1] = THREE.MathUtils.lerp(
        this.resetStartColors[1],
        this.colorTargetWeights[1],
        p
      );
      this.colorWeights[2] = THREE.MathUtils.lerp(
        this.resetStartColors[2],
        this.colorTargetWeights[2],
        p
      );
      colorsDirty = true;

      if (this.resetAnimElapsed >= this.RESET_DURATION) {
        this.resetAnimActive = false;
        this.expandValue = 0;
        this.lightWaveValue = 0;
        this.scatterValue = 0;
        this.giftRevealValue = 0;
        this.photoRevealValue = 0;
        this.currentRotY = 0;
        this.targetRotY = 0;
        this.colorWeights = [...this.colorTargetWeights];
      }
    } else {
      if (this.expandAnimActive) {
        this.expandAnimElapsed += dt;
        const rawP = Math.min(1, this.expandAnimElapsed / this.EXPAND_DURATION);
        const easedCanopy = easeOutCubic(rawP);

        this.expandValue = THREE.MathUtils.lerp(this.expandAnimStartExpand, 1, easedCanopy);
        this.lightWaveValue = THREE.MathUtils.lerp(this.expandAnimStartLight, 1, rawP);

        if (rawP >= 1) {
          this.expandAnimActive = false;
          this.expandValue = 1;
          this.lightWaveValue = 1;
        }
      }

      if (this.giftAnimActive) {
        this.giftAnimElapsed += dt;
        const rawP = Math.min(1, this.giftAnimElapsed / this.GIFT_DURATION);
        this.scatterValue = THREE.MathUtils.lerp(
          this.giftAnimStartScatter,
          1,
          easeOutCubic(rawP)
        );
        const revealP = THREE.MathUtils.clamp((rawP - 0.18) / 0.82, 0, 1);
        this.giftRevealValue = THREE.MathUtils.lerp(
          this.giftAnimStartReveal,
          1,
          easeOutBack(revealP)
        );

        if (rawP >= 1) {
          this.giftAnimActive = false;
          this.scatterValue = 1;
          this.giftRevealValue = 1;
        }
      }

      if (this.photoAnimActive) {
        this.photoAnimElapsed += dt;
        const rawP = Math.min(1, this.photoAnimElapsed / this.PHOTO_DURATION);
        this.scatterValue = THREE.MathUtils.lerp(
          this.photoAnimStartScatter,
          1,
          easeOutCubic(rawP)
        );
        const giftFadeP = THREE.MathUtils.clamp(rawP / 0.42, 0, 1);
        this.giftRevealValue = THREE.MathUtils.lerp(
          this.photoAnimStartGift,
          0,
          easeInOutCubic(giftFadeP)
        );
        const photoPopP = THREE.MathUtils.clamp((rawP - 0.16) / 0.84, 0, 1);
        this.photoRevealValue = THREE.MathUtils.lerp(
          this.photoAnimStartPhoto,
          1,
          easeOutBack(photoPopP)
        );

        if (rawP >= 1) {
          this.photoAnimActive = false;
          this.scatterValue = 1;
          this.giftRevealValue = 0;
          this.photoRevealValue = 1;
        }
      }

      if (this.colorAnimActive) {
        this.colorAnimElapsed += dt;
        const p = easeInOutCubic(this.colorAnimElapsed / this.colorAnimDuration);
        this.colorWeights[0] = THREE.MathUtils.lerp(this.colorStartWeights[0], this.colorTargetWeights[0], p);
        this.colorWeights[1] = THREE.MathUtils.lerp(this.colorStartWeights[1], this.colorTargetWeights[1], p);
        this.colorWeights[2] = THREE.MathUtils.lerp(this.colorStartWeights[2], this.colorTargetWeights[2], p);
        colorsDirty = true;

        if (this.colorAnimElapsed >= this.colorAnimDuration) {
          this.colorAnimActive = false;
          this.colorWeights = [...this.colorTargetWeights];
        }
      }

      const dampLambda = this.isSoftwareGl ? 24 : 15;
      this.currentRotY = THREE.MathUtils.damp(this.currentRotY, this.targetRotY, dampLambda, dt);
      if (Math.abs(this.targetRotY - this.currentRotY) < 0.0005) {
        this.currentRotY = this.targetRotY;
      }
    }

    if (colorsDirty) {
      this.updateThemeMaterials();
    }

    this.treeGroup.rotation.y = this.currentRotY;

    // Gift Box reveal & levitation
    this.giftBox.group.visible = this.giftRevealValue > 0.015;
    if (this.giftBox.group.visible) {
      this.giftBox.group.scale.setScalar(Math.max(0.001, this.giftRevealValue));
      this.giftBox.group.position.y = -0.15 + Math.sin(now * 0.0018) * 0.09;
      this.giftBox.group.rotation.y = 0.35 + Math.sin(now * 0.0007) * 0.18;
      this.giftBox.group.rotation.x = 0.14;
    }

    // 5-Photo Circular Carousel reveal & horizontal palm scroll focus
    this.photoCarousel.group.visible = this.photoRevealValue > 0.015;
    if (this.photoCarousel.group.visible) {
      this.photoCarousel.group.scale.setScalar(Math.max(0.001, this.photoRevealValue));
      this.photoCarousel.group.position.y = 0.08 + Math.sin(now * 0.0013) * 0.05;
      for (let i = 0; i < this.photoCarousel.cards.length; i++) {
        const card = this.photoCarousel.cards[i];
        const facing = Math.cos(card.angle + this.currentRotY);
        const focusScale = THREE.MathUtils.lerp(0.86, 1.16, (facing + 1) * 0.5);
        card.cardGroup.scale.setScalar(focusScale);
        card.cardGroup.position.y = Math.sin(now * 0.0016 + i * 1.25) * 0.06;
      }
    }

    this.bokehLayer.points.rotation.y = Math.sin(now * 0.00014) * 0.10;
    this.meteorField.update(dt);

    if (this.bloomPass) {
      const litStrength = THREE.MathUtils.lerp(0.22, 0.62, this.lightWaveValue);
      this.bloomPass.strength = THREE.MathUtils.lerp(litStrength, 0.44, this.scatterValue);
    }

    const timeSec = now * 0.001;
    this.treeMaterial.uniforms.uTime.value = timeSec;
    this.treeMaterial.uniforms.uExpand.value = this.expandValue;
    this.treeMaterial.uniforms.uLightWave.value = this.lightWaveValue;
    this.treeMaterial.uniforms.uScatter.value = this.scatterValue;
    _themeVec.set(this.colorWeights[0], this.colorWeights[1], this.colorWeights[2]);
    this.treeMaterial.uniforms.uThemeWeights.value.copy(_themeVec);

    this.snowMaterial.uniforms.uTime.value = timeSec;

    if (this.composer && !this.isSoftwareGl) {
      this.composer.render();
    } else {
      this.renderer.render(this.scene, this.camera);
    }

    this.emitSnapshot(false);
    this.scheduleNextFrame();
  };

  private scheduleNextFrame(): void {
    if (this.disposed) return;
    if (this.isSoftwareGl) {
      this.afterDraw(this.tick);
    } else {
      this.frameId = requestAnimationFrame(this.tick);
    }
  }

  private afterDraw(cb: () => void): void {
    const gl = this.renderer.getContext() as WebGL2RenderingContext;
    if (!gl || typeof gl.fenceSync !== 'function') {
      this.frameId = window.setTimeout(cb, 80);
      return;
    }
    const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
    gl.flush();
    const poll = () => {
      if (this.disposed) return;
      const state = sync ? gl.getSyncParameter(sync, gl.SYNC_STATUS) : gl.SIGNALED;
      if (state === gl.UNSIGNALED) {
        this.frameId = window.setTimeout(poll, 5);
      } else {
        if (sync) gl.deleteSync(sync);
        this.frameId = window.setTimeout(cb, 80);
      }
    };
    this.frameId = window.setTimeout(poll, 5);
  }

  public dispose(): void {
    this.disposed = true;
    cancelAnimationFrame(this.frameId);
    window.clearTimeout(this.frameId);
    window.removeEventListener('resize', this.handleResize);

    for (const geo of this.geometries) {
      geo.dispose();
    }
    for (const geo of this.giftBox.geometries) {
      geo.dispose();
    }
    for (const mat of this.giftBox.materials) {
      mat.dispose();
    }
    for (const geo of this.photoCarousel.geometries) {
      geo.dispose();
    }
    for (const mat of this.photoCarousel.materials) {
      mat.dispose();
    }
    for (const card of this.photoCarousel.cards) {
      card.photoTexture.dispose();
    }
    this.treeMaterial.dispose();
    this.snowMaterial.dispose();
    this.meteorField.material.dispose();
    this.bokehLayer.material.dispose();
    this.spriteTexture.dispose();
    this.crystalTexture.dispose();
    this.composer?.dispose();
    if (this.envRT) {
      this.envRT.dispose();
    }
    this.renderer.dispose();
    if (this.renderer.domElement.parentNode === this.container) {
      this.container.removeChild(this.renderer.domElement);
    }
  }
}
