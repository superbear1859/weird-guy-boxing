import './style.css';
import { sound } from './audio';
import { createMatch, MatchEngine } from './engine';
import { CANVAS_H, CANVAS_W, drawBotPreview, renderMatch } from './renderer';
import {
  ALL_ARENA_IDS,
  ALL_BOT_IDS,
  ARENAS,
  BOT_ROSTER,
  CORNER_PALETTES,
  getCircuitBouts,
} from './roster';
import {
  loadStats,
  recordBoutCleared,
  recordCircuitWin,
  resetCharactersSave,
  resetCircuitSave,
  saveStats,
  setActiveBout,
  unlockBot,
} from './storage';
import type {
  ArenaId,
  BotId,
  CircuitProgress,
  FighterInput,
  GameMode,
  MatchState,
  SavedStats,
  ScreenId,
} from './types';

class WeirdGuyBoxingApp {
  private root: HTMLElement;
  private canvas!: HTMLCanvasElement;
  private ctx!: CanvasRenderingContext2D;
  private overlay!: HTMLElement;
  private touchDeck!: HTMLElement;
  private touchJabBtn!: HTMLButtonElement;
  private touchUpperBtn!: HTMLButtonElement;
  private muteBtn!: HTMLButtonElement;
  private touchToggleBtn!: HTMLButtonElement;
  private pauseBtn!: HTMLButtonElement;
  private menuBtn!: HTMLButtonElement;

  private stats: SavedStats = loadStats();
  private screen: ScreenId = 'title';
  private mode: GameMode = 'arcade';
  private paused = false;
  private pausedAtMs = 0;
  private showHelpModal = false;
  private forceTouchDeck = false;
  private confirmResetChars = false;

  // Fighter Select + Interchangeable Head-Swapper + Arena Picker state
  private p1Chassis: BotId = 'robo-boxer';
  private p1Head: BotId = 'robo-boxer';
  private p2Chassis: BotId = 'kangaroo-bot';
  private p2Head: BotId = 'kangaroo-bot';
  private selectedArena: ArenaId = 'workbench';

  private circuit: CircuitProgress | null = null;
  private engine: MatchEngine;
  private previewCanvases: Array<{
    canvas: HTMLCanvasElement;
    chassis: BotId;
    head: BotId;
    facing: 1 | -1;
  }> = [];

  private p1Queued = {
    jab: false,
    hook: false,
    cross: false,
    sweep: false,
    uppercut: false,
    hammer: false,
    dodge: false,
  };
  private p2Queued = {
    jab: false,
    hook: false,
    cross: false,
    sweep: false,
    uppercut: false,
    hammer: false,
    dodge: false,
  };
  private heldKeys = new Set<string>();
  private touchBlockHeld = false;

  private lastFrameTime = performance.now();

  constructor(root: HTMLElement) {
    this.root = root;
    sound.setMuted(this.stats.muted);

    this.engine = this.createAttractMatch('workbench');

    this.buildShell();
    this.bindGlobalEvents();
    this.renderOverlay();

    requestAnimationFrame((t) => this.loop(t));
  }

  private createAttractMatch(arenaId: ArenaId): MatchEngine {
    const m = createMatch(
      'arcade',
      'robo-boxer',
      'robo-boxer',
      'kangaroo-bot',
      'kangaroo-bot',
      arenaId,
    );
    m.phase = 'fighting';
    m.fighters[0].isAi = true;
    m.fighters[1].isAi = true;
    return new MatchEngine(m);
  }

  private buildShell(): void {
    this.root.innerHTML = `
      <div class="stage-shell">
        <header class="topbar">
          <div class="brand-mini">
            <span class="brand-mini-title">WEIRD GUY BOXING</span>
            <span class="brand-mini-tag">8 Attacks • ${ALL_BOT_IDS.length} Bots • 3 Arena Levels • Blue vs Orange</span>
          </div>
          <div class="topbar-actions">
            <button id="btn-pause" class="btn btn-sm" style="display:none;" title="Pause / Resume Match (Esc)">⏸ Pause</button>
            <button id="btn-touch-toggle" class="btn btn-sm" title="Toggle On-Screen Touch Controls">Touch Pad</button>
            <button id="btn-mute" class="btn btn-sm" title="Toggle Audio">${this.stats.muted ? 'Sound: OFF' : 'Sound: ON'}</button>
            <button id="btn-menu" class="btn btn-sm" style="display:none;">Main Menu</button>
          </div>
        </header>

        <main class="canvas-frame">
          <canvas id="game-canvas"></canvas>
          <div id="overlay-layer" class="overlay-layer active"></div>
        </main>

        <section id="touch-deck" class="touch-deck auto-touch" aria-label="Touch Controls">
          <button id="touch-dodge" class="touch-btn dodge" type="button">
            <span>DODGE</span>
            <span class="touch-sub">LEAN BACK</span>
          </button>
          <button id="touch-block" class="touch-btn block" type="button">
            <span>BLOCK</span>
            <span class="touch-sub">HOLD HIGH</span>
          </button>
          <button id="touch-jab" class="touch-btn jab" type="button">
            <span>JAB</span>
            <span class="touch-sub">FAST / FLURRY</span>
          </button>
          <button id="touch-hook" class="touch-btn hook" type="button">
            <span>HOOK</span>
            <span class="touch-sub">LOW • DRAIN</span>
          </button>
          <button id="touch-cross" class="touch-btn cross" type="button">
            <span>CROSS</span>
            <span class="touch-sub">INTERRUPT!</span>
          </button>
          <button id="touch-sweep" class="touch-btn sweep" type="button">
            <span>SWEEP</span>
            <span class="touch-sub">CATCH DODGE</span>
          </button>
          <button id="touch-upper" class="touch-btn upper" type="button">
            <span>UPPER</span>
            <span class="touch-sub">CRACK / SUPER</span>
          </button>
          <button id="touch-hammer" class="touch-btn hammer" type="button">
            <span>HAMMER</span>
            <span class="touch-sub">ARMOR PIERCE</span>
          </button>
        </section>
      </div>
    `;

    this.canvas = document.getElementById('game-canvas') as HTMLCanvasElement;
    this.ctx = this.canvas.getContext('2d')!;
    this.overlay = document.getElementById('overlay-layer') as HTMLElement;
    this.touchDeck = document.getElementById('touch-deck') as HTMLElement;
    this.touchJabBtn = document.getElementById('touch-jab') as HTMLButtonElement;
    this.touchUpperBtn = document.getElementById('touch-upper') as HTMLButtonElement;
    this.muteBtn = document.getElementById('btn-mute') as HTMLButtonElement;
    this.touchToggleBtn = document.getElementById('btn-touch-toggle') as HTMLButtonElement;
    this.pauseBtn = document.getElementById('btn-pause') as HTMLButtonElement;
    this.menuBtn = document.getElementById('btn-menu') as HTMLButtonElement;

    this.setupCanvasResolution();

    this.pauseBtn.addEventListener('click', () => {
      sound.unlock();
      this.togglePause();
    });

    this.muteBtn.addEventListener('click', () => {
      sound.unlock();
      this.stats.muted = !this.stats.muted;
      sound.setMuted(this.stats.muted);
      saveStats(this.stats);
      this.muteBtn.textContent = this.stats.muted ? 'Sound: OFF' : 'Sound: ON';
      if (!this.stats.muted) sound.playUiClick();
    });

    this.touchToggleBtn.addEventListener('click', () => {
      sound.playUiClick();
      this.forceTouchDeck = !this.forceTouchDeck;
      this.touchDeck.classList.toggle('visible', this.forceTouchDeck);
    });

    this.menuBtn.addEventListener('click', () => {
      sound.playUiClick();
      this.goToTitle();
    });

    const bindTap = (
      id: string,
      key: 'jab' | 'hook' | 'cross' | 'sweep' | 'uppercut' | 'hammer' | 'dodge',
    ) => {
      const el = document.getElementById(id)!;
      el.addEventListener('pointerdown', (e) => {
        e.preventDefault();
        sound.unlock();
        if (this.screen !== 'fight' || this.paused) return;
        this.p1Queued[key] = true;
      });
    };
    bindTap('touch-dodge', 'dodge');
    bindTap('touch-jab', 'jab');
    bindTap('touch-hook', 'hook');
    bindTap('touch-cross', 'cross');
    bindTap('touch-sweep', 'sweep');
    bindTap('touch-upper', 'uppercut');
    bindTap('touch-hammer', 'hammer');

    const blockEl = document.getElementById('touch-block')!;
    blockEl.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      sound.unlock();
      if (this.screen !== 'fight' || this.paused) return;
      this.touchBlockHeld = true;
    });
    const endBlock = () => {
      this.touchBlockHeld = false;
    };
    blockEl.addEventListener('pointerup', endBlock);
    blockEl.addEventListener('pointercancel', endBlock);
    blockEl.addEventListener('pointerleave', endBlock);
  }

  private setupCanvasResolution(): void {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    this.canvas.width = CANVAS_W * dpr;
    this.canvas.height = CANVAS_H * dpr;
    this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  }

  private bindGlobalEvents(): void {
    window.addEventListener('resize', () => this.setupCanvasResolution());

    window.addEventListener('keydown', (e) => {
      const code = e.code;
      if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space'].includes(code)) {
        e.preventDefault();
      }
      sound.unlock();

      if (code === 'Escape' && !e.repeat) {
        if (this.showHelpModal) {
          this.showHelpModal = false;
          this.renderOverlay();
        } else if (this.screen === 'fight') {
          this.togglePause();
        } else if (this.screen !== 'title') {
          this.goToTitle();
        }
        return;
      }

      if (
        this.screen === 'fight' &&
        !this.showHelpModal &&
        !e.repeat &&
        (code === 'Pause' || (this.mode === 'arcade' && code === 'KeyP'))
      ) {
        this.togglePause();
        return;
      }

      if ((code === 'Space' || code === 'Enter') && !e.repeat) {
        if (this.screen === 'fight' && this.paused && !this.showHelpModal) {
          this.setPaused(false);
          return;
        }
        if (this.screen === 'intro') {
          this.beginFightFromIntro();
          return;
        }
        if (this.screen === 'round-break') {
          this.resumeNextRound();
          return;
        }
      }

      if (this.screen !== 'fight' || this.paused) return;

      this.heldKeys.add(code);
      if (e.repeat) return;

      if (code === 'KeyA') this.p1Queued.dodge = true;
      if (code === 'KeyD') this.p1Queued.jab = true;
      if (code === 'KeyE') this.p1Queued.hook = true;
      if (code === 'KeyR') this.p1Queued.cross = true;
      if (code === 'KeyF') this.p1Queued.sweep = true;
      if (code === 'KeyW') this.p1Queued.uppercut = true;
      if (code === 'KeyQ') this.p1Queued.hammer = true;

      if (this.mode === 'arcade') {
        if (code === 'ArrowLeft') this.p1Queued.dodge = true;
        if (code === 'ArrowRight') this.p1Queued.jab = true;
        if (code === 'KeyZ') this.p1Queued.hook = true;
        if (code === 'KeyC') this.p1Queued.cross = true;
        if (code === 'KeyV') this.p1Queued.sweep = true;
        if (code === 'ArrowUp') this.p1Queued.uppercut = true;
        if (code === 'KeyX') this.p1Queued.hammer = true;
      } else {
        if (code === 'ArrowRight' || code === 'KeyL') this.p2Queued.dodge = true;
        if (code === 'ArrowLeft' || code === 'KeyJ') this.p2Queued.jab = true;
        if (code === 'KeyU' || code === 'Comma' || code === 'Numpad1') this.p2Queued.hook = true;
        if (code === 'KeyP' || code === 'Slash' || code === 'Numpad3') this.p2Queued.cross = true;
        if (code === 'Semicolon' || code === 'KeyN' || code === 'Numpad0')
          this.p2Queued.sweep = true;
        if (code === 'ArrowUp' || code === 'KeyI') this.p2Queued.uppercut = true;
        if (code === 'KeyO' || code === 'Period' || code === 'Numpad2')
          this.p2Queued.hammer = true;
      }
    });

    window.addEventListener('keyup', (e) => {
      this.heldKeys.delete(e.code);
    });

    window.addEventListener('blur', () => {
      this.heldKeys.clear();
      this.touchBlockHeld = false;
    });
  }

  private handleResetCharactersClick(): void {
    if (!this.confirmResetChars) {
      sound.playUiClick();
      this.confirmResetChars = true;
      this.renderOverlay();
      return;
    }

    sound.playHeadSwap();
    this.confirmResetChars = false;
    this.stats = resetCharactersSave(this.stats);
    this.p1Chassis = 'robo-boxer';
    this.p1Head = 'robo-boxer';
    this.p2Chassis = 'kangaroo-bot';
    this.p2Head = 'kangaroo-bot';

    if (this.circuit) {
      const bouts = getCircuitBouts('robo-boxer');
      this.circuit.starterId = 'robo-boxer';
      this.circuit.headId = 'robo-boxer';
      this.circuit.bouts = bouts;
      this.engine.state.arenaId = bouts[this.circuit.currentBoutIndex].arenaId;
    }

    this.renderOverlay();
  }

  private clearQueuedInputs(): void {
    this.heldKeys.clear();
    this.touchBlockHeld = false;
    this.p1Queued = {
      jab: false,
      hook: false,
      cross: false,
      sweep: false,
      uppercut: false,
      hammer: false,
      dodge: false,
    };
    this.p2Queued = {
      jab: false,
      hook: false,
      cross: false,
      sweep: false,
      uppercut: false,
      hammer: false,
      dodge: false,
    };
  }

  private setPaused(next: boolean): void {
    if (this.screen !== 'fight' || this.paused === next) return;
    this.paused = next;
    this.showHelpModal = false;
    this.clearQueuedInputs();
    if (next) {
      this.pausedAtMs = performance.now();
      sound.setMusicPaused(true);
      sound.playPauseToggle(true);
    } else {
      this.lastFrameTime = performance.now();
      sound.setMusicPaused(false);
      sound.playPauseToggle(false);
    }
    this.renderOverlay();
  }

  private togglePause(): void {
    if (this.screen !== 'fight') return;
    this.setPaused(!this.paused);
  }

  private goToTitle(): void {
    this.screen = 'title';
    this.paused = false;
    this.showHelpModal = false;
    this.confirmResetChars = false;
    this.circuit = null;
    sound.setMusicPaused(false);
    this.engine = this.createAttractMatch('workbench');
    sound.startMusic('menu');
    this.renderOverlay();
  }

  private openSelect(mode: GameMode): void {
    sound.playUiConfirm();
    this.paused = false;
    this.showHelpModal = false;
    sound.setMusicPaused(false);
    sound.startMusic('menu');
    this.confirmResetChars = false;
    const cameFromArcadeWin =
      mode === 'arcade' &&
      this.screen === 'match-over' &&
      this.engine.state.result?.winnerSide === 0;
    this.mode = mode;
    this.screen = 'select';
    if (mode === 'arcade') {
      if (this.circuit && cameFromArcadeWin) {
        this.circuit.currentBoutIndex = this.stats.activeBoutIndex;
      }
      if (!this.stats.unlockedBots.includes(this.p1Chassis)) {
        this.p1Chassis = 'robo-boxer';
        this.p1Head = 'robo-boxer';
      }
      if (this.circuit) {
        this.engine.state.arenaId = this.circuit.bouts[this.circuit.currentBoutIndex].arenaId;
      }
    } else {
      this.engine.state.arenaId = this.selectedArena;
    }
    this.renderOverlay();
  }

  private startSelectedMode(): void {
    sound.playUiConfirm();
    this.confirmResetChars = false;
    if (this.mode === 'arcade') {
      const bouts = getCircuitBouts(this.p1Chassis);
      const preservedIdx = Math.max(
        0,
        Math.min(bouts.length - 1, this.circuit?.currentBoutIndex ?? this.stats.activeBoutIndex),
      );
      const preservedDone = this.circuit
        ? [...this.circuit.completedBouts]
        : [...this.stats.defeatedBouts];
      const preservedTime = this.circuit?.totalTimeSec ?? 0;

      this.circuit = {
        starterId: this.p1Chassis,
        headId: this.p1Head,
        bouts,
        currentBoutIndex: preservedIdx,
        completedBouts: preservedDone,
        totalTimeSec: preservedTime,
      };
      this.engine.state.arenaId = bouts[preservedIdx].arenaId;
      this.screen = 'ladder';
      this.renderOverlay();
    } else {
      this.circuit = null;
      this.prepareBout(
        this.p1Chassis,
        this.p1Head,
        this.p2Chassis,
        this.p2Head,
        this.selectedArena,
      );
    }
  }

  private launchCurrentCircuitBout(): void {
    if (!this.circuit) return;
    sound.playUiConfirm();
    const bout = this.circuit.bouts[this.circuit.currentBoutIndex];
    this.prepareBout(
      this.circuit.starterId,
      this.circuit.headId,
      bout.opponentId,
      bout.opponentId,
      bout.arenaId,
    );
  }

  private prepareBout(
    p1C: BotId,
    p1H: BotId,
    p2C: BotId,
    p2H: BotId,
    arenaId: ArenaId,
  ): void {
    this.paused = false;
    this.showHelpModal = false;
    sound.setMusicPaused(false);
    const match = createMatch(this.mode, p1C, p1H, p2C, p2H, arenaId);
    this.engine = new MatchEngine(match);
    this.engine.onRoundBreak = () => {
      this.paused = false;
      this.screen = 'round-break';
      this.renderOverlay();
    };
    this.engine.onMatchEnd = (finishedState) => {
      this.handleMatchEnded(finishedState);
    };
    this.screen = 'intro';
    this.renderOverlay();
  }

  private beginFightFromIntro(): void {
    sound.unlock();
    sound.playUiConfirm();
    this.paused = false;
    this.showHelpModal = false;
    sound.setMusicPaused(false);
    this.screen = 'fight';
    this.clearQueuedInputs();
    this.lastFrameTime = performance.now();
    const isWorldLevel = this.engine.state.arenaId === 'hydro-lab';
    sound.startMusic(isWorldLevel ? 'intense' : 'fight');
    this.renderOverlay();
  }

  private resumeNextRound(): void {
    sound.playUiConfirm();
    this.paused = false;
    this.showHelpModal = false;
    sound.setMusicPaused(false);
    this.screen = 'fight';
    this.clearQueuedInputs();
    this.lastFrameTime = performance.now();
    this.engine.startNextRound();
    this.renderOverlay();
  }

  private handleMatchEnded(finishedState: MatchState): void {
    this.paused = false;
    this.showHelpModal = false;
    sound.setMusicPaused(false);
    const res = finishedState.result;
    if (res) {
      this.stats.totalHeadPops += res.scores[0] + res.scores[1];
      if (this.mode === 'versus') {
        this.stats.versusMatches += 1;
        saveStats(this.stats);
      } else if (this.circuit && res.winnerSide === 0) {
        const boutIdx = this.circuit.currentBoutIndex;
        this.circuit.totalTimeSec += res.elapsedSec;
        if (!this.circuit.completedBouts.includes(boutIdx)) {
          this.circuit.completedBouts = [...this.circuit.completedBouts, boutIdx].sort(
            (a, b) => a - b,
          );
        }
        const defeated = this.circuit.bouts[boutIdx].opponentId;
        const wasAlreadyUnlocked = this.stats.unlockedBots.includes(defeated);
        this.stats = unlockBot(this.stats, defeated);
        if (!wasAlreadyUnlocked && this.stats.unlockedBots.includes(defeated)) {
          setTimeout(() => sound.playUnlockChime(), 520);
        }
        this.stats = recordBoutCleared(this.stats, boutIdx, this.circuit.bouts.length);

        if (boutIdx >= this.circuit.bouts.length - 1) {
          this.stats = recordCircuitWin(
            this.stats,
            this.circuit.starterId,
            this.circuit.totalTimeSec,
          );
        }
      } else {
        saveStats(this.stats);
      }
    }

    this.screen = 'match-over';
    this.renderOverlay();
  }

  private advanceCircuitAfterWin(): void {
    if (!this.circuit) return;
    sound.playUiConfirm();
    const nextIdx = Math.min(this.circuit.bouts.length - 1, this.circuit.currentBoutIndex + 1);
    this.circuit.currentBoutIndex = nextIdx;
    this.stats = setActiveBout(this.stats, nextIdx);
    this.engine.state.arenaId = this.circuit.bouts[nextIdx].arenaId;
    this.screen = 'ladder';
    this.renderOverlay();
  }

  private renderOverlay(): void {
    this.previewCanvases = [];
    this.menuBtn.style.display = this.screen === 'title' ? 'none' : 'inline-block';

    const inFight = this.screen === 'fight';
    this.pauseBtn.style.display = inFight ? 'inline-block' : 'none';
    this.pauseBtn.textContent = this.paused ? '▶ Resume' : '⏸ Pause';
    this.pauseBtn.classList.toggle('btn-amber', this.paused);

    if (inFight && !this.paused) {
      this.overlay.className = 'overlay-layer';
      this.overlay.innerHTML = '';
      return;
    }

    this.overlay.className =
      this.screen === 'title' ? 'overlay-layer active clear-bg' : 'overlay-layer active';

    if (this.showHelpModal) {
      this.renderHelpOverlay();
      return;
    }

    if (inFight && this.paused) {
      this.renderPauseOverlay();
      return;
    }

    switch (this.screen) {
      case 'title':
        this.renderTitleOverlay();
        break;
      case 'select':
        this.renderSelectOverlay();
        break;
      case 'ladder':
        this.renderLadderOverlay();
        break;
      case 'intro':
        this.renderIntroOverlay();
        break;
      case 'round-break':
        this.renderRoundBreakOverlay();
        break;
      case 'match-over':
        this.renderMatchOverOverlay();
        break;
    }
  }

  private renderPauseOverlay(): void {
    const s = this.engine.state;
    const p1 = BOT_ROSTER[s.fighters[0].chassisId];
    const p2 = BOT_ROSTER[s.fighters[1].chassisId];
    const secs = Math.ceil(s.roundTimeMs / 1000);
    const roundLabel = s.suddenDeath ? 'SUDDEN DEATH' : `ROUND ${s.round}/${s.maxRounds}`;
    const pauseShortcut = this.mode === 'arcade' ? 'Esc / P / Space' : 'Esc / Space';

    this.overlay.innerHTML = `
      <div class="panel modal-panel" style="width:min(520px,95%);">
        <div class="panel-header">
          <h2 class="panel-title">⏸ MATCH PAUSED</h2>
          <span class="kit-tag">${roundLabel} • ${String(secs).padStart(2, '0')}s</span>
        </div>

        <div class="score-summary match-over-scores">
          <span class="score-fighter-name left">BLUE: ${p1.name}</span>
          <span class="score-pill" style="background:${CORNER_PALETTES[0].primary};">${s.fighters[0].headPopsScored}</span>
          <span class="score-dash">–</span>
          <span class="score-pill" style="background:${CORNER_PALETTES[1].primary};">${s.fighters[1].headPopsScored}</span>
          <span class="score-fighter-name right">ORANGE: ${p2.name}</span>
        </div>

        <div class="tip-box">
          <strong>TIP:</strong> ${p2.name} is 🛡 Strong vs <strong>${p2.trait.strongAgainst}</strong> and ⚡ Weak vs <strong>${p2.trait.weakAgainst}</strong>!
        </div>

        <div class="cta-stack">
          <button id="btn-pause-resume" class="btn btn-primary">▶ Resume Fight (${pauseShortcut})</button>
          <div class="cta-row">
            <button id="btn-pause-restart" class="btn btn-orange btn-sm">↻ Restart Bout</button>
            <button id="btn-pause-help" class="btn btn-amber btn-sm">Controls &amp; 8-Attack Guide</button>
            <button id="btn-pause-switch" class="btn btn-sm">Switch Fighter</button>
            <button id="btn-pause-menu" class="btn btn-sm">Main Menu</button>
          </div>
        </div>
      </div>
    `;

    document.getElementById('btn-pause-resume')!.addEventListener('click', () => {
      this.setPaused(false);
    });
    document.getElementById('btn-pause-restart')!.addEventListener('click', () => {
      sound.playUiConfirm();
      this.prepareBout(
        s.fighters[0].chassisId,
        s.fighters[0].headId,
        s.fighters[1].chassisId,
        s.fighters[1].headId,
        s.arenaId,
      );
      this.beginFightFromIntro();
    });
    document.getElementById('btn-pause-help')!.addEventListener('click', () => {
      sound.playUiClick();
      this.showHelpModal = true;
      this.renderOverlay();
    });
    document.getElementById('btn-pause-switch')!.addEventListener('click', () => {
      this.openSelect(this.mode);
    });
    document.getElementById('btn-pause-menu')!.addEventListener('click', () => {
      sound.playUiClick();
      this.goToTitle();
    });
  }

  private renderTitleOverlay(): void {
    const beltsText =
      this.stats.championshipBelts.length > 0
        ? `🏆 Belts: ${this.stats.championshipBelts.map((id) => BOT_ROSTER[id].name).join(', ')}`
        : '🏆 World Lab Belt: Unclaimed';
    const bestText =
      this.stats.bestCircuitSec !== null ? `⏱ Best Circuit: ${this.stats.bestCircuitSec}s` : '';

    this.overlay.innerHTML = `
      <div class="panel title-panel">
        <div class="title-kicker">8 Attacks • ${ALL_BOT_IDS.length} Bots • 3 Arena Levels • Left Blue vs Right Orange</div>
        <h1 class="hero-title">WEIRD GUY BOXING</h1>
        <p class="hero-sub">
          Master <strong>8 distinct hydraulic attacks</strong>—Jab, guard-bypassing <strong>Body Hook</strong>, windup-breaking <strong>Piston Cross</strong>, dodge-catching <strong>Hydro-Sweep</strong>, Uppercut, armor-piercing <strong>Hammer Slam</strong>, <strong>3-Hit Piston Flurry</strong>, and <strong>Hydro-Super</strong>—to <strong>POP their head back!</strong>
        </p>
        <div class="cta-stack">
          <button id="btn-start-arcade" class="btn btn-primary">1P Arcade Circuit (3 Levels • ${ALL_BOT_IDS.length - 1} Bouts)</button>
          <button id="btn-start-versus" class="btn btn-orange">2P Local Versus (All ${ALL_BOT_IDS.length} Fighters &amp; 3 Arenas)</button>
          <div class="cta-row">
            <button id="btn-how-to-play" class="btn btn-amber btn-sm">Controls &amp; 8-Attack Guide</button>
            ${
              this.stats.unlockedBots.length > 2
                ? `<button id="btn-title-reset-chars" class="btn btn-sm ${this.confirmResetChars ? 'btn-danger' : ''}" title="Lock unlocked bots back to the 2 starter bots">${this.confirmResetChars ? 'Confirm Reset Characters?' : 'Reset Characters'}</button>`
                : ''
            }
          </div>
        </div>
        <div class="stats-strip">
          <span>${beltsText}</span>
          <span>💥 Head-Pops: ${this.stats.totalHeadPops}</span>
          <span>🤖 Unlocked: ${this.stats.unlockedBots.length}/${ALL_BOT_IDS.length}</span>
          ${bestText ? `<span>${bestText}</span>` : ''}
        </div>
      </div>
    `;

    document.getElementById('btn-start-arcade')!.addEventListener('click', () => {
      this.openSelect('arcade');
    });
    document.getElementById('btn-start-versus')!.addEventListener('click', () => {
      this.openSelect('versus');
    });
    document.getElementById('btn-how-to-play')!.addEventListener('click', () => {
      sound.playUiClick();
      this.confirmResetChars = false;
      this.showHelpModal = true;
      this.renderOverlay();
    });
    document.getElementById('btn-title-reset-chars')?.addEventListener('click', () => {
      this.handleResetCharactersClick();
    });
  }

  private renderHelpOverlay(): void {
    this.overlay.innerHTML = `
      <div class="panel modal-panel" style="width:min(760px,96%);">
        <div class="panel-header">
          <h2 class="panel-title">8-ATTACK ARSENAL &amp; CONTROLS</h2>
          <button id="btn-close-help" class="btn btn-sm">Close</button>
        </div>
        <div class="help-grid">
          <div class="help-box">
            <h3>Player 1 — Blue Corner (1P: Arrows + Z/C/V/X)</h3>
            <div><strong>D</strong> (or →) — Fast <strong>Jab</strong> / <strong>3-Hit Flurry</strong> after Perfect Dodge!</div>
            <div><strong>E</strong> (or Z) — Low <strong>Body Hook</strong> (bypasses Block &amp; drains PSI!)</div>
            <div><strong>R</strong> (or C) — <strong>Piston Cross</strong> (interrupts opponent windups for 1.5x!)</div>
            <div><strong>F</strong> (or V) — <strong>Hydro-Sweep</strong> (wide arc that <strong>catches Dodges</strong>!)</div>
            <div><strong>W</strong> (or ↑) — Heavy <strong>Uppercut</strong> / <strong>Hydro-Super</strong> at 100% PSI</div>
            <div><strong>Q</strong> (or X) — <strong>Hammer Slam</strong> • <strong>A</strong> Dodge • <strong>S</strong> Block • <strong>Esc / P</strong> Pause</div>
          </div>
          <div class="help-box">
            <h3>Player 2 — Orange Corner (2P Versus)</h3>
            <div><strong>← or J</strong> — Fast <strong>Jab</strong> / <strong>3-Hit Piston Flurry</strong></div>
            <div><strong>U or ,</strong> — Low <strong>Body Hook</strong> (bypasses Block &amp; drains PSI)</div>
            <div><strong>P or /</strong> — <strong>Piston Cross</strong> (interrupts opponent windups!)</div>
            <div><strong>; or N</strong> — <strong>Hydro-Sweep</strong> (catches Dodges!)</div>
            <div><strong>↑ or I</strong> — Heavy <strong>Uppercut / Hydro-Super</strong></div>
            <div><strong>O or .</strong> — <strong>Hammer Slam</strong> • <strong>→ / L</strong> Dodge • <strong>↓ / K</strong> Block • <strong>Esc</strong> Pause</div>
          </div>
          <div class="help-box">
            <h3>⚡ Tactical Counters (Rock-Paper-Pistons!)</h3>
            <div>A <strong>Perfect Dodge</strong> makes your <strong>next attack completely UNDODGEABLE</strong> (and pressing Jab triggers a <strong>3-Hit Flurry</strong>!). <strong>Piston Cross</strong> interrupts slow windups for 1.5x. <strong>Hydro-Sweep</strong> catches Dodges. <strong>Body Hook</strong> bypasses Block &amp; drains PSI. <strong>Hammer Slam</strong> shatters heavy armor!</div>
          </div>
          <div class="help-box">
            <h3>🏆 16 Bots • 3 Arena Levels • Blue vs Orange</h3>
            <div>Left corner is always <strong>BLUE</strong> and right corner is always <strong>ORANGE</strong>! Check each bot's <strong>🛡 Strong</strong> and <strong>⚡ Weak</strong> badges—including newcomers <strong>Cactus-Jack</strong>, <strong>Lamp-Champ</strong>, and <strong>Microwave-Mike</strong>. First to <strong>3 Head-Pops (TKO)</strong> wins!</div>
          </div>
        </div>
        <div class="cta-row">
          <button id="btn-close-help-2" class="btn btn-primary btn-sm">Got It!</button>
        </div>
      </div>
    `;

    const close = () => {
      sound.playUiClick();
      this.showHelpModal = false;
      this.renderOverlay();
    };
    document.getElementById('btn-close-help')!.addEventListener('click', close);
    document.getElementById('btn-close-help-2')!.addEventListener('click', close);
  }

  private renderSelectOverlay(): void {
    const isVersus = this.mode === 'versus';
    const title = isVersus
      ? `2P VERSUS — ${ALL_BOT_IDS.length} FIGHTERS, HEAD SWAPPER & ARENA`
      : '1P ARCADE — PICK FIGHTER & SWAP HEAD';

    const savedBoutIdx = this.circuit?.currentBoutIndex ?? this.stats.activeBoutIndex;
    const clearedCount = this.circuit?.completedBouts.length ?? this.stats.defeatedBouts.length;
    const arcadeCtaLabel =
      clearedCount > 0 || savedBoutIdx > 0
        ? `CONTINUE CIRCUIT (BOUT ${savedBoutIdx + 1}/${ALL_BOT_IDS.length - 1}) →`
        : 'VIEW 3-LEVEL CIRCUIT LADDER →';

    const arenaPickerHtml = isVersus
      ? `
        <div class="arena-picker">
          <span class="arena-picker-label">Arena Level:</span>
          ${ALL_ARENA_IDS.map((aid, idx) => {
            const a = ARENAS[aid];
            return `<button class="arena-btn ${aid === this.selectedArena ? 'selected' : ''}" data-arena="${aid}">Lvl ${idx + 1}: ${a.name}</button>`;
          }).join('')}
        </div>
      `
      : '';

    this.overlay.innerHTML = `
      <div class="panel select-panel">
        <div class="panel-header">
          <h2 class="panel-title">${title}</h2>
          <button id="btn-back-title" class="btn btn-sm">${!isVersus && this.circuit ? 'Back to Ladder' : 'Back'}</button>
        </div>

        <div class="select-grid ${isVersus ? 'two-col' : ''}">
          ${this.buildFighterPickerHtml(0, isVersus)}
          ${isVersus ? this.buildFighterPickerHtml(1, true) : ''}
        </div>

        ${arenaPickerHtml}

        <div class="cta-row">
          <button id="btn-confirm-select" class="btn ${isVersus ? 'btn-orange' : 'btn-primary'}">
            ${isVersus ? 'RING THE BELL! (START 2P MATCH)' : arcadeCtaLabel}
          </button>
          ${
            !isVersus && this.stats.unlockedBots.length > 2
              ? `<button id="btn-select-reset-chars" class="btn btn-sm ${this.confirmResetChars ? 'btn-danger' : ''}" title="Lock unlocked bots back to the 2 starter bots">${this.confirmResetChars ? 'Confirm Reset Characters?' : 'Reset Characters'}</button>`
              : ''
          }
        </div>
      </div>
    `;

    document.getElementById('btn-back-title')!.addEventListener('click', () => {
      sound.playUiClick();
      this.confirmResetChars = false;
      if (!isVersus && this.circuit) {
        this.screen = 'ladder';
        this.renderOverlay();
      } else {
        this.goToTitle();
      }
    });
    document.getElementById('btn-confirm-select')!.addEventListener('click', () => {
      this.startSelectedMode();
    });
    document.getElementById('btn-select-reset-chars')?.addEventListener('click', () => {
      this.handleResetCharactersClick();
    });

    if (isVersus) {
      document.querySelectorAll<HTMLButtonElement>('.arena-btn').forEach((btn) => {
        btn.addEventListener('click', () => {
          sound.playUiClick();
          this.selectedArena = btn.dataset.arena as ArenaId;
          this.engine.state.arenaId = this.selectedArena;
          this.renderOverlay();
        });
      });
    }

    this.wireFighterPickerEvents(0, isVersus);
    if (isVersus) {
      this.wireFighterPickerEvents(1, true);
    }
  }

  private buildFighterPickerHtml(side: 0 | 1, allUnlocked: boolean): string {
    const chassisId = side === 0 ? this.p1Chassis : this.p2Chassis;
    const headId = side === 0 ? this.p1Head : this.p2Head;
    const chassis = BOT_ROSTER[chassisId];
    const head = BOT_ROSTER[headId];
    const s = chassis.stats;

    const speedRating = Math.round(((230 - s.jabWindupMs) / 90) * 10);
    const powerRating = Math.round((s.uppercutDamage / 27) * 10);

    const chassisButtons = ALL_BOT_IDS.map((id) => {
      const bot = BOT_ROSTER[id];
      const unlocked = allUnlocked || this.stats.unlockedBots.includes(id);
      const selected = id === chassisId;
      const isMechBoss = id === 'weird-guy-mech';
      return `
        <button
          class="chassis-btn ${selected ? 'selected' : ''} ${!unlocked ? 'locked' : ''} ${isMechBoss ? 'boss-btn' : ''}"
          data-side="${side}"
          data-chassis="${id}"
          ${!unlocked ? 'disabled title="Defeat in Arcade Circuit to unlock!"' : ''}
        >
          ${unlocked ? (isMechBoss ? '⚡ Weird Guy' : bot.name) : `🔒 ${bot.name}`}
        </button>
      `;
    }).join('');

    const fighterBadge =
      chassisId === 'weird-guy-mech'
        ? 'Mech Boss'
        : chassis.kitOfficial
          ? 'Kit Bot'
          : 'Weird Bot';

    const cornerClass = side === 0 ? 'blue-corner' : 'orange-corner';
    const cornerTag = side === 0 ? 'BLUE' : 'ORANGE';

    return `
      <div class="picker-box ${cornerClass}">
        <div class="picker-top">
          <div class="preview-wrap">
            <canvas id="preview-canvas-${side}" class="preview-canvas" width="296" height="284"></canvas>
          </div>
          <div class="bot-meta">
            <div class="bot-name-row">
              <span class="bot-name">${side === 0 ? 'P1' : 'P2'}: ${chassis.name}</span>
              <span class="corner-pill ${cornerClass}">${cornerTag}</span>
              <span class="kit-tag">${fighterBadge}</span>
            </div>
            <p class="bot-bio">${chassis.trait.description}</p>
            <div class="trait-pills">
              <span class="trait-pill strong">🛡 Strong: ${chassis.trait.strongAgainst}</span>
              <span class="trait-pill weak">⚡ Weak: ${chassis.trait.weakAgainst}</span>
            </div>
            <div class="stat-bars">
              <div class="stat-chip">HP ${s.maxHp}</div>
              <div class="stat-chip">SPD ${Math.max(1, Math.min(10, speedRating))}/10</div>
              <div class="stat-chip">PWR ${Math.max(1, Math.min(10, powerRating))}/10</div>
            </div>
          </div>
        </div>

        <div class="chassis-list">${chassisButtons}</div>

        <div class="head-swapper">
          <button class="btn btn-sm" id="head-prev-${side}" aria-label="Previous Head">◀</button>
          <div class="head-swap-info">
            <span class="head-swap-label">Interchangeable Head (${ALL_BOT_IDS.length} Heads)</span>
            <span class="head-swap-name">${head.name} Head ${headId !== chassisId ? '(SWAPPED!)' : '(Stock)'}</span>
            <span class="head-swap-gag">Pop Gag: ${head.headGagLabel}</span>
          </div>
          ${
            headId !== chassisId
              ? `<button class="btn btn-sm" id="head-reset-${side}" title="Reset to stock ${chassis.name} head">Stock</button>`
              : ''
          }
          <button class="btn btn-sm" id="head-next-${side}" aria-label="Next Head">▶</button>
        </div>
      </div>
    `;
  }

  private wireFighterPickerEvents(side: 0 | 1, allUnlocked: boolean): void {
    const chassisId = side === 0 ? this.p1Chassis : this.p2Chassis;
    const headId = side === 0 ? this.p1Head : this.p2Head;
    const canvas = document.getElementById(`preview-canvas-${side}`) as HTMLCanvasElement;
    if (canvas) {
      this.previewCanvases.push({
        canvas,
        chassis: chassisId,
        head: headId,
        facing: side === 0 ? 1 : -1,
      });
    }

    document
      .querySelectorAll<HTMLButtonElement>(`.chassis-btn[data-side="${side}"]`)
      .forEach((btn) => {
        btn.addEventListener('click', () => {
          const id = btn.dataset.chassis as BotId;
          if (!allUnlocked && !this.stats.unlockedBots.includes(id)) return;
          sound.playUiClick();
          this.confirmResetChars = false;
          if (side === 0) {
            const wasStock = this.p1Head === this.p1Chassis;
            this.p1Chassis = id;
            if (wasStock) this.p1Head = id;
          } else {
            const wasStock = this.p2Head === this.p2Chassis;
            this.p2Chassis = id;
            if (wasStock) this.p2Head = id;
          }
          this.renderOverlay();
        });
      });

    const cycleHead = (delta: number) => {
      sound.playHeadSwap();
      this.confirmResetChars = false;
      const cur = side === 0 ? this.p1Head : this.p2Head;
      const idx = ALL_BOT_IDS.indexOf(cur);
      const nextId = ALL_BOT_IDS[(idx + delta + ALL_BOT_IDS.length) % ALL_BOT_IDS.length];
      if (side === 0) this.p1Head = nextId;
      else this.p2Head = nextId;
      this.renderOverlay();
    };

    document.getElementById(`head-prev-${side}`)!.addEventListener('click', () => cycleHead(-1));
    document.getElementById(`head-next-${side}`)!.addEventListener('click', () => cycleHead(1));
    document.getElementById(`head-reset-${side}`)?.addEventListener('click', () => {
      sound.playHeadSwap();
      this.confirmResetChars = false;
      if (side === 0) this.p1Head = this.p1Chassis;
      else this.p2Head = this.p2Chassis;
      this.renderOverlay();
    });
  }

  private renderLadderOverlay(): void {
    if (!this.circuit) return;
    const c = this.circuit;
    const currentBout = c.bouts[c.currentBoutIndex];
    const currentOpp = BOT_ROSTER[currentBout.opponentId];
    const currentArena = ARENAS[currentBout.arenaId];

    const nodesHtml = c.bouts
      .map((bout, idx) => {
        const bot = BOT_ROSTER[bout.opponentId];
        const isDone = c.completedBouts.includes(idx);
        const isCurrent = idx === c.currentBoutIndex;
        const status = `${isDone ? 'done' : ''} ${isCurrent ? 'current' : ''}`.trim();
        return `
          <div class="ladder-node ${status}" data-bout-idx="${idx}" title="Click to select Bout ${idx + 1}">
            <span class="ladder-bout-num">${isDone ? '✓ ' : ''}${bout.label}</span>
            <span class="ladder-bout-name">${bot.name}</span>
            <span class="ladder-bout-sub">🛡 ${bot.trait.strongAgainst}</span>
          </div>
        `;
      })
      .join('');

    this.overlay.innerHTML = `
      <div class="panel ladder-panel">
        <div class="panel-header">
          <h2 class="panel-title">3-LEVEL HYDRAULIC CIRCUIT</h2>
          <span class="kit-tag">${currentArena.tierLabel}: ${currentArena.name}</span>
        </div>

        <div class="ladder-track">${nodesHtml}</div>

        <div class="quote-box">
          <strong>BOUT ${c.currentBoutIndex + 1}/${c.bouts.length} — ${currentOpp.name.toUpperCase()} (${currentArena.name}):</strong>
          "${currentOpp.introQuote}"
        </div>
        <div class="tip-box">
          <strong>🛡 STRONG VS:</strong> ${currentOpp.trait.strongAgainst} &nbsp;•&nbsp;
          <strong>⚡ WEAK VS:</strong> ${currentOpp.trait.weakAgainst} — ${currentOpp.cornerTip}
        </div>

        <div class="cta-row">
          <button id="btn-ladder-fight" class="btn btn-primary">
            FIGHT BOUT ${c.currentBoutIndex + 1}/${c.bouts.length}: ${currentOpp.name.toUpperCase()} →
          </button>
          <button id="btn-ladder-switch" class="btn btn-amber">
            Switch Fighter (${BOT_ROSTER[c.starterId].name})
          </button>
          ${
            c.completedBouts.length > 0
              ? `<button id="btn-ladder-reset" class="btn btn-sm" title="Reset circuit progress back to Bout 1">Reset Run</button>`
              : ''
          }
          ${
            this.stats.unlockedBots.length > 2
              ? `<button id="btn-ladder-reset-chars" class="btn btn-sm ${this.confirmResetChars ? 'btn-danger' : ''}" title="Lock unlocked bots back to the 2 starter bots">${this.confirmResetChars ? 'Confirm Reset Characters?' : 'Reset Characters'}</button>`
              : ''
          }
        </div>
      </div>
    `;

    document.querySelectorAll<HTMLElement>('.ladder-node').forEach((node) => {
      node.addEventListener('click', () => {
        const idx = Number(node.dataset.boutIdx);
        if (!Number.isNaN(idx) && this.circuit) {
          sound.playUiClick();
          this.confirmResetChars = false;
          this.circuit.currentBoutIndex = idx;
          this.stats = setActiveBout(this.stats, idx);
          this.engine.state.arenaId = this.circuit.bouts[idx].arenaId;
          this.renderOverlay();
        }
      });
    });

    document.getElementById('btn-ladder-fight')!.addEventListener('click', () => {
      this.confirmResetChars = false;
      this.launchCurrentCircuitBout();
    });

    document.getElementById('btn-ladder-switch')!.addEventListener('click', () => {
      this.openSelect('arcade');
    });

    document.getElementById('btn-ladder-reset')?.addEventListener('click', () => {
      sound.playUiClick();
      this.confirmResetChars = false;
      this.stats = resetCircuitSave(this.stats);
      if (this.circuit) {
        this.circuit.completedBouts = [];
        this.circuit.currentBoutIndex = 0;
        this.circuit.totalTimeSec = 0;
        this.engine.state.arenaId = this.circuit.bouts[0].arenaId;
      }
      this.renderOverlay();
    });

    document.getElementById('btn-ladder-reset-chars')?.addEventListener('click', () => {
      this.handleResetCharactersClick();
    });
  }

  private renderIntroOverlay(): void {
    const s = this.engine.state;
    const p1 = BOT_ROSTER[s.fighters[0].chassisId];
    const p2 = BOT_ROSTER[s.fighters[1].chassisId];
    const arena = ARENAS[s.arenaId];

    const boutLabel =
      this.mode === 'versus'
        ? `2P VERSUS • ${arena.name.toUpperCase()}`
        : `${arena.tierLabel} • ${arena.name.toUpperCase()}`;

    this.overlay.innerHTML = `
      <div class="panel intro-panel">
        <div class="panel-header">
          <h2 class="panel-title">${boutLabel}</h2>
          <span class="kit-tag">First to 3 Head-Pops (TKO)</span>
        </div>

        <div class="vs-row">
          <div class="corner-card blue-corner">
            <span class="corner-pill blue-corner">LEFT CORNER • BLUE</span>
            <div class="preview-wrap" style="width:128px;height:122px;">
              <canvas id="intro-canvas-0" class="preview-canvas" width="256" height="244"></canvas>
            </div>
            <div class="bot-name">${p1.name}</div>
            <div class="trait-pills" style="justify-content:center;">
              <span class="trait-pill strong">🛡 ${p1.trait.strongAgainst}</span>
              <span class="trait-pill weak">⚡ ${p1.trait.weakAgainst}</span>
            </div>
          </div>

          <div class="vs-badge">VS</div>

          <div class="corner-card orange-corner">
            <span class="corner-pill orange-corner">RIGHT CORNER • ORANGE</span>
            <div class="preview-wrap" style="width:128px;height:122px;">
              <canvas id="intro-canvas-1" class="preview-canvas" width="256" height="244"></canvas>
            </div>
            <div class="bot-name">${p2.name}</div>
            <div class="trait-pills" style="justify-content:center;">
              <span class="trait-pill strong">🛡 ${p2.trait.strongAgainst}</span>
              <span class="trait-pill weak">⚡ ${p2.trait.weakAgainst}</span>
            </div>
          </div>
        </div>

        <div class="quote-box">
          <strong>${p2.name}:</strong> "${p2.introQuote}"
        </div>
        ${
          this.mode === 'arcade'
            ? `<div class="tip-box"><strong>SCOUTING TIP:</strong> ${p2.cornerTip}</div>`
            : `<div class="tip-box"><strong>P1 (BLUE):</strong> A Dodge / S Block / D Jab / E Hook / R Cross / F Sweep / W Upper / Q Hammer &nbsp;•&nbsp; <strong>P2 (ORANGE):</strong> → Dodge / ↓ Block / ← Jab / U Hook / P Cross / ; Sweep / ↑ Upper / O Hammer</div>`
        }

        <div class="cta-row">
          <button id="btn-ring-bell" class="btn btn-orange">DING! DING! FIGHT! (SPACE)</button>
          <button id="btn-intro-switch" class="btn btn-amber">Switch Fighter</button>
        </div>
      </div>
    `;

    const c0 = document.getElementById('intro-canvas-0') as HTMLCanvasElement;
    const c1 = document.getElementById('intro-canvas-1') as HTMLCanvasElement;
    this.previewCanvases.push(
      { canvas: c0, chassis: s.fighters[0].chassisId, head: s.fighters[0].headId, facing: 1 },
      { canvas: c1, chassis: s.fighters[1].chassisId, head: s.fighters[1].headId, facing: -1 },
    );

    document.getElementById('btn-ring-bell')!.addEventListener('click', () => {
      this.beginFightFromIntro();
    });
    document.getElementById('btn-intro-switch')!.addEventListener('click', () => {
      this.openSelect(this.mode);
    });
  }

  private renderRoundBreakOverlay(): void {
    const s = this.engine.state;
    const p2 = BOT_ROSTER[s.fighters[1].chassisId];
    const goingSuddenDeath = s.round >= s.maxRounds;
    const banter = p2.betweenRoundQuotes[(s.round - 1) % p2.betweenRoundQuotes.length];

    this.overlay.innerHTML = `
      <div class="panel modal-panel">
        <h2 class="panel-title">
          ${goingSuddenDeath ? '⚡ TIED AFTER 3 ROUNDS! ⚡' : `END OF ROUND ${s.round}`}
        </h2>
        <div class="score-summary">
          <span class="score-pill" style="background:${CORNER_PALETTES[0].primary};">${s.fighters[0].headPopsScored}</span>
          <span>–</span>
          <span class="score-pill" style="background:${CORNER_PALETTES[1].primary};">${s.fighters[1].headPopsScored}</span>
        </div>
        <div class="quote-box"><strong>${p2.name}:</strong> "${banter}"</div>
        <div class="tip-box">
          <strong>CORNER ADVICE:</strong> ${
            goingSuddenDeath
              ? 'Sudden Death! Hydraulic pressure surges faster—one clean Head-Pop takes the match!'
              : `Remember: ${p2.name} is Strong vs ${p2.trait.strongAgainst} and Weak vs ${p2.trait.weakAgainst}!`
          }
        </div>
        <div class="cta-row">
          <button id="btn-next-round" class="btn btn-primary">
            ${goingSuddenDeath ? 'START SUDDEN DEATH! (SPACE)' : `START ROUND ${s.round + 1} (SPACE)`}
          </button>
        </div>
      </div>
    `;

    document.getElementById('btn-next-round')!.addEventListener('click', () => {
      this.resumeNextRound();
    });
  }

  private renderMatchOverOverlay(): void {
    const s = this.engine.state;
    const res = s.result!;
    const p1 = BOT_ROSTER[s.fighters[0].chassisId];
    const p2 = BOT_ROSTER[s.fighters[1].chassisId];
    const winner = res.winnerSide === 0 ? p1 : p2;
    const isArcade = this.mode === 'arcade';
    const p1Won = res.winnerSide === 0;
    const isCircuitComplete =
      isArcade &&
      p1Won &&
      this.circuit !== null &&
      this.circuit.currentBoutIndex >= this.circuit.bouts.length - 1;

    const headline = isCircuitComplete
      ? '🏆 200-PSI WORLD LAB CHAMPION! 🏆'
      : isArcade
        ? p1Won
          ? `VICTORY BY ${res.method}!`
          : `DEFEATED BY ${res.method}`
        : `PLAYER ${res.winnerSide + 1} (${winner.name.toUpperCase()}) WINS!`;

    const nextBoutInfo =
      this.circuit && this.circuit.currentBoutIndex + 1 < this.circuit.bouts.length
        ? this.circuit.bouts[this.circuit.currentBoutIndex + 1]
        : null;

    const st0 = res.boutStats[0];
    const st1 = res.boutStats[1];
    const acc = (landed: number, thrown: number): number =>
      thrown > 0 ? Math.round((landed / thrown) * 100) : 0;

    const statRow = (label: string, v0: string, v1: string, n0: number, n1: number): string => `
      <div class="bout-stat-row">
        <span class="bout-stat-val left ${n0 > n1 ? 'lead' : ''}">${v0}</span>
        <span class="bout-stat-label">${label}</span>
        <span class="bout-stat-val right ${n1 > n0 ? 'lead' : ''}">${v1}</span>
      </div>
    `;

    const attackStrip = (st: typeof st0): string => {
      const items: Array<[string, number]> = [
        ['JAB', st.landedByKind.jab],
        ['HOOK', st.landedByKind.hook],
        ['CRS', st.landedByKind.cross],
        ['SWP', st.landedByKind.sweep],
        ['UPP', st.landedByKind.uppercut],
        ['HAM', st.landedByKind.hammer],
        ['FLR', st.landedByKind.flurry],
        ['SUP', st.landedByKind.super],
      ];
      return items
        .map(
          ([tag, count]) =>
            `<span class="atk-mini-chip ${count > 0 ? 'hit' : ''}">${tag} <strong>${count}</strong></span>`,
        )
        .join('');
    };

    const metaBadge = `⏱ ${res.elapsedSec}s • R${res.roundsFought} • ${res.method}`;

    this.overlay.innerHTML = `
      <div class="panel modal-panel match-over-panel">
        <div class="panel-header">
          <h2 class="panel-title">${headline}</h2>
          <span class="kit-tag">${metaBadge}</span>
        </div>

        <div class="score-summary match-over-scores">
          <span class="score-fighter-name left">P1 (BLUE): ${p1.name}</span>
          <span class="score-pill" style="background:${CORNER_PALETTES[0].primary};">${res.scores[0]}</span>
          <span class="score-dash">–</span>
          <span class="score-pill" style="background:${CORNER_PALETTES[1].primary};">${res.scores[1]}</span>
          <span class="score-fighter-name right">${isArcade ? 'CPU' : 'P2'} (ORANGE): ${p2.name}</span>
        </div>

        <div class="quote-box match-over-quote"><strong>${winner.name}:</strong> "${winner.victoryQuote}"</div>

        <div class="bout-stats-card">
          <div class="bout-stats-head">
            <span class="bout-head-name" style="color:${CORNER_PALETTES[0].primaryDark};">${p1.name}</span>
            <span class="bout-head-title">OFFICIAL BOUT STATS</span>
            <span class="bout-head-name right" style="color:${CORNER_PALETTES[1].primaryDark};">${p2.name}</span>
          </div>
          ${statRow(
            'Landed / Thrown',
            `${st0.punchesLanded}/${st0.punchesThrown} (${acc(st0.punchesLanded, st0.punchesThrown)}%)`,
            `${st1.punchesLanded}/${st1.punchesThrown} (${acc(st1.punchesLanded, st1.punchesThrown)}%)`,
            st0.punchesLanded,
            st1.punchesLanded,
          )}
          ${statRow(
            'Damage Dealt',
            `${st0.damageDealt} HP`,
            `${st1.damageDealt} HP`,
            st0.damageDealt,
            st1.damageDealt,
          )}
          ${statRow(
            'Counters / Weakness',
            `${st0.countersLanded} / ${st0.weaknessHits}`,
            `${st1.countersLanded} / ${st1.weaknessHits}`,
            st0.countersLanded + st0.weaknessHits,
            st1.countersLanded + st1.weaknessHits,
          )}
          ${statRow(
            'Best Combo',
            `${st0.maxCombo}x`,
            `${st1.maxCombo}x`,
            st0.maxCombo,
            st1.maxCombo,
          )}
          ${statRow(
            'Perf. Dodges / Blocks',
            `${st0.perfectDodges} / ${st0.blocks}`,
            `${st1.perfectDodges} / ${st1.blocks}`,
            st0.perfectDodges * 2 + st0.blocks,
            st1.perfectDodges * 2 + st1.blocks,
          )}
          ${statRow(
            'PSI Drained / Cracks',
            `${st0.psiDrained}% / ${st0.guardBreaks + st0.guardBypasses}`,
            `${st1.psiDrained}% / ${st1.guardBreaks + st1.guardBypasses}`,
            st0.psiDrained + (st0.guardBreaks + st0.guardBypasses) * 10,
            st1.psiDrained + (st1.guardBreaks + st1.guardBypasses) * 10,
          )}
          <div class="bout-attack-breakdown">
            <div class="atk-breakdown-col left">${attackStrip(st0)}</div>
            <span class="bout-stat-label">Hits By Move</span>
            <div class="atk-breakdown-col right">${attackStrip(st1)}</div>
          </div>
        </div>

        ${
          isArcade && p1Won && !isCircuitComplete && nextBoutInfo
            ? `<div class="tip-box match-over-tip">🔓 <strong>${p2.name}</strong> unlocked! Next up: <strong>${BOT_ROSTER[nextBoutInfo.opponentId].name}</strong> at <strong>${ARENAS[nextBoutInfo.arenaId].name}</strong>!</div>`
            : isCircuitComplete
              ? `<div class="tip-box match-over-tip">🎉 You conquered all 3 Arena Levels and ${this.circuit?.bouts.length ?? ALL_BOT_IDS.length - 1} Challengers in <strong>${this.circuit?.totalTimeSec}s</strong> and claimed the World Championship Belt for <strong>${p1.name}</strong>!</div>`
              : ''
        }

        <div class="cta-row">
          ${
            isArcade && p1Won && !isCircuitComplete
              ? `<button id="btn-next-bout" class="btn btn-primary">NEXT CIRCUIT BOUT →</button>`
              : `<button id="btn-rematch" class="btn btn-orange">REMATCH</button>`
          }
          <button id="btn-to-select" class="btn btn-amber">Fighter Select</button>
          <button id="btn-to-title" class="btn">Main Menu</button>
        </div>
      </div>
    `;

    document.getElementById('btn-next-bout')?.addEventListener('click', () => {
      this.advanceCircuitAfterWin();
    });
    document.getElementById('btn-rematch')?.addEventListener('click', () => {
      sound.playUiConfirm();
      this.prepareBout(
        s.fighters[0].chassisId,
        s.fighters[0].headId,
        s.fighters[1].chassisId,
        s.fighters[1].headId,
        s.arenaId,
      );
    });
    document.getElementById('btn-to-select')!.addEventListener('click', () => {
      this.openSelect(this.mode);
    });
    document.getElementById('btn-to-title')!.addEventListener('click', () => {
      this.goToTitle();
    });
  }

  private consumeInputs(): [FighterInput, FighterInput] {
    const p1Block =
      this.heldKeys.has('KeyS') ||
      this.touchBlockHeld ||
      (this.mode === 'arcade' && this.heldKeys.has('ArrowDown'));

    const p2Block =
      this.mode === 'versus' && (this.heldKeys.has('ArrowDown') || this.heldKeys.has('KeyK'));

    const p1: FighterInput = {
      jabPressed: this.p1Queued.jab,
      hookPressed: this.p1Queued.hook,
      crossPressed: this.p1Queued.cross,
      sweepPressed: this.p1Queued.sweep,
      uppercutPressed: this.p1Queued.uppercut,
      hammerPressed: this.p1Queued.hammer,
      dodgePressed: this.p1Queued.dodge,
      blockHeld: p1Block,
    };
    const p2: FighterInput = {
      jabPressed: this.p2Queued.jab,
      hookPressed: this.p2Queued.hook,
      crossPressed: this.p2Queued.cross,
      sweepPressed: this.p2Queued.sweep,
      uppercutPressed: this.p2Queued.uppercut,
      hammerPressed: this.p2Queued.hammer,
      dodgePressed: this.p2Queued.dodge,
      blockHeld: p2Block,
    };

    this.p1Queued.jab = false;
    this.p1Queued.hook = false;
    this.p1Queued.cross = false;
    this.p1Queued.sweep = false;
    this.p1Queued.uppercut = false;
    this.p1Queued.hammer = false;
    this.p1Queued.dodge = false;
    this.p2Queued.jab = false;
    this.p2Queued.hook = false;
    this.p2Queued.cross = false;
    this.p2Queued.sweep = false;
    this.p2Queued.uppercut = false;
    this.p2Queued.hammer = false;
    this.p2Queued.dodge = false;

    return [p1, p2];
  }

  private loop(now: number): void {
    const dt = Math.min(40, now - this.lastFrameTime);
    this.lastFrameTime = now;

    if (this.screen === 'fight') {
      if (!this.paused) {
        if (this.engine.state.hitStopMs > 0) {
          const empty: FighterInput = {
            jabPressed: false,
            hookPressed: false,
            crossPressed: false,
            sweepPressed: false,
            uppercutPressed: false,
            hammerPressed: false,
            dodgePressed: false,
            blockHeld: false,
          };
          this.engine.step(dt, empty, empty);
        } else {
          const [p1In, p2In] = this.consumeInputs();
          this.engine.step(dt, p1In, p2In);
        }
      }
    } else if (this.screen === 'title' || this.screen === 'select' || this.screen === 'ladder') {
      const f0 = this.engine.state.fighters[0];
      const f1 = this.engine.state.fighters[1];
      f0.bobPhase += dt * 0.0055;
      f1.bobPhase += dt * 0.0075;
      f0.waistLean = Math.sin(now * 0.0022) * 0.28;
      f1.waistLean = Math.cos(now * 0.0026) * 0.3;
      f0.armJabExt = Math.max(0, Math.sin(now * 0.0055) - 0.65) * 2.2;
      f1.armUpperExt = Math.max(0, Math.cos(now * 0.0042) - 0.68) * 2.1;
      f0.fluidPulse = f0.armJabExt > 0.2 ? 0.8 : 0.2;
      f1.fluidPulse = f1.armUpperExt > 0.2 ? 0.8 : 0.2;
    }

    const p1State = this.engine.state.fighters[0];
    const flurryReady = this.screen === 'fight' && !this.paused && p1State.perfectDodgeTimerMs > 0;
    const superReady = this.screen === 'fight' && !this.paused && p1State.pressure >= 100;
    this.touchJabBtn.classList.toggle('flurry-ready', flurryReady);
    this.touchUpperBtn.classList.toggle('super-ready', superReady);
    const jabMain = this.touchJabBtn.firstElementChild;
    if (jabMain) jabMain.textContent = flurryReady ? 'FLURRY!' : 'JAB';
    const upperMain = this.touchUpperBtn.firstElementChild;
    if (upperMain) upperMain.textContent = superReady ? 'SUPER!' : 'UPPER';

    const activeKeys = {
      p1: {
        dodge: this.heldKeys.has('KeyA') || (this.mode === 'arcade' && this.heldKeys.has('ArrowLeft')),
        block:
          this.heldKeys.has('KeyS') ||
          this.touchBlockHeld ||
          (this.mode === 'arcade' && this.heldKeys.has('ArrowDown')),
        jab: this.heldKeys.has('KeyD') || (this.mode === 'arcade' && this.heldKeys.has('ArrowRight')),
        hook: this.heldKeys.has('KeyE') || (this.mode === 'arcade' && this.heldKeys.has('KeyZ')),
        cross: this.heldKeys.has('KeyR') || (this.mode === 'arcade' && this.heldKeys.has('KeyC')),
        sweep: this.heldKeys.has('KeyF') || (this.mode === 'arcade' && this.heldKeys.has('KeyV')),
        uppercut: this.heldKeys.has('KeyW') || (this.mode === 'arcade' && this.heldKeys.has('ArrowUp')),
        hammer: this.heldKeys.has('KeyQ') || (this.mode === 'arcade' && this.heldKeys.has('KeyX')),
      },
      p2: {
        dodge: this.heldKeys.has('ArrowRight') || this.heldKeys.has('KeyL'),
        block: this.heldKeys.has('ArrowDown') || this.heldKeys.has('KeyK'),
        jab: this.heldKeys.has('ArrowLeft') || this.heldKeys.has('KeyJ'),
        hook:
          this.heldKeys.has('KeyU') ||
          this.heldKeys.has('Comma') ||
          this.heldKeys.has('Numpad1'),
        cross:
          this.heldKeys.has('KeyP') ||
          this.heldKeys.has('Slash') ||
          this.heldKeys.has('Numpad3'),
        sweep:
          this.heldKeys.has('Semicolon') ||
          this.heldKeys.has('KeyN') ||
          this.heldKeys.has('Numpad0'),
        uppercut: this.heldKeys.has('ArrowUp') || this.heldKeys.has('KeyI'),
        hammer:
          this.heldKeys.has('KeyO') ||
          this.heldKeys.has('Period') ||
          this.heldKeys.has('Numpad2'),
      },
    };

    const renderNow = this.screen === 'fight' && this.paused ? this.pausedAtMs : now;
    renderMatch(this.ctx, this.engine.state, renderNow, activeKeys);

    for (const item of this.previewCanvases) {
      const pctx = item.canvas.getContext('2d');
      if (!pctx) continue;
      pctx.clearRect(0, 0, item.canvas.width, item.canvas.height);
      pctx.save();
      const s = Math.min(1.04, (item.canvas.height - 26) / 235);
      pctx.translate(item.canvas.width / 2, item.canvas.height - 14);
      drawBotPreview(pctx, item.chassis, item.head, now, item.facing, s);
      pctx.restore();
    }

    requestAnimationFrame((t) => this.loop(t));
  }
}

const appRoot = document.getElementById('app');
if (appRoot) {
  new WeirdGuyBoxingApp(appRoot);
}
