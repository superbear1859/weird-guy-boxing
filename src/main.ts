import './style.css';
import { sound, type SfxEvent } from './audio';
import { createMatch, MatchEngine } from './engine';
import {
  buildInviteUrl,
  normalizeRoomCode,
  OnlineNetClient,
  type NetMessage,
  type NetStatus,
} from './net';
import {
  CANVAS_H,
  CANVAS_W,
  PORTRAIT_H,
  PORTRAIT_W,
  drawBotPreview,
  renderMatch,
} from './renderer';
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
  unlockBots,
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

  // Online 2P (WebRTC Room Code) state — fully isolated from local 1P/2P modes
  private net: OnlineNetClient;
  private onlineJoinCode = '';
  private onlineNotice = '';
  private onlineCopyFeedback = false;
  private p1Ready = false;
  private p2Ready = false;
  private p1Rematch = false;
  private p2Rematch = false;
  private remoteP2Queued = {
    jab: false,
    hook: false,
    cross: false,
    sweep: false,
    uppercut: false,
    hammer: false,
    dodge: false,
  };
  private remoteP2BlockHeld = false;
  private pendingSfxEvents: SfxEvent[] = [];
  private hostSyncAccumMs = 0;
  private hostSyncSeq = 0;
  private lastRecvSeq = -1;
  private guestInputSendAccumMs = 0;
  private lastSentGuestBlock = false;

  private circuit: CircuitProgress | null = null;
  private lastNewlyUnlockedBots: BotId[] = [];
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
  private blockPointerIds = new Set<number>();
  private touchBlockHeld = false;

  private lastFrameTime = performance.now();

  constructor(root: HTMLElement) {
    this.root = root;
    sound.setMuted(this.stats.muted);

    this.net = new OnlineNetClient({
      onStatusChange: (status, detail) => this.handleNetStatusChange(status, detail),
      onMessage: (msg) => this.handleNetMessage(msg),
      onPingUpdate: () => this.updateOnlinePill(),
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
                <span class="touch-sub">HOLD HIGH</span>
              </button>
              <button id="touch-cross" class="touch-btn cross" type="button">
                <span>CROSS</span>
                <span class="touch-sub">INTERRUPT!</span>
              </button>
              <button id="touch-sweep" class="touch-btn sweep" type="button">
                <span>SWEEP</span>
                <span class="touch-sub">BYPASS BLOCK</span>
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
    return window.innerWidth <= 780 && window.innerHeight > window.innerWidth;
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
          this.requestBeginFightFromIntro();
          return;
        }
        if (this.screen === 'round-break') {
          this.requestResumeNextRound();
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

      if (this.mode === 'arcade' || this.mode === 'online') {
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
      this.engine.state.arenaId = bouts[this.circuit.currentBoutIndex].arenaId;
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
    this.remoteP2Queued = {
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
      const roleTag = this.net.role === 'host' ? 'HOST' : 'GUEST';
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
      metaEl.textContent = `🌐 ${this.net.roomCode} (${roleTag}) •`;
      pingEl.textContent = pingText;
    } else if (this.net.status === 'waiting' || this.net.status === 'creating' || this.net.status === 'joining') {
      this.onlinePill.classList.add('warn');
      this.onlinePill.textContent = this.net.roomCode
        ? `🌐 ${this.net.roomCode} • Waiting...`
        : '🌐 Connecting...';
    } else {
      this.onlinePill.classList.add('err');
      this.onlinePill.textContent = '🌐 Disconnected';
    }
  }

  private openOnlineLobby(notice = ''): void {
    sound.playUiConfirm();
    this.paused = false;
    this.showHelpModal = false;
    sound.setMusicPaused(false);
    sound.startMusic('menu');
    sound.setEventTap(null);
    this.confirmResetChars = false;
    this.onlineNotice = notice;
    this.onlineCopyFeedback = false;
    this.mode = 'online';
    this.screen = 'online-lobby';
    this.updateOnlinePill();
    this.renderOverlay();
  }

  private handleNetStatusChange(status: NetStatus, detail = ''): void {
    this.updateOnlinePill();

    if (status === 'connected') {
      sound.playUiConfirm();
      this.onlineNotice = '';
      this.p1Ready = false;
      this.p2Ready = false;
      this.p1Rematch = false;
      this.p2Rematch = false;
      this.mode = 'online';
      this.screen = 'select';
      this.engine.state.arenaId = this.selectedArena;
      this.sendOnlineSelectSync();
      this.renderOverlay();
      return;
    }

    if (status === 'disconnected' || status === 'error') {
      sound.setEventTap(null);
      this.onlineNotice = detail || 'Connection closed.';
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
    if (this.mode !== 'online' || !this.net.isConnected()) return;
    if (this.net.role === 'host') {
      this.net.send({
        type: 'select_sync',
        chassis: this.p1Chassis,
        head: this.p1Head,
        ready: this.p1Ready,
        arenaId: this.selectedArena,
      });
    } else if (this.net.role === 'guest') {
      this.net.send({
        type: 'select_sync',
        chassis: this.p2Chassis,
        head: this.p2Head,
        ready: this.p2Ready,
      });
    }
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
      particles: s.particles.slice(-32).map((p) => ({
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

  private flushHostStateSync(): void {
    if (this.mode !== 'online' || this.net.role !== 'host' || !this.net.isConnected()) return;
    const sfx = this.pendingSfxEvents.length > 0 ? this.pendingSfxEvents.splice(0) : [];
    this.hostSyncSeq += 1;
    this.net.send({
      type: 'state_sync',
      state: this.buildCompactSyncState(),
      sfx,
      seq: this.hostSyncSeq,
    });
    this.hostSyncAccumMs = 0;
  }

  private handleNetMessage(msg: NetMessage): void {
    if (this.mode !== 'online') return;

    switch (msg.type) {
      case 'select_sync': {
        if (this.net.role === 'host') {
          this.p2Chassis = msg.chassis;
          this.p2Head = msg.head;
          this.p2Ready = msg.ready;
        } else {
          this.p1Chassis = msg.chassis;
          this.p1Head = msg.head;
          this.p1Ready = msg.ready;
          if (msg.arenaId) {
            this.selectedArena = msg.arenaId;
            this.engine.state.arenaId = msg.arenaId;
          }
        }
        if (this.screen === 'select') {
          this.renderOverlay();
        }
        break;
      }

      case 'start_bout': {
        this.p1Chassis = msg.p1Chassis;
        this.p1Head = msg.p1Head;
        this.p2Chassis = msg.p2Chassis;
        this.p2Head = msg.p2Head;
        this.selectedArena = msg.arenaId;
        this.p1Ready = false;
        this.p2Ready = false;
        this.p1Rematch = false;
        this.p2Rematch = false;
        this.lastRecvSeq = -1;
        this.prepareBout(msg.p1Chassis, msg.p1Head, msg.p2Chassis, msg.p2Head, msg.arenaId);
        break;
      }

      case 'begin_fight': {
        if (this.screen === 'intro') {
          if (this.net.role === 'host') {
            this.net.send({ type: 'begin_fight' });
          }
          this.beginFightFromIntro();
        }
        break;
      }

      case 'resume_round': {
        if (this.screen === 'round-break') {
          if (this.net.role === 'host') {
            this.net.send({ type: 'resume_round' });
          }
          this.resumeNextRound();
        }
        break;
      }

      case 'guest_input': {
        if (this.net.role === 'host') {
          if (msg.jab) this.remoteP2Queued.jab = true;
          if (msg.hook) this.remoteP2Queued.hook = true;
          if (msg.cross) this.remoteP2Queued.cross = true;
          if (msg.sweep) this.remoteP2Queued.sweep = true;
          if (msg.uppercut) this.remoteP2Queued.uppercut = true;
          if (msg.hammer) this.remoteP2Queued.hammer = true;
          if (msg.dodge) this.remoteP2Queued.dodge = true;
          this.remoteP2BlockHeld = msg.blockHeld;
        }
        break;
      }

      case 'state_sync': {
        if (this.net.role !== 'guest') return;
        if (msg.seq <= this.lastRecvSeq) return;
        this.lastRecvSeq = msg.seq;
        this.engine.state = msg.state;

        for (const ev of msg.sfx) {
          sound.replaySfxEvent(ev);
        }

        if (msg.state.phase === 'round_end' && this.screen === 'fight') {
          this.screen = 'round-break';
          this.renderOverlay();
        } else if (msg.state.phase === 'match_end' && this.screen !== 'match-over') {
          this.handleMatchEnded(msg.state);
        } else if (msg.state.phase === 'fighting' && this.screen === 'round-break') {
          this.screen = 'fight';
          this.renderOverlay();
        }
        break;
      }

      case 'rematch_vote': {
        if (this.net.role === 'host') {
          this.p2Rematch = msg.ready;
          if (this.p1Rematch && this.p2Rematch) {
            this.launchOnlineBoutAsHost();
            return;
          }
        } else {
          this.p1Rematch = msg.ready;
        }
        if (this.screen === 'match-over') {
          this.renderOverlay();
        }
        break;
      }

      case 'return_select': {
        this.p1Ready = false;
        this.p2Ready = false;
        this.p1Rematch = false;
        this.p2Rematch = false;
        sound.setEventTap(null);
        sound.startMusic('menu');
        this.screen = 'select';
        this.engine.state.arenaId = this.selectedArena;
        this.renderOverlay();
        break;
      }
    }
  }

  private launchOnlineBoutAsHost(): void {
    if (this.net.role !== 'host' || !this.net.isConnected()) return;
    this.p1Ready = false;
    this.p2Ready = false;
    this.p1Rematch = false;
    this.p2Rematch = false;
    this.hostSyncSeq = 0;
    this.pendingSfxEvents = [];
    this.remoteP2Queued = {
      jab: false,
      hook: false,
      cross: false,
      sweep: false,
      uppercut: false,
      hammer: false,
      dodge: false,
    };
    this.remoteP2BlockHeld = false;
    this.net.send({
      type: 'start_bout',
      p1Chassis: this.p1Chassis,
      p1Head: this.p1Head,
      p2Chassis: this.p2Chassis,
      p2Head: this.p2Head,
      arenaId: this.selectedArena,
    });
    this.prepareBout(
      this.p1Chassis,
      this.p1Head,
      this.p2Chassis,
      this.p2Head,
      this.selectedArena,
    );
  }

  private goToTitle(): void {
    sound.setEventTap(null);
    if (this.net.status !== 'idle') {
      this.net.disconnect();
    }
    this.onlineNotice = '';
    this.onlineJoinCode = '';
    if (window.location.search.includes('room=')) {
      const cleanUrl = new URL(window.location.href);
      cleanUrl.searchParams.delete('room');
      window.history.replaceState({}, '', cleanUrl.toString());
    }
    this.p1Ready = false;
    this.p2Ready = false;
    this.p1Rematch = false;
    this.p2Rematch = false;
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
    } else if (mode === 'online') {
      this.p1Ready = false;
      this.p2Ready = false;
      this.p1Rematch = false;
      this.p2Rematch = false;
      this.engine.state.arenaId = this.selectedArena;
      this.net.send({ type: 'return_select' });
      this.sendOnlineSelectSync();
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
    } else if (this.mode === 'online') {
      if (this.net.role === 'host') {
        this.launchOnlineBoutAsHost();
      } else if (this.net.role === 'guest') {
        this.p2Ready = !this.p2Ready;
        this.sendOnlineSelectSync();
        this.renderOverlay();
      }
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
      this.flushHostStateSync();
      this.screen = 'round-break';
      this.renderOverlay();
    };
    this.engine.onMatchEnd = (finishedState) => {
      this.flushHostStateSync();
      this.handleMatchEnded(finishedState);
    };
    this.screen = 'intro';
    this.renderOverlay();
  }

  private requestBeginFightFromIntro(): void {
    if (this.mode === 'online') {
      if (!this.net.isConnected()) return;
      if (this.net.role === 'guest') {
        sound.playUiClick();
        this.net.send({ type: 'begin_fight' });
        return;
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
    this.remoteP2BlockHeld = false;
    this.pendingSfxEvents = [];
    this.hostSyncAccumMs = 0;

    if (this.mode === 'online' && this.net.role === 'host') {
      sound.setEventTap((ev) => this.pendingSfxEvents.push(ev));
    } else {
      sound.setEventTap(null);
    }

    const isWorldLevel = this.engine.state.arenaId === 'hydro-lab';
    sound.startMusic(isWorldLevel ? 'intense' : 'fight');
    this.flushHostStateSync();
    this.renderOverlay();
  }

  private requestResumeNextRound(): void {
    if (this.mode === 'online') {
      if (!this.net.isConnected()) return;
      if (this.net.role === 'guest') {
        sound.playUiClick();
        this.net.send({ type: 'resume_round' });
        return;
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
    this.lastFrameTime = performance.now();
    if (this.mode !== 'online' || this.net.role === 'host') {
      this.engine.startNextRound();
      this.flushHostStateSync();
    }
    this.renderOverlay();
  }

  private handleMatchEnded(finishedState: MatchState): void {
    this.paused = false;
    this.showHelpModal = false;
    this.lastNewlyUnlockedBots = [];
    sound.setMusicPaused(false);
    sound.setEventTap(null);
    const res = finishedState.result;
    if (res) {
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
        const upToBoutIds = Array.from(
          new Set(this.circuit.bouts.slice(0, boutIdx + 1).map((b) => b.opponentId)),
        );
        const newlyUnlocked = upToBoutIds.filter((id) => !this.stats.unlockedBots.includes(id));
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

    this.p1Rematch = false;
    this.p2Rematch = false;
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
    this.stageShell.classList.toggle('in-fight', activeFight);
    this.stageShell.classList.toggle('has-overlay', !activeFight);
    document.body.classList.toggle('in-fight-lock', activeFight);

    this.pauseBtn.style.display = inFight && this.mode !== 'online' ? 'inline-block' : 'none';
    this.pauseBtn.textContent = this.paused ? '▶ Resume' : '⏸ Pause';
    this.pauseBtn.classList.toggle('btn-amber', this.paused);

    if (activeFight) {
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

  private renderOnlineLobbyOverlay(): void {
    const isHosting = this.net.role === 'host' && (this.net.status === 'creating' || this.net.status === 'waiting');
    const isJoining = this.net.role === 'guest' && this.net.status === 'joining';
    const hasErr = this.net.status === 'error' || this.net.status === 'disconnected' || Boolean(this.onlineNotice);
    const statusText = this.onlineNotice || this.net.statusDetail;
    const inviteFirst = !isHosting && this.onlineJoinCode.length >= 3;
    const canShare = typeof navigator.share === 'function';

    this.overlay.innerHTML = `
      <div class="panel online-lobby-panel">
        <div class="panel-header">
          <h2 class="panel-title">🌐 ONLINE 2P — ROOM CODE LOBBY</h2>
          <button id="btn-online-back" class="btn btn-sm">Back</button>
        </div>

        <div class="online-lobby-grid ${inviteFirst ? 'invite-mode' : ''}">
          <div class="online-card online-card-host">
            <h3>1. Host a Room</h3>
            ${
              isHosting
                ? `
                  <p>Keep this tab open and share this code or link with your friend:</p>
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
                  <p>Create a private 4-letter WebRTC room. All ${ALL_BOT_IDS.length} fighters, heads &amp; 3 arenas unlocked—no login required!</p>
                  <button id="btn-create-room" class="btn btn-teal">Create Online Room</button>
                `
            }
          </div>

          <div class="online-card online-card-join">
            <h3>2. Join a Friend</h3>
            <p>Enter your friend's 4-letter room code (or open their invite link directly):</p>
            <input
              id="input-room-code"
              class="room-code-input"
              type="text"
              maxlength="8"
              placeholder="CODE"
              value="${this.onlineJoinCode}"
              autocomplete="off"
              spellcheck="false"
            />
            <button id="btn-join-room" class="btn btn-orange" ${isJoining ? 'disabled' : ''}>
              ${isJoining ? `Joining ${this.net.roomCode}...` : 'Join Room →'}
            </button>
          </div>
        </div>

        ${
          statusText
            ? `<div class="online-status-bar ${hasErr ? 'err' : ''}">${statusText}</div>`
            : `<div class="online-status-bar">Both players always fight from the <strong>Left (Blue)</strong> corner using 1P controls (WASD + Q/E/R/F, Arrows + Z/C/V/X, or Touch Pad)!</div>`
        }
      </div>
    `;

    document.getElementById('btn-online-back')!.addEventListener('click', () => {
      sound.playUiClick();
      this.goToTitle();
    });

    document.getElementById('btn-create-room')?.addEventListener('click', () => {
      sound.unlock();
      sound.playUiConfirm();
      this.onlineNotice = '';
      this.onlineCopyFeedback = false;
      this.net.hostRoom();
    });

    document.getElementById('btn-new-room')?.addEventListener('click', () => {
      sound.playUiClick();
      this.onlineNotice = '';
      this.onlineCopyFeedback = false;
      this.net.hostRoom();
    });

    document.getElementById('btn-share-invite')?.addEventListener('click', () => {
      sound.playUiClick();
      const inviteUrl = buildInviteUrl(this.net.roomCode);
      navigator
        .share?.({
          title: 'Weird Guy Boxing — Online 2P',
          text: `Fight me in Weird Guy Boxing! Room code: ${this.net.roomCode}`,
          url: inviteUrl,
        })
        .catch(() => {});
    });

    document.getElementById('btn-copy-invite')?.addEventListener('click', () => {
      sound.playUiClick();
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
          Master <strong>8 distinct hydraulic attacks</strong>—Jab, PSI-draining <strong>Body Hook</strong>, windup-breaking <strong>Piston Cross</strong>, guard-sweeping <strong>Hydro-Sweep</strong>, Uppercut, armor-piercing <strong>Hammer Slam</strong>, <strong>3-Hit Piston Flurry</strong>, and <strong>Hydro-Super</strong>—to <strong>POP their head back!</strong>
        </p>
        <div class="cta-stack">
          <button id="btn-start-arcade" class="btn btn-primary">1P Arcade Circuit (3 Levels • ${ALL_BOT_IDS.length - 1} Bouts)</button>
          <button id="btn-start-versus" class="btn btn-orange">2P Local Versus (All ${ALL_BOT_IDS.length} Fighters &amp; 3 Arenas)</button>
          <button id="btn-start-online" class="btn btn-teal">🌐 Online 2P (Room Code / Invite Link)</button>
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
    document.getElementById('btn-start-online')!.addEventListener('click', () => {
      this.openOnlineLobby();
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
            <div><strong>F</strong> (or V) — <strong>Hydro-Sweep</strong> (wide arc that <strong>goes through Blocks</strong>!)</div>
            <div><strong>W</strong> (or ↑) — Heavy <strong>Uppercut</strong> / <strong>Hydro-Super</strong> at 100% PSI</div>
            <div><strong>Q</strong> (or X) — <strong>Hammer Slam</strong> • <strong>A</strong> Dodge • <strong>S</strong> Block • <strong>Esc / P</strong> Pause</div>
          </div>
          <div class="help-box">
            <h3>Player 2 — Orange Corner (2P Versus)</h3>
            <div><strong>← or J</strong> — Fast <strong>Jab</strong> / <strong>3-Hit Piston Flurry</strong></div>
            <div><strong>U or ,</strong> — Low <strong>Body Hook</strong> (bypasses Block &amp; drains PSI)</div>
            <div><strong>P or /</strong> — <strong>Piston Cross</strong> (interrupts opponent windups!)</div>
            <div><strong>; or N</strong> — <strong>Hydro-Sweep</strong> (goes through Blocks!)</div>
            <div><strong>↑ or I</strong> — Heavy <strong>Uppercut / Hydro-Super</strong></div>
            <div><strong>O or .</strong> — <strong>Hammer Slam</strong> • <strong>→ / L</strong> Dodge • <strong>↓ / K</strong> Block • <strong>Esc</strong> Pause</div>
          </div>
          <div class="help-box">
            <h3>⚡ Tactical Counters (Rock-Paper-Pistons!)</h3>
            <div>A <strong>Perfect Dodge</strong> makes your next hit <strong>UNDODGEABLE</strong> (Jab = <strong>3-Hit Flurry</strong>!). Tap <strong>Block</strong> right before impact to <strong>PARRY</strong> (0 chip + Counter opening!). <strong>Mix up attacks</strong> for a <strong>+10% MIX-UP</strong> bonus—spamming one move turns stale! <strong>Cross</strong> interrupts windups, <strong>Hook</strong> &amp; <strong>Sweep</strong> bypass Block, and <strong>Hammer</strong> pierces armor!</div>
          </div>
          <div class="help-box">
            <h3>🏆 20 Bots • 3 Arena Levels • Final Boss</h3>
            <div>Left corner is always <strong>BLUE</strong> and right corner is always <strong>ORANGE</strong>! Check each bot's <strong>🛡 Strong</strong> and <strong>⚡ Weak</strong> badges—including newcomers <strong>Fan-Fury</strong>, <strong>Clock-Knocker</strong>, <strong>Fridge-Freezer</strong>, and the 500-PSI Final Boss <strong>Mega-Hydron</strong>! First to <strong>3 Head-Pops (TKO)</strong> wins!</div>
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
    const isOnline = this.mode === 'online';
    const isTwoPlayer = this.mode === 'versus' || isOnline;
    const isHost = !isOnline || this.net.role === 'host';
    const isGuest = isOnline && this.net.role === 'guest';

    const title = isOnline
      ? `🌐 ROOM ${this.net.roomCode} — PICK YOUR FIGHTER`
      : isTwoPlayer
        ? `2P VERSUS — ${ALL_BOT_IDS.length} FIGHTERS, HEAD SWAPPER & ARENA`
        : '1P ARCADE — PICK FIGHTER & SWAP HEAD';

    const savedBoutIdx = this.circuit?.currentBoutIndex ?? this.stats.activeBoutIndex;
    const clearedCount = this.circuit?.completedBouts.length ?? this.stats.defeatedBouts.length;
    const arcadeCtaLabel =
      clearedCount > 0 || savedBoutIdx > 0
        ? `CONTINUE CIRCUIT (BOUT ${savedBoutIdx + 1}/${ALL_BOT_IDS.length - 1}) →`
        : 'VIEW 3-LEVEL CIRCUIT LADDER →';

    const onlineCtaLabel = isHost
      ? this.p2Ready
        ? 'RING THE BELL! (OPPONENT READY ✓)'
        : 'RING THE BELL! (START ONLINE MATCH)'
      : this.p2Ready
        ? '✓ READY — WAITING FOR HOST...'
        : 'READY UP FOR MATCH! ✓';

    const selectedArenaIdx = Math.max(0, ALL_ARENA_IDS.indexOf(this.selectedArena));
    const arenaPickerHtml = isTwoPlayer
      ? isGuest
        ? `
          <div class="arena-picker arena-picker-readonly">
            <span class="arena-picker-label">Arena (Host):</span>
            <span class="arena-selected-pill">Lvl ${selectedArenaIdx + 1}: ${ARENAS[this.selectedArena].name}</span>
          </div>
        `
        : `
          <div class="arena-picker">
            <span class="arena-picker-label">Arena:</span>
            ${ALL_ARENA_IDS.map((aid, idx) => {
              const a = ARENAS[aid];
              return `<button class="arena-btn ${aid === this.selectedArena ? 'selected' : ''}" data-arena="${aid}">Lvl ${idx + 1}: ${a.name}</button>`;
            }).join('')}
          </div>
        `
      : '';

    const mySide: 0 | 1 = isOnline && isGuest ? 1 : 0;
    const oppSide: 0 | 1 = isOnline && isGuest ? 0 : 1;

    const gridClass = isOnline
      ? 'select-grid online-split'
      : isTwoPlayer
        ? 'select-grid two-col'
        : 'select-grid';

    const gridContent = isOnline
      ? `
          ${this.buildFighterPickerHtml(mySide, true, false, 0)}
          ${this.buildOnlineOpponentCardHtml(oppSide)}
        `
      : `
          ${this.buildFighterPickerHtml(0, isTwoPlayer, false, 0)}
          ${isTwoPlayer ? this.buildFighterPickerHtml(1, true, false, 1) : ''}
        `;

    this.overlay.innerHTML = `
      <div class="panel select-panel ${isOnline ? 'online-select-panel' : ''}">
        <div class="panel-header">
          <h2 class="panel-title">${title}</h2>
          <button id="btn-back-title" class="btn btn-sm">${isOnline ? 'Leave Room' : !isTwoPlayer && this.circuit ? 'Back to Ladder' : 'Back'}</button>
        </div>

        <div class="select-scroll-body">
          <div class="${gridClass}">
            ${gridContent}
          </div>
          ${arenaPickerHtml}
        </div>

        <div class="select-footer">
          <div class="cta-row">
            <button id="btn-confirm-select" class="btn ${isOnline ? (isGuest && this.p2Ready ? 'btn-green' : 'btn-teal') : isTwoPlayer ? 'btn-orange' : 'btn-primary'}">
              ${isOnline ? onlineCtaLabel : isTwoPlayer ? 'RING THE BELL! (START 2P MATCH)' : arcadeCtaLabel}
            </button>
            ${
              !isTwoPlayer && this.stats.unlockedBots.length > 2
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
      if (!isTwoPlayer && this.circuit) {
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

    if (isTwoPlayer && isHost) {
      document.querySelectorAll<HTMLButtonElement>('.arena-btn').forEach((btn) => {
        btn.addEventListener('click', () => {
          sound.playUiClick();
          this.selectedArena = btn.dataset.arena as ArenaId;
          this.engine.state.arenaId = this.selectedArena;
          if (isOnline) this.sendOnlineSelectSync();
          this.renderOverlay();
        });
      });
    }

    if (isOnline) {
      this.wireFighterPickerEvents(mySide, true, false, 1);
      const oppCanvas = document.getElementById('preview-canvas-opp') as HTMLCanvasElement | null;
      if (oppCanvas) {
        this.previewCanvases.push({
          canvas: oppCanvas,
          chassis: oppSide === 0 ? this.p1Chassis : this.p2Chassis,
          head: oppSide === 0 ? this.p1Head : this.p2Head,
          facing: -1,
        });
      }
    } else {
      this.wireFighterPickerEvents(0, isTwoPlayer, false, 1);
      if (isTwoPlayer) {
        this.wireFighterPickerEvents(1, true, false, -1);
      }
    }
  }

  private buildOnlineOpponentCardHtml(oppSide: 0 | 1): string {
    const chassisId = oppSide === 0 ? this.p1Chassis : this.p2Chassis;
    const headId = oppSide === 0 ? this.p1Head : this.p2Head;
    const chassis = BOT_ROSTER[chassisId];
    const head = BOT_ROSTER[headId];
    const s = chassis.stats;
    const speedRating = Math.round(((230 - s.jabWindupMs) / 90) * 10);
    const powerRating = Math.round((s.uppercutDamage / 27) * 10);
    const oppLabel = this.net.role === 'guest' ? 'HOST' : 'FRIEND';
    const oppReadyBadge =
      oppSide === 1
        ? `<span class="ready-badge ${this.p2Ready ? '' : 'waiting'}">${this.p2Ready ? 'READY ✓' : 'PICKING...'}</span>`
        : `<span class="ready-badge waiting">HOSTING</span>`;

    return `
      <div class="picker-box orange-corner opponent-summary-card">
        <div class="opp-card-head">
          <span class="corner-pill orange-corner">${oppLabel} • ORANGE</span>
          ${oppReadyBadge}
        </div>
        <div class="opp-card-body">
          <div class="preview-wrap opp-preview-wrap">
            <canvas id="preview-canvas-opp" class="preview-canvas" width="256" height="244"></canvas>
          </div>
          <div class="bot-meta">
            <div class="bot-name">${chassis.name}</div>
            <div class="head-swap-gag">Head: ${head.name}${headId !== chassisId ? ' (Swapped!)' : ' (Stock)'}</div>
            <div class="trait-pills">
              <span class="trait-pill strong">🛡 ${chassis.trait.strongAgainst}</span>
              <span class="trait-pill weak">⚡ ${chassis.trait.weakAgainst}</span>
            </div>
            <div class="stat-bars">
              <div class="stat-chip">HP ${s.maxHp}</div>
              <div class="stat-chip">SPD ${Math.max(1, Math.min(10, speedRating))}/10</div>
              <div class="stat-chip">PWR ${Math.max(1, Math.min(10, powerRating))}/10</div>
            </div>
          </div>
        </div>
        <p class="opp-live-note">Live opponent selection — you always fight on the <strong>Left (Blue)</strong> corner!</p>
      </div>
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
    const s = chassis.stats;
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

    const fighterBadge =
      chassisId === 'mega-hydron'
        ? 'Final Boss 👑'
        : chassisId === 'weird-guy-mech'
          ? 'Mech Boss'
          : chassis.kitOfficial
            ? 'Kit Bot'
            : 'Weird Bot';

    const cornerClass = visualCorner === 0 ? 'blue-corner' : 'orange-corner';
    const cornerTag = isOnline ? '★ YOU • BLUE' : visualCorner === 0 ? 'BLUE' : 'ORANGE';
    const rolePrefix = isOnline ? 'YOU' : side === 0 ? 'P1' : 'P2';

    const myReadyBadge =
      isOnline && this.net.role === 'guest' && this.p2Ready
        ? `<span class="ready-badge">READY ✓</span>`
        : '';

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
              <span class="kit-tag">${fighterBadge}</span>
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
    const currentBout = c.bouts[c.currentBoutIndex];
    const currentOpp = BOT_ROSTER[currentBout.opponentId];
    const currentArena = ARENAS[currentBout.arenaId];

    const nodesHtml = c.bouts
      .map((bout, idx) => {
        const bot = BOT_ROSTER[bout.opponentId];
        const isDone = c.completedBouts.includes(idx);
        const isCurrent = idx === c.currentBoutIndex;
        const isFinalBoss = bout.opponentId === 'mega-hydron';
        const status =
          `${isDone ? 'done' : ''} ${isCurrent ? 'current' : ''} ${isFinalBoss ? 'final-boss-node' : ''}`.trim();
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
    const isOnline = this.mode === 'online';
    const isGuest = isOnline && this.net.role === 'guest';
    const leftIdx: 0 | 1 = isGuest ? 1 : 0;
    const rightIdx: 0 | 1 = isGuest ? 0 : 1;
    const leftFighter = s.fighters[leftIdx];
    const rightFighter = s.fighters[rightIdx];
    const p1 = BOT_ROSTER[leftFighter.chassisId];
    const p2 = BOT_ROSTER[rightFighter.chassisId];
    const arena = ARENAS[s.arenaId];

    const boutLabel = isOnline
      ? `🌐 ONLINE 2P (ROOM ${this.net.roomCode}) • ${arena.name.toUpperCase()}`
      : this.mode === 'versus'
        ? `2P VERSUS • ${arena.name.toUpperCase()}`
        : `${arena.tierLabel} • ${arena.name.toUpperCase()}`;

    const p1CornerLabel = isOnline ? '★ YOU • LEFT BLUE' : 'LEFT CORNER • BLUE';
    const p2CornerLabel = isOnline
      ? isGuest
        ? 'HOST • RIGHT ORANGE'
        : 'FRIEND • RIGHT ORANGE'
      : 'RIGHT CORNER • ORANGE';

    this.overlay.innerHTML = `
      <div class="panel intro-panel">
        <div class="panel-header">
          <h2 class="panel-title">${boutLabel}</h2>
          <span class="kit-tag">First to 3 Head-Pops (TKO)</span>
        </div>

        <div class="vs-row">
          <div class="corner-card blue-corner">
            <span class="corner-pill blue-corner">${p1CornerLabel}</span>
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
            <span class="corner-pill orange-corner">${p2CornerLabel}</span>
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
            : isOnline
              ? `<div class="tip-box"><strong>YOUR CONTROLS (★ LEFT BLUE):</strong> A Dodge / S Block / D Jab / E Hook / R Cross / F Sweep / W Upper / Q Hammer (or Arrows + Z/C/V/X, or Touch Pad)</div>`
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
      { canvas: c0, chassis: leftFighter.chassisId, head: leftFighter.headId, facing: 1 },
      { canvas: c1, chassis: rightFighter.chassisId, head: rightFighter.headId, facing: -1 },
    );

    document.getElementById('btn-ring-bell')!.addEventListener('click', () => {
      this.requestBeginFightFromIntro();
    });
    document.getElementById('btn-intro-switch')!.addEventListener('click', () => {
      this.openSelect(this.mode);
    });
  }

  private renderRoundBreakOverlay(): void {
    const s = this.engine.state;
    const isOnlineGuest = this.mode === 'online' && this.net.role === 'guest';
    const leftIdx: 0 | 1 = isOnlineGuest ? 1 : 0;
    const rightIdx: 0 | 1 = isOnlineGuest ? 0 : 1;
    const opp = BOT_ROSTER[s.fighters[rightIdx].chassisId];
    const goingSuddenDeath = s.round >= s.maxRounds;
    const banter = opp.betweenRoundQuotes[(s.round - 1) % opp.betweenRoundQuotes.length];

    this.overlay.innerHTML = `
      <div class="panel modal-panel">
        <h2 class="panel-title">
          ${goingSuddenDeath ? '⚡ TIED AFTER 3 ROUNDS! ⚡' : `END OF ROUND ${s.round}`}
        </h2>
        <div class="score-summary">
          <span class="score-pill" style="background:${CORNER_PALETTES[0].primary};">${s.fighters[leftIdx].headPopsScored}</span>
          <span>–</span>
          <span class="score-pill" style="background:${CORNER_PALETTES[1].primary};">${s.fighters[rightIdx].headPopsScored}</span>
        </div>
        <div class="quote-box"><strong>${opp.name}:</strong> "${banter}"</div>
        <div class="tip-box">
          <strong>CORNER ADVICE:</strong> ${
            goingSuddenDeath
              ? 'Sudden Death! Hydraulic pressure surges faster—one clean Head-Pop takes the match!'
              : `Remember: ${opp.name} is Strong vs ${opp.trait.strongAgainst} and Weak vs ${opp.trait.weakAgainst}!`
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
      this.requestResumeNextRound();
    });
  }

  private renderMatchOverOverlay(): void {
    const s = this.engine.state;
    const res = s.result!;
    const isArcade = this.mode === 'arcade';
    const isOnline = this.mode === 'online';
    const isGuest = isOnline && this.net.role === 'guest';
    const leftIdx: 0 | 1 = isGuest ? 1 : 0;
    const rightIdx: 0 | 1 = isGuest ? 0 : 1;
    const p1 = BOT_ROSTER[s.fighters[leftIdx].chassisId];
    const p2 = BOT_ROSTER[s.fighters[rightIdx].chassisId];
    const winner = BOT_ROSTER[s.fighters[res.winnerSide].chassisId];
    const localOnlineSide: 0 | 1 = isGuest ? 1 : 0;
    const p1Won = res.winnerSide === 0;
    const localOnlineWon = res.winnerSide === localOnlineSide;
    const isCircuitComplete =
      isArcade &&
      p1Won &&
      this.circuit !== null &&
      this.circuit.currentBoutIndex >= this.circuit.bouts.length - 1;

    const headline = isCircuitComplete
      ? '🏆 500-PSI WORLD LAB CHAMPION! 🏆'
      : isOnline
        ? localOnlineWon
          ? `🏆 YOU WIN BY ${res.method}!`
          : `DEFEATED BY ${res.method}`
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
    const arcadeTipHtml =
      isArcade && p1Won && !isCircuitComplete && nextBoutInfo
        ? `<div class="tip-box match-over-tip">${unlockPrefix} Next up: <strong>${BOT_ROSTER[nextBoutInfo.opponentId].name}</strong> at <strong>${ARENAS[nextBoutInfo.arenaId].name}</strong>!</div>`
        : isCircuitComplete
          ? `<div class="tip-box match-over-tip">🎉 You conquered all 3 Arena Levels and ${this.circuit?.bouts.length ?? ALL_BOT_IDS.length - 1} Challengers in <strong>${this.circuit?.totalTimeSec}s</strong> and claimed the World Championship Belt for <strong>${p1.name}</strong>!${newlyUnlocked.length > 1 ? ` 🔓 Unlocked <strong>${newlyUnlocked.length} fighters</strong> (full roster unlocked)!` : ''}</div>`
          : '';

    const st0 = res.boutStats[leftIdx];
    const st1 = res.boutStats[rightIdx];
    const leftScore = res.scores[leftIdx];
    const rightScore = res.scores[rightIdx];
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

    const myRematch = localOnlineSide === 0 ? this.p1Rematch : this.p2Rematch;
    const oppRematch = localOnlineSide === 0 ? this.p2Rematch : this.p1Rematch;
    const onlineRematchLabel = myRematch
      ? '✓ REMATCH READY (WAITING...)'
      : oppRematch
        ? 'ACCEPT REMATCH! ✓'
        : 'REMATCH';

    this.overlay.innerHTML = `
      <div class="panel modal-panel match-over-panel">
        <div class="panel-header">
          <h2 class="panel-title">${headline}</h2>
          <span class="kit-tag">${metaBadge}</span>
        </div>

        <div class="score-summary match-over-scores">
          <span class="score-fighter-name left">${isOnline ? '★ YOU (BLUE)' : 'P1 (BLUE)'}: ${p1.name}</span>
          <span class="score-pill" style="background:${CORNER_PALETTES[0].primary};">${leftScore}</span>
          <span class="score-dash">–</span>
          <span class="score-pill" style="background:${CORNER_PALETTES[1].primary};">${rightScore}</span>
          <span class="score-fighter-name right">${isArcade ? 'CPU' : isOnline ? (isGuest ? 'HOST' : 'FRIEND') : 'P2'} (ORANGE): ${p2.name}</span>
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

        ${arcadeTipHtml}

        <div class="cta-row">
          ${
            isArcade && p1Won && !isCircuitComplete
              ? `<button id="btn-next-bout" class="btn btn-primary">NEXT CIRCUIT BOUT →</button>`
              : `<button id="btn-rematch" class="btn ${isOnline && myRematch ? 'btn-green' : 'btn-orange'}">${isOnline ? onlineRematchLabel : 'REMATCH'}</button>`
          }
          <button id="btn-to-select" class="btn btn-amber">Fighter Select</button>
          <button id="btn-to-title" class="btn">${isOnline ? 'Leave Room' : 'Main Menu'}</button>
        </div>
      </div>
    `;

    document.getElementById('btn-next-bout')?.addEventListener('click', () => {
      this.advanceCircuitAfterWin();
    });
    document.getElementById('btn-rematch')?.addEventListener('click', () => {
      sound.playUiConfirm();
      if (isOnline) {
        if (this.net.role === 'host') {
          this.p1Rematch = !this.p1Rematch;
          this.net.send({ type: 'rematch_vote', ready: this.p1Rematch });
          if (this.p1Rematch && this.p2Rematch) {
            this.launchOnlineBoutAsHost();
            return;
          }
        } else {
          this.p2Rematch = !this.p2Rematch;
          this.net.send({ type: 'rematch_vote', ready: this.p2Rematch });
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
      ((this.mode === 'arcade' || this.mode === 'online') && this.heldKeys.has('ArrowDown'));

    const p2Block =
      this.mode === 'online'
        ? this.remoteP2BlockHeld
        : this.mode === 'versus' && (this.heldKeys.has('ArrowDown') || this.heldKeys.has('KeyK'));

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

    const p2Source = this.mode === 'online' ? this.remoteP2Queued : this.p2Queued;
    const p2: FighterInput = {
      jabPressed: p2Source.jab,
      hookPressed: p2Source.hook,
      crossPressed: p2Source.cross,
      sweepPressed: p2Source.sweep,
      uppercutPressed: p2Source.uppercut,
      hammerPressed: p2Source.hammer,
      dodgePressed: p2Source.dodge,
      blockHeld: p2Block,
    };

    this.p1Queued.jab = false;
    this.p1Queued.hook = false;
    this.p1Queued.cross = false;
    this.p1Queued.sweep = false;
    this.p1Queued.uppercut = false;
    this.p1Queued.hammer = false;
    this.p1Queued.dodge = false;
    p2Source.jab = false;
    p2Source.hook = false;
    p2Source.cross = false;
    p2Source.sweep = false;
    p2Source.uppercut = false;
    p2Source.hammer = false;
    p2Source.dodge = false;

    return [p1, p2];
  }

  private loop(now: number): void {
    const dt = Math.min(40, now - this.lastFrameTime);
    this.lastFrameTime = now;

    const isOnlineGuest = this.mode === 'online' && this.net.role === 'guest';
    const isOnlineHost = this.mode === 'online' && this.net.role === 'host';

    if (this.screen === 'fight') {
      if (isOnlineGuest) {
        // Guest sends its comfortable 1P controls to Host immediately on press or block change
        const guestBlock =
          this.heldKeys.has('KeyS') || this.touchBlockHeld || this.heldKeys.has('ArrowDown');
        const hasEdgePress =
          this.p1Queued.jab ||
          this.p1Queued.hook ||
          this.p1Queued.cross ||
          this.p1Queued.sweep ||
          this.p1Queued.uppercut ||
          this.p1Queued.hammer ||
          this.p1Queued.dodge;
        this.guestInputSendAccumMs += dt;
        if (hasEdgePress || guestBlock !== this.lastSentGuestBlock || this.guestInputSendAccumMs >= 33) {
          this.net.send({
            type: 'guest_input',
            jab: this.p1Queued.jab,
            hook: this.p1Queued.hook,
            cross: this.p1Queued.cross,
            sweep: this.p1Queued.sweep,
            uppercut: this.p1Queued.uppercut,
            hammer: this.p1Queued.hammer,
            dodge: this.p1Queued.dodge,
            blockHeld: guestBlock,
          });
          this.p1Queued.jab = false;
          this.p1Queued.hook = false;
          this.p1Queued.cross = false;
          this.p1Queued.sweep = false;
          this.p1Queued.uppercut = false;
          this.p1Queued.hammer = false;
          this.p1Queued.dodge = false;
          this.lastSentGuestBlock = guestBlock;
          this.guestInputSendAccumMs = 0;
        }
        // Gentle local bob animation between 30Hz Host state sync frames
        this.engine.state.fighters[0].bobPhase += dt * 0.0055;
        this.engine.state.fighters[1].bobPhase += dt * 0.0055;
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
          if (
            this.hostSyncAccumMs >= 33 ||
            this.pendingSfxEvents.length > 0 ||
            this.engine.state.phase !== prevPhase
          ) {
            this.flushHostStateSync();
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

    const localFighterState = this.engine.state.fighters[isOnlineGuest ? 1 : 0];
    const flurryReady =
      this.screen === 'fight' && !this.paused && localFighterState.perfectDodgeTimerMs > 0;
    const superReady = this.screen === 'fight' && !this.paused && localFighterState.pressure >= 100;
    this.touchJabBtn.classList.toggle('flurry-ready', flurryReady);
    this.touchUpperBtn.classList.toggle('super-ready', superReady);
    const jabMain = this.touchJabBtn.firstElementChild;
    if (jabMain) jabMain.textContent = flurryReady ? 'FLURRY!' : 'JAB';
    const upperMain = this.touchUpperBtn.firstElementChild;
    if (upperMain) upperMain.textContent = superReady ? 'SUPER!' : 'UPPER';

    const localPadKeys = {
      dodge:
        this.heldKeys.has('KeyA') ||
        ((this.mode === 'arcade' || this.mode === 'online') && this.heldKeys.has('ArrowLeft')),
      block:
        this.heldKeys.has('KeyS') ||
        this.touchBlockHeld ||
        ((this.mode === 'arcade' || this.mode === 'online') && this.heldKeys.has('ArrowDown')),
      jab:
        this.heldKeys.has('KeyD') ||
        ((this.mode === 'arcade' || this.mode === 'online') && this.heldKeys.has('ArrowRight')),
      hook:
        this.heldKeys.has('KeyE') ||
        ((this.mode === 'arcade' || this.mode === 'online') && this.heldKeys.has('KeyZ')),
      cross:
        this.heldKeys.has('KeyR') ||
        ((this.mode === 'arcade' || this.mode === 'online') && this.heldKeys.has('KeyC')),
      sweep:
        this.heldKeys.has('KeyF') ||
        ((this.mode === 'arcade' || this.mode === 'online') && this.heldKeys.has('KeyV')),
      uppercut:
        this.heldKeys.has('KeyW') ||
        ((this.mode === 'arcade' || this.mode === 'online') && this.heldKeys.has('ArrowUp')),
      hammer:
        this.heldKeys.has('KeyQ') ||
        ((this.mode === 'arcade' || this.mode === 'online') && this.heldKeys.has('KeyX')),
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
      this.mode === 'online' ? (isOnlineGuest ? 1 : 0) : undefined,
      this.portraitMode,
    );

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
