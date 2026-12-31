import type { BotId } from './types';

export type MusicTrack = 'none' | 'menu' | 'fight' | 'intense';

export type SfxEvent =
  | { t: 'hiss'; s: 'light' | 'heavy' | 'super' }
  | { t: 'tele'; k: 'jab' | 'hook' | 'cross' | 'sweep' | 'uppercut' | 'hammer' | 'super' }
  | { t: 'jab' }
  | { t: 'cross'; i: boolean }
  | { t: 'sweep'; c: boolean }
  | { t: 'hook'; b: boolean }
  | { t: 'upper' }
  | { t: 'hammer'; p: boolean }
  | { t: 'flurryStart' }
  | { t: 'flurryHit'; n: 1 | 2 | 3 }
  | { t: 'superHit' }
  | { t: 'blockClank' }
  | { t: 'parry' }
  | { t: 'resist' }
  | { t: 'guardBreak' }
  | { t: 'perfectDodge' }
  | { t: 'whiff' }
  | { t: 'counter' }
  | { t: 'weakness' }
  | { t: 'combo'; c: number }
  | { t: 'superReady' }
  | { t: 'countdown'; s: number }
  | { t: 'fightHorn' }
  | { t: 'headPop'; id: BotId }
  | { t: 'bell'; r: number }
  | { t: 'victory' }
  | { t: 'defeat' }
  | { t: 'music'; m: MusicTrack };

// MIDI note -> frequency helper
function midiToFreq(midi: number): number {
  return 440 * Math.pow(2, (midi - 69) / 12);
}

class SoundEngine {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private sfxGain: GainNode | null = null;
  private musicGain: GainNode | null = null;
  private noiseBuffer: AudioBuffer | null = null;

  private muted = false;
  private musicPaused = false;
  private currentTrack: MusicTrack = 'none';
  private stepIndex = 0;
  private nextStepTime = 0;
  private schedulerId: number | null = null;
  private eventTap: ((ev: SfxEvent) => void) | null = null;

  public setEventTap(tap: ((ev: SfxEvent) => void) | null): void {
    this.eventTap = tap;
  }

  private tap(ev: SfxEvent): void {
    this.eventTap?.(ev);
  }

  public replaySfxEvent(ev: SfxEvent): void {
    switch (ev.t) {
      case 'hiss':
        this.playHydraulicHiss(ev.s);
        break;
      case 'tele':
        this.playTelegraphKind(ev.k);
        break;
      case 'jab':
        this.playJabHit();
        break;
      case 'cross':
        this.playCrossHit(ev.i);
        break;
      case 'sweep':
        this.playSweepHit(ev.c);
        break;
      case 'hook':
        this.playHookHit(ev.b);
        break;
      case 'upper':
        this.playUppercutHit();
        break;
      case 'hammer':
        this.playHammerHit(ev.p);
        break;
      case 'flurryStart':
        this.playFlurryStart();
        break;
      case 'flurryHit':
        this.playFlurryHit(ev.n);
        break;
      case 'superHit':
        this.playSuperHit();
        break;
      case 'blockClank':
        this.playBlockClank();
        break;
      case 'parry':
        this.playParry();
        break;
      case 'resist':
        this.playResistDeflect();
        break;
      case 'guardBreak':
        this.playGuardBreak();
        break;
      case 'perfectDodge':
        this.playPerfectDodge();
        break;
      case 'whiff':
        this.playWhiff();
        break;
      case 'counter':
        this.playCounterPing();
        break;
      case 'weakness':
        this.playWeaknessCrit();
        break;
      case 'combo':
        this.playComboChime(ev.c);
        break;
      case 'superReady':
        this.playSuperReady();
        break;
      case 'countdown':
        this.playCountdownTick(ev.s);
        break;
      case 'fightHorn':
        this.playFightHorn();
        break;
      case 'headPop':
        this.playHeadPop(ev.id);
        break;
      case 'bell':
        this.playBell(ev.r);
        break;
      case 'victory':
        this.playVictoryFanfare();
        break;
      case 'defeat':
        this.playDefeatJingle();
        break;
      case 'music':
        this.startMusic(ev.m);
        break;
    }
  }

  public setMuted(muted: boolean): void {
    this.muted = muted;
    if (this.masterGain && this.ctx) {
      this.masterGain.gain.setTargetAtTime(muted ? 0 : 0.72, this.ctx.currentTime, 0.02);
    }
  }

  public isMuted(): boolean {
    return this.muted;
  }

  public unlock(): void {
    if (!this.ctx) {
      const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtx) return;
      this.ctx = new AudioCtx();
      this.masterGain = this.ctx.createGain();
      this.masterGain.gain.value = this.muted ? 0 : 0.72;
      this.masterGain.connect(this.ctx.destination);

      this.sfxGain = this.ctx.createGain();
      this.sfxGain.gain.value = 0.85;
      this.sfxGain.connect(this.masterGain);

      this.musicGain = this.ctx.createGain();
      this.musicGain.gain.value = 0.24;
      this.musicGain.connect(this.masterGain);

      // Pre-generate 1s white noise buffer for hydraulic hisses and percussive hits
      const sampleRate = this.ctx.sampleRate;
      this.noiseBuffer = this.ctx.createBuffer(1, sampleRate, sampleRate);
      const data = this.noiseBuffer.getChannelData(0);
      for (let i = 0; i < sampleRate; i++) {
        data[i] = Math.random() * 2 - 1;
      }
    }
    if (this.ctx.state === 'suspended') {
      void this.ctx.resume();
    }
  }

  private getReady(): { ctx: AudioContext; sfx: GainNode; music: GainNode } | null {
    if (!this.ctx || !this.sfxGain || !this.musicGain) return null;
    if (this.ctx.state === 'suspended') {
      void this.ctx.resume();
    }
    return { ctx: this.ctx, sfx: this.sfxGain, music: this.musicGain };
  }

  private playTone(
    freqStart: number,
    freqEnd: number,
    durationSec: number,
    type: OscillatorType,
    volume: number,
    delaySec = 0,
    target: 'sfx' | 'music' = 'sfx',
  ): void {
    const ready = this.getReady();
    if (!ready) return;
    const { ctx, sfx, music } = ready;
    const t0 = ctx.currentTime + delaySec;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(Math.max(20, freqStart), t0);
    if (freqEnd !== freqStart) {
      osc.frequency.exponentialRampToValueAtTime(Math.max(20, freqEnd), t0 + durationSec);
    }
    gain.gain.setValueAtTime(0.0001, t0);
    gain.gain.linearRampToValueAtTime(volume, t0 + Math.min(0.012, durationSec * 0.2));
    gain.gain.exponentialRampToValueAtTime(0.0001, t0 + durationSec);

    osc.connect(gain);
    gain.connect(target === 'sfx' ? sfx : music);
    osc.start(t0);
    osc.stop(t0 + durationSec + 0.02);
  }

  private playNoise(
    durationSec: number,
    filterFreqStart: number,
    filterFreqEnd: number,
    q: number,
    volume: number,
    delaySec = 0,
    filterType: BiquadFilterType = 'bandpass',
    target: 'sfx' | 'music' = 'sfx',
  ): void {
    const ready = this.getReady();
    if (!ready || !this.noiseBuffer) return;
    const { ctx, sfx, music } = ready;
    const t0 = ctx.currentTime + delaySec;

    const src = ctx.createBufferSource();
    src.buffer = this.noiseBuffer;

    const filter = ctx.createBiquadFilter();
    filter.type = filterType;
    filter.Q.value = q;
    filter.frequency.setValueAtTime(Math.max(60, filterFreqStart), t0);
    if (filterFreqEnd !== filterFreqStart) {
      filter.frequency.exponentialRampToValueAtTime(Math.max(60, filterFreqEnd), t0 + durationSec);
    }

    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.0001, t0);
    gain.gain.linearRampToValueAtTime(volume, t0 + 0.01);
    gain.gain.exponentialRampToValueAtTime(0.0001, t0 + durationSec);

    src.connect(filter);
    filter.connect(gain);
    gain.connect(target === 'sfx' ? sfx : music);
    src.start(t0);
    src.stop(t0 + durationSec + 0.02);
  }

  public playUiClick(): void {
    this.unlock();
    this.playTone(620, 880, 0.055, 'triangle', 0.24);
  }

  public playUiConfirm(): void {
    this.unlock();
    this.playTone(523.25, 523.25, 0.07, 'square', 0.16, 0);
    this.playTone(783.99, 783.99, 0.12, 'square', 0.18, 0.065);
  }

  public playHeadSwap(): void {
    this.unlock();
    // Snap-fit plastic click + cheerful pop
    this.playNoise(0.045, 2200, 900, 2.5, 0.3);
    this.playTone(340, 740, 0.08, 'triangle', 0.26, 0.015);
  }

  public playHydraulicHiss(strength: 'light' | 'heavy' | 'super' = 'light'): void {
    this.tap({ t: 'hiss', s: strength });
    if (strength === 'light') {
      this.playNoise(0.095, 2800, 1200, 1.8, 0.2);
      this.playTone(220, 140, 0.05, 'triangle', 0.12);
    } else if (strength === 'heavy') {
      this.playNoise(0.18, 3400, 850, 2.2, 0.34);
      this.playTone(170, 95, 0.11, 'sawtooth', 0.16);
    } else {
      this.playNoise(0.32, 4200, 600, 2.5, 0.45);
      this.playTone(260, 720, 0.22, 'sawtooth', 0.24);
      this.playTone(520, 1040, 0.18, 'square', 0.16, 0.06);
    }
  }

  public playTelegraph(heavy: boolean): void {
    this.playTelegraphKind(heavy ? 'uppercut' : 'jab');
  }

  public playTelegraphKind(
    kind: 'jab' | 'hook' | 'cross' | 'sweep' | 'uppercut' | 'hammer' | 'super',
  ): void {
    this.tap({ t: 'tele', k: kind });
    switch (kind) {
      case 'hook':
        this.playTone(300, 520, 0.085, 'sawtooth', 0.16, 0);
        this.playTone(220, 340, 0.08, 'triangle', 0.16, 0.045);
        break;
      case 'cross':
        // Sharp jet-thrust snap chirp
        this.playTone(540, 1280, 0.075, 'triangle', 0.18, 0);
        this.playNoise(0.06, 3200, 1400, 2.2, 0.14, 0);
        break;
      case 'sweep':
        // Wide whipping backhand warning whoosh
        this.playTone(760, 340, 0.1, 'sawtooth', 0.17, 0);
        this.playTone(340, 880, 0.08, 'triangle', 0.17, 0.07);
        break;
      case 'hammer':
        this.playTone(280, 190, 0.11, 'sawtooth', 0.2, 0);
        this.playTone(540, 860, 0.12, 'square', 0.2, 0.09);
        this.playNoise(0.12, 1800, 650, 2.0, 0.16, 0.04);
        break;
      case 'uppercut':
      case 'super':
        this.playTone(440, 880, 0.09, 'square', 0.18, 0);
        this.playTone(660, 1180, 0.1, 'square', 0.18, 0.075);
        break;
      case 'jab':
      default:
        this.playTone(680, 960, 0.065, 'triangle', 0.16);
        break;
    }
  }

  public playJabHit(): void {
    this.tap({ t: 'jab' });
    // Hollow plastic toy THWACK
    this.playTone(250, 75, 0.09, 'triangle', 0.45);
    this.playTone(540, 220, 0.05, 'square', 0.18);
    this.playNoise(0.065, 1600, 500, 1.4, 0.34);
  }

  public playCrossHit(interrupted: boolean): void {
    this.tap({ t: 'cross', i: interrupted });
    // High-velocity hydraulic jet lunge punch!
    this.playTone(310, 68, 0.13, 'triangle', 0.56);
    this.playTone(680, 220, 0.08, 'sawtooth', 0.24);
    this.playNoise(0.1, 2800, 620, 1.5, 0.42);
    if (interrupted) {
      this.playTone(1175, 1760, 0.12, 'square', 0.22, 0.02);
    }
  }

  public playSweepHit(caughtDodge: boolean): void {
    this.tap({ t: 'sweep', c: caughtDodge });
    // Wide whipping slap + electric catch zing!
    this.playNoise(0.14, 3400, 850, 1.4, 0.44);
    this.playTone(220, 74, 0.14, 'triangle', 0.5);
    if (caughtDodge) {
      this.playTone(740, 1480, 0.14, 'sawtooth', 0.22, 0.02);
    }
  }

  public playHookHit(bypassedBlock: boolean): void {
    this.tap({ t: 'hook', b: bypassedBlock });
    // Deep gut-thud + pressurized fluid drain hiss!
    this.playTone(170, 52, 0.15, 'triangle', 0.52);
    this.playTone(310, 110, 0.11, 'sawtooth', 0.24);
    this.playNoise(0.22, 3400, 720, 2.2, 0.36, 0.03, 'bandpass');
    if (bypassedBlock) {
      this.playTone(620, 920, 0.09, 'triangle', 0.22, 0.02);
    }
  }

  public playUppercutHit(): void {
    this.tap({ t: 'upper' });
    this.playTone(190, 48, 0.18, 'triangle', 0.55);
    this.playTone(420, 140, 0.12, 'sawtooth', 0.24);
    this.playNoise(0.13, 2100, 380, 1.2, 0.45);
  }

  public playHammerHit(piercedArmor: boolean): void {
    this.tap({ t: 'hammer', p: piercedArmor });
    // Massive two-fisted overhead hydraulic anvil slam!
    this.playTone(135, 34, 0.26, 'triangle', 0.65);
    this.playTone(290, 72, 0.19, 'sawtooth', 0.3);
    this.playNoise(0.2, 2400, 320, 1.1, 0.5);
    if (piercedArmor) {
      this.playTone(1240, 620, 0.14, 'square', 0.22, 0.02);
      this.playTone(1680, 960, 0.16, 'triangle', 0.24, 0.05);
    }
  }

  public playFlurryStart(): void {
    this.tap({ t: 'flurryStart' });
    // Overdrive pneumatic burst before the 3-hit piston combo!
    this.playNoise(0.1, 3600, 1600, 2.4, 0.24);
    this.playTone(520, 1040, 0.09, 'triangle', 0.24);
  }

  public playFlurryHit(step: 1 | 2 | 3): void {
    this.tap({ t: 'flurryHit', n: step });
    if (step === 1) {
      this.playTone(300, 95, 0.08, 'triangle', 0.46);
      this.playTone(620, 280, 0.045, 'square', 0.2);
      this.playNoise(0.055, 2000, 700, 1.6, 0.32);
    } else if (step === 2) {
      this.playTone(380, 115, 0.085, 'triangle', 0.5);
      this.playTone(760, 340, 0.05, 'square', 0.22);
      this.playNoise(0.06, 2400, 800, 1.6, 0.36);
    } else {
      // 3rd hit turbo piston finisher!
      this.playTone(210, 46, 0.2, 'triangle', 0.6);
      this.playTone(540, 160, 0.14, 'sawtooth', 0.28);
      this.playTone(880, 1320, 0.13, 'triangle', 0.24, 0.03);
      this.playNoise(0.15, 2800, 420, 1.2, 0.46);
    }
  }

  public playSuperHit(): void {
    this.tap({ t: 'superHit' });
    this.playTone(150, 34, 0.34, 'triangle', 0.65);
    this.playTone(620, 110, 0.24, 'sawtooth', 0.32);
    this.playNoise(0.28, 3200, 320, 1.0, 0.55);
    this.playTone(880, 1320, 0.18, 'square', 0.22, 0.05);
  }

  public playBlockClank(): void {
    this.tap({ t: 'blockClank' });
    this.playTone(840, 520, 0.07, 'square', 0.22);
    this.playTone(1260, 940, 0.055, 'triangle', 0.18);
    this.playNoise(0.05, 3600, 1800, 3.0, 0.2);
  }

  public playParry(): void {
    this.tap({ t: 'parry' });
    // Crisp metallic Perfect Block / Parry ring!
    this.playNoise(0.06, 4600, 2200, 2.8, 0.24);
    this.playTone(1174.66, 1567.98, 0.09, 'triangle', 0.3, 0);
    this.playTone(1760, 2349.32, 0.15, 'sine', 0.26, 0.03);
    this.playTone(784, 587.33, 0.07, 'square', 0.15, 0);
  }

  public playResistDeflect(): void {
    this.tap({ t: 'resist' });
    // Distinctive metallic/bouncy "resisted!" ping
    this.playTone(980, 1420, 0.09, 'triangle', 0.28);
    this.playTone(490, 340, 0.11, 'sine', 0.24, 0.02);
    this.playNoise(0.055, 3200, 1600, 3.2, 0.2);
  }

  public playGuardBreak(): void {
    this.tap({ t: 'guardBreak' });
    this.playNoise(0.2, 2400, 420, 1.5, 0.45);
    this.playTone(500, 150, 0.22, 'sawtooth', 0.28);
    this.playTone(320, 110, 0.24, 'square', 0.2, 0.06);
  }

  public playPerfectDodge(): void {
    this.tap({ t: 'perfectDodge' });
    // Classic Punch-Out!! sparkle chime
    this.playNoise(0.08, 3000, 1500, 2.0, 0.18);
    this.playTone(659.25, 659.25, 0.07, 'triangle', 0.28, 0);
    this.playTone(987.77, 987.77, 0.09, 'triangle', 0.3, 0.05);
    this.playTone(1318.51, 1567.98, 0.16, 'sine', 0.28, 0.1);
  }

  public playWhiff(): void {
    this.tap({ t: 'whiff' });
    // Crisp pneumatic glove whoosh past a dodging bot
    this.playNoise(0.11, 2200, 520, 1.4, 0.22);
    this.playTone(320, 140, 0.075, 'sine', 0.12);
  }

  public playCounterPing(): void {
    this.tap({ t: 'counter' });
    // Punchy arcade counter-hit SHING!
    this.playTone(987.77, 1479.98, 0.09, 'triangle', 0.24, 0);
    this.playTone(1479.98, 1975.53, 0.11, 'sine', 0.2, 0.03);
  }

  public playWeaknessCrit(): void {
    this.tap({ t: 'weakness' });
    // Distinct glassy/electric weakness-exploit crunch!
    this.playTone(1174.66, 880, 0.06, 'square', 0.18, 0);
    this.playTone(1567.98, 2093, 0.12, 'triangle', 0.22, 0.045);
    this.playNoise(0.08, 4200, 1800, 2.2, 0.18, 0.02);
  }

  public playComboChime(comboCount: number): void {
    this.tap({ t: 'combo', c: comboCount });
    // Ascending pitch arcade combo chime (3x, 4x, 5x+)
    const step = Math.min(8, Math.max(0, comboCount - 3));
    const base = midiToFreq(72 + step * 2);
    this.playTone(base, base * 1.25, 0.09, 'triangle', 0.22, 0);
    this.playTone(base * 1.5, base * 1.5, 0.11, 'sine', 0.16, 0.05);
  }

  public playSuperReady(): void {
    this.tap({ t: 'superReady' });
    // Pressurized turbine charge-up chime when Hydraulic Pressure hits 100%!
    this.playNoise(0.16, 1400, 4400, 2.4, 0.2, 0);
    this.playTone(440, 880, 0.12, 'sawtooth', 0.16, 0);
    this.playTone(659.25, 1318.51, 0.14, 'triangle', 0.24, 0.07);
    this.playTone(1046.5, 1567.98, 0.18, 'sine', 0.22, 0.14);
  }

  public playScoreboardFlip(): void {
    // Tactile mechanical split-flap scoreboard card CLACK!
    this.playNoise(0.045, 2400, 900, 2.0, 0.26, 0);
    this.playTone(420, 220, 0.04, 'square', 0.14, 0.01);
    this.playNoise(0.04, 1800, 750, 2.4, 0.28, 0.14);
    this.playTone(540, 280, 0.045, 'triangle', 0.18, 0.15);
  }

  public playCountdownTick(secsLeft: number): void {
    this.tap({ t: 'countdown', s: secsLeft });
    // Urgent boxing clock tick in final 10 seconds
    const urgent = secsLeft <= 3;
    this.playTone(urgent ? 1120 : 820, urgent ? 960 : 700, 0.055, 'square', urgent ? 0.18 : 0.12);
    this.playNoise(0.025, 3200, 1600, 2.8, 0.1, 0);
  }

  public playFightHorn(): void {
    this.tap({ t: 'fightHorn' });
    // Energetic arena brass horn stab when FIGHT! flashes
    this.playTone(392, 392, 0.24, 'sawtooth', 0.16, 0);
    this.playTone(493.88, 493.88, 0.24, 'sawtooth', 0.14, 0);
    this.playTone(587.33, 587.33, 0.28, 'square', 0.15, 0.02);
  }

  public playUnlockChime(): void {
    // Celebratory character-unlocked arcade arpeggio!
    const notes = [64, 68, 71, 76, 80];
    notes.forEach((n, i) => {
      const f = midiToFreq(n);
      this.playTone(f, f, i === notes.length - 1 ? 0.28 : 0.09, 'triangle', 0.22, i * 0.065);
      this.playTone(f * 2, f * 2, 0.08, 'sine', 0.1, i * 0.065);
    });
  }

  public playTaunt(botId: BotId): void {
    // Signature hydraulic taunt sound right before an AI Hydro-Super or taunt!
    switch (botId) {
      case 'drill-bit':
        this.playTone(220, 680, 0.14, 'sawtooth', 0.2, 0);
        this.playTone(680, 320, 0.1, 'sawtooth', 0.16, 0.14);
        break;
      case 'espresso-bot':
        this.playNoise(0.24, 4800, 1800, 2.2, 0.28, 0);
        this.playTone(1320, 1560, 0.08, 'sine', 0.16, 0.06);
        break;
      case 'gumball-bot':
        // Coin-op KA-CHING!
        this.playTone(1568, 2093, 0.07, 'sine', 0.24, 0);
        this.playTone(2637, 2637, 0.18, 'sine', 0.22, 0.07);
        break;
      case 'toast-o-tron':
        this.playTone(2093, 2093, 0.22, 'sine', 0.22, 0);
        break;
      case 'pressure-king':
        this.playTone(1380, 1680, 0.2, 'sine', 0.22, 0);
        this.playNoise(0.2, 4200, 1400, 1.8, 0.22, 0.02);
        break;
      case 'weird-guy-mech':
        // Angry comic gibberish squawk + cartoon "ZOING!" + mech hydraulic rev!
        this.playTone(340, 720, 0.08, 'sawtooth', 0.22, 0);
        this.playTone(680, 420, 0.07, 'square', 0.18, 0.08);
        this.playTone(460, 940, 0.12, 'sawtooth', 0.22, 0.15);
        this.playNoise(0.14, 2400, 800, 1.8, 0.22, 0.04);
        break;
      case 'fan-fury':
        // Turbo desk fan whoosh + blade rev!
        this.playNoise(0.22, 1200, 3200, 2.0, 0.24, 0);
        this.playTone(260, 620, 0.16, 'triangle', 0.18, 0.02);
        break;
      case 'clock-knocker':
        // Crisp twin-bell alarm trill!
        this.playTone(1760, 1760, 0.05, 'sine', 0.22, 0);
        this.playTone(2093, 2093, 0.05, 'sine', 0.22, 0.06);
        this.playTone(1760, 1760, 0.05, 'sine', 0.22, 0.12);
        this.playTone(2093, 2093, 0.07, 'sine', 0.22, 0.18);
        break;
      case 'fridge-freezer':
        // Sub-zero compressor hum + frost chime!
        this.playTone(110, 85, 0.18, 'sawtooth', 0.2, 0);
        this.playTone(1980, 2420, 0.12, 'sine', 0.18, 0.06);
        break;
      case 'vacuum-vortex':
        // Shop-vac turbine rev-up suction whine!
        this.playTone(210, 760, 0.22, 'sawtooth', 0.18, 0);
        this.playNoise(0.2, 1600, 3800, 2.2, 0.22, 0.02);
        break;
      case 'popcorn-popper':
        // Rapid buttered kernel POP-POP-POP!
        this.playTone(360, 820, 0.045, 'triangle', 0.24, 0);
        this.playTone(440, 960, 0.045, 'triangle', 0.24, 0.07);
        this.playTone(520, 1140, 0.055, 'triangle', 0.24, 0.14);
        break;
      case 'arcade-cabinet':
        // Classic 8-bit quarter-drop + 1UP chiptune arpeggio!
        this.playTone(988, 988, 0.055, 'square', 0.16, 0);
        this.playTone(1319, 1319, 0.08, 'square', 0.16, 0.06);
        this.playTone(1976, 1976, 0.12, 'square', 0.16, 0.14);
        break;
      case 'washing-whirl':
        // Sloshing drum spin-up + bubbly chime!
        this.playNoise(0.22, 900, 2200, 1.8, 0.22, 0);
        this.playTone(280, 560, 0.14, 'sine', 0.2, 0.04);
        break;
      case 'anvil-tron':
        // Heavy blacksmith hammer CLANG on an iron anvil!
        this.playTone(1180, 1120, 0.24, 'triangle', 0.28, 0);
        this.playTone(2360, 2290, 0.18, 'sine', 0.2, 0);
        break;
      case 'mega-hydron':
        // 500-PSI apex boss klaxon + twin turbine roar!
        this.playTone(180, 95, 0.24, 'sawtooth', 0.28, 0);
        this.playTone(540, 880, 0.12, 'square', 0.2, 0.06);
        this.playTone(880, 420, 0.16, 'sawtooth', 0.24, 0.18);
        this.playNoise(0.24, 4800, 1100, 1.6, 0.28, 0.04);
        break;
      default:
        this.playNoise(0.14, 3400, 1200, 2.2, 0.2, 0);
        this.playTone(360, 580, 0.12, 'triangle', 0.18, 0.02);
        break;
    }
  }

  public playHeadPop(headId: BotId): void {
    this.tap({ t: 'headPop', id: headId });
    // Big springy mechanical BOING + flip-card flap
    this.playTone(170, 520, 0.18, 'sawtooth', 0.28, 0);
    this.playTone(520, 260, 0.14, 'triangle', 0.26, 0.16);
    this.playTone(260, 460, 0.16, 'triangle', 0.22, 0.28);
    this.playScoreboardFlip();

    switch (headId) {
      case 'toast-o-tron':
        this.playTone(2093, 2093, 0.42, 'sine', 0.3, 0.12);
        this.playTone(4186, 4186, 0.22, 'sine', 0.14, 0.12);
        break;
      case 'plunger-pal':
        this.playTone(140, 480, 0.11, 'sine', 0.36, 0.08);
        this.playNoise(0.08, 900, 2400, 3.5, 0.32, 0.14);
        break;
      case 'cactus-jack':
        this.playTone(540, 320, 0.08, 'triangle', 0.3, 0.05);
        this.playTone(720, 410, 0.1, 'triangle', 0.25, 0.14);
        break;
      case 'sponge-slinger':
        this.playTone(320, 720, 0.07, 'sine', 0.28, 0.06);
        this.playTone(440, 960, 0.07, 'sine', 0.28, 0.14);
        this.playTone(560, 1200, 0.08, 'sine', 0.28, 0.22);
        break;
      case 'drill-bit':
        this.playTone(240, 920, 0.16, 'sawtooth', 0.24, 0.05);
        this.playTone(920, 190, 0.24, 'sawtooth', 0.22, 0.2);
        this.playNoise(0.22, 3400, 1100, 2.2, 0.28, 0.08);
        break;
      case 'fan-fury':
        // High-speed fan spin-down + whoosh!
        this.playNoise(0.32, 3600, 700, 1.6, 0.3, 0.05);
        this.playTone(880, 190, 0.28, 'triangle', 0.24, 0.06);
        break;
      case 'vacuum-vortex':
        // Vacuum dust-bag blowout + motor power-down whine!
        this.playTone(940, 160, 0.34, 'sawtooth', 0.24, 0.04);
        this.playNoise(0.28, 4200, 900, 1.5, 0.32, 0.08);
        break;
      case 'popcorn-popper':
        // Rapid cascading popcorn kettle eruption!
        for (let i = 0; i < 5; i++) {
          this.playTone(380 + i * 95, 920 + i * 110, 0.05, 'triangle', 0.26, 0.05 + i * 0.055);
        }
        break;
      case 'blender-bruiser':
        this.playTone(760, 180, 0.28, 'sawtooth', 0.22, 0.06);
        this.playNoise(0.2, 2600, 600, 1.2, 0.32, 0.12);
        break;
      case 'lamp-champ':
        this.playTone(1650, 900, 0.05, 'square', 0.22, 0.04);
        this.playTone(1250, 420, 0.12, 'sine', 0.28, 0.11);
        this.playNoise(0.09, 3600, 1400, 2.2, 0.26, 0.11);
        break;
      case 'claw-cruncher':
        this.playTone(1100, 620, 0.05, 'square', 0.24, 0.06);
        this.playTone(1180, 650, 0.05, 'square', 0.24, 0.15);
        this.playNoise(0.24, 3800, 1200, 2.0, 0.28, 0.2);
        break;
      case 'magnet-head':
        this.playTone(1320, 260, 0.12, 'sawtooth', 0.24, 0.06);
        this.playTone(980, 1680, 0.14, 'square', 0.2, 0.16);
        break;
      case 'espresso-bot':
        this.playNoise(0.38, 5200, 1600, 1.9, 0.36, 0.04);
        this.playTone(1860, 1840, 0.12, 'sine', 0.26, 0.12);
        this.playTone(2480, 2450, 0.16, 'sine', 0.22, 0.22);
        break;
      case 'clock-knocker':
        // Frantic twin-bell BRRRRRING alarm ring-out!
        for (let i = 0; i < 6; i++) {
          this.playTone(i % 2 === 0 ? 1860 : 2240, i % 2 === 0 ? 1860 : 2240, 0.045, 'sine', 0.26, 0.05 + i * 0.05);
        }
        break;
      case 'arcade-cabinet':
        // Retro 8-bit GAME OVER descending bleeps + coin spill!
        this.playTone(880, 880, 0.06, 'square', 0.2, 0.05);
        this.playTone(659, 659, 0.06, 'square', 0.2, 0.12);
        this.playTone(523, 523, 0.07, 'square', 0.2, 0.19);
        this.playTone(392, 220, 0.18, 'square', 0.22, 0.27);
        break;
      case 'washing-whirl':
        // Soapy bubble burst + cycle-complete ding-dong!
        this.playTone(340, 860, 0.08, 'sine', 0.26, 0.05);
        this.playTone(460, 1080, 0.08, 'sine', 0.26, 0.13);
        this.playTone(1320, 1320, 0.16, 'sine', 0.26, 0.22);
        this.playTone(1046, 1046, 0.26, 'sine', 0.26, 0.34);
        break;
      case 'gumball-bot':
        this.playTone(1568, 2093, 0.08, 'sine', 0.28, 0.05);
        this.playTone(2637, 2637, 0.22, 'sine', 0.26, 0.12);
        this.playTone(420, 680, 0.055, 'triangle', 0.24, 0.18);
        this.playTone(520, 840, 0.055, 'triangle', 0.24, 0.24);
        this.playTone(360, 620, 0.055, 'triangle', 0.22, 0.3);
        this.playTone(600, 960, 0.06, 'triangle', 0.22, 0.36);
        break;
      case 'microwave-mike':
        this.playTone(1880, 1880, 0.07, 'sine', 0.26, 0.04);
        this.playTone(1880, 1880, 0.07, 'sine', 0.26, 0.14);
        this.playTone(2340, 2340, 0.34, 'sine', 0.3, 0.24);
        break;
      case 'fridge-freezer':
        // Crystalline ice-cube shatter + chilly wind burst!
        this.playTone(2400, 1500, 0.08, 'sine', 0.26, 0.04);
        this.playTone(2950, 1900, 0.09, 'sine', 0.24, 0.11);
        this.playTone(2150, 1200, 0.12, 'triangle', 0.22, 0.19);
        this.playNoise(0.28, 5600, 2200, 2.2, 0.28, 0.06);
        break;
      case 'anvil-tron':
        // Loud ringing blacksmith anvil CLAAAANG + sizzling embers!
        this.playTone(1140, 1110, 0.44, 'triangle', 0.32, 0.04);
        this.playTone(2280, 2240, 0.32, 'sine', 0.22, 0.04);
        this.playNoise(0.26, 5200, 1800, 2.0, 0.24, 0.12);
        break;
      case 'weird-guy-mech':
        // Glass canopy latch POP + comical cartoon "ZOING!" + angry comic "WHAAAT?!" pitch-slide!
        this.playNoise(0.12, 4200, 1400, 2.4, 0.3, 0.04);
        this.playTone(220, 880, 0.16, 'sine', 0.32, 0.08);
        this.playTone(880, 320, 0.14, 'sawtooth', 0.24, 0.22);
        this.playTone(440, 1180, 0.18, 'square', 0.2, 0.34);
        break;
      case 'pressure-king':
        // Loud brass pressure-cooker steam whistle!
        this.playTone(1480, 1760, 0.35, 'sine', 0.3, 0.05);
        this.playTone(1505, 1785, 0.35, 'triangle', 0.18, 0.05);
        this.playNoise(0.36, 4600, 1400, 1.8, 0.32, 0.08);
        break;
      case 'mega-hydron':
        // Epic 500-PSI reactor blowout + twin-turbine powerdown + boss gong!
        this.playNoise(0.45, 5800, 900, 1.5, 0.36, 0.03);
        this.playTone(960, 110, 0.42, 'sawtooth', 0.28, 0.05);
        this.playTone(1320, 240, 0.36, 'square', 0.2, 0.12);
        this.playTone(220, 110, 0.45, 'triangle', 0.34, 0.22);
        break;
      case 'kangaroo-bot':
        this.playTone(240, 660, 0.12, 'sine', 0.3, 0.06);
        this.playTone(300, 780, 0.14, 'sine', 0.26, 0.19);
        break;
      case 'robo-boxer':
        this.playTone(880, 220, 0.12, 'sawtooth', 0.2, 0.08);
        this.playTone(640, 180, 0.14, 'square', 0.16, 0.2);
        break;
    }
  }

  public playBell(rings = 2): void {
    this.tap({ t: 'bell', r: rings });
    for (let i = 0; i < rings; i++) {
      const d = i * 0.26;
      this.playTone(1180, 1175, 0.55, 'sine', 0.32, d);
      this.playTone(2360, 2340, 0.38, 'triangle', 0.16, d);
      this.playTone(3540, 3500, 0.24, 'sine', 0.1, d);
    }
  }

  public playVictoryFanfare(): void {
    this.tap({ t: 'victory' });
    const notes = [60, 64, 67, 72, 67, 72];
    const times = [0, 0.11, 0.22, 0.34, 0.5, 0.62];
    const durs = [0.1, 0.1, 0.1, 0.15, 0.1, 0.42];
    for (let i = 0; i < notes.length; i++) {
      const f = midiToFreq(notes[i]);
      this.playTone(f, f, durs[i], 'square', 0.2, times[i]);
      this.playTone(f / 2, f / 2, durs[i], 'triangle', 0.22, times[i]);
    }
  }

  public playDefeatJingle(): void {
    this.tap({ t: 'defeat' });
    const notes = [62, 61, 60, 55];
    const times = [0, 0.18, 0.36, 0.56];
    const durs = [0.16, 0.16, 0.18, 0.45];
    for (let i = 0; i < notes.length; i++) {
      const f = midiToFreq(notes[i]);
      this.playTone(f, f * 0.98, durs[i], 'sawtooth', 0.16, times[i]);
    }
  }

  public playPauseToggle(paused: boolean): void {
    if (paused) {
      this.playTone(620, 440, 0.08, 'triangle', 0.28);
      this.playTone(440, 330, 0.1, 'triangle', 0.24, 0.065);
    } else {
      this.playTone(392, 523, 0.07, 'triangle', 0.28);
      this.playTone(523, 660, 0.1, 'triangle', 0.28, 0.06);
    }
  }

  public setMusicPaused(paused: boolean): void {
    this.musicPaused = paused;
    if (paused) {
      if (this.schedulerId !== null) {
        window.clearInterval(this.schedulerId);
        this.schedulerId = null;
      }
      return;
    }
    if (this.currentTrack === 'none' || this.schedulerId !== null) return;
    const ready = this.getReady();
    if (!ready) return;
    this.nextStepTime = ready.ctx.currentTime + 0.05;
    this.schedulerId = window.setInterval(() => this.scheduleMusicSteps(), 40);
  }

  public startMusic(track: MusicTrack): void {
    if (this.currentTrack === track && !this.musicPaused) return;
    this.musicPaused = false;
    this.tap({ t: 'music', m: track });
    this.currentTrack = track;
    if (this.schedulerId !== null) {
      window.clearInterval(this.schedulerId);
      this.schedulerId = null;
    }
    if (track === 'none') return;

    const ready = this.getReady();
    if (!ready) return;

    this.stepIndex = 0;
    this.nextStepTime = ready.ctx.currentTime + 0.05;
    this.schedulerId = window.setInterval(() => this.scheduleMusicSteps(), 40);
  }

  public stopMusic(): void {
    this.startMusic('none');
  }

  private scheduleMusicSteps(): void {
    const ready = this.getReady();
    if (!ready || this.currentTrack === 'none' || this.musicPaused) return;
    const { ctx } = ready;

    const bpm = this.currentTrack === 'intense' ? 154 : this.currentTrack === 'fight' ? 136 : 114;
    const stepDur = 60 / bpm / 2; // 8th notes

    while (this.nextStepTime < ctx.currentTime + 0.14) {
      this.triggerMusicStep(this.stepIndex, this.nextStepTime - ctx.currentTime, stepDur);
      this.nextStepTime += stepDur;
      this.stepIndex = (this.stepIndex + 1) % 32;
    }
  }

  private triggerMusicStep(step: number, delaySec: number, stepDur: number): void {
    const d = Math.max(0, delaySec);

    if (this.currentTrack === 'menu') {
      const bass = [45, 0, 45, 48, 50, 0, 48, 45, 43, 0, 43, 45, 48, 0, 47, 43];
      const lead = [
        69, 0, 72, 0, 76, 74, 72, 0, 69, 0, 67, 69, 72, 0, 0, 0,
        74, 0, 76, 0, 79, 76, 74, 72, 71, 0, 67, 0, 69, 0, 0, 0,
      ];
      const b = bass[step % 16];
      const l = lead[step % 32];
      if (b > 0) this.playTone(midiToFreq(b), midiToFreq(b), stepDur * 0.85, 'triangle', 0.36, d, 'music');
      if (l > 0) this.playTone(midiToFreq(l), midiToFreq(l), stepDur * 0.72, 'square', 0.16, d, 'music');
      if (step % 4 === 2) this.playNoise(0.035, 5000, 2600, 1.5, 0.08, d, 'highpass', 'music');
      return;
    }

    // Punch-Out!!-inspired energetic brassy chiptune fight loop
    const fightBass = [
      45, 45, 52, 45, 48, 48, 50, 48,
      45, 45, 52, 45, 43, 43, 47, 43,
      41, 41, 48, 41, 43, 43, 50, 43,
      45, 45, 48, 50, 52, 0, 52, 48,
    ];
    const fightLead = [
      69, 0, 69, 72, 76, 0, 74, 72,
      69, 0, 72, 0, 71, 0, 67, 0,
      65, 0, 65, 69, 72, 0, 71, 69,
      72, 74, 76, 0, 79, 0, 76, 0,
    ];

    const shift = this.currentTrack === 'intense' ? 2 : 0;
    const b = fightBass[step % 32];
    const l = fightLead[step % 32];

    if (b > 0) {
      this.playTone(midiToFreq(b + shift), midiToFreq(b + shift), stepDur * 0.78, 'triangle', 0.42, d, 'music');
    }
    if (l > 0) {
      this.playTone(midiToFreq(l + shift), midiToFreq(l + shift), stepDur * 0.72, 'square', 0.2, d, 'music');
    }
    // Kick on 0, 4, 8... snare on 2, 6, 10...
    if (step % 4 === 0) {
      this.playTone(130, 45, 0.07, 'sine', 0.34, d, 'music');
    } else if (step % 4 === 2) {
      this.playNoise(0.055, 2200, 900, 1.0, 0.18, d, 'bandpass', 'music');
    } else if (this.currentTrack === 'intense') {
      this.playNoise(0.025, 6400, 4000, 1.5, 0.09, d, 'highpass', 'music');
    }
  }
}

export const sound = new SoundEngine();
