import './style.css';
import { ARCHETYPE_META, getBotArchetype, getEffectiveStats } from './archetypes';
import { sound, type SfxEvent } from './audio';
import { createMatch, HEAD_POPS_FOR_TKO, MatchEngine, type VfxEvent } from './engine';
import {
  buildInviteUrl,
  enforceNoDuplicateBots,
  normalizeRoomCode,
  OnlineNetClient,
  rotateOnlineRoomAfterMatch,
  type CompactFighterSync,
  type CompactStateSync,
  type GuestPressKind,
  type NetMessage,
  type NetStatus,
  type OnlineMaxPlayers,
  type OnlinePlayerSlot,
  type OnlineRoomState,
  type OnlineRotationMode,
} from './net';
import {
  CANVAS_H,
  CANVAS_W,
  PORTRAIT_H,
  PORTRAIT_W,
  drawBotPortrait,
  drawBotPreview,
  renderMatch,
  type OnlineHudContext,
} from './renderer';
import {
  ALL_ARENA_IDS,
  ALL_BOT_IDS,
  ARENAS,
  BOT_ROSTER,
  getCircuitBouts,
  getCornerPalettes,
} from './roster';
import {
  getMaxUnlockedBoutIndex,
  loadStats,
  recordBoutCleared,
  recordCircuitWin,
  resetCharactersSave,
  resetCircuitSave,
  saveStats,
  setActiveBout,
  unlockBots,
} from './storage';
import {
  DETECTED_STYLE_META,
  detectPlaystyle,
  type DetectedPlaystyle,
} from './playstyleDetector';
import {
  rateMatchPerformance,
  type MatchSkillRating,
} from './skillRater';
import {
  BOT_SCOUT_SUMMARY,
  getBotMatchupOdds,
  getPracticeMatchupForecast,
} from './scoutData';
import {
  createPracticeAi,
  PRACTICE_SKILL_INFO,
  PRACTICE_SKILL_ORDER,
  PRACTICE_STYLE_INFO,
  PRACTICE_STYLE_ORDER,
  type PracticeSkillId,
  type PracticeStyleId,
  type StyleKey,
} from './styleAi';
import type {
  ArenaId,
  BotId,
  BotPalette,
  CircuitProgress,
  FighterInput,
  GameMode,
  MatchState,
  SavedStats,
  ScreenId,
} from './types';

const SHORT_BOT_NAMES: Record<BotId, string> = {
  'robo-boxer': 'Robo',
  'kangaroo-bot': 'Kanga',
  'toast-o-tron': 'Toast',
  'plunger-pal': 'Plunger',
  'cactus-jack': 'Cactus',
  'sponge-slinger': 'Sponge',
  'drill-bit': 'Drill',
  'fan-fury': 'Fan',
  'blender-bruiser': 'Blender',
  'lamp-champ': 'Lamp',
  'claw-cruncher': 'Claw',
  'magnet-head': 'Magnet',
  'espresso-bot': 'Espresso',
  'clock-knocker': 'Clock',
  'gumball-bot': 'Gumball',
  'microwave-mike': 'Micro',
  'fridge-freezer': 'Fridge',
  'vacuum-vortex': 'Vacuum',
  'popcorn-popper': 'Popcorn',
  'arcade-cabinet': 'Arcade',
  'washing-whirl': 'Washer',
  'anvil-tron': 'Anvil',
  'weird-guy-mech': 'Weird',
  'pressure-king': 'P-King',
  'mega-hydron': 'Hydron',
};

const BOSS_BOT_IDS: readonly BotId[] = ['weird-guy-mech', 'pressure-king', 'mega-hydron'];

class WeirdGuyBoxingApp {
  private root: HTMLElement;
  private stageShell!: HTMLElement;
  private canvas!: HTMLCanvasElement;
  private ctx!: CanvasRenderingContext2D;
  private overlay!: HTMLElement;
  private touchDeck!: HTMLElement;
  private touchJabBtn!: HTMLButtonElement;
  private touchUpperBtn!: HTMLButtonElement;
  private touchBlockBtn!: HTMLButtonElement;
  private onlinePill!: HTMLElement;
  private muteBtn!: HTMLButtonElement;
  private touchToggleBtn!: HTMLButtonElement;
  private landscapeBtn!: HTMLButtonElement;
  private pauseBtn!: HTMLButtonElement;
  private menuBtn!: HTMLButtonElement;

  private stats: SavedStats = loadStats();
  private screen: ScreenId = 'title';
  private mode: GameMode = 'arcade';
  private paused = false;
  private pausedAtMs = 0;
  private showHelpModal = false;
  private forceTouchDeck = false;
  private portraitMode = false;
  private confirmResetChars = false;

  // Fighter Select + Interchangeable Head-Swapper + Arena Picker state
  private p1Chassis: BotId = 'robo-boxer';
  private p1Head: BotId = 'robo-boxer';
  private p2Chassis: BotId = 'kangaroo-bot';
  private p2Head: BotId = 'kangaroo-bot';
  private selectedArena: ArenaId = 'workbench';
  private randomArena = false;
  private blindPick = false;
  private bossesAllowed = true;
  private noDuplicateBots = false;
  private localActiveSide: 0 | 1 = 0;
  private mobileInspectTab: 'left' | 'right' = 'left';
  private lastBouncedSide: 'left' | 'right' | null = null;
  private practiceStyle: PracticeStyleId = 'counter';
  private practiceSkill: PracticeSkillId = 'everyday';

  // Online 2-4P (WebRTC Room Code — King of the Ring / Tournament) state
  private net: OnlineNetClient;
  private onlineMaxPlayers: OnlineMaxPlayers = 4;
  private onlineRotationMode: OnlineRotationMode = 'king';
  private onlineRoom: OnlineRoomState | null = null;
  private myOnlineId = 'host';
  private lastOnlineMatchPair: [string, string] | null = null;
  private onlineJoinCode = '';
  private onlineNotice = '';
  private onlineCopyFeedback = false;
  private lastNetStatus: NetStatus = 'idle';
  private receivedOnlineWelcome = false;
  private guestWelcomeCheckTimer: number | null = null;
  private p1Ready = false;
  private p2Ready = false;
  private remoteInputs = new Map<
    string,
    {
      jab: boolean;
      hook: boolean;
      cross: boolean;
      sweep: boolean;
      uppercut: boolean;
      hammer: boolean;
      dodge: boolean;
      blockHeld: boolean;
      lastEdgeSeq: number;
      lastBlockSeq: number;
    }
  >();
  private pendingSfxEvents: SfxEvent[] = [];
  private pendingVfxEvents: VfxEvent[] = [];
  private hostSyncAccumMs = 0;
  private hostSyncSeq = 0;
  private lastRecvSeq = -1;
  private guestHasMatchSnapshot = false;
  private guestInputSendAccumMs = 0;
  private lastSentGuestBlock = false;
  private guestInputSeq = 0;
  private lastAckedInputSeq = 0;
  private pendingGuestPresses: Array<{ seq: number; kind: GuestPressKind; sentAt: number }> = [];
  private predictedActionSeq = 0;
  private predictedActionAt = 0;

  private circuit: CircuitProgress | null = null;
  private lastNewlyUnlockedBots: BotId[] = [];
  private engine: MatchEngine;
  private previewCanvases: Array<{
    canvas: HTMLCanvasElement;
    chassis: BotId;
    head: BotId;
    facing: 1 | -1;
    palette?: BotPalette;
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
  private blockPointerIds = new Set<number>();
  private touchBlockHeld = false;
  private lastOverlayKey = '';

  private lastFrameTime = performance.now();

  constructor(root: HTMLElement) {
    this.root = root;
    sound.setMuted(this.stats.muted);

    this.net = new OnlineNetClient({
      onStatusChange: (status, detail) => this.handleNetStatusChange(status, detail),
      onMessage: (msg, fromPeerId) => this.handleNetMessage(msg, fromPeerId),
      onPingUpdate: () => this.updateOnlinePill(),
      onPeerConnected: (peerId) => this.handleNetPeerConnected(peerId),
      onPeerDisconnected: (peerId) => this.handleNetPeerDisconnected(peerId),
    });

    this.engine = this.createAttractMatch('workbench');

    this.buildShell();
    this.bindGlobalEvents();

    const roomParam = new URLSearchParams(window.location.search).get('room');
    const inviteCode = roomParam ? normalizeRoomCode(roomParam) : '';
    if (inviteCode.length >= 3) {
      this.onlineJoinCode = inviteCode;
      this.mode = 'online';
      this.screen = 'online-lobby';
    }

    this.renderOverlay();
    this.updateOnlinePill();

    if (inviteCode.length >= 3) {
      this.net.joinRoom(inviteCode);
    }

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
            <span id="online-pill" class="online-pill" style="display:none;"></span>
            <button id="btn-pause" class="btn btn-sm" style="display:none;" title="Pause / Resume Match (Esc)" aria-label="Pause or Resume Match">⏸ Pause</button>
            <button id="btn-landscape" class="btn btn-sm landscape-btn" style="display:none;" title="Fullscreen Landscape Mode" aria-label="Toggle Fullscreen Landscape">⛶ Wide</button>
            <button id="btn-touch-toggle" class="btn btn-sm touch-toggle-btn" title="Toggle On-Screen Touch Controls">Touch Pad</button>
            <button id="btn-mute" class="btn btn-sm" title="Toggle Audio" aria-label="Toggle Audio">${this.stats.muted ? 'Sound: OFF' : 'Sound: ON'}</button>
            <button id="btn-menu" class="btn btn-sm" style="display:none;">Main Menu</button>
          </div>
        </header>

        <div class="play-stage">
          <main class="canvas-frame">
            <canvas id="game-canvas"></canvas>
            <div id="overlay-layer" class="overlay-layer active"></div>
          </main>

          <section id="touch-deck" class="touch-deck auto-touch" aria-label="Touch Controls">
            <div class="touch-group touch-left">
              <button id="touch-dodge" class="touch-btn dodge" type="button">
                <span>DODGE</span>
                <span class="touch-sub">LEAN BACK</span>
              </button>
              <button id="touch-block" class="touch-btn block" type="button">
                <span>BLOCK</span>
                <span class="touch-sub">PARRY / FEINT</span>
              </button>
              <button id="touch-cross" class="touch-btn cross" type="button">
                <span>CROSS</span>
                <span class="touch-sub">INTERRUPT!</span>
              </button>
              <button id="touch-sweep" class="touch-btn sweep" type="button">
                <span>SWEEP</span>
                <span class="touch-sub">CATCH DODGE!</span>
              </button>
            </div>
            <div class="touch-group touch-right">
              <button id="touch-jab" class="touch-btn jab" type="button">
                <span>JAB</span>
                <span class="touch-sub">FAST / FLURRY</span>
              </button>
              <button id="touch-hook" class="touch-btn hook" type="button">
                <span>HOOK</span>
                <span class="touch-sub">LOW • DRAIN</span>
              </button>
              <button id="touch-upper" class="touch-btn upper" type="button">
                <span>UPPER</span>
                <span class="touch-sub">CRACK / SUPER</span>
              </button>
              <button id="touch-hammer" class="touch-btn hammer" type="button">
                <span>HAMMER</span>
                <span class="touch-sub">ARMOR PIERCE</span>
              </button>
            </div>
          </section>
        </div>
      </div>
    `;

    this.stageShell = this.root.querySelector('.stage-shell') as HTMLElement;
    this.canvas = document.getElementById('game-canvas') as HTMLCanvasElement;
    this.ctx = this.canvas.getContext('2d')!;
    this.overlay = document.getElementById('overlay-layer') as HTMLElement;
    this.touchDeck = document.getElementById('touch-deck') as HTMLElement;
    this.touchJabBtn = document.getElementById('touch-jab') as HTMLButtonElement;
    this.touchUpperBtn = document.getElementById('touch-upper') as HTMLButtonElement;
    this.touchBlockBtn = document.getElementById('touch-block') as HTMLButtonElement;
    this.onlinePill = document.getElementById('online-pill') as HTMLElement;
    this.muteBtn = document.getElementById('btn-mute') as HTMLButtonElement;
    this.touchToggleBtn = document.getElementById('btn-touch-toggle') as HTMLButtonElement;
    this.landscapeBtn = document.getElementById('btn-landscape') as HTMLButtonElement;
    this.pauseBtn = document.getElementById('btn-pause') as HTMLButtonElement;
    this.menuBtn = document.getElementById('btn-menu') as HTMLButtonElement;

    this.setupCanvasResolution();
    this.updateMuteLabel();

    this.pauseBtn.addEventListener('click', () => {
      sound.unlock();
      this.togglePause();
    });

    this.landscapeBtn.addEventListener('click', () => {
      sound.unlock();
      sound.playUiClick();
      void this.toggleFullscreenLandscape();
    });

    this.muteBtn.addEventListener('click', () => {
      sound.unlock();
      this.stats.muted = !this.stats.muted;
      sound.setMuted(this.stats.muted);
      saveStats(this.stats);
      this.updateMuteLabel();
      if (!this.stats.muted) sound.playUiClick();
    });

    this.touchToggleBtn.addEventListener('click', () => {
      sound.playUiClick();
      this.forceTouchDeck = !this.forceTouchDeck;
      this.touchDeck.classList.toggle('visible', this.forceTouchDeck);
      this.syncViewportClasses();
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
        el.classList.add('pressed');
        if (this.screen !== 'fight' || this.paused) return;
        this.p1Queued[key] = true;
      });
      const release = () => el.classList.remove('pressed');
      el.addEventListener('pointerup', release);
      el.addEventListener('pointercancel', release);
      el.addEventListener('pointerleave', release);
    };
    bindTap('touch-dodge', 'dodge');
    bindTap('touch-jab', 'jab');
    bindTap('touch-hook', 'hook');
    bindTap('touch-cross', 'cross');
    bindTap('touch-sweep', 'sweep');
    bindTap('touch-upper', 'uppercut');
    bindTap('touch-hammer', 'hammer');

    this.touchBlockBtn.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      sound.unlock();
      if (this.screen !== 'fight' || this.paused) return;
      this.blockPointerIds.add(e.pointerId);
      this.touchBlockHeld = true;
      this.touchBlockBtn.classList.add('pressed');
      try {
        this.touchBlockBtn.setPointerCapture(e.pointerId);
      } catch {
        // Ignore if pointer capture isn't supported
      }
    });
    const endBlock = (e: PointerEvent) => {
      this.blockPointerIds.delete(e.pointerId);
      if (this.blockPointerIds.size === 0) {
        this.touchBlockHeld = false;
        this.touchBlockBtn.classList.remove('pressed');
      }
    };
    this.touchBlockBtn.addEventListener('pointerup', endBlock);
    this.touchBlockBtn.addEventListener('pointercancel', endBlock);
    this.touchBlockBtn.addEventListener('lostpointercapture', endBlock);
  }

  private isPortraitViewport(): boolean {
    if (window.innerHeight <= window.innerWidth) return false;
    return window.innerWidth <= 780 || (this.isTouchDevice() && window.innerWidth <= 1024);
  }

  private isTouchDevice(): boolean {
    return (
      window.matchMedia('(hover: none) and (pointer: coarse)').matches ||
      (navigator.maxTouchPoints > 0 && Math.min(window.innerWidth, window.innerHeight) <= 920)
    );
  }

  private supportsFullscreen(): boolean {
    const doc = document as Document & { webkitFullscreenEnabled?: boolean };
    return Boolean(doc.fullscreenEnabled || doc.webkitFullscreenEnabled);
  }

  private isFullscreenActive(): boolean {
    const doc = document as Document & { webkitFullscreenElement?: Element | null };
    return Boolean(doc.fullscreenElement || doc.webkitFullscreenElement);
  }

  private async toggleFullscreenLandscape(): Promise<void> {
    const doc = document as Document & {
      webkitExitFullscreen?: () => Promise<void> | void;
    };
    const rootEl = document.documentElement as HTMLElement & {
      webkitRequestFullscreen?: () => Promise<void> | void;
    };
    const orientation = screen.orientation as ScreenOrientation & {
      lock?: (orientation: string) => Promise<void>;
      unlock?: () => void;
    };

    try {
      if (this.isFullscreenActive()) {
        orientation?.unlock?.();
        if (document.exitFullscreen) {
          await document.exitFullscreen();
        } else if (doc.webkitExitFullscreen) {
          await doc.webkitExitFullscreen();
        }
      } else {
        if (rootEl.requestFullscreen) {
          await rootEl.requestFullscreen();
        } else if (rootEl.webkitRequestFullscreen) {
          await rootEl.webkitRequestFullscreen();
        }
        if (orientation?.lock) {
          await orientation.lock('landscape').catch(() => {});
        }
      }
    } catch {
      // Orientation lock or fullscreen may be blocked by browser policy
    } finally {
      this.setupCanvasResolution();
    }
  }

  private updateMuteLabel(): void {
    const compact = window.innerWidth <= 560;
    this.muteBtn.textContent = compact
      ? this.stats.muted
        ? '🔇'
        : '🔊'
      : this.stats.muted
        ? 'Sound: OFF'
        : 'Sound: ON';
    this.muteBtn.setAttribute('aria-label', this.stats.muted ? 'Unmute Sound' : 'Mute Sound');
  }

  private syncViewportClasses(): void {
    if (!this.stageShell) return;
    const isPortrait = this.portraitMode;
    const isTouch = this.isTouchDevice();
    const isCompactLandscape =
      !isPortrait &&
      window.innerWidth > window.innerHeight &&
      (window.innerHeight <= 540 || (isTouch && window.innerHeight <= 620));
    const touchActive = this.forceTouchDeck || isTouch;

    this.stageShell.classList.toggle('portrait-mode', isPortrait);
    this.stageShell.classList.toggle('compact-landscape', isCompactLandscape);
    this.stageShell.classList.toggle('touch-active', touchActive);

    const showLandscapeBtn = this.supportsFullscreen() && (isTouch || window.innerWidth <= 920);
    this.landscapeBtn.style.display = showLandscapeBtn ? 'inline-block' : 'none';
    const isFs = this.isFullscreenActive();
    this.landscapeBtn.textContent = isFs ? '✕ Exit' : '⛶ Wide';
    this.landscapeBtn.setAttribute(
      'aria-label',
      isFs ? 'Exit Fullscreen Landscape' : 'Enter Fullscreen Landscape',
    );
    this.menuBtn.textContent = window.innerWidth <= 560 ? 'Menu' : 'Main Menu';
    this.updateMuteLabel();
    this.updateOnlinePill();
  }

  private setupCanvasResolution(): void {
    this.portraitMode = this.isPortraitViewport();
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const logicalW = this.portraitMode ? PORTRAIT_W : CANVAS_W;
    const logicalH = this.portraitMode ? PORTRAIT_H : CANVAS_H;
    this.canvas.width = logicalW * dpr;
    this.canvas.height = logicalH * dpr;
    this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    this.syncViewportClasses();
  }

  private bindGlobalEvents(): void {
    const handleResize = () => this.setupCanvasResolution();
    window.addEventListener('resize', handleResize);
    window.addEventListener('orientationchange', handleResize);
    document.addEventListener('fullscreenchange', handleResize);
    screen.orientation?.addEventListener?.('change', handleResize);

    window.addEventListener('keydown', (e) => {
      const activeTag = document.activeElement?.tagName;
      if (activeTag === 'INPUT' || activeTag === 'TEXTAREA') {
        if (e.code === 'Escape') {
          (document.activeElement as HTMLElement).blur();
        }
        return;
      }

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
        (code === 'Pause' ||
          ((this.mode === 'arcade' || this.mode === 'practice') && code === 'KeyP'))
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
          this.requestBeginFightFromIntro();
          return;
        }
        if (this.screen === 'round-break') {
          this.requestResumeNextRound();
          return;
        }
      }

      if (
        this.screen === 'select' &&
        (this.mode === 'versus' || this.mode === 'practice') &&
        !this.showHelpModal &&
        !e.repeat
      ) {
        const tag = (e.target as HTMLElement | null)?.tagName;
        if (tag !== 'INPUT' && tag !== 'TEXTAREA') {
          if (code === 'KeyA') {
            this.moveSelectCursor(0, -1, 0);
            return;
          }
          if (code === 'KeyD') {
            this.moveSelectCursor(0, 1, 0);
            return;
          }
          if (code === 'KeyW') {
            this.moveSelectCursor(0, 0, -1);
            return;
          }
          if (code === 'KeyS') {
            this.moveSelectCursor(0, 0, 1);
            return;
          }
          if (code === 'Space') {
            e.preventDefault();
            if (this.mode === 'practice') {
              this.startSelectedMode();
            } else {
              this.toggleLocalOrOnlineLock(0);
            }
            return;
          }
          if (code === 'ArrowLeft') {
            e.preventDefault();
            this.moveSelectCursor(1, -1, 0);
            return;
          }
          if (code === 'ArrowRight') {
            e.preventDefault();
            this.moveSelectCursor(1, 1, 0);
            return;
          }
          if (code === 'ArrowUp') {
            e.preventDefault();
            this.moveSelectCursor(1, 0, -1);
            return;
          }
          if (code === 'ArrowDown') {
            e.preventDefault();
            this.moveSelectCursor(1, 0, 1);
            return;
          }
          if (code === 'Enter') {
            e.preventDefault();
            if (this.mode === 'practice' || (this.p1Ready && this.p2Ready)) {
              this.startSelectedMode();
            } else {
              this.toggleLocalOrOnlineLock(1);
            }
            return;
          }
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

      if (this.mode === 'arcade' || this.mode === 'practice' || this.mode === 'online') {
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
      this.blockPointerIds.clear();
      this.touchBlockHeld = false;
      this.touchBlockBtn?.classList.remove('pressed');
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
      this.circuit.completedBouts = [];
      this.circuit.currentBoutIndex = 0;
      this.circuit.totalTimeSec = 0;
      this.engine.state.arenaId = bouts[0].arenaId;
    }

    this.renderOverlay();
  }

  private clearQueuedInputs(): void {
    this.heldKeys.clear();
    this.blockPointerIds.clear();
    this.touchBlockHeld = false;
    this.touchBlockBtn?.classList.remove('pressed');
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
    this.resetAllRemoteInputs();
  }

  private setPaused(next: boolean): void {
    if (this.screen !== 'fight' || this.mode === 'online' || this.paused === next) return;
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
    if (this.screen !== 'fight' || this.mode === 'online') return;
    this.setPaused(!this.paused);
  }

  private updateOnlinePill(): void {
    if (!this.onlinePill) return;
    if (this.mode !== 'online' || this.net.status === 'idle') {
      this.onlinePill.style.display = 'none';
      return;
    }
    this.onlinePill.style.display = 'inline-flex';
    this.onlinePill.className = 'online-pill';
    if (this.net.status === 'connected') {
      const mySlot = this.getMyOnlineSlot();
      const countText = this.onlineRoom
        ? `${this.onlineRoom.players.length}/${this.onlineRoom.maxPlayers}P`
        : this.net.role === 'host'
          ? 'HOST'
          : 'GUEST';
      const seatTag = mySlot ? mySlot.name : this.net.role === 'host' ? 'P1' : 'GUEST';
      const pingText =
        this.net.pingMs === null
          ? '--ms'
          : this.net.pingMs > 999
            ? '999+ms'
            : `${this.net.pingMs}ms`;
      let metaEl = this.onlinePill.querySelector('.online-pill-meta') as HTMLSpanElement | null;
      let pingEl = this.onlinePill.querySelector('.online-pill-ping') as HTMLSpanElement | null;
      if (!metaEl || !pingEl) {
        this.onlinePill.textContent = '';
        metaEl = document.createElement('span');
        metaEl.className = 'online-pill-meta';
        pingEl = document.createElement('span');
        pingEl.className = 'online-pill-ping';
        this.onlinePill.append(metaEl, pingEl);
      }
      const compact = window.innerWidth <= 560;
      const transportTag =
        this.net.transport === 'relay'
          ? ' • ☁️'
          : this.net.transport === 'hybrid'
            ? ' • ☁️+P2P'
            : this.net.transport === 'p2p'
              ? ' • P2P'
              : '';
      metaEl.textContent = compact
        ? `🌐 ${this.net.roomCode} • ${countText} •`
        : `🌐 ${this.net.roomCode} (${countText} • ${seatTag}${transportTag}) •`;
      pingEl.textContent = pingText;
    } else if (
      this.net.status === 'waiting' ||
      this.net.status === 'creating' ||
      this.net.status === 'joining'
    ) {
      const compact = window.innerWidth <= 560;
      this.onlinePill.classList.add('warn');
      this.onlinePill.textContent = this.net.roomCode
        ? compact
          ? `🌐 ${this.net.roomCode} • Wait...`
          : `🌐 ${this.net.roomCode} (1/${this.onlineMaxPlayers}P) • Waiting...`
        : '🌐 Connecting...';
    } else {
      this.onlinePill.classList.add('err');
      this.onlinePill.textContent = '🌐 Offline';
    }
  }

  private getOnlinePlayer(id: string | null | undefined): OnlinePlayerSlot | null {
    if (!id || !this.onlineRoom) return null;
    return this.onlineRoom.players.find((p) => p.id === id) ?? null;
  }

  private getMyOnlineSlot(): OnlinePlayerSlot | null {
    return this.getOnlinePlayer(this.myOnlineId);
  }

  private getOnlineActiveSlots(): [OnlinePlayerSlot, OnlinePlayerSlot] | null {
    if (!this.onlineRoom?.activePair) return null;
    const left = this.getOnlinePlayer(this.onlineRoom.activePair[0]);
    const right = this.getOnlinePlayer(this.onlineRoom.activePair[1]);
    if (!left || !right) return null;
    return [left, right];
  }

  private getMyOnlineActiveSide(): 0 | 1 | null {
    if (this.mode !== 'online' || !this.onlineRoom?.activePair) return null;
    if (this.onlineRoom.activePair[0] === this.myOnlineId) return 0;
    if (this.onlineRoom.activePair[1] === this.myOnlineId) return 1;
    return null;
  }

  private isOnlineSpectating(): boolean {
    return this.mode === 'online' && this.onlineRoom !== null && this.getMyOnlineActiveSide() === null;
  }

  private getOnlineHudContext(): OnlineHudContext | undefined {
    if (this.mode !== 'online') return undefined;
    const active = this.getOnlineActiveSlots();
    if (!active) {
      return {
        localRole: this.net.role === 'guest' ? 'right' : 'left',
        leftBadge: '★ YOU • BLUE',
        rightBadge: 'OPP • ORANGE',
      };
    }
    const [leftSlot, rightSlot] = active;
    const mySide = this.getMyOnlineActiveSide();
    if (mySide === 0) {
      return {
        localRole: 'left',
        leftBadge: `★ YOU (${leftSlot.name})`,
        rightBadge: `${rightSlot.name} • ORANGE`,
      };
    }
    if (mySide === 1) {
      return {
        localRole: 'right',
        leftBadge: `★ YOU (${rightSlot.name})`,
        rightBadge: `${leftSlot.name} • ORANGE`,
      };
    }
    const waiting =
      this.onlineRoom?.players.filter((p) => p.id !== leftSlot.id && p.id !== rightSlot.id) ?? [];
    const myQueueIdx = waiting.findIndex((p) => p.id === this.myOnlineId);
    const queueNote =
      myQueueIdx === 0
        ? '🔥 YOU ARE UP NEXT!'
        : myQueueIdx > 0
          ? `⏳ #${myQueueIdx + 1} IN QUEUE`
          : 'WATCHING LIVE';
    const modeTag =
      this.onlineRoom?.rotationMode === 'king' ? '👑 KING OF THE RING' : '🔄 TOURNAMENT';
    return {
      localRole: 'spectator',
      leftBadge: `${leftSlot.name} • BLUE`,
      rightBadge: `${rightSlot.name} • ORANGE`,
      spectatorBanner: `👁 LIVE SPECTATING (${modeTag}) • ${leftSlot.name} vs ${rightSlot.name} • ${queueNote}`,
    };
  }

  private createEmptyRemoteInput() {
    return {
      jab: false,
      hook: false,
      cross: false,
      sweep: false,
      uppercut: false,
      hammer: false,
      dodge: false,
      blockHeld: false,
      lastEdgeSeq: 0,
      lastBlockSeq: 0,
    };
  }

  private resetAllRemoteInputs(resetSeq = false): void {
    for (const buf of this.remoteInputs.values()) {
      buf.jab = false;
      buf.hook = false;
      buf.cross = false;
      buf.sweep = false;
      buf.uppercut = false;
      buf.hammer = false;
      buf.dodge = false;
      buf.blockHeld = false;
      if (resetSeq) {
        buf.lastEdgeSeq = 0;
        buf.lastBlockSeq = 0;
      }
    }
  }

  private resetGuestInputTracking(resetSeq = false): void {
    this.pendingGuestPresses = [];
    this.predictedActionSeq = 0;
    this.predictedActionAt = 0;
    this.guestInputSendAccumMs = 0;
    this.lastSentGuestBlock = false;
    if (resetSeq) {
      this.guestInputSeq = 0;
      this.lastAckedInputSeq = 0;
    }
  }

  private initHostOnlineRoom(): void {
    this.myOnlineId = 'host';
    this.lastOnlineMatchPair = null;
    this.remoteInputs.clear();
    const hostSlot: OnlinePlayerSlot = {
      id: 'host',
      seat: 1,
      name: 'P1',
      chassis: this.p1Chassis,
      head: this.p1Head,
      ready: false,
      rematchReady: false,
      wins: 0,
      streak: 0,
    };
    this.onlineRoom = {
      roomCode: this.net.roomCode,
      maxPlayers: this.onlineMaxPlayers,
      rotationMode: this.onlineRotationMode,
      players: [hostSlot],
      activePair: null,
      arenaId: this.selectedArena,
      randomArena: this.randomArena,
      blindPick: this.blindPick,
      bossesAllowed: this.bossesAllowed,
      noDuplicateBots: this.noDuplicateBots,
      phase: 'lobby',
      boutNumber: 0,
      lastWinnerId: null,
    };
  }

  private syncLegacyFromOnlineRoom(): void {
    if (!this.onlineRoom) return;
    this.selectedArena = this.onlineRoom.arenaId;
    this.randomArena = this.onlineRoom.randomArena;
    this.blindPick = this.onlineRoom.blindPick;
    this.bossesAllowed = this.onlineRoom.bossesAllowed;
    this.noDuplicateBots = this.onlineRoom.noDuplicateBots;
    this.onlineMaxPlayers = this.onlineRoom.maxPlayers;
    this.onlineRotationMode = this.onlineRoom.rotationMode;

    const active = this.getOnlineActiveSlots();
    if (active) {
      this.p1Chassis = active[0].chassis;
      this.p1Head = active[0].head;
      this.p1Ready = active[0].ready;
      this.p2Chassis = active[1].chassis;
      this.p2Head = active[1].head;
      this.p2Ready = active[1].ready;
    }
  }

  private broadcastRoomState(): void {
    if (this.mode !== 'online' || this.net.role !== 'host' || !this.onlineRoom) return;
    this.onlineRoom.roomCode = this.net.roomCode;
    this.syncLegacyFromOnlineRoom();
    this.net.send({ type: 'room_state', room: this.onlineRoom });
    this.updateOnlinePill();
  }

  private sendMyOnlinePick(): void {
    if (this.mode !== 'online' || !this.onlineRoom) return;
    const mySlot = this.getMyOnlineSlot();
    if (!mySlot) return;
    if (this.net.role === 'host') {
      this.broadcastRoomState();
    } else if (this.net.isConnected()) {
      this.net.send({
        type: 'player_pick',
        chassis: mySlot.chassis,
        head: mySlot.head,
        ready: mySlot.ready,
      });
    }
  }

  private handleNetPeerConnected(peerId: string): void {
    if (this.net.role !== 'host') return;
    if (!this.onlineRoom) {
      this.initHostOnlineRoom();
    }
    const room = this.onlineRoom!;
    room.roomCode = this.net.roomCode;

    const isNewPlayer = !room.players.some((p) => p.id === peerId);
    if (isNewPlayer) {
      const usedSeats = new Set(room.players.map((p) => p.seat));
      let seat = 2;
      while (usedSeats.has(seat) && seat <= 4) seat += 1;
      const defaultBots: BotId[] = ['robo-boxer', 'kangaroo-bot', 'toast-o-tron', 'plunger-pal'];
      const takenBots = new Set(room.players.map((p) => p.chassis));
      const allowedBots = this.getAllowedSelectBots();
      const preferred = defaultBots[(seat - 1) % defaultBots.length];
      const startBot =
        allowedBots.includes(preferred) && (!room.noDuplicateBots || !takenBots.has(preferred))
          ? preferred
          : (allowedBots.find((id) => !room.noDuplicateBots || !takenBots.has(id)) ??
            allowedBots[0] ??
            'kangaroo-bot');
      room.players.push({
        id: peerId,
        seat,
        name: `P${seat}`,
        chassis: startBot,
        head: startBot,
        ready: false,
        rematchReady: false,
        wins: 0,
        streak: 0,
      });
      this.remoteInputs.set(peerId, this.createEmptyRemoteInput());
    }

    if (room.noDuplicateBots) {
      this.onlineRoom = enforceNoDuplicateBots(room, this.getAllowedSelectBots());
    }
    const syncedRoom = this.onlineRoom!;

    if (isNewPlayer) {
      sound.playUiConfirm();
    }
    this.onlineNotice = '';

    // First challenger arrived: transition into Fighter Select!
    if (syncedRoom.players.length >= 2 && !syncedRoom.activePair) {
      syncedRoom.activePair = [syncedRoom.players[0].id, syncedRoom.players[1].id];
      syncedRoom.phase = 'select';
      this.mode = 'online';
      this.screen = 'select';
      this.mobileInspectTab = 'left';
      this.engine.state.arenaId = syncedRoom.arenaId;
    }

    this.syncLegacyFromOnlineRoom();
    this.net.sendTo(peerId, { type: 'room_welcome', yourPlayerId: peerId, room: syncedRoom });
    this.broadcastRoomState();

    // If a match is already underway, immediately stream current match state so newcomer watches live!
    if (this.screen === 'fight' || this.screen === 'round-break' || this.screen === 'match-over') {
      this.net.sendTo(peerId, {
        type: 'state_sync',
        state: this.buildCompactSyncState(),
        sfx: [],
        seq: this.hostSyncSeq,
      });
    }

    this.renderOverlay();
  }

  private handleNetPeerDisconnected(peerId: string): void {
    if (this.net.role !== 'host' || !this.onlineRoom) return;
    const room = this.onlineRoom;
    const leaving = this.getOnlinePlayer(peerId);
    this.remoteInputs.delete(peerId);
    room.players = room.players.filter((p) => p.id !== peerId);

    const wasActive =
      room.activePair !== null &&
      (room.activePair[0] === peerId || room.activePair[1] === peerId);

    if (room.players.length < 2) {
      room.activePair = null;
      room.phase = 'lobby';
      for (const p of room.players) {
        p.ready = false;
        p.rematchReady = false;
      }
      sound.setEventTap(null);
      this.engine.onVfx = undefined;
      sound.startMusic('menu');
      this.onlineNotice = `${leaving?.name ?? 'Player'} left. Room ${this.net.roomCode} is still open!`;
      this.screen = 'online-lobby';
      this.syncLegacyFromOnlineRoom();
      this.updateOnlinePill();
      this.renderOverlay();
      return;
    }

    if (wasActive) {
      room.activePair = [room.players[0].id, room.players[1].id];
      room.phase = 'select';
      for (const p of room.players) {
        p.ready = false;
        p.rematchReady = false;
      }
      sound.setEventTap(null);
      this.engine.onVfx = undefined;
      sound.startMusic('menu');
      this.onlineNotice = `${leaving?.name ?? 'Active fighter'} disconnected — next matchup ready!`;
      this.screen = 'select';
      this.syncLegacyFromOnlineRoom();
      this.net.send({ type: 'return_select', room });
      this.updateOnlinePill();
      this.renderOverlay();
      return;
    }

    // Spectator left: keep active bout running smoothly!
    this.broadcastRoomState();
    if (this.screen === 'select' || this.screen === 'match-over' || this.screen === 'online-lobby') {
      this.renderOverlay();
    }
  }

  private openOnlineLobby(notice = ''): void {
    sound.playUiConfirm();
    this.paused = false;
    this.showHelpModal = false;
    sound.setMusicPaused(false);
    sound.startMusic('menu');
    sound.setEventTap(null);
    this.engine.onVfx = undefined;
    this.confirmResetChars = false;
    this.onlineNotice = notice;
    this.onlineCopyFeedback = false;
    this.mode = 'online';
    this.screen = 'online-lobby';
    this.updateOnlinePill();
    this.renderOverlay();
  }

  private clearGuestWelcomeCheck(): void {
    if (this.guestWelcomeCheckTimer !== null) {
      window.clearTimeout(this.guestWelcomeCheckTimer);
      this.guestWelcomeCheckTimer = null;
    }
  }

  private handleNetStatusChange(status: NetStatus, detail = ''): void {
    const prevStatus = this.lastNetStatus;
    this.lastNetStatus = status;
    this.updateOnlinePill();

    if (status === 'waiting' && this.net.role === 'host' && this.onlineRoom) {
      this.onlineRoom.roomCode = this.net.roomCode;
    }

    if (status === 'joining' || status === 'idle') {
      this.receivedOnlineWelcome = false;
      this.guestHasMatchSnapshot = false;
      this.clearGuestWelcomeCheck();
    }

    if (
      status === 'creating' ||
      status === 'joining' ||
      (status === 'waiting' &&
        (prevStatus === 'disconnected' || prevStatus === 'error' || prevStatus === 'creating'))
    ) {
      this.onlineNotice = '';
    }

    if (status === 'connected') {
      if (this.net.role === 'guest') {
        sound.playUiConfirm();
        this.onlineNotice = '';
        this.mode = 'online';
        if (!this.receivedOnlineWelcome) {
          this.clearGuestWelcomeCheck();
          this.guestWelcomeCheckTimer = window.setTimeout(() => {
            this.guestWelcomeCheckTimer = null;
            if (
              this.mode === 'online' &&
              this.net.role === 'guest' &&
              this.net.isConnected() &&
              !this.receivedOnlineWelcome
            ) {
              this.net.send({ type: 'request_welcome' });
            }
          }, 600);
        }
      }
      return;
    }

    if (status === 'disconnected' || status === 'error') {
      this.receivedOnlineWelcome = false;
      this.guestHasMatchSnapshot = false;
      this.clearGuestWelcomeCheck();
      sound.setEventTap(null);
      this.engine.onVfx = undefined;
      this.onlineNotice = detail || 'Connection closed.';
      if (this.net.role === 'guest') {
        this.onlineRoom = null;
      }
      if (this.mode === 'online' && this.screen !== 'title') {
        this.screen = 'online-lobby';
        this.renderOverlay();
      }
      return;
    }

    if (this.screen === 'online-lobby') {
      this.renderOverlay();
    }
  }

  private sendOnlineSelectSync(): void {
    this.sendMyOnlinePick();
  }

  private buildCompactSyncState(): MatchState {
    const s = this.engine.state;
    const r1 = (n: number) => Math.round(n * 10) / 10;
    const r3 = (n: number) => Math.round(n * 1000) / 1000;
    const compactFighter = (f: MatchState['fighters'][0]) => ({
      ...f,
      hp: Math.round(f.hp),
      pressure: r1(f.pressure),
      actionTimerMs: Math.round(f.actionTimerMs),
      dodgeCooldownMs: Math.round(f.dodgeCooldownMs),
      perfectDodgeTimerMs: Math.round(f.perfectDodgeTimerMs),
      whiffDodgeTimerMs: Math.round(f.whiffDodgeTimerMs),
      feintBaitTimerMs: Math.round(f.feintBaitTimerMs),
      counterWindowMs: Math.round(f.counterWindowMs),
      comboDecayMs: Math.round(f.comboDecayMs),
      hurtFlashMs: Math.round(f.hurtFlashMs),
      resistFlashMs: Math.round(f.resistFlashMs),
      telegraphFlashMs: Math.round(f.telegraphFlashMs),
      waistLean: r3(f.waistLean),
      guardRaise: r3(f.guardRaise),
      armJabExt: r3(f.armJabExt),
      armHookExt: r3(f.armHookExt),
      armCrossExt: r3(f.armCrossExt),
      armSweepExt: r3(f.armSweepExt),
      armUpperExt: r3(f.armUpperExt),
      armHammerExt: r3(f.armHammerExt),
      headTilt: r3(f.headTilt),
      headSpringVel: r3(f.headSpringVel),
      fluidPulse: r3(f.fluidPulse),
      bobPhase: r3(f.bobPhase),
      gagTimerMs: Math.round(f.gagTimerMs),
    });

    return {
      ...s,
      roundTimeMs: Math.round(s.roundTimeMs),
      phaseTimerMs: Math.round(s.phaseTimerMs),
      hitStopMs: Math.round(s.hitStopMs),
      slowMoMs: Math.round(s.slowMoMs),
      shakeMs: Math.round(s.shakeMs),
      flashAlpha: r3(s.flashAlpha),
      totalElapsedMs: Math.round(s.totalElapsedMs),
      fighters: [compactFighter(s.fighters[0]), compactFighter(s.fighters[1])],
      particles: s.particles.slice(-24).map((p) => ({
        ...p,
        x: r1(p.x),
        y: r1(p.y),
        vx: r1(p.vx),
        vy: r1(p.vy),
        size: r1(p.size),
        alpha: r3(p.alpha),
        lifeMs: Math.round(p.lifeMs),
        rotation: r3(p.rotation),
        vRot: r3(p.vRot),
      })),
      callouts: s.callouts.slice(-8).map((c) => ({
        ...c,
        x: r1(c.x),
        y: r1(c.y),
        lifeMs: Math.round(c.lifeMs),
        scale: r3(c.scale),
      })),
    };
  }

  private buildCompactTick(includeSummary: boolean): CompactStateSync {
    const s = this.engine.state;
    const r1 = (n: number) => Math.round(n * 10) / 10;
    const r2 = (n: number) => Math.round(n * 100) / 100;

    const packFighter = (f: MatchState['fighters'][0]): CompactFighterSync => {
      const cf: CompactFighterSync = {
        hp: Math.round(f.hp),
        pr: r1(f.pressure),
        sc: f.headPopsScored,
        ac: f.action,
      };
      const at = Math.round(f.actionTimerMs);
      if (at > 0) cf.at = at;
      const ad = Math.round(f.actionDurationMs);
      if (ad > 0) cf.ad = ad;
      if (f.flurryStep > 0) cf.fs = f.flurryStep;
      const pd = Math.round(f.perfectDodgeTimerMs);
      if (pd > 0) cf.pd = pd;
      if (f.nextAttackUndodgeable) cf.nu = 1;
      if (f.currentAttackUndodgeable) cf.cu = 1;
      const cw = Math.round(f.counterWindowMs);
      if (cw > 0) cf.cw = cw;
      const hf = Math.round(f.hurtFlashMs);
      if (hf > 0) cf.hf = hf;
      const rf = Math.round(f.resistFlashMs);
      if (rf > 0) cf.rf = rf;
      const tf = Math.round(f.telegraphFlashMs);
      if (tf > 0 && f.telegraphKind !== 'none') {
        cf.tf = tf;
        cf.tk = f.telegraphKind;
      }
      const gt = Math.round(f.gagTimerMs);
      if (gt > 0) cf.gt = gt;
      if (f.fluidPulse > 0.06) cf.fp = r2(f.fluidPulse);
      return cf;
    };

    const tick: CompactStateSync = {
      r: s.round,
      rt: Math.round(s.roundTimeMs),
      p: s.phase,
      te: Math.round(s.totalElapsedMs),
      f: [packFighter(s.fighters[0]), packFighter(s.fighters[1])],
    };

    if (s.suddenDeath) tick.sd = 1;
    const pt = Math.round(s.phaseTimerMs);
    if (pt > 0) tick.pt = pt;
    if (s.phase === 'ready_banner') {
      tick.bt = s.bannerText;
      if (s.bannerSubtext) tick.bs = s.bannerSubtext;
    }
    const hs = Math.round(s.hitStopMs);
    if (hs > 0) tick.hs = hs;
    const sm = Math.round(s.slowMoMs);
    if (sm > 0) tick.sm = sm;
    const sh = Math.round(s.shakeMs);
    if (sh > 0) {
      tick.sh = sh;
      tick.si = r1(s.shakeIntensity);
    }
    if (s.flashAlpha > 0.02) {
      tick.fa = r2(s.flashAlpha);
      if (s.flashColor && s.flashColor !== '#FFFFFF') tick.fc = s.flashColor;
    }
    if (s.scoreboardFlipTimerMs[0] > 0 || s.scoreboardFlipTimerMs[1] > 0) {
      tick.sf = [Math.round(s.scoreboardFlipTimerMs[0]), Math.round(s.scoreboardFlipTimerMs[1])];
    }

    const pair = this.onlineRoom?.activePair;
    if (pair) {
      const a0 = pair[0] !== 'host' ? (this.remoteInputs.get(pair[0])?.lastBlockSeq ?? 0) : 0;
      const a1 = pair[1] !== 'host' ? (this.remoteInputs.get(pair[1])?.lastBlockSeq ?? 0) : 0;
      if (a0 > 0 || a1 > 0) tick.ack = [a0, a1];
    }

    if (includeSummary) {
      tick.stats = s.boutStats;
      if (s.result) tick.res = s.result;
    }

    return tick;
  }

  private applyCompactStateTick(tick: CompactStateSync, isNewerSeq: boolean): void {
    const s = this.engine.state;
    const prevPhase = s.phase;

    if (tick.stats) {
      s.boutStats = tick.stats;
    }
    if (tick.res !== undefined) {
      s.result = tick.res;
    }

    const mySide = this.getMyOnlineActiveSide();
    if (mySide !== null && tick.ack) {
      const acked = tick.ack[mySide] ?? 0;
      if (acked > this.lastAckedInputSeq) {
        this.lastAckedInputSeq = acked;
        if (this.pendingGuestPresses.length > 0) {
          this.pendingGuestPresses = this.pendingGuestPresses.filter((p) => p.seq > acked);
        }
      }
    }

    if (isNewerSeq || tick.p === 'round_end' || tick.p === 'match_end') {
      s.round = tick.r;
      s.roundTimeMs = tick.rt;
      s.suddenDeath = Boolean(tick.sd);
      s.phase = tick.p;
      s.phaseTimerMs = tick.pt ?? 0;
      if (tick.bt !== undefined) {
        s.bannerText = tick.bt;
        s.bannerSubtext = tick.bs ?? '';
      }
      s.hitStopMs = tick.hs ?? 0;
      s.slowMoMs = tick.sm ?? 0;
      if (tick.sh !== undefined) {
        s.shakeMs = tick.sh;
        s.shakeIntensity = tick.si ?? 6;
      }
      if (tick.fa !== undefined) {
        s.flashAlpha = tick.fa;
        s.flashColor = tick.fc ?? '#FFFFFF';
      }
      if (tick.sf) {
        s.scoreboardFlipTimerMs = [tick.sf[0], tick.sf[1]];
      }
      s.totalElapsedMs = tick.te;

      const isNewRoundReset = tick.p === 'ready_banner' && prevPhase !== 'ready_banner';
      if (isNewRoundReset) {
        s.particles = [];
        s.callouts = [];
      }

      const now = performance.now();
      for (let i = 0; i < 2; i++) {
        const f = s.fighters[i];
        const cf = tick.f[i];
        const prevAction = f.action;

        f.hp = cf.hp;
        f.pressure = cf.pr;
        f.headPopsScored = cf.sc;

        // Keep optimistic local visual prediction for the guest's own fighter only while
        // the input is still in flight (unacked) and the host hasn't put us into hitstun/action.
        const keepPredictedAction =
          mySide === i &&
          this.predictedActionSeq > this.lastAckedInputSeq &&
          now - this.predictedActionAt < 220 &&
          (cf.ac === 'idle' || cf.ac === 'block') &&
          f.action !== 'hitstun' &&
          f.action !== 'guard_break' &&
          f.action !== 'head_popped';

        if (!keepPredictedAction) {
          f.action = cf.ac;
          f.actionTimerMs = cf.at ?? 0;
          f.actionDurationMs = cf.ad ?? 0;
        }

        f.flurryStep = cf.fs ?? 0;
        f.perfectDodgeTimerMs = cf.pd ?? 0;
        f.nextAttackUndodgeable = Boolean(cf.nu);
        f.currentAttackUndodgeable = Boolean(cf.cu);
        f.counterWindowMs = cf.cw ?? 0;
        f.hurtFlashMs = cf.hf ?? 0;
        f.resistFlashMs = cf.rf ?? 0;
        f.telegraphFlashMs = cf.tf ?? 0;
        f.telegraphKind = cf.tk ?? 'none';
        f.gagTimerMs = cf.gt ?? 0;
        if (cf.fp !== undefined) {
          f.fluidPulse = Math.max(f.fluidPulse, cf.fp);
        }

        if (prevAction !== 'head_popped' && f.action === 'head_popped') {
          f.headSpringVel = Math.max(f.headSpringVel, 0.022);
        } else if (isNewRoundReset) {
          f.headTilt = 0;
          f.headSpringVel = 0;
        }
      }
    }

    if (s.phase === 'round_end' && this.screen === 'fight') {
      this.screen = 'round-break';
      this.renderOverlay();
    } else if (s.phase === 'match_end' && this.screen !== 'match-over') {
      this.handleMatchEnded(s);
    } else if (
      (s.phase === 'fighting' || s.phase === 'ready_banner') &&
      (this.screen === 'round-break' || this.screen === 'online-lobby')
    ) {
      this.screen = 'fight';
      this.renderOverlay();
    }
  }

  private applyGuestLocalPrediction(
    side: 0 | 1,
    presses: GuestPressKind[],
    blockHeld: boolean,
    seq: number,
    now: number,
  ): void {
    const s = this.engine.state;
    if (s.phase !== 'fighting' || s.hitStopMs > 0) return;
    const f = s.fighters[side];
    if (f.action !== 'idle' && f.action !== 'block') return;

    const first = presses[0];
    if (first) {
      if (first === 'dodge') {
        f.action = 'dodge';
      } else if (first === 'jab') {
        f.action = f.perfectDodgeTimerMs > 0 ? 'flurry_windup' : 'jab_windup';
      } else if (first === 'uppercut') {
        f.action = f.pressure >= 100 ? 'super_windup' : 'uppercut_windup';
      } else if (first === 'hook') {
        f.action = 'hook_windup';
      } else if (first === 'cross') {
        f.action = 'cross_windup';
      } else if (first === 'sweep') {
        f.action = 'sweep_windup';
      } else if (first === 'hammer') {
        f.action = 'hammer_windup';
      }
      f.fluidPulse = Math.max(f.fluidPulse, 0.55);
      this.predictedActionSeq = seq;
      this.predictedActionAt = now;
      return;
    }

    const nextBlockAction = blockHeld ? 'block' : 'idle';
    if (f.action !== nextBlockAction) {
      f.action = nextBlockAction;
      this.predictedActionSeq = seq;
      this.predictedActionAt = now;
    }
  }

  private flushHostStateSync(forceReliable = false): void {
    if (this.mode !== 'online' || this.net.role !== 'host' || !this.net.isConnected()) return;
    const sfx = this.pendingSfxEvents.length > 0 ? this.pendingSfxEvents.splice(0) : undefined;
    const vfx = this.pendingVfxEvents.length > 0 ? this.pendingVfxEvents.splice(0) : undefined;
    const phase = this.engine.state.phase;
    const includeSummary = phase === 'round_end' || phase === 'match_end';
    const isCritical =
      forceReliable ||
      includeSummary ||
      phase === 'head_pop_pause' ||
      phase === 'ready_banner' ||
      Boolean(sfx) ||
      Boolean(vfx);

    this.hostSyncSeq += 1;
    this.net.send(
      {
        type: 'state_tick',
        tick: this.buildCompactTick(includeSummary),
        ...(sfx ? { sfx } : {}),
        ...(vfx ? { vfx } : {}),
        seq: this.hostSyncSeq,
      },
      {
        unreliable: !isCritical,
        droppable: !isCritical,
      },
    );
    this.hostSyncAccumMs = 0;
  }

  private handleNetMessage(msg: NetMessage, fromPeerId: string): void {
    if (this.mode !== 'online') return;

    switch (msg.type) {
      case 'request_welcome': {
        if (this.net.role !== 'host' || !this.onlineRoom) return;
        if (!this.getOnlinePlayer(fromPeerId)) return;
        this.net.sendTo(fromPeerId, {
          type: 'room_welcome',
          yourPlayerId: fromPeerId,
          room: this.onlineRoom,
        });
        if (this.screen === 'fight' || this.screen === 'round-break' || this.screen === 'match-over') {
          this.net.sendTo(fromPeerId, {
            type: 'state_sync',
            state: this.buildCompactSyncState(),
            sfx: [],
            seq: this.hostSyncSeq,
          });
        }
        break;
      }

      case 'room_welcome': {
        if (this.net.role !== 'guest') return;
        this.receivedOnlineWelcome = true;
        this.clearGuestWelcomeCheck();
        this.myOnlineId = msg.yourPlayerId;
        this.onlineRoom = msg.room;
        this.lastOnlineMatchPair = msg.room.activePair ? [...msg.room.activePair] : null;
        this.syncLegacyFromOnlineRoom();
        this.lastRecvSeq = -1;
        this.resetGuestInputTracking(true);
        this.mobileInspectTab = 'left';
        const isInMatchPhase =
          msg.room.phase === 'intro' ||
          msg.room.phase === 'fight' ||
          msg.room.phase === 'round-break' ||
          msg.room.phase === 'match-over';
        const activeSlots = isInMatchPhase ? this.getOnlineActiveSlots() : null;
        if (activeSlots) {
          this.engine = new MatchEngine(
            createMatch(
              'online',
              activeSlots[0].chassis,
              activeSlots[0].head,
              activeSlots[1].chassis,
              activeSlots[1].head,
              msg.room.arenaId,
            ),
          );
        } else {
          this.engine.state.arenaId = msg.room.arenaId;
        }
        this.guestHasMatchSnapshot =
          msg.room.phase === 'lobby' || msg.room.phase === 'select' || msg.room.phase === 'intro';
        this.screen = msg.room.phase === 'lobby' ? 'online-lobby' : msg.room.phase;
        this.updateOnlinePill();
        this.renderOverlay();
        break;
      }

      case 'room_state': {
        if (this.net.role !== 'guest') return;
        if (!this.receivedOnlineWelcome) {
          this.net.send({ type: 'request_welcome' });
          return;
        }
        const prevActive = this.getOnlineActiveSlots();
        const prevReady0 = prevActive?.[0].ready ?? false;
        const prevReady1 = prevActive?.[1].ready ?? false;
        this.onlineRoom = msg.room;
        this.syncLegacyFromOnlineRoom();
        this.engine.state.arenaId = msg.room.arenaId;
        const nextActive = this.getOnlineActiveSlots();
        if (
          nextActive &&
          ((nextActive[0].ready && !prevReady0) || (nextActive[1].ready && !prevReady1))
        ) {
          sound.playUiConfirm();
        }
        this.updateOnlinePill();
        if (
          this.screen === 'select' ||
          this.screen === 'online-lobby' ||
          this.screen === 'match-over' ||
          this.screen === 'intro'
        ) {
          this.renderOverlay();
        }
        break;
      }

      case 'player_pick': {
        if (this.net.role !== 'host' || !this.onlineRoom) return;
        const slot = this.getOnlinePlayer(fromPeerId);
        if (!slot) return;
        const prevReady = slot.ready;
        const duplicateOwner = this.onlineRoom.noDuplicateBots
          ? this.getTakenBotOwnerInOnlineRoom(msg.chassis, fromPeerId)
          : null;
        if (duplicateOwner) {
          // Reject duplicate pick and immediately resync guest back to its valid bot
          slot.ready = false;
        } else {
          slot.chassis = msg.chassis;
          slot.head = msg.head;
          slot.ready = msg.ready;
        }
        if (!this.onlineRoom.bossesAllowed && this.isBossBot(slot.chassis)) {
          const fallback =
            this.getAllowedSelectBots().find(
              (id) => !this.onlineRoom!.noDuplicateBots || !this.getTakenBotOwnerInOnlineRoom(id, fromPeerId),
            ) ?? 'kangaroo-bot';
          slot.chassis = fallback;
          slot.head = fallback;
          slot.ready = false;
        }
        if (slot.ready && !prevReady) {
          sound.playUiConfirm();
        }
        this.broadcastRoomState();
        if (this.screen === 'select') {
          this.renderOverlay();
        }
        break;
      }

      case 'start_bout': {
        this.onlineRoom = msg.room;
        this.lastOnlineMatchPair = msg.room.activePair ? [...msg.room.activePair] : null;
        this.syncLegacyFromOnlineRoom();
        this.lastRecvSeq = -1;
        this.resetGuestInputTracking(true);
        this.prepareBout(msg.p1Chassis, msg.p1Head, msg.p2Chassis, msg.p2Head, msg.arenaId);
        break;
      }

      case 'begin_fight': {
        if (this.screen === 'intro') {
          if (this.net.role === 'host') {
            // Only active fighters or host may ring the bell
            const pair = this.onlineRoom?.activePair;
            if (pair && fromPeerId !== 'host' && fromPeerId !== pair[0] && fromPeerId !== pair[1]) {
              return;
            }
            if (this.onlineRoom) this.onlineRoom.phase = 'fight';
            this.net.send({ type: 'begin_fight' });
            this.broadcastRoomState();
          }
          this.beginFightFromIntro();
        }
        break;
      }

      case 'resume_round': {
        if (this.screen === 'round-break') {
          if (this.net.role === 'host') {
            const pair = this.onlineRoom?.activePair;
            if (pair && fromPeerId !== 'host' && fromPeerId !== pair[0] && fromPeerId !== pair[1]) {
              return;
            }
            if (this.onlineRoom) this.onlineRoom.phase = 'fight';
            this.net.send({ type: 'resume_round' });
            this.broadcastRoomState();
          }
          this.resumeNextRound();
        }
        break;
      }

      case 'guest_input': {
        if (this.net.role !== 'host') return;
        let buf = this.remoteInputs.get(fromPeerId);
        if (!buf) {
          buf = this.createEmptyRemoteInput();
          this.remoteInputs.set(fromPeerId, buf);
        }
        if (msg.presses) {
          for (const [pressSeq, kind] of msg.presses) {
            if (pressSeq > buf.lastEdgeSeq) {
              buf[kind] = true;
              buf.lastEdgeSeq = pressSeq;
            }
          }
        }
        if (msg.seq >= buf.lastBlockSeq) {
          buf.blockHeld = msg.blockHeld;
          buf.lastBlockSeq = msg.seq;
        }
        break;
      }

      case 'state_tick': {
        if (this.net.role !== 'guest' || !this.receivedOnlineWelcome) return;
        const isNewer = msg.seq > this.lastRecvSeq;
        if (isNewer) {
          this.lastRecvSeq = msg.seq;
        }
        if (msg.sfx) {
          for (const ev of msg.sfx) {
            sound.replaySfxEvent(ev);
          }
        }
        if (msg.vfx) {
          for (const ev of msg.vfx) {
            this.engine.replayVfxEvent(ev);
          }
        }
        this.applyCompactStateTick(msg.tick, isNewer);
        break;
      }

      case 'state_sync': {
        if (this.net.role !== 'guest' || !this.receivedOnlineWelcome) return;
        if (this.guestHasMatchSnapshot && msg.seq <= this.lastRecvSeq) return;
        this.guestHasMatchSnapshot = true;
        this.lastRecvSeq = Math.max(this.lastRecvSeq, msg.seq);
        this.engine.state = msg.state;

        for (const ev of msg.sfx) {
          sound.replaySfxEvent(ev);
        }

        if (msg.state.phase === 'round_end' && this.screen === 'fight') {
          this.screen = 'round-break';
          this.renderOverlay();
        } else if (msg.state.phase === 'match_end' && this.screen !== 'match-over') {
          this.handleMatchEnded(msg.state);
        } else if (
          (msg.state.phase === 'fighting' || msg.state.phase === 'ready_banner') &&
          (this.screen === 'round-break' || this.screen === 'online-lobby')
        ) {
          this.screen = 'fight';
          this.renderOverlay();
        }
        break;
      }

      case 'rematch_vote': {
        if (this.net.role !== 'host' || !this.onlineRoom) return;
        const slot = this.getOnlinePlayer(fromPeerId);
        if (!slot) return;
        slot.rematchReady = msg.ready;
        this.broadcastRoomState();
        const active = this.getOnlineActiveSlots();
        if (active && active[0].rematchReady && active[1].rematchReady) {
          this.launchOnlineBoutAsHost();
          return;
        }
        if (this.screen === 'match-over') {
          this.renderOverlay();
        }
        break;
      }

      case 'return_select': {
        this.onlineRoom = msg.room;
        this.syncLegacyFromOnlineRoom();
        this.guestHasMatchSnapshot = false;
        sound.setEventTap(null);
        this.engine.onVfx = undefined;
        sound.startMusic('menu');
        this.screen = 'select';
        this.engine.state.arenaId = msg.room.arenaId;
        this.updateOnlinePill();
        this.renderOverlay();
        break;
      }
    }
  }

  private isBossBot(id: BotId): boolean {
    return BOSS_BOT_IDS.includes(id);
  }

  private isBotSelectableInCurrentMode(id: BotId): boolean {
    if (this.mode === 'practice') {
      return this.stats.unlockedBots.includes(id);
    }
    return this.bossesAllowed || !this.isBossBot(id);
  }

  private getAllowedSelectBots(): BotId[] {
    return ALL_BOT_IDS.filter((id) => this.isBotSelectableInCurrentMode(id));
  }

  private getTakenBotOwnerInOnlineRoom(
    botId: BotId,
    excludePlayerId = this.myOnlineId,
  ): OnlinePlayerSlot | null {
    if (this.mode !== 'online' || !this.onlineRoom || !this.onlineRoom.noDuplicateBots) {
      return null;
    }
    return this.onlineRoom.players.find((p) => p.id !== excludePlayerId && p.chassis === botId) ?? null;
  }

  private isBotTakenByOtherOnlinePlayer(
    botId: BotId,
    excludePlayerId = this.myOnlineId,
  ): boolean {
    return this.getTakenBotOwnerInOnlineRoom(botId, excludePlayerId) !== null;
  }

  private enforceOnlineUniqueBots(): void {
    if (this.mode !== 'online' || !this.onlineRoom || !this.onlineRoom.noDuplicateBots) return;
    this.onlineRoom = enforceNoDuplicateBots(this.onlineRoom, this.getAllowedSelectBots());
    this.syncLegacyFromOnlineRoom();
  }

  private enforceBossRule(): void {
    if (this.bossesAllowed) return;
    if (this.mode === 'online' && this.onlineRoom) {
      for (const p of this.onlineRoom.players) {
        if (this.isBossBot(p.chassis)) {
          p.chassis = p.seat === 1 ? 'robo-boxer' : 'kangaroo-bot';
          p.head = p.chassis;
          p.ready = false;
        }
      }
      this.enforceOnlineUniqueBots();
      this.syncLegacyFromOnlineRoom();
      return;
    }
    if (this.isBossBot(this.p1Chassis)) {
      this.p1Chassis = 'robo-boxer';
      this.p1Head = 'robo-boxer';
      this.p1Ready = false;
    }
    if (this.isBossBot(this.p2Chassis)) {
      this.p2Chassis = 'kangaroo-bot';
      this.p2Head = 'kangaroo-bot';
      this.p2Ready = false;
    }
  }

  private resolveLaunchArena(): ArenaId {
    if (this.randomArena) {
      const picked = ALL_ARENA_IDS[Math.floor(Math.random() * ALL_ARENA_IDS.length)];
      this.selectedArena = picked;
      if (this.onlineRoom) this.onlineRoom.arenaId = picked;
      return picked;
    }
    return this.selectedArena;
  }

  private visualWingForSide(side: 0 | 1): 'left' | 'right' {
    if (this.mode === 'online' && this.getMyOnlineActiveSide() === 1) {
      return side === 1 ? 'left' : 'right';
    }
    return side === 0 ? 'left' : 'right';
  }

  private pickBotForSide(side: 0 | 1, id: BotId): void {
    if (!this.isBotSelectableInCurrentMode(id)) return;
    if (this.mode === 'online' && this.isBotTakenByOtherOnlinePlayer(id)) return;
    sound.playUiClick();
    this.confirmResetChars = false;
    if (this.mode === 'online') {
      const mySlot = this.getMyOnlineSlot();
      if (!mySlot) return;
      const wasStock = mySlot.head === mySlot.chassis;
      mySlot.chassis = id;
      if (wasStock) mySlot.head = id;
      mySlot.ready = false;
      this.syncLegacyFromOnlineRoom();
      if (!this.isOnlineSpectating()) {
        this.lastBouncedSide = 'left';
        if (this.portraitMode) this.mobileInspectTab = 'left';
      }
      this.sendMyOnlinePick();
      this.renderOverlay();
      return;
    }
    if (side === 0) {
      const wasStock = this.p1Head === this.p1Chassis;
      this.p1Chassis = id;
      if (wasStock) this.p1Head = id;
      this.p1Ready = false;
    } else {
      const wasStock = this.p2Head === this.p2Chassis;
      this.p2Chassis = id;
      if (wasStock) this.p2Head = id;
      this.p2Ready = false;
    }
    const wing = this.visualWingForSide(side);
    this.lastBouncedSide = wing;
    if (this.portraitMode) this.mobileInspectTab = wing;
    this.renderOverlay();
  }

  private pickRandomBotForSide(side: 0 | 1): void {
    const allowed = this.getAllowedSelectBots();
    if (allowed.length === 0) return;
    if (this.mode === 'online') {
      const mySlot = this.getMyOnlineSlot();
      if (!mySlot) return;
      const available = allowed.filter((id) => !this.isBotTakenByOtherOnlinePlayer(id));
      const pool =
        available.length > 1 ? available.filter((id) => id !== mySlot.chassis) : available;
      if (pool.length === 0) return;
      const picked = pool[Math.floor(Math.random() * pool.length)];
      sound.playHeadSwap();
      this.confirmResetChars = false;
      mySlot.chassis = picked;
      mySlot.head = picked;
      mySlot.ready = false;
      this.syncLegacyFromOnlineRoom();
      if (!this.isOnlineSpectating()) {
        this.lastBouncedSide = 'left';
        if (this.portraitMode) this.mobileInspectTab = 'left';
      }
      this.sendMyOnlinePick();
      this.renderOverlay();
      return;
    }
    const current = side === 0 ? this.p1Chassis : this.p2Chassis;
    const pool = allowed.length > 1 ? allowed.filter((id) => id !== current) : allowed;
    const picked = pool[Math.floor(Math.random() * pool.length)];
    sound.playHeadSwap();
    this.confirmResetChars = false;
    if (side === 0) {
      this.p1Chassis = picked;
      this.p1Head = picked;
      this.p1Ready = false;
    } else {
      this.p2Chassis = picked;
      this.p2Head = picked;
      this.p2Ready = false;
    }
    const wing = this.visualWingForSide(side);
    this.lastBouncedSide = wing;
    if (this.portraitMode) this.mobileInspectTab = wing;
    this.renderOverlay();
  }

  private cycleHeadForSide(side: 0 | 1, delta: number): void {
    sound.playHeadSwap();
    this.confirmResetChars = false;
    if (this.mode === 'online') {
      const mySlot = this.getMyOnlineSlot();
      if (!mySlot) return;
      const idx = ALL_BOT_IDS.indexOf(mySlot.head);
      mySlot.head = ALL_BOT_IDS[(idx + delta + ALL_BOT_IDS.length) % ALL_BOT_IDS.length];
      mySlot.ready = false;
      this.syncLegacyFromOnlineRoom();
      if (!this.isOnlineSpectating()) this.lastBouncedSide = 'left';
      this.sendMyOnlinePick();
      this.renderOverlay();
      return;
    }
    const cur = side === 0 ? this.p1Head : this.p2Head;
    const idx = ALL_BOT_IDS.indexOf(cur);
    const nextId = ALL_BOT_IDS[(idx + delta + ALL_BOT_IDS.length) % ALL_BOT_IDS.length];
    if (side === 0) {
      this.p1Head = nextId;
      this.p1Ready = false;
    } else {
      this.p2Head = nextId;
      this.p2Ready = false;
    }
    this.lastBouncedSide = this.visualWingForSide(side);
    this.renderOverlay();
  }

  private pickRandomHeadForSide(side: 0 | 1): void {
    sound.playHeadSwap();
    this.confirmResetChars = false;
    if (this.mode === 'online') {
      const mySlot = this.getMyOnlineSlot();
      if (!mySlot) return;
      const pool = ALL_BOT_IDS.filter((id) => id !== mySlot.head);
      mySlot.head = pool[Math.floor(Math.random() * pool.length)];
      mySlot.ready = false;
      this.syncLegacyFromOnlineRoom();
      if (!this.isOnlineSpectating()) this.lastBouncedSide = 'left';
      this.sendMyOnlinePick();
      this.renderOverlay();
      return;
    }
    const cur = side === 0 ? this.p1Head : this.p2Head;
    const pool = ALL_BOT_IDS.filter((id) => id !== cur);
    const picked = pool[Math.floor(Math.random() * pool.length)];
    if (side === 0) {
      this.p1Head = picked;
      this.p1Ready = false;
    } else {
      this.p2Head = picked;
      this.p2Ready = false;
    }
    this.lastBouncedSide = this.visualWingForSide(side);
    this.renderOverlay();
  }

  private toggleLocalOrOnlineLock(side: 0 | 1): void {
    if (this.mode === 'online') {
      const mySlot = this.getMyOnlineSlot();
      if (!mySlot || this.isOnlineSpectating()) return;
      mySlot.ready = !mySlot.ready;
      if (mySlot.ready) {
        sound.playUiConfirm();
        this.lastBouncedSide = 'left';
      } else {
        sound.playUiClick();
      }
      this.syncLegacyFromOnlineRoom();
      this.sendMyOnlinePick();
      this.renderOverlay();
      return;
    }
    if (side === 0) {
      this.p1Ready = !this.p1Ready;
      if (this.p1Ready) {
        sound.playUiConfirm();
        this.lastBouncedSide = this.visualWingForSide(0);
      } else {
        sound.playUiClick();
      }
    } else {
      this.p2Ready = !this.p2Ready;
      if (this.p2Ready) {
        sound.playUiConfirm();
        this.lastBouncedSide = this.visualWingForSide(1);
      } else {
        sound.playUiClick();
      }
    }
    this.renderOverlay();
  }

  private moveSelectCursor(side: 0 | 1, dx: number, dy: number): void {
    const cols = 5;
    const current =
      this.mode === 'online'
        ? (this.getMyOnlineSlot()?.chassis ?? this.p1Chassis)
        : side === 0
          ? this.p1Chassis
          : this.p2Chassis;
    let idx = Math.max(0, ALL_BOT_IDS.indexOf(current));
    const total = ALL_BOT_IDS.length;
    for (let step = 0; step < total; step++) {
      if (dx !== 0) {
        idx = (idx + dx + total) % total;
      } else if (dy !== 0) {
        idx = (idx + dy * cols + total) % total;
      }
      const cand = ALL_BOT_IDS[idx];
      if (
        this.isBotSelectableInCurrentMode(cand) &&
        !(this.mode === 'online' && this.isBotTakenByOtherOnlinePlayer(cand))
      ) {
        this.localActiveSide = side;
        this.pickBotForSide(side, cand);
        return;
      }
    }
  }

  private launchOnlineBoutAsHost(): void {
    if (this.net.role !== 'host' || !this.net.isConnected() || !this.onlineRoom) return;
    this.enforceOnlineUniqueBots();
    const active = this.getOnlineActiveSlots();
    if (!active) return;
    const [leftSlot, rightSlot] = active;
    const arenaId = this.resolveLaunchArena();
    for (const p of this.onlineRoom.players) {
      p.ready = false;
      p.rematchReady = false;
    }
    this.onlineRoom.arenaId = arenaId;
    this.onlineRoom.phase = 'intro';
    this.onlineRoom.boutNumber += 1;
    this.lastOnlineMatchPair = [leftSlot.id, rightSlot.id];
    this.syncLegacyFromOnlineRoom();

    this.hostSyncSeq = 0;
    this.pendingSfxEvents = [];
    this.pendingVfxEvents = [];
    this.resetAllRemoteInputs(true);

    this.net.send({
      type: 'start_bout',
      room: this.onlineRoom,
      p1Chassis: leftSlot.chassis,
      p1Head: leftSlot.head,
      p2Chassis: rightSlot.chassis,
      p2Head: rightSlot.head,
      arenaId,
    });
    this.prepareBout(leftSlot.chassis, leftSlot.head, rightSlot.chassis, rightSlot.head, arenaId);
  }

  private goToTitle(): void {
    sound.setEventTap(null);
    this.engine.onVfx = undefined;
    if (this.net.status !== 'idle') {
      this.net.disconnect();
    }
    this.onlineRoom = null;
    this.lastOnlineMatchPair = null;
    this.remoteInputs.clear();
    this.guestHasMatchSnapshot = false;
    this.resetGuestInputTracking(true);
    this.onlineNotice = '';
    this.onlineJoinCode = '';
    if (window.location.search.includes('room=')) {
      const cleanUrl = new URL(window.location.href);
      cleanUrl.searchParams.delete('room');
      window.history.replaceState({}, '', cleanUrl.toString());
    }
    this.p1Ready = false;
    this.p2Ready = false;
    this.blindPick = false;
    this.bossesAllowed = true;
    this.noDuplicateBots = false;
    this.randomArena = false;
    this.localActiveSide = 0;
    this.mobileInspectTab = 'left';
    this.screen = 'title';
    this.paused = false;
    this.mode = 'arcade';
    this.showHelpModal = false;
    this.confirmResetChars = false;
    this.circuit = null;
    sound.setMusicPaused(false);
    this.engine = this.createAttractMatch('workbench');
    sound.startMusic('menu');
    this.updateOnlinePill();
    this.renderOverlay();
  }

  private openSelect(mode: GameMode): void {
    sound.playUiConfirm();
    this.paused = false;
    this.showHelpModal = false;
    sound.setMusicPaused(false);
    sound.startMusic('menu');
    sound.setEventTap(null);
    this.engine.onVfx = undefined;
    this.confirmResetChars = false;
    this.mobileInspectTab = 'left';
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
    } else if (mode === 'practice') {
      this.p1Ready = false;
      this.p2Ready = false;
      this.localActiveSide = 0;
      const unlocked =
        this.stats.unlockedBots.length > 0 ? this.stats.unlockedBots : (['robo-boxer'] as BotId[]);
      if (!unlocked.includes(this.p1Chassis)) {
        this.p1Chassis = unlocked[0];
        this.p1Head = unlocked[0];
      }
      if (!unlocked.includes(this.p2Chassis)) {
        const fallbackCpu =
          unlocked.find((id) => id !== this.p1Chassis) ?? unlocked[0];
        this.p2Chassis = fallbackCpu;
        this.p2Head = fallbackCpu;
      }
      this.engine.state.arenaId = this.selectedArena;
    } else if (mode === 'online') {
      if (this.net.role === 'host' && this.onlineRoom) {
        for (const p of this.onlineRoom.players) {
          p.ready = false;
          p.rematchReady = false;
        }
        this.onlineRoom.phase = 'select';
        this.syncLegacyFromOnlineRoom();
        this.engine.state.arenaId = this.onlineRoom.arenaId;
        this.net.send({ type: 'return_select', room: this.onlineRoom });
      } else {
        this.engine.state.arenaId = this.selectedArena;
      }
    } else {
      this.p1Ready = false;
      this.p2Ready = false;
      this.localActiveSide = 0;
      this.enforceBossRule();
      this.engine.state.arenaId = this.selectedArena;
    }
    this.renderOverlay();
  }

  private startSelectedMode(): void {
    sound.playUiConfirm();
    this.confirmResetChars = false;
    if (this.mode === 'arcade') {
      const bouts = getCircuitBouts(this.p1Chassis);
      const preservedDone = this.circuit
        ? [...this.circuit.completedBouts]
        : [...this.stats.defeatedBouts];
      const maxUnlocked = getMaxUnlockedBoutIndex(preservedDone, bouts.length);
      const preservedIdx = Math.max(
        0,
        Math.min(maxUnlocked, this.circuit?.currentBoutIndex ?? this.stats.activeBoutIndex),
      );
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
    } else if (this.mode === 'online') {
      if (this.net.role === 'host') {
        this.launchOnlineBoutAsHost();
      } else if (this.net.role === 'guest') {
        this.toggleLocalOrOnlineLock(1);
      }
    } else {
      const arenaId = this.resolveLaunchArena();
      this.p1Ready = false;
      this.p2Ready = false;
      this.circuit = null;
      this.prepareBout(
        this.p1Chassis,
        this.p1Head,
        this.p2Chassis,
        this.p2Head,
        arenaId,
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
    const aiController =
      this.mode === 'practice'
        ? createPracticeAi(this.practiceStyle, this.practiceSkill)
        : undefined;
    this.engine = new MatchEngine(match, aiController);
    this.guestHasMatchSnapshot = true;
    this.engine.onRoundBreak = () => {
      this.paused = false;
      if (this.mode === 'online' && this.net.role === 'host' && this.onlineRoom) {
        this.onlineRoom.phase = 'round-break';
        this.broadcastRoomState();
      }
      this.flushHostStateSync(true);
      this.screen = 'round-break';
      this.renderOverlay();
    };
    this.engine.onMatchEnd = (finishedState) => {
      this.flushHostStateSync(true);
      this.handleMatchEnded(finishedState);
    };
    this.screen = 'intro';
    this.renderOverlay();
  }

  private requestBeginFightFromIntro(): void {
    if (this.mode === 'online') {
      if (!this.net.isConnected()) return;
      if (this.net.role === 'guest') {
        if (this.isOnlineSpectating()) return;
        sound.playUiClick();
        this.net.send({ type: 'begin_fight' });
        return;
      }
      if (this.onlineRoom) {
        this.onlineRoom.phase = 'fight';
        this.broadcastRoomState();
      }
      this.net.send({ type: 'begin_fight' });
    }
    this.beginFightFromIntro();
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
    this.resetAllRemoteInputs();
    this.resetGuestInputTracking(false);
    this.pendingSfxEvents = [];
    this.pendingVfxEvents = [];
    this.hostSyncAccumMs = 0;

    if (this.mode === 'online' && this.net.role === 'host') {
      sound.setEventTap((ev) => this.pendingSfxEvents.push(ev));
      this.engine.onVfx = (ev) => this.pendingVfxEvents.push(ev);
    } else {
      sound.setEventTap(null);
      this.engine.onVfx = undefined;
    }

    const isWorldLevel = this.engine.state.arenaId === 'hydro-lab';
    sound.startMusic(isWorldLevel ? 'intense' : 'fight');
    this.flushHostStateSync(true);
    this.renderOverlay();
  }

  private requestResumeNextRound(): void {
    if (this.mode === 'online') {
      if (!this.net.isConnected()) return;
      if (this.net.role === 'guest') {
        if (this.isOnlineSpectating()) return;
        sound.playUiClick();
        this.net.send({ type: 'resume_round' });
        return;
      }
      if (this.onlineRoom) {
        this.onlineRoom.phase = 'fight';
        this.broadcastRoomState();
      }
      this.net.send({ type: 'resume_round' });
    }
    this.resumeNextRound();
  }

  private resumeNextRound(): void {
    sound.playUiConfirm();
    this.paused = false;
    this.showHelpModal = false;
    sound.setMusicPaused(false);
    this.screen = 'fight';
    this.clearQueuedInputs();
    this.resetGuestInputTracking(false);
    this.lastFrameTime = performance.now();
    if (this.mode !== 'online' || this.net.role === 'host') {
      this.engine.startNextRound();
      this.flushHostStateSync(true);
    }
    this.renderOverlay();
  }

  private handleMatchEnded(finishedState: MatchState): void {
    this.paused = false;
    this.showHelpModal = false;
    this.lastNewlyUnlockedBots = [];
    sound.setMusicPaused(false);
    sound.setEventTap(null);
    this.engine.onVfx = undefined;
    const res = finishedState.result;
    if (res && this.mode !== 'practice') {
      this.stats.totalHeadPops += res.scores[0] + res.scores[1];
      if (this.mode === 'versus' || this.mode === 'online') {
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
        const clearedBoutIds = Array.from(
          new Set(
            this.circuit.bouts
              .filter((_, i) => i === boutIdx || this.circuit!.completedBouts.includes(i))
              .map((b) => b.opponentId),
          ),
        );
        const newlyUnlocked = clearedBoutIds.filter((id) => !this.stats.unlockedBots.includes(id));
        this.lastNewlyUnlockedBots = newlyUnlocked;
        if (newlyUnlocked.length > 0) {
          this.stats = unlockBots(this.stats, newlyUnlocked);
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

    if (this.mode === 'online' && this.net.role === 'host' && this.onlineRoom && res) {
      if (this.onlineRoom.activePair) {
        this.lastOnlineMatchPair = [...this.onlineRoom.activePair];
      }
      this.onlineRoom = {
        ...rotateOnlineRoomAfterMatch(this.onlineRoom, res.winnerSide),
        phase: 'match-over',
      };
      this.broadcastRoomState();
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
    const activeFight = inFight && !this.paused && !this.showHelpModal;
    const overlayKey = activeFight
      ? 'fight-active'
      : `${this.screen}:${this.showHelpModal ? 'help' : 'main'}:${this.paused ? 'paused' : 'live'}`;
    const sameScreen = overlayKey === this.lastOverlayKey;
    this.lastOverlayKey = overlayKey;

    const prevWinScrollY = sameScreen ? window.scrollY : 0;
    const prevOverlayScrollTop = sameScreen ? this.overlay.scrollTop : 0;
    const prevInnerScrollEl = sameScreen
      ? (this.overlay.querySelector('.select-scroll-body, .smash-scroll-body') as HTMLElement | null)
      : null;
    const prevInnerScrollTop = prevInnerScrollEl ? prevInnerScrollEl.scrollTop : 0;
    const activeEl = document.activeElement as HTMLInputElement | null;
    const restoreRoomInput =
      sameScreen &&
      activeEl?.id === 'input-room-code' &&
      this.screen === 'online-lobby';
    const roomSelStart = restoreRoomInput ? activeEl.selectionStart : null;
    const roomSelEnd = restoreRoomInput ? activeEl.selectionEnd : null;

    this.stageShell.classList.toggle('in-fight', activeFight);
    this.stageShell.classList.toggle('has-overlay', !activeFight);
    this.stageShell.classList.toggle('spectating-fight', activeFight && this.isOnlineSpectating());
    document.body.classList.toggle('in-fight-lock', activeFight);

    this.pauseBtn.style.display = inFight && this.mode !== 'online' ? 'inline-block' : 'none';
    this.pauseBtn.textContent = this.paused ? '▶ Resume' : '⏸ Pause';
    this.pauseBtn.classList.toggle('btn-amber', this.paused);

    if (activeFight) {
      this.overlay.className = 'overlay-layer';
      this.overlay.innerHTML = '';
      if (window.scrollY !== 0) window.scrollTo(0, 0);
      return;
    }

    this.overlay.className =
      this.screen === 'title' ? 'overlay-layer active clear-bg' : 'overlay-layer active';

    if (this.showHelpModal) {
      this.renderHelpOverlay();
    } else if (inFight && this.paused) {
      this.renderPauseOverlay();
    } else {
      switch (this.screen) {
        case 'title':
          this.renderTitleOverlay();
          break;
        case 'online-lobby':
          this.renderOnlineLobbyOverlay();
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

    if (sameScreen) {
      const nextInnerScrollEl = this.overlay.querySelector(
        '.select-scroll-body, .smash-scroll-body',
      ) as HTMLElement | null;
      if (nextInnerScrollEl && prevInnerScrollTop > 0) {
        nextInnerScrollEl.scrollTop = prevInnerScrollTop;
      }
      if (prevOverlayScrollTop > 0) {
        this.overlay.scrollTop = prevOverlayScrollTop;
      }
      if (prevWinScrollY > 0 && Math.abs(window.scrollY - prevWinScrollY) > 1) {
        window.scrollTo(0, prevWinScrollY);
      }
      if (restoreRoomInput) {
        const nextInput = document.getElementById('input-room-code') as HTMLInputElement | null;
        if (nextInput) {
          nextInput.focus({ preventScroll: true });
          if (roomSelStart !== null && roomSelEnd !== null) {
            try {
              nextInput.setSelectionRange(roomSelStart, roomSelEnd);
            } catch {
              // Ignore selection range errors
            }
          }
        }
      }
    } else {
      this.overlay.scrollTop = 0;
      if (window.scrollY !== 0) window.scrollTo(0, 0);
    }
  }

  private copyOnlineInviteLink(): void {
    const inviteUrl = buildInviteUrl(this.net.roomCode);
    const fallbackCopy = () => {
      const ta = document.createElement('textarea');
      ta.value = inviteUrl;
      ta.style.position = 'fixed';
      ta.style.opacity = '0';
      document.body.appendChild(ta);
      ta.select();
      try {
        document.execCommand('copy');
      } catch {
        // Ignore
      }
      document.body.removeChild(ta);
    };
    if (navigator.clipboard?.writeText) {
      navigator.clipboard.writeText(inviteUrl).catch(fallbackCopy);
    } else {
      fallbackCopy();
    }
    this.onlineCopyFeedback = true;
    this.renderOverlay();
  }

  private getPracticeBadgeText(): string {
    const style = PRACTICE_STYLE_INFO[this.practiceStyle];
    if (this.practiceStyle === 'default') {
      return `${style.emoji} ${style.name}`;
    }
    const skill = PRACTICE_SKILL_INFO[this.practiceSkill];
    return `${style.emoji} ${style.name} • ${skill.emoji} ${skill.name}`;
  }

  private getPracticeShortBadgeText(): string {
    const style = PRACTICE_STYLE_INFO[this.practiceStyle];
    if (this.practiceStyle === 'default') {
      return `${style.emoji} BOT AI`;
    }
    const skill = PRACTICE_SKILL_INFO[this.practiceSkill];
    return `${style.emoji} ${style.shortName.toUpperCase()} • ${skill.name.toUpperCase()}`;
  }

  private getPracticeCoachingTip(oppId: BotId): string {
    const style = PRACTICE_STYLE_INFO[this.practiceStyle];
    return style.counterTip || BOT_ROSTER[oppId].cornerTip;
  }

  private renderStyleDnaHtml(det: DetectedPlaystyle, compact = false): string {
    const order: StyleKey[] = ['counter', 'turtle', 'sniper', 'rushdown', 'slugger'];
    const segs = order
      .map((k) => {
        const pct = det.shares[k];
        const meta = DETECTED_STYLE_META[k];
        return `<div class="style-dna-seg" style="width:${pct}%; background:${meta.color};" title="${meta.name}: ${pct}%"></div>`;
      })
      .join('');
    const legend = order
      .map((k) => {
        const pct = det.shares[k];
        const meta = DETECTED_STYLE_META[k];
        const isTop = det.primary === k;
        return `<span class="${isTop ? 'top' : ''}">${meta.emoji} ${compact ? meta.shortName : meta.name} ${pct}%</span>`;
      })
      .join('');
    return `
      <div class="style-dna-track">${segs}</div>
      <div class="style-dna-legend">${legend}</div>
    `;
  }

  private renderStyleBadgeHtml(det: DetectedPlaystyle): string {
    const secHtml = det.secondaryMeta
      ? ` <span class="style-detect-sub">+ ${det.secondaryMeta.emoji} ${det.secondaryMeta.shortName}</span>`
      : '';
    return `<span class="style-detect-badge" style="background:${det.meta.color};">${det.meta.emoji} ${det.meta.name}</span>${secHtml}`;
  }

  private renderSkillBadgeHtml(rating: MatchSkillRating, compact = false): string {
    if (!rating.hasEnoughData) {
      return `<span class="skill-band-chip" style="background:#f1f5f9;">⭐ Grading…</span>`;
    }
    const bandText = compact
      ? `${rating.band.emoji} ${rating.band.shortLabel} ${rating.score}`
      : `${rating.band.emoji} ${rating.band.label} • ${rating.score}`;
    return `<span class="skill-grade-pill" style="background:${rating.band.color};">${rating.grade}</span><span class="skill-band-chip" style="background:${rating.band.bgTint};">${bandText}</span>`;
  }

  private renderSkillPillarsHtml(rating: MatchSkillRating): string {
    if (!rating.hasEnoughData) return '';
    const shortLabels: Record<string, string> = {
      defense: 'Def',
      offense: 'Off',
      tactics: 'Tac',
      control: 'Ctrl',
    };
    const chips = rating.pillars
      .map(
        (p) =>
          `<span class="skill-pillar-chip">${shortLabels[p.key] ?? p.label} <strong>${p.score}</strong>/${p.max}</span>`,
      )
      .join('');
    return `<div class="skill-pillar-strip">${chips}</div>`;
  }

  private renderLiveStyleCardHtml(
    leftIdx: 0 | 1,
    rightIdx: 0 | 1,
    kicker: string,
  ): { html: string; myDetected: DetectedPlaystyle; oppDetected: DetectedPlaystyle } {
    const s = this.engine.state;
    const elapsedMs = Math.max(1000, s.totalElapsedMs);
    const isPractice = this.mode === 'practice';
    const isVersus = this.mode === 'versus';
    const oppDetected = detectPlaystyle(s.boutStats[rightIdx], elapsedMs, {
      oppBotId: s.fighters[leftIdx].chassisId,
    });
    const oppStyleHint =
      isPractice && this.practiceStyle !== 'default'
        ? this.practiceStyle
        : oppDetected.hasEnoughData
          ? oppDetected.primary
          : undefined;
    const myDetected = detectPlaystyle(s.boutStats[leftIdx], elapsedMs, {
      oppStyle: oppStyleHint,
      oppBotId: s.fighters[rightIdx].chassisId,
    });
    const mySkill = rateMatchPerformance(s.boutStats[leftIdx], elapsedMs, {
      oppStats: s.boutStats[rightIdx],
    });
    const oppSkill = rateMatchPerformance(s.boutStats[rightIdx], elapsedMs, {
      oppStats: s.boutStats[leftIdx],
    });

    if (isVersus) {
      const p1Name = BOT_ROSTER[s.fighters[leftIdx].chassisId].name;
      const p2Name = BOT_ROSTER[s.fighters[rightIdx].chassisId].name;
      return {
        myDetected,
        oppDetected,
        html: `
          <div class="style-detect-card">
            <div class="style-detect-kicker">🔎 ${kicker}</div>
            <div class="style-detect-versus-grid">
              <div class="style-detect-versus-col">
                <div class="style-detect-kicker">P1 • ${p1Name}</div>
                <div class="live-badges-wrap">${this.renderStyleBadgeHtml(myDetected)} ${this.renderSkillBadgeHtml(mySkill, true)}</div>
                <div class="bout-style-proof">${myDetected.evidence}${mySkill.hasEnoughData ? ` • ${mySkill.summaryLine}` : ''}</div>
              </div>
              <div class="style-detect-versus-col">
                <div class="style-detect-kicker">P2 • ${p2Name}</div>
                <div class="live-badges-wrap">${this.renderStyleBadgeHtml(oppDetected)} ${this.renderSkillBadgeHtml(oppSkill, true)}</div>
                <div class="bout-style-proof">${oppDetected.evidence}${oppSkill.hasEnoughData ? ` • ${oppSkill.summaryLine}` : ''}</div>
              </div>
            </div>
          </div>
        `,
      };
    }

    return {
      myDetected,
      oppDetected,
      html: `
        <div class="style-detect-card">
          <div class="style-detect-head">
            <span class="style-detect-kicker">🔎 ${kicker}</span>
            <div class="live-badges-wrap">${this.renderStyleBadgeHtml(myDetected)} ${this.renderSkillBadgeHtml(mySkill, true)}</div>
          </div>
          <div class="style-detect-evidence">${myDetected.evidence}${mySkill.hasEnoughData ? ` • ${mySkill.summaryLine}` : ''}</div>
          ${myDetected.hasEnoughData ? this.renderStyleDnaHtml(myDetected, true) : ''}
        </div>
      `,
    };
  }

  private renderPauseOverlay(): void {
    const s = this.engine.state;
    const p1 = BOT_ROSTER[s.fighters[0].chassisId];
    const p2 = BOT_ROSTER[s.fighters[1].chassisId];
    const secs = Math.ceil(s.roundTimeMs / 1000);
    const roundLabel = s.suddenDeath ? 'SUDDEN DEATH' : `ROUND ${s.round}/${s.maxRounds}`;
    const pauseShortcut =
      this.mode === 'arcade' || this.mode === 'practice' ? 'Esc / P / Space' : 'Esc / Space';
    const isPractice = this.mode === 'practice';
    const palettes = getCornerPalettes(this.mode);
    const leftCornerWord = isPractice ? 'GREEN' : 'BLUE';
    const rightCornerWord = isPractice ? 'PURPLE' : 'ORANGE';
    const styleCard = this.renderLiveStyleCardHtml(0, 1, 'Live Playstyle Detector');

    this.overlay.innerHTML = `
      <div class="panel modal-panel" style="width:min(520px,95%);">
        <div class="panel-header">
          <h2 class="panel-title">⏸ MATCH PAUSED</h2>
          <span class="kit-tag">${roundLabel} • ${String(secs).padStart(2, '0')}s</span>
        </div>

        <div class="score-summary match-over-scores">
          <span class="score-fighter-name left">${leftCornerWord}: ${p1.name}</span>
          <span class="score-pill" style="background:${palettes[0].primary};">${s.fighters[0].headPopsScored}</span>
          <span class="score-dash">–</span>
          <span class="score-pill" style="background:${palettes[1].primary};">${s.fighters[1].headPopsScored}</span>
          <span class="score-fighter-name right">${rightCornerWord}: ${p2.name}</span>
        </div>

        ${styleCard.html}

        <div class="tip-box">
          ${
            styleCard.myDetected.hasEnoughData
              ? `<strong>COACH READ:</strong> ${styleCard.myDetected.coachTip}`
              : isPractice
                ? `<strong>${this.getPracticeBadgeText().toUpperCase()} TIP:</strong> ${this.getPracticeCoachingTip(s.fighters[1].chassisId)}`
                : `<strong>TIP:</strong> ${p2.name} is 🛡 Strong vs <strong>${p2.trait.strongAgainst}</strong> and ⚡ Weak vs <strong>${p2.trait.weakAgainst}</strong>!`
          }
        </div>

        <div class="cta-stack">
          <button id="btn-pause-resume" class="btn btn-primary">▶ Resume Fight (${pauseShortcut})</button>
          <div class="cta-row">
            <button id="btn-pause-restart" class="btn btn-orange btn-sm">↻ Restart Bout</button>
            <button id="btn-pause-help" class="btn btn-amber btn-sm">Controls &amp; 8-Attack Guide</button>
            <button id="btn-pause-switch" class="btn btn-sm">${isPractice ? 'Switch Style / Fighter' : 'Switch Fighter'}</button>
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

  private renderOnlineLobbyOverlay(): void {
    const isHosting =
      this.net.role === 'host' && (this.net.status === 'creating' || this.net.status === 'waiting');
    const isJoining = this.net.role === 'guest' && this.net.status === 'joining';
    const hasErr =
      this.net.status === 'error' || this.net.status === 'disconnected' || Boolean(this.onlineNotice);
    const statusText = this.onlineNotice || this.net.statusDetail;
    const inviteFirst = !isHosting && this.onlineJoinCode.length >= 3;
    const canShare = typeof navigator.share === 'function';

    const sizeButtonsHtml = ([2, 3, 4] as OnlineMaxPlayers[])
      .map(
        (n) =>
          `<button type="button" class="online-opt-btn ${this.onlineMaxPlayers === n ? 'selected' : ''}" data-max-players="${n}">${n} Players</button>`,
      )
      .join('');

    const rotButtonsHtml = (
      [
        ['king', '👑 King of the Ring', 'Winner stays on; next waiting challenger steps into the ring!'],
        ['rotate', '🔄 Tournament Rotate', 'Everyone rotates turns evenly after every bout!'],
      ] as const
    )
      .map(
        ([mode, label, title]) =>
          `<button type="button" class="online-opt-btn ${this.onlineRotationMode === mode ? 'selected' : ''}" data-rotation-mode="${mode}" title="${title}">${label}</button>`,
      )
      .join('');

    this.overlay.innerHTML = `
      <div class="panel online-lobby-panel">
        <div class="panel-header">
          <h2 class="panel-title">🌐 ONLINE 2–4P — ROOM CODE LOBBY</h2>
          <button id="btn-online-back" class="btn btn-sm">Back</button>
        </div>

        <div class="online-lobby-grid ${inviteFirst ? 'invite-mode' : ''}">
          <div class="online-card online-card-host">
            <h3>1. Host a 2–4P Room</h3>
            <div class="online-opt-group">
              <span class="online-opt-lbl">Room Size:</span>
              <div class="online-opt-row">${sizeButtonsHtml}</div>
            </div>
            ${
              this.onlineMaxPlayers > 2
                ? `
                  <div class="online-opt-group">
                    <span class="online-opt-lbl">Queue Format:</span>
                    <div class="online-opt-row">${rotButtonsHtml}</div>
                  </div>
                `
                : ''
            }
            <div class="online-opt-group">
              <span class="online-opt-lbl">Room Rules:</span>
              <div class="online-opt-row">
                <button
                  type="button"
                  id="btn-lobby-unique"
                  class="online-opt-btn ${this.noDuplicateBots ? 'selected-unique' : ''}"
                  title="When ON, no two players in the room can pick the same bot"
                >
                  🚫 ${this.noDuplicateBots ? 'No Same Bot: ON' : 'Same Bot: Allowed'}
                </button>
              </div>
            </div>
            ${
              isHosting
                ? `
                  <p>Keep this tab open and share this code or link (starts when P2 joins; P3 &amp; P4 can join anytime!):</p>
                  <div class="room-code-box">${this.net.roomCode}</div>
                  <div class="cta-row">
                    ${
                      canShare
                        ? `<button id="btn-share-invite" class="btn btn-teal btn-sm">Share Link</button>`
                        : ''
                    }
                    <button id="btn-copy-invite" class="btn btn-amber btn-sm">
                      ${this.onlineCopyFeedback ? '✓ Link Copied!' : 'Copy Invite Link'}
                    </button>
                    <button id="btn-new-room" class="btn btn-sm">New Code</button>
                  </div>
                `
                : `
                  <p>Create a private 4-letter WebRTC room for <strong>2, 3, or 4 players</strong>. Extra players watch live &amp; rotate into the ring next!</p>
                  <button id="btn-create-room" class="btn btn-teal">Create ${this.onlineMaxPlayers}P Online Room</button>
                `
            }
          </div>

          <div class="online-card online-card-join">
            <h3>2. Join a Friend</h3>
            <p>Enter your friend's 4-letter room code (or paste their invite link):</p>
            <input
              id="input-room-code"
              class="room-code-input"
              type="text"
              maxlength="120"
              placeholder="CODE"
              value="${this.onlineJoinCode}"
              autocomplete="off"
              spellcheck="false"
            />
            <button id="btn-join-room" class="btn btn-orange" ${isJoining ? 'disabled' : ''}>
              ${isJoining ? `Joining ${this.net.roomCode}...` : 'Join Room →'}
            </button>
            <button
              id="btn-join-relay"
              class="btn btn-sm"
              ${isJoining ? 'disabled' : ''}
              title="Skip direct WebRTC and connect immediately through the Cloud Relay (best for school Wi-Fi or 5G)"
            >
              ☁️ Join via Cloud Relay (School Wi-Fi / 5G)
            </button>
          </div>
        </div>

        ${
          statusText
            ? `<div class="online-status-bar ${hasErr ? 'err' : ''}">${statusText}</div>`
            : `<div class="online-status-bar">Active fighters always box from the <strong>Left (Blue)</strong> corner with 1P controls—auto-switches to Cloud Relay if Wi-Fi/5G blocks direct P2P!</div>`
        }
      </div>
    `;

    document.getElementById('btn-online-back')!.addEventListener('click', () => {
      sound.playUiClick();
      this.goToTitle();
    });

    document.querySelectorAll<HTMLButtonElement>('[data-max-players]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const val = Number(btn.dataset.maxPlayers) as OnlineMaxPlayers;
        if (val !== 2 && val !== 3 && val !== 4) return;
        sound.playUiClick();
        this.onlineMaxPlayers = val;
        this.net.setMaxPlayers(val);
        if (this.onlineRoom && this.net.role === 'host') {
          this.onlineRoom.maxPlayers = val;
        }
        this.updateOnlinePill();
        this.renderOverlay();
      });
    });

    document.querySelectorAll<HTMLButtonElement>('[data-rotation-mode]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const val = btn.dataset.rotationMode as OnlineRotationMode;
        if (val !== 'king' && val !== 'rotate') return;
        sound.playUiClick();
        this.onlineRotationMode = val;
        if (this.onlineRoom && this.net.role === 'host') {
          this.onlineRoom.rotationMode = val;
        }
        this.renderOverlay();
      });
    });

    document.getElementById('btn-lobby-unique')?.addEventListener('click', () => {
      sound.playUiClick();
      this.noDuplicateBots = !this.noDuplicateBots;
      if (this.onlineRoom && this.net.role === 'host') {
        this.onlineRoom.noDuplicateBots = this.noDuplicateBots;
      }
      this.renderOverlay();
    });

    document.getElementById('btn-create-room')?.addEventListener('click', () => {
      sound.unlock();
      sound.playUiConfirm();
      this.onlineNotice = '';
      this.onlineCopyFeedback = false;
      this.initHostOnlineRoom();
      this.net.hostRoom(this.onlineMaxPlayers);
    });

    document.getElementById('btn-new-room')?.addEventListener('click', () => {
      sound.playUiClick();
      this.onlineNotice = '';
      this.onlineCopyFeedback = false;
      this.initHostOnlineRoom();
      this.net.hostRoom(this.onlineMaxPlayers);
    });

    document.getElementById('btn-share-invite')?.addEventListener('click', () => {
      sound.playUiClick();
      const inviteUrl = buildInviteUrl(this.net.roomCode);
      navigator
        .share?.({
          title: `Weird Guy Boxing — Online ${this.onlineMaxPlayers}P`,
          text: `Join my ${this.onlineMaxPlayers}P Weird Guy Boxing room! Code: ${this.net.roomCode}`,
          url: inviteUrl,
        })
        .catch(() => {});
    });

    document.getElementById('btn-copy-invite')?.addEventListener('click', () => {
      sound.playUiClick();
      this.copyOnlineInviteLink();
    });

    const inputEl = document.getElementById('input-room-code') as HTMLInputElement;
    inputEl.addEventListener('input', () => {
      this.onlineJoinCode = normalizeRoomCode(inputEl.value);
      inputEl.value = this.onlineJoinCode;
    });
    inputEl.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') {
        e.preventDefault();
        sound.unlock();
        sound.playUiConfirm();
        this.onlineNotice = '';
        this.net.joinRoom(this.onlineJoinCode);
      }
    });

    document.getElementById('btn-join-room')!.addEventListener('click', () => {
      sound.unlock();
      sound.playUiConfirm();
      this.onlineNotice = '';
      this.net.joinRoom(this.onlineJoinCode);
    });

    document.getElementById('btn-join-relay')?.addEventListener('click', () => {
      sound.unlock();
      sound.playUiConfirm();
      this.onlineNotice = '';
      this.net.joinRoom(this.onlineJoinCode, true);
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
          Master <strong>8 distinct hydraulic attacks</strong>—Jab, PSI-draining <strong>Body Hook</strong>, windup-breaking <strong>Piston Cross</strong>, dodge-catching <strong>Hydro-Sweep</strong>, Uppercut, armor-piercing <strong>Hammer Slam</strong>, <strong>3-Hit Piston Flurry</strong>, and <strong>Hydro-Super</strong>—to <strong>POP their head back!</strong>
        </p>
        <div class="cta-stack">
          <button id="btn-start-arcade" class="btn btn-primary">1P Arcade Circuit (3 Levels • ${ALL_BOT_IDS.length - 1} Bouts)</button>
          <button id="btn-start-practice" class="btn btn-purple">🥊 1P Style Practice (Spar vs AI Playstyles)</button>
          <button id="btn-start-versus" class="btn btn-orange">2P Local Versus (All ${ALL_BOT_IDS.length} Fighters &amp; 3 Arenas)</button>
          <button id="btn-start-online" class="btn btn-teal">🌐 Online 2–4P (King of the Ring / Room Code)</button>
          <div class="cta-row">
            <button id="btn-how-to-play" class="btn btn-amber btn-sm">Controls &amp; 8-Attack Guide</button>
            <a id="link-rankings" class="btn btn-rankings btn-sm" href="./rankings.html" target="_blank" rel="noopener noreferrer">📊 Rankings &amp; Matchups</a>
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
    document.getElementById('btn-start-practice')!.addEventListener('click', () => {
      this.openSelect('practice');
    });
    document.getElementById('btn-start-versus')!.addEventListener('click', () => {
      this.openSelect('versus');
    });
    document.getElementById('btn-start-online')!.addEventListener('click', () => {
      this.openOnlineLobby();
    });
    document.getElementById('btn-how-to-play')!.addEventListener('click', () => {
      sound.playUiClick();
      this.confirmResetChars = false;
      this.showHelpModal = true;
      this.renderOverlay();
    });
    document.getElementById('link-rankings')?.addEventListener('click', () => {
      sound.playUiClick();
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
            <div><strong>D</strong> (or →) — Fast <strong>Jab</strong> / <strong>3-Hit Flurry</strong> after Perfect Dodge, <strong>PARRY</strong>, or <strong>BAITED</strong> Dodge!</div>
            <div><strong>E</strong> (or Z) — Low <strong>Body Hook</strong> (bypasses Block &amp; drains PSI!)</div>
            <div><strong>R</strong> (or C) — <strong>Piston Cross</strong> (interrupts opponent windups for 1.5x!)</div>
            <div><strong>F</strong> (or V) — <strong>Hydro-Sweep</strong> (fresh arc <strong>catches Dodges (+35%)</strong>! Stopped by Block)</div>
            <div><strong>W</strong> (or ↑) — Heavy <strong>Uppercut</strong> / <strong>Hydro-Super</strong> at 100% PSI</div>
            <div><strong>Q</strong> (or X) — <strong>Hammer Slam</strong> • <strong>A</strong> Dodge • <strong>S</strong> Block / <strong>Parry</strong> / <strong>Feint</strong> • <strong>Esc / P</strong> Pause</div>
          </div>
          <div class="help-box">
            <h3>Player 2 — Orange Corner (2P Versus)</h3>
            <div><strong>← or J</strong> — Fast <strong>Jab</strong> / <strong>3-Hit Flurry</strong> (Dodge, Parry, or Bait!)</div>
            <div><strong>U or ,</strong> — Low <strong>Body Hook</strong> (bypasses Block &amp; drains PSI)</div>
            <div><strong>P or /</strong> — <strong>Piston Cross</strong> (interrupts opponent windups!)</div>
            <div><strong>; or N</strong> — <strong>Hydro-Sweep</strong> (fresh arc catches Dodges! Stopped by Block)</div>
            <div><strong>↑ or I</strong> — Heavy <strong>Uppercut / Hydro-Super</strong></div>
            <div><strong>O or .</strong> — <strong>Hammer Slam</strong> • <strong>→ / L</strong> Dodge • <strong>↓ / K</strong> Block / <strong>Parry</strong> / <strong>Feint</strong> • <strong>Esc</strong> Pause</div>
          </div>
          <div class="help-box">
            <h3>⚡ Tactical Counters &amp; 5 Bot Classes</h3>
            <div><strong>Body Hook</strong> beats Block, fresh <strong>Hydro-Sweep</strong> catches Dodges, <strong>Cross</strong> interrupts windups, and <strong>Hammer</strong> cracks guard! <strong>FEINT</strong> (Block mid-windup) to <strong>BAIT</strong> dodges into a Lock-On Flurry on any bot! 3+ rapid swings trigger <strong>Overheat</strong>—mix moves instead!</div>
          </div>
          <div class="help-box">
            <h3>🏆 5 Fighter Classes • 20 Bots • 6-Pop TKO</h3>
            <div><strong>💨 Acrobats</strong> (Dodge Flurry), <strong>🛡️ Shield Walls</strong> (0-Chip &amp; Hook-Parry Flurry), <strong>🎯 Snipers</strong> (Cross-Interrupt Flurry), <strong>⚡ Blitzers</strong> (Mix-Up Surge &amp; Sweep-Catch Flurry), <strong>🔨 Crushers</strong> (Heavy Armor &amp; Undodgeable Smash). First to <strong>${HEAD_POPS_FOR_TKO} Head-Pops (TKO)</strong> wins!</div>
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
    if (this.mode === 'online' || this.mode === 'versus' || this.mode === 'practice') {
      this.renderMultiplayerSmashSelectOverlay();
      return;
    }

    const savedBoutIdx = this.circuit?.currentBoutIndex ?? this.stats.activeBoutIndex;
    const clearedCount = this.circuit?.completedBouts.length ?? this.stats.defeatedBouts.length;
    const arcadeCtaLabel =
      clearedCount > 0 || savedBoutIdx > 0
        ? `CONTINUE CIRCUIT (BOUT ${savedBoutIdx + 1}/${ALL_BOT_IDS.length - 1}) →`
        : 'VIEW 3-LEVEL CIRCUIT LADDER →';

    this.overlay.innerHTML = `
      <div class="panel select-panel">
        <div class="panel-header">
          <h2 class="panel-title">1P ARCADE — PICK FIGHTER &amp; SWAP HEAD</h2>
          <button id="btn-back-title" class="btn btn-sm">${this.circuit ? 'Back to Ladder' : 'Back'}</button>
        </div>

        <div class="select-scroll-body">
          <div class="select-grid">
            ${this.buildFighterPickerHtml(0, false, false, 0)}
          </div>
        </div>

        <div class="select-footer">
          <div class="cta-row">
            <button id="btn-confirm-select" class="btn btn-primary">${arcadeCtaLabel}</button>
            ${
              this.stats.unlockedBots.length > 2
                ? `<button id="btn-select-reset-chars" class="btn btn-sm ${this.confirmResetChars ? 'btn-danger' : ''}" title="Lock unlocked bots back to the 2 starter bots">${this.confirmResetChars ? 'Confirm Reset Characters?' : 'Reset Characters'}</button>`
                : ''
            }
          </div>
        </div>
      </div>
    `;

    document.getElementById('btn-back-title')!.addEventListener('click', () => {
      sound.playUiClick();
      this.confirmResetChars = false;
      if (this.circuit) {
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

    this.wireFighterPickerEvents(0, false, false, 1);
  }

  private renderScoutTierPillHtml(botId: BotId, compact = false): string {
    const scout = BOT_SCOUT_SUMMARY[botId];
    const best = PRACTICE_STYLE_INFO[scout.bestStyle];
    const tierCls =
      scout.tier === 'S+'
        ? 'tier-sp'
        : scout.tier === 'A'
          ? 'tier-a'
          : scout.tier === 'B'
            ? 'tier-b'
            : scout.tier === 'C'
              ? 'tier-c'
              : 'tier-d';
    const tip = `${scout.tier} Tier • Power Score ${scout.compElo} Pro / ${scout.intermElo} Everyday • Best Synergy: ${best.emoji} ${best.name}`;
    return `<span class="scout-tier-pill ${tierCls}" title="${tip}">${scout.tier}${compact ? '' : ` • ${scout.compElo}`}</span>`;
  }

  private renderArchetypePillHtml(botId: BotId, compact = false): string {
    const arch = getBotArchetype(botId);
    const meta = ARCHETYPE_META[arch];
    const tip = `${meta.name} (${meta.perkName}): ${meta.summary} Tradeoff: ${meta.tradeoff}`.replace(/"/g, '&quot;');
    return `<span class="arch-pill arch-${arch}${compact ? ' compact' : ''}" title="${tip}">${meta.emoji} ${compact ? meta.shortName : meta.name}</span>`;
  }

  private renderSmashMatchupOddsHtml(opts: {
    leftBotId: BotId;
    rightBotId: BotId;
    leftLabel: string;
    rightLabel: string;
    hiddenBlind: boolean;
    isPractice: boolean;
  }): string {
    if (opts.hiddenBlind) {
      return `<div class="smash-odds-strip blind">🕶 BLIND PICK — Matchup odds reveal once both corners lock in!</div>`;
    }

    const palettes = getCornerPalettes(this.mode);
    const leftName = SHORT_BOT_NAMES[opts.leftBotId];
    const rightName = SHORT_BOT_NAMES[opts.rightBotId];

    let leftPct: number;
    let subLeft = '';
    let subRight = '';

    if (opts.isPractice) {
      const fc = getPracticeMatchupForecast(
        opts.leftBotId,
        opts.rightBotId,
        this.practiceStyle,
        this.practiceSkill,
      );
      leftPct = fc.playerWinPct;
      const rec = PRACTICE_STYLE_INFO[fc.recommendedStyle];
      subLeft = `vs ${this.getPracticeShortBadgeText()}`;
      subRight = `💡 Best Counter: ${rec.emoji} ${rec.shortName} (${fc.recommendedStyleWinPct}%)`;
    } else {
      leftPct = getBotMatchupOdds(opts.leftBotId, opts.rightBotId, 'everyday');
      const proPct = getBotMatchupOdds(opts.leftBotId, opts.rightBotId, 'pro');
      const leftBest = PRACTICE_STYLE_INFO[BOT_SCOUT_SUMMARY[opts.leftBotId].bestStyle];
      const rightBest = PRACTICE_STYLE_INFO[BOT_SCOUT_SUMMARY[opts.rightBotId].bestStyle];
      subLeft = `Best: ${leftBest.emoji} ${leftBest.shortName} • Pro: ${proPct}%`;
      subRight = `Best: ${rightBest.emoji} ${rightBest.shortName}`;
    }

    const rightPct = 100 - leftPct;
    let verdictText = '⚖️ EVEN FIGHT!';
    let verdictCls = '';
    if (opts.leftBotId === opts.rightBotId && !opts.isPractice) {
      verdictText = '🪞 MIRROR 50/50';
    } else if (opts.isPractice) {
      if (leftPct >= 68) {
        verdictText = '🔥 FAVORED!';
        verdictCls = 'favored';
      } else if (leftPct <= 30) {
        verdictText = '🏆 GIANT SLAYER!';
        verdictCls = 'upset';
      } else if (leftPct <= 42) {
        verdictText = '⚡ UNDERDOG!';
        verdictCls = 'upset';
      }
    } else {
      if (leftPct >= 65) {
        verdictText = `🔥 ${opts.leftLabel} EDGE`;
        verdictCls = 'favored';
      } else if (rightPct >= 65) {
        verdictText = `🔥 ${opts.rightLabel} EDGE`;
        verdictCls = 'upset';
      }
    }

    const leftOut10 = (leftPct / 10).toFixed(1).replace(/\.0$/, '');
    const rightOut10 = (rightPct / 10).toFixed(1).replace(/\.0$/, '');

    return `
      <div class="smash-odds-strip" title="Simulated matchup odds: ${leftName} wins ~${leftOut10}/10 (${leftPct}%) vs ${rightName} ~${rightOut10}/10 (${rightPct}%)">
        <div class="smash-odds-head">
          <span class="smash-odds-side" style="color:${palettes[0].primaryDark};">${opts.leftLabel}: ${leftPct}%</span>
          <span class="smash-odds-verdict ${verdictCls}">${verdictText}</span>
          <span class="smash-odds-side" style="color:${palettes[1].primaryDark};">${opts.rightLabel}: ${rightPct}%</span>
        </div>
        <div class="smash-odds-track">
          <div class="smash-odds-fill" style="width:${leftPct}%; background:${palettes[0].primary};"></div>
          <div class="smash-odds-fill" style="width:${rightPct}%; background:${palettes[1].primary};"></div>
        </div>
        <div class="smash-odds-sub">
          <span>${subLeft}</span>
          <span>${subRight}</span>
        </div>
      </div>
    `;
  }

  private renderMultiplayerSmashSelectOverlay(): void {
    const isOnline = this.mode === 'online';
    const isPractice = this.mode === 'practice';
    const isHost = !isOnline || this.net.role === 'host';
    const isGuest = isOnline && this.net.role === 'guest';
    const myActiveSide = isOnline ? this.getMyOnlineActiveSide() : null;
    const isSpectator = isOnline && this.isOnlineSpectating();
    const activeSlots = isOnline ? this.getOnlineActiveSlots() : null;
    const mySlot = isOnline ? this.getMyOnlineSlot() : null;

    const leftSide: 0 | 1 = isOnline && myActiveSide === 1 ? 1 : 0;
    const rightSide: 0 | 1 = isOnline && myActiveSide === 1 ? 0 : 1;
    const leftSlot = activeSlots ? activeSlots[leftSide] : null;
    const rightSlot = activeSlots ? activeSlots[rightSide] : null;

    const leftChassisId = leftSlot ? leftSlot.chassis : leftSide === 0 ? this.p1Chassis : this.p2Chassis;
    const leftHeadId = leftSlot ? leftSlot.head : leftSide === 0 ? this.p1Head : this.p2Head;
    const rightChassisId = rightSlot ? rightSlot.chassis : rightSide === 0 ? this.p1Chassis : this.p2Chassis;
    const rightHeadId = rightSlot ? rightSlot.head : rightSide === 0 ? this.p1Head : this.p2Head;

    const leftReady = !isPractice && (leftSlot ? leftSlot.ready : leftSide === 0 ? this.p1Ready : this.p2Ready);
    const rightReady = !isPractice && (rightSlot ? rightSlot.ready : rightSide === 0 ? this.p1Ready : this.p2Ready);
    const bothReady = !isPractice && leftReady && rightReady;
    const hideOpp = isOnline && !isSpectator && this.blindPick && !bothReady;

    const bounced = this.lastBouncedSide;
    this.lastBouncedSide = null;

    const leftBot = BOT_ROSTER[leftChassisId];
    const rightBot = BOT_ROSTER[rightChassisId];

    const leftCornerTitle = isPractice
      ? '★ YOU'
      : isOnline
        ? isSpectator
          ? (leftSlot?.name ?? 'P1')
          : `★ YOU (${leftSlot?.name ?? 'P1'})`
        : 'P1';
    const oppCornerTitle = isPractice
      ? 'CPU'
      : isOnline
        ? (rightSlot?.name ?? (isGuest ? 'HOST' : 'FRIEND'))
        : 'P2';
    const leftTokenLabel = isPractice
      ? 'YOU'
      : isOnline
        ? isSpectator
          ? (leftSlot?.name ?? 'P1')
          : 'YOU'
        : 'P1';
    const rightTokenLabel = isPractice
      ? 'CPU'
      : isOnline
        ? (rightSlot?.name ?? 'OPP')
        : 'P2';

    const rosterTilesHtml = ALL_BOT_IDS.map((id) => {
      const bot = BOT_ROSTER[id];
      const boss = this.isBossBot(id);
      const lockedPractice = isPractice && !this.stats.unlockedBots.includes(id);
      const takenByOwner =
        isOnline && this.noDuplicateBots ? this.getTakenBotOwnerInOnlineRoom(id) : null;
      const showTaken =
        takenByOwner !== null && !(hideOpp && takenByOwner.id === rightSlot?.id);
      const disabled =
        lockedPractice || (!isPractice && !this.bossesAllowed && boss) || showTaken;
      const isLeft = leftChassisId === id;
      const isRight = !hideOpp && rightChassisId === id;
      const isSpecPick = isSpectator && mySlot?.chassis === id;
      const isMirror = isLeft && isRight;
      const showTakenSpecToken = showTaken && !isLeft && !isRight && takenByOwner !== null;
      const stateCls = isSpecPick
        ? 'pick-spectator'
        : isMirror
          ? 'pick-mirror'
          : isLeft
            ? 'pick-blue'
            : isRight
              ? 'pick-orange'
              : boss && !disabled
                ? 'boss-tile'
                : '';
      const bossMark = showTaken
        ? '<span class="smash-boss-mark" aria-hidden="true">🚫</span>'
        : disabled
          ? '<span class="smash-boss-mark" aria-hidden="true">🔒</span>'
          : boss
            ? `<span class="smash-boss-mark" aria-hidden="true">${id === 'weird-guy-mech' ? '⚡' : '👑'}</span>`
            : '';
      const tileTitle = lockedPractice
        ? `${bot.name} — Beat in Arcade Circuit to unlock!`
        : showTaken && takenByOwner
          ? `${bot.name} — Taken by ${takenByOwner.name} (No Same Bot is ON)`
          : disabled
            ? `${bot.name} (Disabled in Fair Play)`
            : bot.name;
      return `
        <button
          type="button"
          class="smash-portrait-tile ${stateCls} ${showTaken ? 'is-taken' : disabled ? 'is-locked' : ''}"
          data-bot="${id}"
          title="${tileTitle}"
          ${disabled ? 'disabled' : ''}
        >
          ${isLeft ? `<span class="smash-token blue">${leftTokenLabel}</span>` : ''}
          ${isRight ? `<span class="smash-token orange">${rightTokenLabel}</span>` : ''}
          ${isSpecPick ? `<span class="smash-token spectator">YOU</span>` : ''}
          ${showTakenSpecToken ? `<span class="smash-token taken">${takenByOwner.name}</span>` : ''}
          ${bossMark}
          <canvas class="smash-tile-canvas" data-portrait-bot="${id}" width="72" height="72"></canvas>
          <span class="smash-tile-name">${SHORT_BOT_NAMES[id]}</span>
        </button>
      `;
    }).join('');

    const arenaShortLabel = (aid: ArenaId): string =>
      aid === 'workbench' ? 'Garage' : aid === 'breakroom' ? 'Breakroom' : 'Hydro-Lab';

    const selectedArenaDisplay = this.randomArena
      ? 'Random Arena 🎲'
      : ARENAS[this.selectedArena].name;

    const arenaControlsHtml = isGuest
      ? `
          <div class="smash-arena-strip">
            <span class="smash-arena-label">Arena:</span>
            <span class="arena-selected-pill">${this.randomArena ? '🎲 Random' : arenaShortLabel(this.selectedArena)}</span>
          </div>
        `
      : `
          <div class="smash-arena-strip">
            <span class="smash-arena-label">Arena:</span>
            ${ALL_ARENA_IDS.map(
              (aid) =>
                `<button type="button" class="smash-arena-btn ${!this.randomArena && aid === this.selectedArena ? 'selected' : ''}" data-arena="${aid}">${arenaShortLabel(aid)}</button>`,
            ).join('')}
            <button type="button" class="smash-arena-btn ${this.randomArena ? 'selected' : ''}" data-arena="random" title="Random Arena">🎲</button>
          </div>
        `;

    const gridHint = isPractice
      ? `Picking: ${this.localActiveSide === 0 ? '★ YOU (WASD)' : '🤖 CPU (Arrows)'} • Unlocked Bots`
      : isOnline
        ? isSpectator
          ? `👁 Spectating • Tap any bot to pre-pick for your turn!`
          : this.blindPick
            ? 'Blind ON — hidden until both lock in'
            : `YOU = Blue • ${oppCornerTitle} = Orange`
        : `Cursor: ${this.localActiveSide === 0 ? 'P1 (WASD)' : 'P2 (Arrows)'}`;

    // 2-4P Online Room Queue & Standings Bar (shows active fighters, waiting queue, wins/streaks, + quick invite!)
    let onlineQueueBarHtml = '';
    if (isOnline && this.onlineRoom) {
      const room = this.onlineRoom;
      const activeIds = new Set(room.activePair ?? []);
      let waitRank = 0;
      const pills = room.players
        .map((p) => {
          const isMe = p.id === this.myOnlineId;
          const isBlue = room.activePair?.[0] === p.id;
          const isOrange = room.activePair?.[1] === p.id;
          const isWaiting = !activeIds.has(p.id);
          if (isWaiting) waitRank += 1;
          const roleIcon = isBlue ? '🔵' : isOrange ? '🟠' : waitRank === 1 ? '🔥 NEXT:' : `⏳ #${waitRank}:`;
          const streakStr = p.streak >= 2 ? ` 🔥${p.streak}` : '';
          const winsStr = p.wins > 0 ? ` • ${p.wins}W${streakStr}` : '';
          const botTag = isWaiting ? ` (${SHORT_BOT_NAMES[p.chassis]})` : '';
          const cls = isBlue ? 'active-blue' : isOrange ? 'active-orange' : 'waiting';
          return `<span class="online-queue-pill ${cls} ${isMe ? 'is-me' : ''}">${roleIcon} ${p.name}${isMe ? ' (YOU)' : ''}${botTag}${winsStr}</span>`;
        })
        .join('');
      const openSlots = room.maxPlayers - room.players.length;
      const rotLabel = room.rotationMode === 'king' ? '👑 King' : '🔄 Rotate';
      onlineQueueBarHtml = `
        <div class="online-queue-bar">
          <div class="online-queue-pills">${pills}</div>
          <div class="online-queue-actions">
            ${
              room.maxPlayers > 2
                ? `<button type="button" id="btn-toggle-rotation" class="smash-rule-pill" ${isGuest ? 'disabled' : ''} title="${isGuest ? 'Host controls Queue Format' : 'Toggle King of the Ring (Winner Stays) vs Fair Tournament Rotation'}">${rotLabel}</button>`
                : ''
            }
            ${
              openSlots > 0
                ? `<button type="button" id="btn-select-copy-invite" class="smash-rule-pill active-invite" title="Copy invite link so up to ${room.maxPlayers} friends can join room ${room.roomCode}">${this.onlineCopyFeedback ? '✓ Copied!' : `📋 Invite (${room.players.length}/${room.maxPlayers})`}</button>`
                : `<span class="online-full-tag">✓ ${room.players.length}/${room.maxPlayers} FULL</span>`
            }
          </div>
        </div>
      `;
    }

    const activeStyleInfo = PRACTICE_STYLE_INFO[this.practiceStyle];
    const isDefaultStyle = this.practiceStyle === 'default';
    const practiceBarHtml = isPractice
      ? `
          <div class="practice-config-bar">
            <div class="practice-picker-row">
              <div class="practice-pill-group" role="group" aria-label="CPU Playstyle">
                <span class="practice-group-lbl">CPU Style:</span>
                ${PRACTICE_STYLE_ORDER.map((sid) => {
                  const info = PRACTICE_STYLE_INFO[sid];
                  const active = sid === this.practiceStyle;
                  return `<button type="button" class="practice-pill-btn practice-style-btn ${active ? 'selected' : ''}" data-practice-style="${sid}" aria-pressed="${active}" title="${info.blurb}">${info.emoji} ${info.name}</button>`;
                }).join('')}
              </div>
              <div class="practice-pill-group practice-skill-group" role="group" aria-label="CPU Skill Level">
                <span class="practice-group-lbl">Skill:</span>
                ${PRACTICE_SKILL_ORDER.map((sk) => {
                  const info = PRACTICE_SKILL_INFO[sk];
                  const active = !isDefaultStyle && sk === this.practiceSkill;
                  return `<button type="button" class="practice-pill-btn practice-skill-btn ${active ? 'selected-skill' : ''}" data-practice-skill="${sk}" aria-pressed="${active}" ${isDefaultStyle ? 'disabled' : ''} title="${isDefaultStyle ? 'Bot Default uses this bot’s built-in Arcade AI' : `${info.name} reflexes (${info.reactionMs}ms)`}">${info.emoji} ${info.name}</button>`;
                }).join('')}
              </div>
            </div>
            <div class="practice-tip-line">
              <span class="practice-tip-style"><strong>${activeStyleInfo.emoji} ${activeStyleInfo.name}:</strong> ${activeStyleInfo.blurb}</span>
              <span class="practice-tip-counter">💡 ${this.getPracticeCoachingTip(rightChassisId)}</span>
            </div>
          </div>
        `
      : '';

    const footerCtaHtml = bothReady
      ? `
          <div class="smash-ready-banner">
            <div class="smash-ready-banner-text">
              <div class="smash-ready-banner-title">🔥 READY TO FIGHT!</div>
              <div class="smash-ready-banner-sub">${leftSlot ? `${leftSlot.name}: ` : ''}${leftBot.name} (Blue) vs ${rightSlot ? `${rightSlot.name}: ` : ''}${rightBot.name} (Orange) • ${selectedArenaDisplay}</div>
            </div>
            <div class="smash-ready-banner-actions">
              ${
                !isSpectator
                  ? `<button type="button" id="btn-smash-unlock" class="btn btn-sm smash-banner-change">Change</button>`
                  : ''
              }
              ${
                isHost
                  ? `<button type="button" id="btn-confirm-select" class="btn btn-amber smash-ring-bell-btn">RING THE BELL! 🔔</button>`
                  : `<span class="smash-waiting-host-pill">WAITING FOR HOST 🔔</span>`
              }
            </div>
          </div>
        `
      : `
          <div class="smash-footer-bar">
            ${arenaControlsHtml}
            <div class="smash-footer-right">
              ${
                isOnline
                  ? isSpectator
                    ? `
                        <span class="smash-footer-hint">
                          👁 Spectating ${leftSlot?.name ?? 'P1'} vs ${rightSlot?.name ?? 'P2'} • Your Pre-Pick: <strong>${mySlot ? BOT_ROSTER[mySlot.chassis].name : 'Robo-Boxer'}</strong>
                        </span>
                        <span class="smash-waiting-host-pill">WAITING FOR FIGHTERS</span>
                      `
                    : `
                        <span class="smash-footer-hint">
                          ${
                            leftReady
                              ? `Locked in! Waiting for ${oppCornerTitle}...`
                              : rightReady
                                ? `${oppCornerTitle} READY ✓ — lock in!`
                                : 'Both active fighters lock in to start!'
                          }
                        </span>
                        <button type="button" id="btn-confirm-select" class="btn ${leftReady ? 'btn-green' : 'btn-primary'} smash-lock-btn">
                          ${leftReady ? '✓ LOCKED IN (CHANGE)' : rightReady ? 'LOCK IN &amp; FIGHT! ✓' : 'LOCK IN FIGHTER ✓'}
                        </button>
                      `
                  : isPractice
                    ? `
                        <span class="smash-footer-hint">3-Round Sparring • Space / Enter to start</span>
                        <button type="button" id="btn-confirm-select" class="btn btn-purple smash-lock-btn">
                          START PRACTICE! 🔔
                        </button>
                      `
                    : `
                        <span class="smash-footer-hint">Space / Enter to lock corners</span>
                        <button type="button" id="btn-confirm-select" class="btn btn-orange smash-lock-btn">
                          RING THE BELL! 🔔
                        </button>
                      `
              }
            </div>
          </div>
        `;

    this.overlay.innerHTML = `
      <div class="panel select-panel multiplayer-smash-panel ${isPractice ? 'practice-smash-panel' : ''}">
        <div class="smash-header">
          <div class="smash-header-left">
            <span class="smash-room-badge ${isPractice ? 'practice' : isOnline ? 'online' : 'versus'}">${isPractice ? '🥊 1P PRACTICE' : isOnline ? `ROOM ${this.net.roomCode}` : '2P VERSUS'}</span>
            <h2 class="panel-title smash-title">${isPractice ? 'STYLE PRACTICE' : 'FIGHTER SELECT'}</h2>
          </div>
          <div class="smash-header-controls">
            ${
              isPractice
                ? `<span class="smash-unlocked-pill" title="Unlock more fighters by beating them in 1P Arcade Circuit">🔓 ${this.stats.unlockedBots.length}/${ALL_BOT_IDS.length} Unlocked</span>`
                : `
                  ${
                    isOnline
                      ? `
                        <button type="button" id="btn-toggle-blind" class="smash-rule-pill ${this.blindPick ? 'active-blind' : ''}" ${isGuest ? 'disabled' : ''} title="${isGuest ? 'Host controls Blind Pick' : 'Hide opponent fighter until both players lock in'}">🕶 Blind: ${this.blindPick ? 'ON' : 'OFF'}</button>
                        <button type="button" id="btn-toggle-unique" class="smash-rule-pill ${this.noDuplicateBots ? 'active-unique' : ''}" ${isGuest ? 'disabled' : ''} title="${isGuest ? 'Host controls No Same Bot rule' : 'Prevent any two players from picking the same bot'}">🚫 ${this.noDuplicateBots ? 'No Same Bot: ON' : 'Same Bot: OK'}</button>
                      `
                      : ''
                  }
                  <button type="button" id="btn-toggle-bosses" class="smash-rule-pill ${this.bossesAllowed ? 'active-boss' : ''}" ${isGuest ? 'disabled' : ''} title="${isGuest ? 'Host controls Boss fighters' : 'Allow or ban Boss fighters (Weird Guy Mech, Pressure-King, Mega-Hydron)'}">👑 ${this.bossesAllowed ? 'Bosses: ON' : 'No Bosses'}</button>
                `
            }
            ${
              !isOnline
                ? `
                  <div class="smash-cursor-toggle" role="group" aria-label="Active click cursor">
                    <button type="button" id="btn-cursor-p1" class="smash-cursor-btn ${this.localActiveSide === 0 ? 'active-p1' : ''}">${isPractice ? '★ YOU' : 'P1'}</button>
                    <button type="button" id="btn-cursor-p2" class="smash-cursor-btn ${this.localActiveSide === 1 ? 'active-p2' : ''}">${isPractice ? '🤖 CPU' : 'P2'}</button>
                  </div>
                `
                : ''
            }
          </div>
          <button type="button" id="btn-back-title" class="btn btn-sm smash-leave-btn">${isOnline ? 'Leave' : 'Back'}</button>
        </div>

        <div class="smash-scroll-body">
          ${onlineQueueBarHtml}

          <div class="smash-wings-stage">
          <!-- LEFT WING: YOU / ACTIVE FIGHTER 0 (BLUE) -->
          ${this.buildSmashWingCardHtml({
            wing: 'left',
            side: leftSide,
            cornerLabel: leftCornerTitle,
            chassisId: leftChassisId,
            headId: leftHeadId,
            ready: leftReady,
            editableHead: !isSpectator,
            showLocalLock: !isOnline && !isPractice,
            hiddenBlind: false,
            bounced: bounced === 'left',
            activeMobileTab: this.mobileInspectTab === 'left',
            isFocusedLocal: !isOnline && this.localActiveSide === 0,
            statusLabel: isPractice ? 'PLAYER 1' : undefined,
          })}

          <!-- CENTER: SHARED 20-BOT PORTRAIT ROSTER + RANDOM + MOBILE DUAL TABS -->
          <div class="smash-center-col">
            <div class="smash-roster-meta">
              <span class="smash-roster-count">${isPractice ? `${this.stats.unlockedBots.length}/${ALL_BOT_IDS.length} UNLOCKED` : `${ALL_BOT_IDS.length} FIGHTERS`}</span>
              <span class="smash-roster-hint">${gridHint}</span>
            </div>
            <div class="smash-roster-grid">
              ${rosterTilesHtml}
              <button type="button" id="btn-random-mobile" class="smash-portrait-tile smash-random-tile-mobile" title="Random Fighter">
                <span class="smash-random-dice" aria-hidden="true">🎲</span>
              </button>
            </div>
            <button type="button" id="btn-random-fighter" class="smash-random-bar">
              <span>🎲</span>
              <span>${isPractice ? 'RANDOM UNLOCKED FIGHTER' : isSpectator ? 'RANDOM PRE-PICK FIGHTER' : 'RANDOM FIGHTER'}</span>
            </button>
            ${this.renderSmashMatchupOddsHtml({
              leftBotId: leftChassisId,
              rightBotId: rightChassisId,
              leftLabel: leftTokenLabel,
              rightLabel: rightTokenLabel,
              hiddenBlind: hideOpp,
              isPractice,
            })}

            <!-- Phone Portrait Dual Corner Switcher (Zero-scroll full opponent inspection!) -->
            <div class="smash-mobile-tabs" role="tablist" aria-label="Inspect Fighter Corner">
              <button
                type="button"
                id="smash-tab-left"
                role="tab"
                aria-selected="${this.mobileInspectTab === 'left'}"
                class="smash-mobile-tab blue"
              >
                <canvas id="smash-tab-canvas-left" class="smash-tab-canvas" width="56" height="56"></canvas>
                <span class="smash-tab-meta">
                  <span class="smash-tab-head">
                    <span class="smash-tab-corner blue">${leftCornerTitle}</span>
                    ${leftReady ? '<span class="smash-tab-check">✓</span>' : ''}
                  </span>
                  <span class="smash-tab-name">${leftBot.name}</span>
                </span>
              </button>
              <button
                type="button"
                id="smash-tab-right"
                role="tab"
                aria-selected="${this.mobileInspectTab === 'right'}"
                class="smash-mobile-tab orange"
              >
                ${
                  hideOpp
                    ? '<span class="smash-tab-blind-q" aria-hidden="true">?</span>'
                    : '<canvas id="smash-tab-canvas-right" class="smash-tab-canvas" width="56" height="56"></canvas>'
                }
                <span class="smash-tab-meta">
                  <span class="smash-tab-head">
                    <span class="smash-tab-corner orange">${oppCornerTitle}</span>
                    ${rightReady ? '<span class="smash-tab-check">✓</span>' : ''}
                  </span>
                  <span class="smash-tab-name">${hideOpp ? 'Secret Pick' : rightBot.name}</span>
                </span>
              </button>
            </div>
          </div>

          <!-- RIGHT WING: CPU / OPPONENT / ACTIVE FIGHTER 1 (ORANGE) -->
          ${this.buildSmashWingCardHtml({
            wing: 'right',
            side: rightSide,
            cornerLabel: oppCornerTitle,
            chassisId: rightChassisId,
            headId: rightHeadId,
            ready: rightReady,
            editableHead: !isOnline,
            showLocalLock: !isOnline && !isPractice,
            hiddenBlind: hideOpp,
            bounced: bounced === 'right',
            activeMobileTab: this.mobileInspectTab === 'right',
            isFocusedLocal: !isOnline && this.localActiveSide === 1,
            statusLabel: isPractice ? this.getPracticeShortBadgeText() : undefined,
          })}
          </div>

          ${practiceBarHtml}
        </div>

        <div class="smash-footer">
          ${footerCtaHtml}
        </div>
      </div>
    `;

    // Paint all 20 real-art bot portraits on the grid (once per render, super fast!)
    document.querySelectorAll<HTMLCanvasElement>('.smash-tile-canvas').forEach((c) => {
      const botId = c.dataset.portraitBot as BotId | undefined;
      const pctx = c.getContext('2d');
      if (botId && pctx) drawBotPortrait(pctx, botId);
    });

    const tabLeftCanvas = document.getElementById('smash-tab-canvas-left') as HTMLCanvasElement | null;
    if (tabLeftCanvas) {
      const ctx = tabLeftCanvas.getContext('2d');
      if (ctx) drawBotPortrait(ctx, leftChassisId);
    }
    const tabRightCanvas = document.getElementById('smash-tab-canvas-right') as HTMLCanvasElement | null;
    if (tabRightCanvas && !hideOpp) {
      const ctx = tabRightCanvas.getContext('2d');
      if (ctx) drawBotPortrait(ctx, rightChassisId);
    }

    // Register animated side-wing fighter previews (Green/Purple in Practice; Blue/Orange elsewhere!)
    const selectPalettes = getCornerPalettes(this.mode);
    const leftPreview = document.getElementById('smash-preview-left') as HTMLCanvasElement | null;
    if (leftPreview) {
      this.previewCanvases.push({
        canvas: leftPreview,
        chassis: leftChassisId,
        head: leftHeadId,
        facing: 1,
        palette: selectPalettes[0],
      });
    }
    const rightPreview = document.getElementById('smash-preview-right') as HTMLCanvasElement | null;
    if (rightPreview && !hideOpp) {
      this.previewCanvases.push({
        canvas: rightPreview,
        chassis: rightChassisId,
        head: rightHeadId,
        facing: -1,
        palette: selectPalettes[1],
      });
    }

    // Wire header actions
    document.getElementById('btn-back-title')!.addEventListener('click', () => {
      sound.playUiClick();
      this.goToTitle();
    });

    document.getElementById('btn-select-copy-invite')?.addEventListener('click', () => {
      sound.playUiClick();
      this.copyOnlineInviteLink();
    });

    if (isHost) {
      document.getElementById('btn-toggle-blind')?.addEventListener('click', () => {
        sound.playUiClick();
        this.blindPick = !this.blindPick;
        if (isOnline && this.onlineRoom) {
          this.onlineRoom.blindPick = this.blindPick;
          this.broadcastRoomState();
        }
        this.renderOverlay();
      });

      document.getElementById('btn-toggle-bosses')?.addEventListener('click', () => {
        sound.playUiClick();
        this.bossesAllowed = !this.bossesAllowed;
        if (isOnline && this.onlineRoom) {
          this.onlineRoom.bossesAllowed = this.bossesAllowed;
        }
        this.enforceBossRule();
        if (isOnline && this.onlineRoom) {
          this.broadcastRoomState();
        }
        this.renderOverlay();
      });

      document.getElementById('btn-toggle-unique')?.addEventListener('click', () => {
        if (!isOnline || !this.onlineRoom) return;
        sound.playUiClick();
        this.noDuplicateBots = !this.noDuplicateBots;
        this.onlineRoom.noDuplicateBots = this.noDuplicateBots;
        if (this.noDuplicateBots) {
          this.enforceOnlineUniqueBots();
        }
        this.broadcastRoomState();
        this.renderOverlay();
      });

      document.getElementById('btn-toggle-rotation')?.addEventListener('click', () => {
        if (!isOnline || !this.onlineRoom) return;
        sound.playUiClick();
        this.onlineRotationMode = this.onlineRoom.rotationMode === 'king' ? 'rotate' : 'king';
        this.onlineRoom.rotationMode = this.onlineRotationMode;
        this.broadcastRoomState();
        this.renderOverlay();
      });

      document.querySelectorAll<HTMLButtonElement>('.smash-arena-btn').forEach((btn) => {
        btn.addEventListener('click', () => {
          sound.playUiClick();
          const val = btn.dataset.arena;
          if (val === 'random') {
            this.randomArena = true;
          } else if (val) {
            this.randomArena = false;
            this.selectedArena = val as ArenaId;
            this.engine.state.arenaId = this.selectedArena;
          }
          if (isOnline && this.onlineRoom) {
            this.onlineRoom.randomArena = this.randomArena;
            this.onlineRoom.arenaId = this.selectedArena;
            this.broadcastRoomState();
          }
          this.renderOverlay();
        });
      });
    }

    if (isPractice) {
      document.querySelectorAll<HTMLButtonElement>('.practice-style-btn').forEach((btn) => {
        btn.addEventListener('click', () => {
          const sid = btn.dataset.practiceStyle as PracticeStyleId | undefined;
          if (!sid || sid === this.practiceStyle) return;
          sound.playUiClick();
          this.practiceStyle = sid;
          this.lastBouncedSide = 'right';
          this.renderOverlay();
        });
      });
      document.querySelectorAll<HTMLButtonElement>('.practice-skill-btn').forEach((btn) => {
        btn.addEventListener('click', () => {
          const sk = btn.dataset.practiceSkill as PracticeSkillId | undefined;
          if (!sk || sk === this.practiceSkill) return;
          sound.playUiClick();
          this.practiceSkill = sk;
          this.lastBouncedSide = 'right';
          this.renderOverlay();
        });
      });
    }

    if (!isOnline) {
      document.getElementById('btn-cursor-p1')?.addEventListener('click', () => {
        sound.playUiClick();
        this.localActiveSide = 0;
        this.mobileInspectTab = 'left';
        this.renderOverlay();
      });
      document.getElementById('btn-cursor-p2')?.addEventListener('click', () => {
        sound.playUiClick();
        this.localActiveSide = 1;
        this.mobileInspectTab = 'right';
        this.renderOverlay();
      });
      document.getElementById('smash-wing-left')?.addEventListener('click', (e) => {
        if ((e.target as HTMLElement).closest('button')) return;
        if (this.localActiveSide !== 0) {
          this.localActiveSide = 0;
          this.renderOverlay();
        }
      });
      document.getElementById('smash-wing-right')?.addEventListener('click', (e) => {
        if ((e.target as HTMLElement).closest('button')) return;
        if (this.localActiveSide !== 1) {
          this.localActiveSide = 1;
          this.renderOverlay();
        }
      });
    }

    // Wire shared portrait grid clicks (Spectators pre-pick their own fighter for their upcoming turn!)
    const activeTargetSide: 0 | 1 = isOnline ? leftSide : this.localActiveSide;
    document.querySelectorAll<HTMLButtonElement>('.smash-portrait-tile[data-bot]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const id = btn.dataset.bot as BotId;
        this.pickBotForSide(activeTargetSide, id);
      });
    });

    const triggerRandom = () => this.pickRandomBotForSide(activeTargetSide);
    document.getElementById('btn-random-fighter')?.addEventListener('click', triggerRandom);
    document.getElementById('btn-random-mobile')?.addEventListener('click', triggerRandom);

    // Wire Mobile Portrait dual switcher tabs
    document.getElementById('smash-tab-left')?.addEventListener('click', () => {
      sound.playUiClick();
      this.mobileInspectTab = 'left';
      if (!isOnline) this.localActiveSide = 0;
      this.renderOverlay();
    });
    document.getElementById('smash-tab-right')?.addEventListener('click', () => {
      sound.playUiClick();
      this.mobileInspectTab = 'right';
      if (!isOnline) this.localActiveSide = 1;
      this.renderOverlay();
    });

    // Wire Head Swappers
    document.getElementById('smash-head-prev-left')?.addEventListener('click', () => {
      this.cycleHeadForSide(leftSide, -1);
    });
    document.getElementById('smash-head-next-left')?.addEventListener('click', () => {
      this.cycleHeadForSide(leftSide, 1);
    });
    document.getElementById('smash-head-rand-left')?.addEventListener('click', () => {
      this.pickRandomHeadForSide(leftSide);
    });
    if (!isOnline) {
      document.getElementById('smash-head-prev-right')?.addEventListener('click', () => {
        this.cycleHeadForSide(rightSide, -1);
      });
      document.getElementById('smash-head-next-right')?.addEventListener('click', () => {
        this.cycleHeadForSide(rightSide, 1);
      });
      document.getElementById('smash-head-rand-right')?.addEventListener('click', () => {
        this.pickRandomHeadForSide(rightSide);
      });
      document.getElementById('btn-lock-wing-left')?.addEventListener('click', () => {
        this.toggleLocalOrOnlineLock(0);
      });
      document.getElementById('btn-lock-wing-right')?.addEventListener('click', () => {
        this.toggleLocalOrOnlineLock(1);
      });
    }

    // Wire footer CTA & Ready Banner actions
    document.getElementById('btn-smash-unlock')?.addEventListener('click', () => {
      sound.playUiClick();
      if (isOnline) {
        const slot = this.getMyOnlineSlot();
        if (slot) {
          slot.ready = false;
          this.syncLegacyFromOnlineRoom();
          this.sendMyOnlinePick();
        }
      } else {
        this.p1Ready = false;
        this.p2Ready = false;
      }
      this.renderOverlay();
    });

    document.getElementById('btn-confirm-select')?.addEventListener('click', () => {
      if (isOnline) {
        if (bothReady && isHost) {
          this.launchOnlineBoutAsHost();
        } else if (!isSpectator) {
          this.toggleLocalOrOnlineLock(leftSide);
        }
      } else {
        this.startSelectedMode();
      }
    });
  }

  private buildSmashWingCardHtml(opts: {
    wing: 'left' | 'right';
    side: 0 | 1;
    cornerLabel: string;
    chassisId: BotId;
    headId: BotId;
    ready: boolean;
    editableHead: boolean;
    showLocalLock: boolean;
    hiddenBlind: boolean;
    bounced: boolean;
    activeMobileTab: boolean;
    isFocusedLocal: boolean;
    statusLabel?: string;
  }): string {
    const bot = BOT_ROSTER[opts.chassisId];
    const head = BOT_ROSTER[opts.headId];
    const s = getEffectiveStats(opts.chassisId);
    const hpPct = Math.min(100, Math.round((s.maxHp / 195) * 100));
    const spdVal = Math.max(1, Math.min(10, Math.round(((230 - s.jabWindupMs) / 90) * 10)));
    const pwrVal = Math.max(1, Math.min(10, Math.round((s.uppercutDamage / 27) * 10)));

    const cornerCls = opts.wing === 'left' ? 'blue-corner' : 'orange-corner';
    const bounceCls = opts.bounced ? (opts.wing === 'left' ? 'punch-right' : 'punch-left') : '';
    const mobileHiddenCls = opts.activeMobileTab ? '' : 'mobile-hidden';
    const localFocusCls = opts.isFocusedLocal ? 'local-cursor-focus' : '';
    const headShort = SHORT_BOT_NAMES[opts.headId];
    const headSwapped = opts.headId !== opts.chassisId;

    const readyStamp = opts.ready
      ? `
          <div class="smash-ready-overlay" aria-hidden="true">
            <span class="smash-ready-stamp">READY ✓</span>
          </div>
        `
      : '';

    const blindBody = `
      <div class="smash-blind-body">
        <div class="smash-blind-q">?</div>
        <div class="smash-blind-title">SECRET FIGHTER</div>
        <p class="smash-blind-note">
          ${opts.ready ? 'Opponent is LOCKED IN! Lock in yours to reveal both corners!' : 'Blind Pick is ON — reveals once both players lock in!'}
        </p>
      </div>
    `;

    const visibleBody = `
      <div class="smash-wing-body">
        <div class="smash-wing-hero">
          <div class="smash-preview-box ${cornerCls}">
            <canvas id="smash-preview-${opts.wing}" class="smash-preview-canvas" width="160" height="154"></canvas>
          </div>
          <div class="smash-wing-title-wrap">
            <div class="smash-wing-name">${bot.name}</div>
            <div class="smash-wing-badges">
              ${this.renderArchetypePillHtml(opts.chassisId, true)}
              ${this.renderScoutTierPillHtml(opts.chassisId, true)}
            </div>
          </div>
        </div>

        <div class="smash-stat-bars">
          <div class="smash-stat-row">
            <span class="smash-stat-lbl">HP</span>
            <div class="smash-stat-track"><div class="smash-stat-fill hp" style="width:${hpPct}%"></div></div>
            <span class="smash-stat-num">${s.maxHp}</span>
          </div>
          <div class="smash-stat-row">
            <span class="smash-stat-lbl">SPD</span>
            <div class="smash-stat-track"><div class="smash-stat-fill spd" style="width:${spdVal * 10}%"></div></div>
            <span class="smash-stat-num">${spdVal}</span>
          </div>
          <div class="smash-stat-row">
            <span class="smash-stat-lbl">PWR</span>
            <div class="smash-stat-track"><div class="smash-stat-fill pwr" style="width:${pwrVal * 10}%"></div></div>
            <span class="smash-stat-num">${pwrVal}</span>
          </div>
        </div>

        <div class="smash-traits">
          <div class="smash-trait-line strong" title="Strong vs ${bot.trait.strongAgainst}">🛡 ${bot.trait.strongAgainst}</div>
          <div class="smash-trait-line weak" title="Weak vs ${bot.trait.weakAgainst}">⚡ ${bot.trait.weakAgainst}</div>
        </div>

        <p class="smash-wing-desc">${bot.trait.description}</p>
      </div>

      <div class="smash-wing-bottom">
        <div class="smash-head-bar" title="Head: ${head.name} (${head.headGagLabel})">
          ${
            opts.editableHead
              ? `<button type="button" id="smash-head-prev-${opts.wing}" class="smash-head-btn" aria-label="Previous head">◀</button>`
              : ''
          }
          <span class="smash-head-label">Head: ${headShort}${headSwapped ? '*' : ''}</span>
          ${
            opts.editableHead
              ? `
                <button type="button" id="smash-head-rand-${opts.wing}" class="smash-head-btn" title="Random Head" aria-label="Random head">🎲</button>
                <button type="button" id="smash-head-next-${opts.wing}" class="smash-head-btn" aria-label="Next head">▶</button>
              `
              : ''
          }
        </div>
        ${
          opts.showLocalLock
            ? `<button type="button" id="btn-lock-wing-${opts.wing}" class="btn btn-sm smash-wing-lock ${opts.ready ? 'btn-green' : opts.wing === 'left' ? 'btn-primary' : 'btn-orange'}">${opts.ready ? `✓ ${opts.cornerLabel} LOCKED` : `${opts.cornerLabel} LOCK IN ✓`}</button>`
            : ''
        }
      </div>
    `;

    const statusBadgeHtml = opts.statusLabel
      ? `<span class="ready-badge practice-style-chip">${opts.statusLabel}</span>`
      : `<span class="ready-badge ${opts.ready ? '' : 'waiting'}">${opts.ready ? 'READY ✓' : 'PICKING'}</span>`;

    return `
      <section
        id="smash-wing-${opts.wing}"
        class="picker-box ${cornerCls} smash-wing-card ${bounceCls} ${mobileHiddenCls} ${localFocusCls}"
        role="tabpanel"
        aria-labelledby="smash-tab-${opts.wing}"
      >
        ${readyStamp}
        <div class="smash-wing-head">
          <span class="corner-pill ${cornerCls}">${opts.cornerLabel}</span>
          ${statusBadgeHtml}
        </div>
        ${opts.hiddenBlind ? blindBody : visibleBody}
      </section>
    `;
  }

  private buildFighterPickerHtml(
    side: 0 | 1,
    allUnlocked: boolean,
    readOnly = false,
    visualCorner: 0 | 1 = side,
  ): string {
    const chassisId = side === 0 ? this.p1Chassis : this.p2Chassis;
    const headId = side === 0 ? this.p1Head : this.p2Head;
    const chassis = BOT_ROSTER[chassisId];
    const head = BOT_ROSTER[headId];
    const s = getEffectiveStats(chassisId);
    const isOnline = this.mode === 'online';

    const speedRating = Math.round(((230 - s.jabWindupMs) / 90) * 10);
    const powerRating = Math.round((s.uppercutDamage / 27) * 10);

    const chassisButtons = ALL_BOT_IDS.map((id) => {
      const bot = BOT_ROSTER[id];
      const unlocked = allUnlocked || this.stats.unlockedBots.includes(id);
      const selected = id === chassisId;
      const isMechBoss = id === 'weird-guy-mech';
      const isFinalBoss = id === 'mega-hydron';
      return `
        <button
          class="chassis-btn ${selected ? 'selected' : ''} ${!unlocked ? 'locked' : ''} ${isMechBoss ? 'boss-btn' : ''} ${isFinalBoss ? 'final-boss-btn' : ''}"
          data-side="${side}"
          data-chassis="${id}"
          ${!unlocked || readOnly ? 'disabled' : ''}
          ${!unlocked ? 'title="Defeat in Arcade Circuit to unlock!"' : ''}
        >
          ${unlocked ? (isFinalBoss ? '👑 Mega-Hydron' : isMechBoss ? '⚡ Weird Guy' : bot.name) : `🔒 ${bot.name}`}
        </button>
      `;
    }).join('');

    const cornerClass = visualCorner === 0 ? 'blue-corner' : 'orange-corner';
    const cornerTag = isOnline ? '★ YOU • BLUE' : visualCorner === 0 ? 'BLUE' : 'ORANGE';
    const rolePrefix = isOnline ? 'YOU' : side === 0 ? 'P1' : 'P2';

    const myReadyBadge =
      isOnline && this.net.role === 'guest' && this.p2Ready
        ? `<span class="ready-badge">READY ✓</span>`
        : '';

    const scout = BOT_SCOUT_SUMMARY[chassisId];
    const bestStyleInfo = PRACTICE_STYLE_INFO[scout.bestStyle];
    let arcadeNextOddsHtml = '';
    if (this.mode === 'arcade' && side === 0) {
      const bouts = getCircuitBouts(chassisId);
      const boutIdx = Math.max(
        0,
        Math.min(bouts.length - 1, this.circuit?.currentBoutIndex ?? this.stats.activeBoutIndex),
      );
      const nextOppId = bouts[boutIdx]?.opponentId;
      if (nextOppId) {
        const oppBot = BOT_ROSTER[nextOppId];
        const winPct = getBotMatchupOdds(chassisId, nextOppId, 'everyday');
        const oppPct = 100 - winPct;
        const verdict =
          winPct >= 68
            ? '🔥 FAVORED!'
            : winPct <= 30
              ? '🏆 GIANT SLAYER!'
              : winPct <= 42
                ? '⚡ UNDERDOG!'
                : '⚖️ EVEN FIGHT!';
        const vCls = winPct >= 68 ? 'favored' : winPct <= 42 ? 'upset' : '';
        arcadeNextOddsHtml = `
          <div class="arcade-odds-strip" title="Simulated matchup odds for your next Arcade Circuit bout">
            <div class="smash-odds-head">
              <span class="smash-odds-side" style="color:var(--blue-dark);">Next Bout #${boutIdx + 1}: ${winPct}%</span>
              <span class="smash-odds-verdict ${vCls}">${verdict}</span>
              <span class="smash-odds-side" style="color:var(--orange-dark);">vs ${oppBot.name}: ${oppPct}%</span>
            </div>
            <div class="smash-odds-track">
              <div class="smash-odds-fill" style="width:${winPct}%; background:var(--blue);"></div>
              <div class="smash-odds-fill" style="width:${oppPct}%; background:var(--orange);"></div>
            </div>
          </div>
        `;
      }
    }

    return `
      <div class="picker-box ${cornerClass} ${readOnly ? 'remote-readonly' : ''}">
        <div class="picker-top">
          <div class="preview-wrap">
            <canvas id="preview-canvas-${side}" class="preview-canvas" width="296" height="284"></canvas>
          </div>
          <div class="bot-meta">
            <div class="bot-name-row">
              <span class="bot-name">${rolePrefix}: ${chassis.name}</span>
              <span class="corner-pill ${cornerClass}">${cornerTag}</span>
              ${this.renderArchetypePillHtml(chassisId)}
              ${this.renderScoutTierPillHtml(chassisId)}
              <span class="scout-style-pill" title="Best synergy fighting style for ${chassis.name}">Best: ${bestStyleInfo.emoji} ${bestStyleInfo.shortName}</span>
              ${myReadyBadge}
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
            ${arcadeNextOddsHtml}
          </div>
        </div>

        <div class="chassis-list">${chassisButtons}</div>

        <div class="head-swapper">
          <button class="btn btn-sm" id="head-prev-${side}" aria-label="Previous Head" ${readOnly ? 'disabled' : ''}>◀</button>
          <div class="head-swap-info">
            <span class="head-swap-label">Interchangeable Head (${ALL_BOT_IDS.length} Heads)</span>
            <span class="head-swap-name">${head.name} Head ${headId !== chassisId ? '(SWAPPED!)' : '(Stock)'}</span>
            <span class="head-swap-gag">Pop Gag: ${head.headGagLabel}</span>
          </div>
          ${
            headId !== chassisId && !readOnly
              ? `<button class="btn btn-sm" id="head-reset-${side}" title="Reset to stock ${chassis.name} head">Stock</button>`
              : ''
          }
          <button class="btn btn-sm" id="head-next-${side}" aria-label="Next Head" ${readOnly ? 'disabled' : ''}>▶</button>
        </div>
      </div>
    `;
  }

  private wireFighterPickerEvents(
    side: 0 | 1,
    allUnlocked: boolean,
    readOnly = false,
    facing: 1 | -1 = side === 0 ? 1 : -1,
  ): void {
    const chassisId = side === 0 ? this.p1Chassis : this.p2Chassis;
    const headId = side === 0 ? this.p1Head : this.p2Head;
    const canvas = document.getElementById(`preview-canvas-${side}`) as HTMLCanvasElement;
    if (canvas) {
      this.previewCanvases.push({
        canvas,
        chassis: chassisId,
        head: headId,
        facing,
      });
    }

    if (readOnly) return;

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
            if (this.mode === 'online') this.p2Ready = false;
          }
          if (this.mode === 'online') this.sendOnlineSelectSync();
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
      if (this.mode === 'online') this.sendOnlineSelectSync();
      this.renderOverlay();
    };

    document.getElementById(`head-prev-${side}`)!.addEventListener('click', () => cycleHead(-1));
    document.getElementById(`head-next-${side}`)!.addEventListener('click', () => cycleHead(1));
    document.getElementById(`head-reset-${side}`)?.addEventListener('click', () => {
      sound.playHeadSwap();
      this.confirmResetChars = false;
      if (side === 0) this.p1Head = this.p1Chassis;
      else this.p2Head = this.p2Chassis;
      if (this.mode === 'online') this.sendOnlineSelectSync();
      this.renderOverlay();
    });
  }

  private renderLadderOverlay(): void {
    if (!this.circuit) return;
    const c = this.circuit;
    const maxUnlockedIdx = getMaxUnlockedBoutIndex(c.completedBouts, c.bouts.length);
    if (c.currentBoutIndex > maxUnlockedIdx) {
      c.currentBoutIndex = maxUnlockedIdx;
      this.stats = setActiveBout(this.stats, maxUnlockedIdx);
    }
    const currentBout = c.bouts[c.currentBoutIndex];
    const currentOpp = BOT_ROSTER[currentBout.opponentId];
    const currentArena = ARENAS[currentBout.arenaId];

    const nodesHtml = c.bouts
      .map((bout, idx) => {
        const bot = BOT_ROSTER[bout.opponentId];
        const isDone = c.completedBouts.includes(idx);
        const isLocked = idx > maxUnlockedIdx;
        const isCurrent = idx === c.currentBoutIndex;
        const isFinalBoss = bout.opponentId === 'mega-hydron';
        const status =
          `${isDone ? 'done' : ''} ${isLocked ? 'locked' : ''} ${isCurrent ? 'current' : ''} ${isFinalBoss ? 'final-boss-node' : ''}`.trim();
        const prevOppName = idx > 0 ? BOT_ROSTER[c.bouts[idx - 1].opponentId].name : '';
        const nodeTitle = isLocked
          ? `🔒 Beat Bout ${idx} (${prevOppName}) first to unlock!`
          : `Click to select Bout ${idx + 1}`;
        const prefix = isDone ? '✓ ' : isLocked ? '🔒 ' : '';
        return `
          <div class="ladder-node ${status}" data-bout-idx="${idx}" title="${nodeTitle}" ${isLocked ? 'aria-disabled="true"' : ''}>
            <span class="ladder-bout-num">${prefix}${bout.label}</span>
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
              ? `<button id="btn-ladder-reset-chars" class="btn btn-sm ${this.confirmResetChars ? 'btn-danger' : ''}" title="Lock unlocked bots back to the 2 starter bots and reset circuit to Bout 1">${this.confirmResetChars ? 'Confirm Reset Characters?' : 'Reset Characters'}</button>`
              : ''
          }
        </div>
      </div>
    `;

    document.querySelectorAll<HTMLElement>('.ladder-node').forEach((node) => {
      node.addEventListener('click', () => {
        const idx = Number(node.dataset.boutIdx);
        if (!Number.isNaN(idx) && this.circuit) {
          const allowedMax = getMaxUnlockedBoutIndex(
            this.circuit.completedBouts,
            this.circuit.bouts.length,
          );
          if (idx > allowedMax) return;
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
    const isOnline = this.mode === 'online';
    const isPractice = this.mode === 'practice';
    const myOnlineSide = this.getMyOnlineActiveSide();
    const isSpectating = this.isOnlineSpectating();
    const mirrorOnline = isOnline && myOnlineSide === 1;
    const leftIdx: 0 | 1 = mirrorOnline ? 1 : 0;
    const rightIdx: 0 | 1 = mirrorOnline ? 0 : 1;
    const leftFighter = s.fighters[leftIdx];
    const rightFighter = s.fighters[rightIdx];
    const p1 = BOT_ROSTER[leftFighter.chassisId];
    const p2 = BOT_ROSTER[rightFighter.chassisId];
    const arena = ARENAS[s.arenaId];
    const activeSlots = isOnline ? this.getOnlineActiveSlots() : null;
    const leftSlot = activeSlots ? activeSlots[leftIdx] : null;
    const rightSlot = activeSlots ? activeSlots[rightIdx] : null;
    const roomTag = this.onlineRoom
      ? `${this.onlineRoom.players.length}/${this.onlineRoom.maxPlayers}P`
      : '2P';

    const boutLabel = isPractice
      ? `🥊 STYLE PRACTICE • ${this.getPracticeBadgeText().toUpperCase()} • ${arena.name.toUpperCase()}`
      : isOnline
        ? `🌐 ONLINE ${roomTag} (ROOM ${this.net.roomCode}) • ${arena.name.toUpperCase()}`
        : this.mode === 'versus'
          ? `2P VERSUS • ${arena.name.toUpperCase()}`
          : `${arena.tierLabel} • ${arena.name.toUpperCase()}`;

    const p1CornerLabel = isPractice
      ? '★ YOU • LEFT GREEN'
      : isOnline
        ? isSpectating
          ? `${leftSlot?.name ?? 'P1'} • BLUE`
          : `★ YOU (${leftSlot?.name ?? 'P1'}) • LEFT BLUE`
        : 'LEFT CORNER • BLUE';
    const p2CornerLabel = isPractice
      ? `CPU (${this.getPracticeShortBadgeText()}) • PURPLE`
      : isOnline
        ? `${rightSlot?.name ?? 'OPP'} • RIGHT ORANGE`
        : 'RIGHT CORNER • ORANGE';
    const leftCornerCls = isPractice ? 'green-corner' : 'blue-corner';
    const rightCornerCls = isPractice ? 'purple-corner' : 'orange-corner';
    const introPalettes = getCornerPalettes(this.mode);
    const canRingBell = !isOnline || !isSpectating || this.net.role === 'host';
    const canSwitchFromIntro = !isOnline || this.net.role === 'host';

    this.overlay.innerHTML = `
      <div class="panel intro-panel">
        <div class="panel-header">
          <h2 class="panel-title">${boutLabel}</h2>
          <span class="kit-tag">First to ${HEAD_POPS_FOR_TKO} Head-Pops (TKO)</span>
        </div>

        <div class="vs-row">
          <div class="corner-card ${leftCornerCls}">
            <span class="corner-pill ${leftCornerCls}">${p1CornerLabel}</span>
            <div class="preview-wrap" style="width:128px;height:122px;">
              <canvas id="intro-canvas-0" class="preview-canvas" width="256" height="244"></canvas>
            </div>
            <div class="bot-name">${p1.name}</div>
            <div class="smash-wing-badges" style="margin-bottom:2px;">${this.renderArchetypePillHtml(leftFighter.chassisId, true)}</div>
            <div class="trait-pills" style="justify-content:center;">
              <span class="trait-pill strong">🛡 ${p1.trait.strongAgainst}</span>
              <span class="trait-pill weak">⚡ ${p1.trait.weakAgainst}</span>
            </div>
          </div>

          <div class="vs-badge">VS</div>

          <div class="corner-card ${rightCornerCls}">
            <span class="corner-pill ${rightCornerCls}">${p2CornerLabel}</span>
            <div class="preview-wrap" style="width:128px;height:122px;">
              <canvas id="intro-canvas-1" class="preview-canvas" width="256" height="244"></canvas>
            </div>
            <div class="bot-name">${p2.name}</div>
            <div class="smash-wing-badges" style="margin-bottom:2px;">${this.renderArchetypePillHtml(rightFighter.chassisId, true)}</div>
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
          isPractice
            ? `<div class="tip-box"><strong>PRACTICE COACHING TIP (${this.getPracticeBadgeText().toUpperCase()}):</strong> ${this.getPracticeCoachingTip(rightFighter.chassisId)}</div>`
            : this.mode === 'arcade'
              ? `<div class="tip-box"><strong>SCOUTING TIP:</strong> ${p2.cornerTip}</div>`
              : isOnline
                ? isSpectating
                  ? `<div class="tip-box">👁 <strong>SPECTATING RINGSIDE:</strong> ${leftSlot?.name ?? 'P1'} (${p1.name}) vs ${rightSlot?.name ?? 'P2'} (${p2.name})! Watch live — you'll rotate into the ring when this bout ends.</div>`
                  : `<div class="tip-box"><strong>YOUR CONTROLS (★ LEFT BLUE):</strong> A Dodge / S Block / D Jab / E Hook / R Cross / F Sweep / W Upper / Q Hammer (or Arrows + Z/C/V/X, or Touch Pad)</div>`
                : `<div class="tip-box"><strong>P1 (BLUE):</strong> A Dodge / S Block / D Jab / E Hook / R Cross / F Sweep / W Upper / Q Hammer &nbsp;•&nbsp; <strong>P2 (ORANGE):</strong> → Dodge / ↓ Block / ← Jab / U Hook / P Cross / ; Sweep / ↑ Upper / O Hammer</div>`
        }

        <div class="cta-row">
          ${
            canRingBell
              ? `<button id="btn-ring-bell" class="btn ${isPractice ? 'btn-purple' : 'btn-orange'}">${isOnline && isSpectating ? 'RING BELL FOR FIGHTERS! (SPACE)' : 'DING! DING! FIGHT! (SPACE)'}</button>`
              : `<span class="kit-tag">👁 Spectating ${leftSlot?.name ?? 'P1'} vs ${rightSlot?.name ?? 'P2'} — waiting for bell...</span>`
          }
          ${
            canSwitchFromIntro
              ? `<button id="btn-intro-switch" class="btn btn-amber">${isPractice ? 'Switch Style / Fighter' : 'Switch Fighter'}</button>`
              : ''
          }
        </div>
      </div>
    `;

    const c0 = document.getElementById('intro-canvas-0') as HTMLCanvasElement;
    const c1 = document.getElementById('intro-canvas-1') as HTMLCanvasElement;
    this.previewCanvases.push(
      {
        canvas: c0,
        chassis: leftFighter.chassisId,
        head: leftFighter.headId,
        facing: 1,
        palette: introPalettes[0],
      },
      {
        canvas: c1,
        chassis: rightFighter.chassisId,
        head: rightFighter.headId,
        facing: -1,
        palette: introPalettes[1],
      },
    );

    document.getElementById('btn-ring-bell')?.addEventListener('click', () => {
      this.requestBeginFightFromIntro();
    });
    document.getElementById('btn-intro-switch')?.addEventListener('click', () => {
      this.openSelect(this.mode);
    });
  }

  private renderRoundBreakOverlay(): void {
    const s = this.engine.state;
    const isOnline = this.mode === 'online';
    const isSpectating = this.isOnlineSpectating();
    const isPractice = this.mode === 'practice';
    const palettes = getCornerPalettes(this.mode);
    const mirrorOnline = isOnline && this.getMyOnlineActiveSide() === 1;
    const leftIdx: 0 | 1 = mirrorOnline ? 1 : 0;
    const rightIdx: 0 | 1 = mirrorOnline ? 0 : 1;
    const opp = BOT_ROSTER[s.fighters[rightIdx].chassisId];
    const goingSuddenDeath = s.round >= s.maxRounds;
    const banter = opp.betweenRoundQuotes[(s.round - 1) % opp.betweenRoundQuotes.length];
    const canResumeRound = !isOnline || !isSpectating || this.net.role === 'host';
    const styleCard = this.renderLiveStyleCardHtml(
      leftIdx,
      rightIdx,
      this.mode === 'versus' || isSpectating
        ? `Detected Styles After Round ${s.round}`
        : `Your Fighting Style (Round ${s.round})`,
    );

    const adviceText = goingSuddenDeath
      ? 'Sudden Death! Hydraulic pressure surges faster—one clean Head-Pop takes the match!'
      : styleCard.myDetected.hasEnoughData && !isSpectating
        ? styleCard.myDetected.coachTip
        : isPractice
          ? this.getPracticeCoachingTip(s.fighters[rightIdx].chassisId)
          : `Remember: ${opp.name} is Strong vs ${opp.trait.strongAgainst} and Weak vs ${opp.trait.weakAgainst}!`;

    this.overlay.innerHTML = `
      <div class="panel modal-panel">
        <h2 class="panel-title">
          ${goingSuddenDeath ? '⚡ TIED AFTER 3 ROUNDS! ⚡' : `END OF ROUND ${s.round}`}
        </h2>
        <div class="score-summary">
          <span class="score-pill" style="background:${palettes[0].primary};">${s.fighters[leftIdx].headPopsScored}</span>
          <span>–</span>
          <span class="score-pill" style="background:${palettes[1].primary};">${s.fighters[rightIdx].headPopsScored}</span>
        </div>
        <div class="quote-box"><strong>${opp.name}:</strong> "${banter}"</div>
        ${styleCard.html}
        <div class="tip-box">
          <strong>${isPractice && !goingSuddenDeath ? `COACH ADVICE (${this.getPracticeShortBadgeText()}):` : 'CORNER ADVICE:'}</strong> ${adviceText}
        </div>
        <div class="cta-row">
          ${
            canResumeRound
              ? `<button id="btn-next-round" class="btn btn-primary">${goingSuddenDeath ? 'START SUDDEN DEATH! (SPACE)' : `START ROUND ${s.round + 1} (SPACE)`}</button>`
              : `<span class="kit-tag">👁 Spectating — waiting for fighters to start ${goingSuddenDeath ? 'Sudden Death' : `Round ${s.round + 1}`}...</span>`
          }
        </div>
      </div>
    `;

    document.getElementById('btn-next-round')?.addEventListener('click', () => {
      this.requestResumeNextRound();
    });
  }

  private renderMatchOverOverlay(): void {
    const s = this.engine.state;
    const res = s.result!;
    const isArcade = this.mode === 'arcade';
    const isPractice = this.mode === 'practice';
    const isOnline = this.mode === 'online';
    const finishedPair = isOnline ? (this.lastOnlineMatchPair ?? this.onlineRoom?.activePair ?? null) : null;
    const finishedSlot0 = finishedPair ? this.getOnlinePlayer(finishedPair[0]) : null;
    const finishedSlot1 = finishedPair ? this.getOnlinePlayer(finishedPair[1]) : null;
    const myFinishedSide: 0 | 1 | null =
      isOnline && finishedPair
        ? finishedPair[0] === this.myOnlineId
          ? 0
          : finishedPair[1] === this.myOnlineId
            ? 1
            : null
        : isOnline
          ? this.net.role === 'guest'
            ? 1
            : 0
          : null;
    const mirrorOnline = isOnline && myFinishedSide === 1;
    const leftIdx: 0 | 1 = mirrorOnline ? 1 : 0;
    const rightIdx: 0 | 1 = mirrorOnline ? 0 : 1;
    const leftFinishedSlot = leftIdx === 0 ? finishedSlot0 : finishedSlot1;
    const rightFinishedSlot = rightIdx === 0 ? finishedSlot0 : finishedSlot1;
    const winnerSlot = res.winnerSide === 0 ? finishedSlot0 : finishedSlot1;
    const p1 = BOT_ROSTER[s.fighters[leftIdx].chassisId];
    const p2 = BOT_ROSTER[s.fighters[rightIdx].chassisId];
    const winner = BOT_ROSTER[s.fighters[res.winnerSide].chassisId];
    const p1Won = res.winnerSide === 0;
    const localOnlineWon = myFinishedSide !== null && res.winnerSide === myFinishedSide;
    const isMultiOnline = isOnline && !!this.onlineRoom && this.onlineRoom.players.length > 2;
    const nextOnlineSlots = isOnline ? this.getOnlineActiveSlots() : null;
    const isCircuitComplete =
      isArcade &&
      p1Won &&
      this.circuit !== null &&
      this.circuit.currentBoutIndex >= this.circuit.bouts.length - 1;

    const headline = isCircuitComplete
      ? '🏆 500-PSI WORLD LAB CHAMPION! 🏆'
      : isPractice
        ? p1Won
          ? `🥊 PRACTICE WIN BY ${res.method}!`
          : `PRACTICE DEFEAT BY ${res.method}`
        : isOnline
          ? myFinishedSide !== null
            ? localOnlineWon
              ? `🏆 YOU WIN BY ${res.method}!`
              : `DEFEATED BY ${res.method}`
            : `🏆 ${winnerSlot?.name ?? 'FIGHTER'} (${winner.name.toUpperCase()}) WINS BY ${res.method}!`
          : isArcade
            ? p1Won
              ? `VICTORY BY ${res.method}!`
              : `DEFEATED BY ${res.method}`
            : `PLAYER ${res.winnerSide + 1} (${winner.name.toUpperCase()}) WINS!`;

    const nextBoutInfo =
      this.circuit && this.circuit.currentBoutIndex + 1 < this.circuit.bouts.length
        ? this.circuit.bouts[this.circuit.currentBoutIndex + 1]
        : null;

    const newlyUnlocked = this.lastNewlyUnlockedBots;
    const unlockPrefix =
      newlyUnlocked.length > 1
        ? `🔓 Unlocked <strong>${newlyUnlocked.length} fighters</strong>: ${newlyUnlocked.map((id) => `<strong>${BOT_ROSTER[id].name}</strong>`).join(', ')}!`
        : newlyUnlocked.length === 1
          ? `🔓 <strong>${BOT_ROSTER[newlyUnlocked[0]].name}</strong> unlocked!`
          : `✅ <strong>${p2.name}</strong> defeated!`;
    const leftScore = res.scores[leftIdx];
    const rightScore = res.scores[rightIdx];
    const st0 = res.boutStats[leftIdx];
    const st1 = res.boutStats[rightIdx];
    const elapsedMs = Math.max(1000, res.elapsedSec * 1000);
    const detRight = detectPlaystyle(st1, elapsedMs, {
      oppBotId: s.fighters[leftIdx].chassisId,
    });
    const oppStyleHint =
      isPractice && this.practiceStyle !== 'default'
        ? this.practiceStyle
        : detRight.hasEnoughData
          ? detRight.primary
          : undefined;
    const detLeft = detectPlaystyle(st0, elapsedMs, {
      oppStyle: oppStyleHint,
      oppBotId: s.fighters[rightIdx].chassisId,
      isWin: res.winnerSide === leftIdx,
    });
    const skillLeft = rateMatchPerformance(st0, elapsedMs, {
      oppStats: st1,
      isWin: res.winnerSide === leftIdx,
      myHeadPops: leftScore,
      oppHeadPops: rightScore,
    });
    const skillRight = rateMatchPerformance(st1, elapsedMs, {
      oppStats: st0,
      isWin: res.winnerSide === rightIdx,
      myHeadPops: rightScore,
      oppHeadPops: leftScore,
    });

    const arcadeTipHtml = isPractice
      ? `<div class="tip-box match-over-tip">⭐ <strong>Grade ${skillLeft.grade} (${skillLeft.band.emoji} ${skillLeft.band.shortLabel} ${skillLeft.score}/100)</strong> • ${skillLeft.levelUpTip}</div>`
      : isArcade && p1Won && !isCircuitComplete && nextBoutInfo
        ? `<div class="tip-box match-over-tip">${unlockPrefix} Next up: <strong>${BOT_ROSTER[nextBoutInfo.opponentId].name}</strong> at <strong>${ARENAS[nextBoutInfo.arenaId].name}</strong>!</div>`
        : isCircuitComplete
          ? `<div class="tip-box match-over-tip">🎉 You conquered all 3 Arena Levels and ${this.circuit?.bouts.length ?? ALL_BOT_IDS.length - 1} Challengers in <strong>${this.circuit?.totalTimeSec}s</strong> and claimed the World Championship Belt for <strong>${p1.name}</strong>!${newlyUnlocked.length > 1 ? ` 🔓 Unlocked <strong>${newlyUnlocked.length} fighters</strong> (full roster unlocked)!` : ''}</div>`
          : skillLeft.hasEnoughData
            ? `<div class="tip-box match-over-tip">⭐ <strong>${this.mode === 'versus' ? 'P1' : 'Match'} Coach (${skillLeft.grade} ${skillLeft.band.emoji} ${skillLeft.band.shortLabel}):</strong> ${skillLeft.levelUpTip}</div>`
            : detLeft.hasEnoughData
              ? `<div class="tip-box match-over-tip">🔎 <strong>Style Coach (${detLeft.meta.emoji} ${detLeft.meta.name}):</strong> ${detLeft.coachTip}</div>`
              : '';

    let onlineStandingsHtml = '';
    if (isMultiOnline && this.onlineRoom) {
      const sorted = [...this.onlineRoom.players].sort(
        (a, b) => b.wins - a.wins || b.streak - a.streak || a.seat - b.seat,
      );
      const chips = sorted
        .map((pl, idx) => {
          const isMe = pl.id === this.myOnlineId;
          const crown = idx === 0 && pl.wins > 0 ? '👑 ' : '';
          const streak = pl.streak >= 2 ? ` 🔥${pl.streak}` : '';
          return `<span class="online-standing-chip ${isMe ? 'is-me' : ''}">${crown}${pl.name}${isMe ? ' (You)' : ''} • <strong>${pl.wins}W</strong>${streak}</span>`;
        })
        .join('');
      const modeTag =
        this.onlineRoom.rotationMode === 'king' ? '👑 King Stays' : '🔄 Tournament Rotate';
      const nextText = nextOnlineSlots
        ? `🔵 <strong>${nextOnlineSlots[0].name}</strong> (${BOT_ROSTER[nextOnlineSlots[0].chassis].name}) vs 🟠 <strong>${nextOnlineSlots[1].name}</strong> (${BOT_ROSTER[nextOnlineSlots[1].chassis].name})`
        : 'Next matchup ready';
      onlineStandingsHtml = `
        <div class="online-matchover-standings">
          <div class="online-standings-row">${chips}</div>
          <div class="online-next-bout-line">
            <span class="kit-tag">${modeTag}</span>
            <span>NEXT BOUT: ${nextText}</span>
          </div>
        </div>
      `;
    }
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

    const metaBadge = isPractice
      ? `${this.getPracticeShortBadgeText()} • ⏱ ${res.elapsedSec}s • R${res.roundsFought}`
      : `⏱ ${res.elapsedSec}s • R${res.roundsFought} • ${res.method}`;

    const myOnlineSlot = isOnline ? this.getMyOnlineSlot() : null;
    const oppOnlineSlot =
      isOnline && nextOnlineSlots
        ? nextOnlineSlots[0].id === this.myOnlineId
          ? nextOnlineSlots[1]
          : nextOnlineSlots[0]
        : null;
    const myRematch = myOnlineSlot?.rematchReady ?? false;
    const oppRematch = oppOnlineSlot?.rematchReady ?? false;
    const onlineRematchLabel = myRematch
      ? '✓ REMATCH READY (WAITING...)'
      : oppRematch
        ? 'ACCEPT REMATCH! ✓'
        : 'REMATCH';

    const matchOverPalettes = getCornerPalettes(this.mode);
    const leftCornerLabel = isPractice
      ? '★ YOU (GREEN)'
      : isOnline
        ? myFinishedSide !== null
          ? `★ YOU (${leftFinishedSlot?.name ?? 'P1'}) (BLUE)`
          : `${leftFinishedSlot?.name ?? 'P1'} (BLUE)`
        : 'P1 (BLUE)';
    const rightCornerLabel = isPractice
      ? 'CPU (PURPLE)'
      : isOnline
        ? `${rightFinishedSlot?.name ?? 'P2'} (ORANGE)`
        : `${isArcade ? 'CPU' : 'P2'} (ORANGE)`;

    let ctaHtml = '';
    if (isMultiOnline) {
      if (this.net.role === 'host') {
        ctaHtml = `
          <button id="btn-to-select" class="btn btn-primary">NEXT BOUT: PICK FIGHTERS →</button>
          <button id="btn-instant-next" class="btn btn-orange">INSTANT NEXT BOUT ⚡</button>
          <button id="btn-to-title" class="btn">Leave Room</button>
        `;
      } else {
        ctaHtml = `
          <span class="kit-tag">⏳ Waiting for Host to start ${nextOnlineSlots ? `${nextOnlineSlots[0].name} vs ${nextOnlineSlots[1].name}` : 'next bout'}...</span>
          <button id="btn-to-title" class="btn">Leave Room</button>
        `;
      }
    } else if (isOnline) {
      ctaHtml = `
        <button id="btn-rematch" class="btn ${myRematch ? 'btn-green' : 'btn-orange'}">${onlineRematchLabel}</button>
        ${this.net.role === 'host' ? `<button id="btn-to-select" class="btn btn-amber">Fighter Select</button>` : ''}
        <button id="btn-to-title" class="btn">Leave Room</button>
      `;
    } else {
      ctaHtml = `
        ${
          isArcade && p1Won && !isCircuitComplete
            ? `<button id="btn-next-bout" class="btn btn-primary">NEXT CIRCUIT BOUT →</button>`
            : `<button id="btn-rematch" class="btn ${isPractice ? 'btn-purple' : 'btn-orange'}">REMATCH</button>`
        }
        <button id="btn-to-select" class="btn btn-amber">${isPractice ? 'Switch Style / Fighters' : 'Fighter Select'}</button>
        <button id="btn-to-title" class="btn">Main Menu</button>
      `;
    }

    this.overlay.innerHTML = `
      <div class="panel modal-panel match-over-panel">
        <div class="panel-header">
          <h2 class="panel-title">${headline}</h2>
          <span class="kit-tag">${metaBadge}</span>
        </div>

        <div class="score-summary match-over-scores">
          <span class="score-fighter-name left">${leftCornerLabel}: ${p1.name}</span>
          <span class="score-pill" style="background:${matchOverPalettes[0].primary};">${leftScore}</span>
          <span class="score-dash">–</span>
          <span class="score-pill" style="background:${matchOverPalettes[1].primary};">${rightScore}</span>
          <span class="score-fighter-name right">${rightCornerLabel}: ${p2.name}</span>
        </div>

        <div class="quote-box match-over-quote"><strong>${winner.name}:</strong> "${winner.victoryQuote}"</div>

        ${onlineStandingsHtml}

        <div class="bout-stats-card">
          <div class="bout-stats-head">
            <span class="bout-head-name" style="color:${matchOverPalettes[0].primaryDark};">${p1.name}</span>
            <span class="bout-head-title">OFFICIAL BOUT STATS</span>
            <span class="bout-head-name right" style="color:${matchOverPalettes[1].primaryDark};">${p2.name}</span>
          </div>
          <div class="bout-style-row">
            <div class="bout-style-col left">
              <div>${this.renderStyleBadgeHtml(detLeft)}</div>
              <span class="bout-style-proof">${detLeft.evidence}</span>
            </div>
            <span class="bout-stat-label">🔎 Playstyle</span>
            <div class="bout-style-col right">
              <div>${this.renderStyleBadgeHtml(detRight)}</div>
              <span class="bout-style-proof">${detRight.evidence}</span>
            </div>
          </div>
          <div class="bout-skill-row">
            <div class="bout-skill-col left">
              <div class="bout-skill-top">
                ${this.renderSkillBadgeHtml(skillLeft, true)}
                <span class="bout-style-proof">${skillLeft.summaryLine}</span>
              </div>
              ${this.renderSkillPillarsHtml(skillLeft)}
            </div>
            <span class="bout-stat-label">⭐ Skill Grade</span>
            <div class="bout-skill-col right">
              <div class="bout-skill-top">
                <span class="bout-style-proof">${skillRight.summaryLine}</span>
                ${this.renderSkillBadgeHtml(skillRight, true)}
              </div>
              ${this.renderSkillPillarsHtml(skillRight)}
            </div>
          </div>
          ${statRow(
            'Landed / Thrown',
            `${st0.punchesLanded}/${st0.punchesThrown} (${acc(st0.punchesLanded, st0.punchesThrown)}%)`,
            `${st1.punchesLanded}/${st1.punchesThrown} (${acc(st1.punchesLanded, st1.punchesThrown)}%)`,
            st0.punchesLanded,
            st1.punchesLanded,
          )}
          ${statRow(
            'Damage / Combo',
            `${st0.damageDealt} HP • ${st0.maxCombo}x`,
            `${st1.damageDealt} HP • ${st1.maxCombo}x`,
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
            'Perf. Dodges / Parries',
            `${st0.perfectDodges} / ${st0.parries} (${st0.blocks} Blk)`,
            `${st1.perfectDodges} / ${st1.parries} (${st1.blocks} Blk)`,
            st0.perfectDodges * 2 + st0.parries * 2 + st0.blocks,
            st1.perfectDodges * 2 + st1.parries * 2 + st1.blocks,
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
          ${
            detLeft.hasEnoughData
              ? `<div class="bout-style-dna-row">
                  <span class="style-detect-kicker">${this.mode === 'versus' ? `P1 Style DNA` : `Your Style DNA`}</span>
                  <div style="flex:1; min-width:220px;">${this.renderStyleDnaHtml(detLeft, true)}</div>
                </div>`
              : ''
          }
        </div>

        ${arcadeTipHtml}

        <div class="cta-row">${ctaHtml}</div>
      </div>
    `;

    document.getElementById('btn-next-bout')?.addEventListener('click', () => {
      this.advanceCircuitAfterWin();
    });
    document.getElementById('btn-instant-next')?.addEventListener('click', () => {
      sound.playUiConfirm();
      if (isOnline && this.net.role === 'host') {
        this.launchOnlineBoutAsHost();
      }
    });
    document.getElementById('btn-rematch')?.addEventListener('click', () => {
      sound.playUiConfirm();
      if (isOnline) {
        const mySlot = this.getMyOnlineSlot();
        if (!mySlot) return;
        mySlot.rematchReady = !mySlot.rematchReady;
        if (this.net.role === 'host') {
          this.broadcastRoomState();
          const active = this.getOnlineActiveSlots();
          if (active && active[0].rematchReady && active[1].rematchReady) {
            this.launchOnlineBoutAsHost();
            return;
          }
        } else {
          this.net.send({ type: 'rematch_vote', ready: mySlot.rematchReady });
        }
        this.renderOverlay();
        return;
      }
      this.prepareBout(
        s.fighters[0].chassisId,
        s.fighters[0].headId,
        s.fighters[1].chassisId,
        s.fighters[1].headId,
        s.arenaId,
      );
    });
    document.getElementById('btn-to-select')?.addEventListener('click', () => {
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
      ((this.mode === 'arcade' || this.mode === 'practice' || this.mode === 'online') &&
        this.heldKeys.has('ArrowDown'));

    if (this.mode === 'online') {
      const pair = this.onlineRoom?.activePair;
      const readOnlinePlayer = (playerId: string | undefined): FighterInput => {
        if (playerId === 'host') {
          return {
            jabPressed: this.p1Queued.jab,
            hookPressed: this.p1Queued.hook,
            crossPressed: this.p1Queued.cross,
            sweepPressed: this.p1Queued.sweep,
            uppercutPressed: this.p1Queued.uppercut,
            hammerPressed: this.p1Queued.hammer,
            dodgePressed: this.p1Queued.dodge,
            blockHeld: p1Block,
          };
        }
        const buf = playerId ? this.remoteInputs.get(playerId) : undefined;
        if (!buf) {
          return {
            jabPressed: false,
            hookPressed: false,
            crossPressed: false,
            sweepPressed: false,
            uppercutPressed: false,
            hammerPressed: false,
            dodgePressed: false,
            blockHeld: false,
          };
        }
        const input: FighterInput = {
          jabPressed: buf.jab,
          hookPressed: buf.hook,
          crossPressed: buf.cross,
          sweepPressed: buf.sweep,
          uppercutPressed: buf.uppercut,
          hammerPressed: buf.hammer,
          dodgePressed: buf.dodge,
          blockHeld: buf.blockHeld,
        };
        buf.jab = false;
        buf.hook = false;
        buf.cross = false;
        buf.sweep = false;
        buf.uppercut = false;
        buf.hammer = false;
        buf.dodge = false;
        return input;
      };

      const side0 = readOnlinePlayer(pair?.[0]);
      const side1 = readOnlinePlayer(pair?.[1]);
      // Always clear local host presses even when host is spectating two guests
      this.p1Queued.jab = false;
      this.p1Queued.hook = false;
      this.p1Queued.cross = false;
      this.p1Queued.sweep = false;
      this.p1Queued.uppercut = false;
      this.p1Queued.hammer = false;
      this.p1Queued.dodge = false;
      return [side0, side1];
    }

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

    const isOnlineGuest = this.mode === 'online' && this.net.role === 'guest';
    const isOnlineHost = this.mode === 'online' && this.net.role === 'host';
    const myOnlineActiveSide = this.mode === 'online' ? this.getMyOnlineActiveSide() : 0;

    if (this.screen === 'fight') {
      if (isOnlineGuest) {
        if (myOnlineActiveSide !== null) {
          // Active guest sends comfortable 1P controls to Host immediately on press or block change
          const guestBlock =
            this.heldKeys.has('KeyS') || this.touchBlockHeld || this.heldKeys.has('ArrowDown');
          const newPresses: GuestPressKind[] = [];
          if (this.p1Queued.jab) newPresses.push('jab');
          if (this.p1Queued.hook) newPresses.push('hook');
          if (this.p1Queued.cross) newPresses.push('cross');
          if (this.p1Queued.sweep) newPresses.push('sweep');
          if (this.p1Queued.uppercut) newPresses.push('uppercut');
          if (this.p1Queued.hammer) newPresses.push('hammer');
          if (this.p1Queued.dodge) newPresses.push('dodge');

          this.p1Queued.jab = false;
          this.p1Queued.hook = false;
          this.p1Queued.cross = false;
          this.p1Queued.sweep = false;
          this.p1Queued.uppercut = false;
          this.p1Queued.hammer = false;
          this.p1Queued.dodge = false;

          const blockChanged = guestBlock !== this.lastSentGuestBlock;
          for (const kind of newPresses) {
            this.guestInputSeq += 1;
            this.pendingGuestPresses.push({ seq: this.guestInputSeq, kind, sentAt: now });
          }
          if (newPresses.length === 0 && blockChanged) {
            this.guestInputSeq += 1;
          }

          if (this.pendingGuestPresses.length > 0) {
            this.pendingGuestPresses = this.pendingGuestPresses.filter(
              (p) => p.seq > this.lastAckedInputSeq && now - p.sentAt <= 250,
            );
          }

          if (newPresses.length > 0 || blockChanged) {
            this.applyGuestLocalPrediction(
              myOnlineActiveSide,
              newPresses,
              guestBlock,
              this.guestInputSeq,
              now,
            );
          }

          this.guestInputSendAccumMs += dt;
          const retryInterval = this.pendingGuestPresses.length > 0 ? 33 : 200;
          if (newPresses.length > 0 || blockChanged || this.guestInputSendAccumMs >= retryInterval) {
            const presses =
              this.pendingGuestPresses.length > 0
                ? this.pendingGuestPresses.map((p): [number, GuestPressKind] => [p.seq, p.kind])
                : undefined;
            this.net.send(
              {
                type: 'guest_input',
                seq: this.guestInputSeq,
                blockHeld: guestBlock,
                ...(presses ? { presses } : {}),
              },
              { unreliable: true, droppable: false },
            );
            this.lastSentGuestBlock = guestBlock;
            this.guestInputSendAccumMs = 0;
          }
        } else {
          // Spectator guest: discard any accidental key presses so they don't carry over
          this.p1Queued.jab = false;
          this.p1Queued.hook = false;
          this.p1Queued.cross = false;
          this.p1Queued.sweep = false;
          this.p1Queued.uppercut = false;
          this.p1Queued.hammer = false;
          this.p1Queued.dodge = false;
        }
        // Smooth 60 FPS visual stepping (fighter springs/arms, particles, callouts, flashes) between Host ticks
        this.engine.stepGuestVisuals(dt);
      } else if (!this.paused) {
        const prevPhase = this.engine.state.phase;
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

        if (isOnlineHost) {
          this.hostSyncAccumMs += dt;
          const phaseChanged = this.engine.state.phase !== prevPhase;
          const hasRelay = this.net.hasRelayGuests();
          const baseInterval = hasRelay ? 45 : 33;
          const eventInterval = hasRelay ? 28 : 18;
          const hasPendingEvents =
            this.pendingSfxEvents.length > 0 || this.pendingVfxEvents.length > 0;
          if (phaseChanged) {
            this.flushHostStateSync(true);
          } else if (
            this.hostSyncAccumMs >= baseInterval ||
            (hasPendingEvents && this.hostSyncAccumMs >= eventInterval)
          ) {
            this.flushHostStateSync(false);
          }
        }
      }
    } else if (
      this.screen === 'title' ||
      this.screen === 'online-lobby' ||
      this.screen === 'select' ||
      this.screen === 'ladder'
    ) {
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

    const localFighterState = this.engine.state.fighters[myOnlineActiveSide ?? 0];
    const flurryReady =
      this.screen === 'fight' && !this.paused && localFighterState.perfectDodgeTimerMs > 0;
    const superReady = this.screen === 'fight' && !this.paused && localFighterState.pressure >= 100;
    this.touchJabBtn.classList.toggle('flurry-ready', flurryReady);
    this.touchUpperBtn.classList.toggle('super-ready', superReady);
    const jabMain = this.touchJabBtn.firstElementChild;
    if (jabMain) jabMain.textContent = flurryReady ? 'FLURRY!' : 'JAB';
    const upperMain = this.touchUpperBtn.firstElementChild;
    if (upperMain) upperMain.textContent = superReady ? 'SUPER!' : 'UPPER';

    const is1pAltKeys =
      this.mode === 'arcade' || this.mode === 'practice' || this.mode === 'online';
    const localPadKeys = {
      dodge: this.heldKeys.has('KeyA') || (is1pAltKeys && this.heldKeys.has('ArrowLeft')),
      block:
        this.heldKeys.has('KeyS') ||
        this.touchBlockHeld ||
        (is1pAltKeys && this.heldKeys.has('ArrowDown')),
      jab: this.heldKeys.has('KeyD') || (is1pAltKeys && this.heldKeys.has('ArrowRight')),
      hook: this.heldKeys.has('KeyE') || (is1pAltKeys && this.heldKeys.has('KeyZ')),
      cross: this.heldKeys.has('KeyR') || (is1pAltKeys && this.heldKeys.has('KeyC')),
      sweep: this.heldKeys.has('KeyF') || (is1pAltKeys && this.heldKeys.has('KeyV')),
      uppercut: this.heldKeys.has('KeyW') || (is1pAltKeys && this.heldKeys.has('ArrowUp')),
      hammer: this.heldKeys.has('KeyQ') || (is1pAltKeys && this.heldKeys.has('KeyX')),
    };

    const activeKeys = {
      p1: localPadKeys,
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
    renderMatch(
      this.ctx,
      this.engine.state,
      renderNow,
      activeKeys,
      this.getOnlineHudContext(),
      this.portraitMode,
    );

    for (const item of this.previewCanvases) {
      const pctx = item.canvas.getContext('2d');
      if (!pctx) continue;
      pctx.clearRect(0, 0, item.canvas.width, item.canvas.height);
      pctx.save();
      const s = Math.min(1.04, (item.canvas.height - 26) / 235);
      pctx.translate(item.canvas.width / 2, item.canvas.height - 14);
      drawBotPreview(pctx, item.chassis, item.head, now, item.facing, s, item.palette);
      pctx.restore();
    }

    requestAnimationFrame((t) => this.loop(t));
  }
}

const appRoot = document.getElementById('app');
if (appRoot) {
  new WeirdGuyBoxingApp(appRoot);
}
