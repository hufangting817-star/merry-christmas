/**
 * Solo Acoustic-Style Christmas Piano Synthesizer (Web Audio API)
 * Plays a gentle, expressive arrangement of "Silent Night" & "O Christmas Tree"
 * in C Major (3/4 time, 78 BPM) with flowing left-hand arpeggios and sustain resonance.
 * Zero external audio files or network dependencies.
 */

const EIGHTH_SEC = 60 / 78 / 2; // 3/4 time: 6 eighth-note steps per bar (~0.3846s per eighth)

const PIANO_FREQ: Record<string, number> = {
  C2: 65.41,
  F2: 87.31,
  G2: 98.0,
  A2: 110.0,
  B2: 123.47,
  C3: 130.81,
  D3: 146.83,
  E3: 164.81,
  F3: 174.61,
  G3: 196.0,
  A3: 220.0,
  B3: 246.94,
  C4: 261.63,
  D4: 293.66,
  E4: 329.63,
  F4: 349.23,
  'F#4': 369.99,
  G4: 392.0,
  A4: 440.0,
  B4: 493.88,
  C5: 523.25,
  D5: 587.33,
  E5: 659.25,
  F5: 698.46,
  G5: 783.99,
};

type NoteName = keyof typeof PIANO_FREQ;

interface PianoNote {
  step: number;
  note: NoteName;
  lenSteps: number;
  velocity: number; // 0..1
}

// 32 bars in 3/4 = 192 eighth-note steps
// Bars 0..23: "Silent Night" (24 bars = 144 steps)
// Bars 24..31: "O Christmas Tree" refrain (8 bars = 48 steps)
const TOTAL_STEPS = 192;

const MELODY_NOTES: PianoNote[] = [
  // --- Silent Night (Bars 0..23, steps 0..143) ---
  // Bar 0-1 (C): "Si-lent night, ho-ly night"
  { step: 0, note: 'G4', lenSteps: 3, velocity: 0.72 },
  { step: 3, note: 'A4', lenSteps: 1, velocity: 0.65 },
  { step: 4, note: 'G4', lenSteps: 2, velocity: 0.68 },
  { step: 6, note: 'E4', lenSteps: 6, velocity: 0.64 },

  // Bar 2-3 (C): "All is calm, all is bright"
  { step: 12, note: 'G4', lenSteps: 3, velocity: 0.74 },
  { step: 15, note: 'A4', lenSteps: 1, velocity: 0.66 },
  { step: 16, note: 'G4', lenSteps: 2, velocity: 0.68 },
  { step: 18, note: 'E4', lenSteps: 6, velocity: 0.64 },

  // Bar 4-5 (G7): "Round yon Vir-gin"
  { step: 24, note: 'D5', lenSteps: 4, velocity: 0.80 },
  { step: 28, note: 'D5', lenSteps: 2, velocity: 0.74 },
  { step: 30, note: 'B4', lenSteps: 6, velocity: 0.72 },

  // Bar 6-7 (C): "Mo-ther and Child"
  { step: 36, note: 'C5', lenSteps: 4, velocity: 0.78 },
  { step: 40, note: 'C5', lenSteps: 2, velocity: 0.72 },
  { step: 42, note: 'G4', lenSteps: 6, velocity: 0.68 },

  // Bar 8-11 (F -> C): "Ho-ly In-fant so ten-der and mild"
  { step: 48, note: 'A4', lenSteps: 4, velocity: 0.76 },
  { step: 52, note: 'A4', lenSteps: 2, velocity: 0.72 },
  { step: 54, note: 'C5', lenSteps: 3, velocity: 0.80 },
  { step: 57, note: 'B4', lenSteps: 1, velocity: 0.72 },
  { step: 58, note: 'A4', lenSteps: 2, velocity: 0.70 },
  { step: 60, note: 'G4', lenSteps: 3, velocity: 0.74 },
  { step: 63, note: 'A4', lenSteps: 1, velocity: 0.68 },
  { step: 64, note: 'G4', lenSteps: 2, velocity: 0.68 },
  { step: 66, note: 'E4', lenSteps: 6, velocity: 0.64 },

  // Bar 12-15 (F -> C): "Sleep in hea-ven-ly peace"
  { step: 72, note: 'A4', lenSteps: 4, velocity: 0.76 },
  { step: 76, note: 'A4', lenSteps: 2, velocity: 0.72 },
  { step: 78, note: 'C5', lenSteps: 3, velocity: 0.82 },
  { step: 81, note: 'B4', lenSteps: 1, velocity: 0.72 },
  { step: 82, note: 'A4', lenSteps: 2, velocity: 0.70 },
  { step: 84, note: 'G4', lenSteps: 3, velocity: 0.74 },
  { step: 87, note: 'A4', lenSteps: 1, velocity: 0.68 },
  { step: 88, note: 'G4', lenSteps: 2, velocity: 0.68 },
  { step: 90, note: 'E4', lenSteps: 6, velocity: 0.64 },

  // Bar 16-19 (G7 -> C): "Sleep in hea-ven-ly peace" (high climax)
  { step: 96, note: 'D5', lenSteps: 4, velocity: 0.82 },
  { step: 100, note: 'D5', lenSteps: 2, velocity: 0.76 },
  { step: 102, note: 'F5', lenSteps: 3, velocity: 0.86 },
  { step: 105, note: 'D5', lenSteps: 1, velocity: 0.76 },
  { step: 106, note: 'B4', lenSteps: 2, velocity: 0.72 },
  { step: 108, note: 'C5', lenSteps: 6, velocity: 0.82 },
  { step: 114, note: 'E5', lenSteps: 6, velocity: 0.78 },

  // Bar 20-23 (C -> G7 -> C): Closing cadence
  { step: 120, note: 'C5', lenSteps: 2, velocity: 0.76 },
  { step: 122, note: 'G4', lenSteps: 2, velocity: 0.70 },
  { step: 124, note: 'E4', lenSteps: 2, velocity: 0.66 },
  { step: 126, note: 'G4', lenSteps: 3, velocity: 0.72 },
  { step: 129, note: 'F4', lenSteps: 1, velocity: 0.66 },
  { step: 130, note: 'D4', lenSteps: 2, velocity: 0.64 },
  { step: 132, note: 'C4', lenSteps: 6, velocity: 0.68 },
  { step: 142, note: 'G4', lenSteps: 2, velocity: 0.64 }, // pickup to O Christmas Tree

  // --- O Christmas Tree (Bars 24..31, steps 144..191) ---
  { step: 144, note: 'C5', lenSteps: 1.5, velocity: 0.74 },
  { step: 145.5, note: 'C5', lenSteps: 0.8, velocity: 0.68 },
  { step: 146, note: 'C5', lenSteps: 2, velocity: 0.76 },
  { step: 148, note: 'D5', lenSteps: 2, velocity: 0.76 },
  { step: 150, note: 'E5', lenSteps: 1.5, velocity: 0.80 },
  { step: 151.5, note: 'E5', lenSteps: 0.8, velocity: 0.74 },
  { step: 152, note: 'E5', lenSteps: 3, velocity: 0.82 },
  { step: 155, note: 'E5', lenSteps: 1, velocity: 0.72 },

  { step: 156, note: 'D5', lenSteps: 1, velocity: 0.74 },
  { step: 157, note: 'E5', lenSteps: 1, velocity: 0.76 },
  { step: 158, note: 'F5', lenSteps: 2, velocity: 0.82 },
  { step: 160, note: 'B4', lenSteps: 2, velocity: 0.72 },
  { step: 162, note: 'D5', lenSteps: 2, velocity: 0.76 },
  { step: 164, note: 'C5', lenSteps: 4, velocity: 0.78 },

  { step: 168, note: 'G4', lenSteps: 1, velocity: 0.70 },
  { step: 169, note: 'G4', lenSteps: 1, velocity: 0.70 },
  { step: 170, note: 'E5', lenSteps: 2, velocity: 0.80 },
  { step: 172, note: 'D5', lenSteps: 2, velocity: 0.76 },
  { step: 174, note: 'C5', lenSteps: 2, velocity: 0.76 },
  { step: 176, note: 'A4', lenSteps: 2, velocity: 0.72 },
  { step: 178, note: 'F5', lenSteps: 2, velocity: 0.82 },
  { step: 180, note: 'E5', lenSteps: 2, velocity: 0.78 },
  { step: 182, note: 'D5', lenSteps: 2, velocity: 0.74 },
  { step: 184, note: 'C5', lenSteps: 6, velocity: 0.76 },
];

// Flowing 6-step left-hand piano arpeggio per bar (3/4 waltz)
const BAR_ARPEGGIOS: Array<NoteName[]> = [
  ['C3', 'G3', 'E4', 'G3', 'C4', 'G3'], // Bar 0: C
  ['C3', 'G3', 'E4', 'G3', 'C4', 'G3'], // Bar 1: C
  ['C3', 'G3', 'E4', 'G3', 'C4', 'G3'], // Bar 2: C
  ['C3', 'G3', 'E4', 'G3', 'C4', 'G3'], // Bar 3: C
  ['G2', 'D3', 'B3', 'D3', 'F4', 'D3'], // Bar 4: G7
  ['G2', 'D3', 'B3', 'D3', 'F4', 'D3'], // Bar 5: G7
  ['C3', 'G3', 'E4', 'G3', 'C4', 'G3'], // Bar 6: C
  ['C3', 'G3', 'E4', 'G3', 'C4', 'G3'], // Bar 7: C
  ['F2', 'C3', 'A3', 'C3', 'F3', 'C3'], // Bar 8: F
  ['F2', 'C3', 'A3', 'C3', 'F3', 'C3'], // Bar 9: F
  ['C3', 'G3', 'E4', 'G3', 'C4', 'G3'], // Bar 10: C
  ['C3', 'G3', 'E4', 'G3', 'C4', 'G3'], // Bar 11: C
  ['F2', 'C3', 'A3', 'C3', 'F3', 'C3'], // Bar 12: F
  ['F2', 'C3', 'A3', 'C3', 'F3', 'C3'], // Bar 13: F
  ['C3', 'G3', 'E4', 'G3', 'C4', 'G3'], // Bar 14: C
  ['C3', 'G3', 'E4', 'G3', 'C4', 'G3'], // Bar 15: C
  ['G2', 'D3', 'B3', 'D3', 'F4', 'D3'], // Bar 16: G7
  ['G2', 'D3', 'B3', 'D3', 'F4', 'D3'], // Bar 17: G7
  ['C3', 'G3', 'E4', 'G3', 'C4', 'G3'], // Bar 18: C
  ['A2', 'E3', 'C4', 'E3', 'A3', 'E3'], // Bar 19: Am
  ['C3', 'G3', 'E4', 'G3', 'C4', 'G3'], // Bar 20: C
  ['G2', 'D3', 'B3', 'D3', 'F4', 'D3'], // Bar 21: G7
  ['C3', 'G3', 'E4', 'G3', 'C4', 'G3'], // Bar 22: C
  ['G2', 'D3', 'B3', 'D3', 'G3', 'D3'], // Bar 23: G
  ['C3', 'G3', 'E4', 'G3', 'C4', 'G3'], // Bar 24: C
  ['G2', 'D3', 'B3', 'D3', 'F4', 'D3'], // Bar 25: G7
  ['G2', 'D3', 'B3', 'D3', 'F4', 'D3'], // Bar 26: G7
  ['C3', 'G3', 'E4', 'G3', 'C4', 'G3'], // Bar 27: C
  ['C3', 'G3', 'E4', 'G3', 'C4', 'G3'], // Bar 28: C
  ['F2', 'C3', 'A3', 'C3', 'F3', 'C3'], // Bar 29: F
  ['G2', 'D3', 'B3', 'D3', 'F4', 'D3'], // Bar 30: G7
  ['C3', 'G3', 'E4', 'G3', 'C4', 'G3'], // Bar 31: C
];

export class ChristmasPianoPlayer {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private timerId = 0;
  private isPlaying = false;
  private nextStepTime = 0;
  private currentStep = 0;
  private onStateChange?: (playing: boolean) => void;

  constructor(onStateChange?: (playing: boolean) => void) {
    this.onStateChange = onStateChange;
  }

  public getIsPlaying(): boolean {
    return this.isPlaying;
  }

  private ensureContext(): AudioContext | null {
    if (typeof window === 'undefined') return null;
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext })
        .webkitAudioContext;
    if (!AudioCtx) return null;

    if (!this.ctx) {
      this.ctx = new AudioCtx();
      this.masterGain = this.ctx.createGain();
      this.masterGain.gain.value = 0.34;

      const compressor = this.ctx.createDynamicsCompressor();
      compressor.threshold.value = -14;
      compressor.ratio.value = 2.5;

      // Soft warm concert-hall echo/reverb tail for piano sustain
      const delayA = this.ctx.createDelay(1.0);
      delayA.delayTime.value = 0.23;
      const delayB = this.ctx.createDelay(1.0);
      delayB.delayTime.value = 0.37;

      const fbA = this.ctx.createGain();
      fbA.gain.value = 0.28;
      const fbB = this.ctx.createGain();
      fbB.gain.value = 0.24;

      const hallFilter = this.ctx.createBiquadFilter();
      hallFilter.type = 'lowpass';
      hallFilter.frequency.value = 1850;

      const wetGain = this.ctx.createGain();
      wetGain.gain.value = 0.30;

      this.masterGain.connect(compressor);
      this.masterGain.connect(delayA);
      this.masterGain.connect(delayB);

      delayA.connect(fbA);
      fbA.connect(delayB);
      delayB.connect(fbB);
      fbB.connect(delayA);

      delayA.connect(hallFilter);
      delayB.connect(hallFilter);
      hallFilter.connect(wetGain);
      wetGain.connect(compressor);

      compressor.connect(this.ctx.destination);
    }

    return this.ctx;
  }

  public async start(): Promise<boolean> {
    if (this.isPlaying) return true;
    const ctx = this.ensureContext();
    if (!ctx) return false;

    if (ctx.state === 'suspended') {
      try {
        await ctx.resume();
      } catch {
        return false;
      }
    }
    if (ctx.state !== 'running') return false;

    this.isPlaying = true;
    this.nextStepTime = ctx.currentTime + 0.06;
    this.scheduleLoop();
    this.onStateChange?.(true);
    return true;
  }

  public stop(): void {
    if (!this.isPlaying) return;
    this.isPlaying = false;
    window.clearTimeout(this.timerId);
    this.timerId = 0;
    this.onStateChange?.(false);
  }

  public async toggle(): Promise<boolean> {
    if (this.isPlaying) {
      this.stop();
      return false;
    }
    return this.start();
  }

  private scheduleLoop = (): void => {
    if (!this.isPlaying || !this.ctx) return;

    const lookahead = 0.16;
    while (this.nextStepTime < this.ctx.currentTime + lookahead) {
      this.scheduleIntegerStep(this.currentStep, this.nextStepTime);
      this.nextStepTime += EIGHTH_SEC;
      this.currentStep = (this.currentStep + 1) % TOTAL_STEPS;
    }

    this.timerId = window.setTimeout(this.scheduleLoop, 40);
  };

  private scheduleIntegerStep(step: number, time: number): void {
    // Left-hand arpeggio note on every integer eighth step
    const barIdx = Math.floor(step / 6) % BAR_ARPEGGIOS.length;
    const stepInBar = step % 6;
    const arpNote = BAR_ARPEGGIOS[barIdx][stepInBar];
    const isRoot = stepInBar === 0;
    this.playPianoKey(
      PIANO_FREQ[arpNote],
      time,
      isRoot ? EIGHTH_SEC * 5.2 : EIGHTH_SEC * 2.8,
      isRoot ? 0.48 : 0.34
    );

    // Melody notes starting within [step, step + 1)
    for (const ev of MELODY_NOTES) {
      if (ev.step >= step && ev.step < step + 1) {
        const offsetSec = (ev.step - step) * EIGHTH_SEC;
        this.playPianoKey(
          PIANO_FREQ[ev.note],
          time + offsetSec,
          ev.lenSteps * EIGHTH_SEC + 0.35,
          ev.velocity
        );
      }
    }
  }

  private playPianoKey(
    freq: number,
    time: number,
    duration: number,
    velocity: number
  ): void {
    if (!this.ctx || !this.masterGain) return;

    // Piano string harmonic stack (fundamental + warm 2nd + soft 3rd)
    const osc1 = this.ctx.createOscillator();
    const osc2 = this.ctx.createOscillator();
    const osc3 = this.ctx.createOscillator();

    osc1.type = 'triangle';
    osc1.frequency.setValueAtTime(freq, time);

    osc2.type = 'sine';
    osc2.frequency.setValueAtTime(freq * 2, time);
    osc2.detune.setValueAtTime(1.8, time);

    osc3.type = 'sine';
    osc3.frequency.setValueAtTime(freq * 3, time);

    const g1 = this.ctx.createGain();
    const g2 = this.ctx.createGain();
    const g3 = this.ctx.createGain();
    g1.gain.value = 0.72;
    g2.gain.value = 0.24 * velocity;
    g3.gain.value = 0.08 * velocity;

    const filter = this.ctx.createBiquadFilter();
    filter.type = 'lowpass';
    const brightPeak = 1200 + velocity * 2600;
    filter.frequency.setValueAtTime(brightPeak, time);
    filter.frequency.exponentialRampToValueAtTime(
      Math.max(420, freq * 1.4),
      time + Math.min(duration, 1.8)
    );

    const env = this.ctx.createGain();
    const peak = 0.32 * velocity;
    env.gain.setValueAtTime(0.0001, time);
    env.gain.linearRampToValueAtTime(peak, time + 0.011);
    env.gain.exponentialRampToValueAtTime(peak * 0.45, time + 0.24);
    env.gain.exponentialRampToValueAtTime(0.0001, time + duration + 0.55);

    osc1.connect(g1);
    osc2.connect(g2);
    osc3.connect(g3);
    g1.connect(filter);
    g2.connect(filter);
    g3.connect(filter);
    filter.connect(env);
    env.connect(this.masterGain);

    const stopAt = time + duration + 0.6;
    osc1.start(time);
    osc2.start(time);
    osc3.start(time);
    osc1.stop(stopAt);
    osc2.stop(stopAt);
    osc3.stop(stopAt);
  }

  public dispose(): void {
    this.stop();
    if (this.ctx) {
      void this.ctx.close();
      this.ctx = null;
    }
    this.masterGain = null;
  }
}
