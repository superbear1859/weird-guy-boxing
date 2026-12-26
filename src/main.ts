import './style.css';
import { sound } from './audio';
import { createMatch, MatchEngine } from './engine';
import { CANVAS_H, CANVAS_W, drawBotPreview, renderMatch } from './renderer';
import { ALL_BOT_IDS, BOT_ROSTER, getCircuitOpponents } from './roster';
import { loadStats, recordCircuitWin, saveStats, unlockBot } from './storage';
import type {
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
  private muteBtn!: HTMLButtonElement;
  private touchToggleBtn!: HTMLButtonElement;
  private menuBtn!: HTMLButtonElement;

  private stats: SavedStats = loadStats();
  private screen: ScreenId = 'title';
  private mode: GameMode = 'arcade';
  private showHelpModal = false;
  private forceTouchDeck = false;

  // Fighter Select + Interchangeable Head-Swapper state
  private p1Chassis: BotId = 'robo-boxer';
  private p1Head: BotId = 'robo-boxer';
  private p2Chassis: BotId = 'kangaroo-bot';
  private p2Head: BotId = 'kangaroo-bot';

  // Circuit progress
  private circuit: CircuitProgress | null = null;

  // Active Match Engine (and ambient attract-mode match for Title screen!)
  private engine: MatchEngine;
  private previewCanvases: Array<{ canvas: HTMLCanvasElement; chassis: BotId; head: BotId; facing: 1 | -1 }> = [];

  // Keyboard & Touch input state (4 dedicated buttons per fighter)
  private p1Queued = { jab: false, uppercut: false, dodge: false };
  private p2Queued = { jab: false, uppercut: false, dodge: false };
  private heldKeys = new Set<string>();
  private touchBlockHeld = false;

  private lastFrameTime = performance.now();

  constructor(root: HTMLElement) {
    this.root = root;
    sound.setMuted(this.stats.muted);

    // Start ambient background sparring on Title screen
    this.engine = this.createAttractMatch();

    this.buildShell();
    this.bindGlobalEvents();
    this.renderOverlay();

    requestAnimationFrame((t) => this.loop(t));
  }

  private createAttractMatch(): MatchEngine {
    const m = createMatch('arcade', 'robo-boxer', 'robo-boxer', 'kangaroo-bot', 'kangaroo-bot');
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
            <span class="brand-mini-tag">Hydraulic Boxing Bots</span>
          </div>
          <div class="topbar-actions">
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
          <button id="touch-dodge" class="touch-btn dodge">DODGE</button>
          <button id="touch-block" class="touch-btn block">HOLD BLOCK</button>
          <button id="touch-jab" class="touch-btn jab">JAB</button>
          <button id="touch-upper" class="touch-btn upper">UPPER / SUPER</button>
        </section>
      </div>
    `;

    this.canvas = document.getElementById('game-canvas') as HTMLCanvasElement;
    this.ctx = this.canvas.getContext('2d')!;
    this.overlay = document.getElementById('overlay-layer') as HTMLElement;
    this.touchDeck = document.getElementById('touch-deck') as HTMLElement;
    this.muteBtn = document.getElementById('btn-mute') as HTMLButtonElement;
    this.touchToggleBtn = document.getElementById('btn-touch-toggle') as HTMLButtonElement;
    this.menuBtn = document.getElementById('btn-menu') as HTMLButtonElement;

    this.setupCanvasResolution();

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

    // Touch controls for P1
    const bindTap = (id: string, key: 'jab' | 'uppercut' | 'dodge') => {
      const el = document.getElementById(id)!;
      const fire = (e: Event) => {
        e.preventDefault();
        sound.unlock();
        this.p1Queued[key] = true;
      };
      el.addEventListener('pointerdown', fire);
    };
    bindTap('touch-dodge', 'dodge');
    bindTap('touch-jab', 'jab');
    bindTap('touch-upper', 'uppercut');

    const blockEl = document.getElementById('touch-block')!;
    blockEl.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      sound.unlock();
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

      if (code === 'Escape') {
        if (this.showHelpModal) {
          this.showHelpModal = false;
          this.renderOverlay();
        } else if (this.screen !== 'title') {
          this.goToTitle();
        }
        return;
      }

      if ((code === 'Space' || code === 'Enter') && !e.repeat) {
        if (this.screen === 'intro') {
          this.beginFightFromIntro();
          return;
        }
        if (this.screen === 'round-break') {
          this.resumeNextRound();
          return;
        }
      }

      if (this.screen !== 'fight') return;

      this.heldKeys.add(code);
      if (e.repeat) return;

      // P1 dedicated 4-button controls: A=Dodge, S=Block, D=Jab, W=Uppercut
      if (code === 'KeyA') this.p1Queued.dodge = true;
      if (code === 'KeyD') this.p1Queued.jab = true;
      if (code === 'KeyW') this.p1Queued.uppercut = true;

      if (this.mode === 'arcade') {
        // In 1P Arcade, Arrow keys ALSO drive P1!
        if (code === 'ArrowLeft') this.p1Queued.dodge = true;
        if (code === 'ArrowRight') this.p1Queued.jab = true;
        if (code === 'ArrowUp') this.p1Queued.uppercut = true;
      } else {
        // In 2P Local Versus: Arrows or J/K/L/I drive P2 (facing left!)
        if (code === 'ArrowRight' || code === 'KeyL') this.p2Queued.dodge = true;
        if (code === 'ArrowLeft' || code === 'KeyJ') this.p2Queued.jab = true;
        if (code === 'ArrowUp' || code === 'KeyI') this.p2Queued.uppercut = true;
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

  private goToTitle(): void {
    this.screen = 'title';
    this.showHelpModal = false;
    this.circuit = null;
    this.engine = this.createAttractMatch();
    sound.startMusic('menu');
    this.renderOverlay();
  }

  private openSelect(mode: GameMode): void {
    sound.playUiConfirm();
    sound.startMusic('menu');
    this.mode = mode;
    this.screen = 'select';
    if (mode === 'arcade' && !this.stats.unlockedBots.includes(this.p1Chassis)) {
      this.p1Chassis = 'robo-boxer';
      this.p1Head = 'robo-boxer';
    }
    this.renderOverlay();
  }

  private startSelectedMode(): void {
    sound.playUiConfirm();
    if (this.mode === 'arcade') {
      const opponents = getCircuitOpponents(this.p1Chassis);
      this.circuit = {
        starterId: this.p1Chassis,
        headId: this.p1Head,
        opponents,
        currentBoutIndex: 0,
        totalTimeSec: 0,
      };
      this.screen = 'ladder';
      this.renderOverlay();
    } else {
      this.circuit = null;
      this.prepareBout(this.p1Chassis, this.p1Head, this.p2Chassis, this.p2Head);
    }
  }

  private launchCurrentCircuitBout(): void {
    if (!this.circuit) return;
    sound.playUiConfirm();
    const oppId = this.circuit.opponents[this.circuit.currentBoutIndex];
    this.prepareBout(this.circuit.starterId, this.circuit.headId, oppId, oppId);
  }

  private prepareBout(p1C: BotId, p1H: BotId, p2C: BotId, p2H: BotId): void {
    const match = createMatch(this.mode, p1C, p1H, p2C, p2H);
    this.engine = new MatchEngine(match);
    this.engine.onRoundBreak = () => {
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
    this.screen = 'fight';
    this.heldKeys.clear();
    this.p1Queued = { jab: false, uppercut: false, dodge: false };
    this.p2Queued = { jab: false, uppercut: false, dodge: false };
    sound.startMusic('fight');
    this.renderOverlay();
  }

  private resumeNextRound(): void {
    sound.playUiConfirm();
    this.screen = 'fight';
    this.heldKeys.clear();
    this.engine.startNextRound();
    this.renderOverlay();
  }

  private handleMatchEnded(finishedState: MatchState): void {
    const res = finishedState.result;
    if (res) {
      this.stats.totalHeadPops += res.scores[0] + res.scores[1];
      if (this.mode === 'versus') {
        this.stats.versusMatches += 1;
        saveStats(this.stats);
      } else if (this.circuit && res.winnerSide === 0) {
        this.circuit.totalTimeSec += res.elapsedSec;
        const defeated = this.circuit.opponents[this.circuit.currentBoutIndex];
        this.stats = unlockBot(this.stats, defeated);

        if (this.circuit.currentBoutIndex >= this.circuit.opponents.length - 1) {
          this.stats = recordCircuitWin(
            this.stats,
            this.circuit.starterId,
            this.circuit.totalTimeSec,
          );
        } else {
          saveStats(this.stats);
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
    this.circuit.currentBoutIndex += 1;
    this.screen = 'ladder';
    this.renderOverlay();
  }

  private renderOverlay(): void {
    this.previewCanvases = [];
    this.menuBtn.style.display = this.screen === 'title' ? 'none' : 'inline-block';

    if (this.screen === 'fight') {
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

  private renderTitleOverlay(): void {
    const beltsText =
      this.stats.championshipBelts.length > 0
        ? `🏆 Belts: ${this.stats.championshipBelts.map((id) => BOT_ROSTER[id].name).join(', ')}`
        : '🏆 Lab Belt: Unclaimed';
    const bestText =
      this.stats.bestCircuitSec !== null ? `⏱ Best Circuit: ${this.stats.bestCircuitSec}s` : '';

    this.overlay.innerHTML = `
      <div class="panel title-panel">
        <div class="title-kicker">STEM Workbench Arcade • Punch-Out!! Meets Hydraulic Bots</div>
        <h1 class="hero-title">WEIRD GUY BOXING</h1>
        <p class="hero-sub">
          Battle with <strong>Robo-Boxer</strong>, <strong>Kangaroo-Bot</strong>, and 3 goofy DIY hydraulic bots!
          Read telegraphs, lean-dodge to charge Hydraulic Pressure, and <strong>POP heads backward</strong> on the tabletop scoreboard.
        </p>
        <div class="cta-stack">
          <button id="btn-start-arcade" class="btn btn-primary">1P Arcade Circuit (4 Bouts)</button>
          <button id="btn-start-versus" class="btn btn-orange">2P Local Versus (Shared Keyboard)</button>
          <div class="cta-row">
            <button id="btn-how-to-play" class="btn btn-amber btn-sm">Controls &amp; Rules</button>
          </div>
        </div>
        <div class="stats-strip">
          <span>${beltsText}</span>
          <span>💥 Head-Pops: ${this.stats.totalHeadPops}</span>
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
      this.showHelpModal = true;
      this.renderOverlay();
    });
  }

  private renderHelpOverlay(): void {
    this.overlay.innerHTML = `
      <div class="panel modal-panel" style="width:min(660px,96%);">
        <div class="panel-header">
          <h2 class="panel-title">HOW TO BOX (HYDRAULIC STYLE)</h2>
          <button id="btn-close-help" class="btn btn-sm">Close</button>
        </div>
        <div class="help-grid">
          <div class="help-box">
            <h3>Player 1 Controls (Also Arrows in 1P)</h3>
            <div><strong>D</strong> — Fast <strong>Jab</strong> (interrupts &amp; combos)</div>
            <div><strong>W</strong> — Heavy <strong>Uppercut</strong> (cracks Block!)</div>
            <div><strong>A</strong> — Lean-Back <strong>Dodge</strong> (time right = Perfect Dodge!)</div>
            <div><strong>S</strong> — Hold <strong>Block</strong> (stops Jabs cleanly)</div>
          </div>
          <div class="help-box">
            <h3>Player 2 Controls (2P Versus)</h3>
            <div><strong>← or J</strong> — Fast <strong>Jab</strong></div>
            <div><strong>↑ or I</strong> — Heavy <strong>Uppercut / Super</strong></div>
            <div><strong>→ or L</strong> — Lean-Back <strong>Dodge</strong></div>
            <div><strong>↓ or K</strong> — Hold <strong>Block</strong></div>
          </div>
          <div class="help-box">
            <h3>Hydraulic Pressure &amp; Hydro-Super</h3>
            <div>Perfect Dodges &amp; clean hits pump your <strong>Hydraulic Pressure</strong> to 100%. At full pressure, press <strong>Uppercut</strong> to unleash an instant-pop <strong>HYDRO-SUPER!</strong></div>
          </div>
          <div class="help-box">
            <h3>Scoring &amp; Head-Pop TKO</h3>
            <div>Drain HP or land an unblocked Hydro-Super to <strong>POP your opponent's head back</strong> (+1 on the flip scoreboard). First to <strong>3 Head-Pops (TKO)</strong> or highest score after 3 rounds wins!</div>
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
      ? '2P VERSUS — FIGHTER & HEAD SWAPPER'
      : '1P ARCADE — PICK BOT & SWAP HEAD';

    this.overlay.innerHTML = `
      <div class="panel select-panel">
        <div class="panel-header">
          <h2 class="panel-title">${title}</h2>
          <button id="btn-back-title" class="btn btn-sm">Back</button>
        </div>

        <div class="select-grid ${isVersus ? 'two-col' : ''}">
          ${this.buildFighterPickerHtml(0, isVersus)}
          ${isVersus ? this.buildFighterPickerHtml(1, true) : ''}
        </div>

        <div class="cta-row">
          <button id="btn-confirm-select" class="btn ${isVersus ? 'btn-orange' : 'btn-primary'}">
            ${isVersus ? 'RING THE BELL! (START 2P MATCH)' : 'ENTER THE LAB CIRCUIT →'}
          </button>
        </div>
      </div>
    `;

    document.getElementById('btn-back-title')!.addEventListener('click', () => {
      sound.playUiClick();
      this.goToTitle();
    });
    document.getElementById('btn-confirm-select')!.addEventListener('click', () => {
      this.startSelectedMode();
    });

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
    const powerRating = Math.round((s.uppercutDamage / 26) * 10);

    const chassisButtons = ALL_BOT_IDS.map((id) => {
      const bot = BOT_ROSTER[id];
      const unlocked = allUnlocked || this.stats.unlockedBots.includes(id);
      const selected = id === chassisId;
      return `
        <button
          class="chassis-btn ${selected ? 'selected' : ''} ${!unlocked ? 'locked' : ''}"
          data-side="${side}"
          data-chassis="${id}"
          ${!unlocked ? 'disabled title="Defeat in Arcade Circuit to unlock!"' : ''}
        >
          ${unlocked ? bot.name : `🔒 ${bot.name}`}
        </button>
      `;
    }).join('');

    return `
      <div class="picker-box">
        <div class="picker-top">
          <div class="preview-wrap">
            <canvas id="preview-canvas-${side}" class="preview-canvas" width="296" height="284"></canvas>
          </div>
          <div class="bot-meta">
            <div class="bot-name-row">
              <span class="bot-name">${side === 0 ? 'P1' : 'P2'}: ${chassis.name}</span>
              <span class="kit-tag">${chassis.kitOfficial ? 'Official Kit Bot' : 'Weird DIY Bot'}</span>
            </div>
            <p class="bot-bio">${chassis.bio}</p>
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
            <span class="head-swap-label">Interchangeable Kit Head</span>
            <span class="head-swap-name">${head.name} Head ${headId !== chassisId ? '(SWAPPED!)' : '(Stock)'}</span>
            <span class="head-swap-gag">Pop Gag: ${head.headGagLabel}</span>
          </div>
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
      const cur = side === 0 ? this.p1Head : this.p2Head;
      const idx = ALL_BOT_IDS.indexOf(cur);
      const nextId = ALL_BOT_IDS[(idx + delta + ALL_BOT_IDS.length) % ALL_BOT_IDS.length];
      if (side === 0) this.p1Head = nextId;
      else this.p2Head = nextId;
      this.renderOverlay();
    };

    document.getElementById(`head-prev-${side}`)!.addEventListener('click', () => cycleHead(-1));
    document.getElementById(`head-next-${side}`)!.addEventListener('click', () => cycleHead(1));
  }

  private renderLadderOverlay(): void {
    if (!this.circuit) return;
    const c = this.circuit;
    const currentOpp = BOT_ROSTER[c.opponents[c.currentBoutIndex]];

    const nodesHtml = c.opponents
      .map((id, idx) => {
        const bot = BOT_ROSTER[id];
        const status =
          idx < c.currentBoutIndex ? 'done' : idx === c.currentBoutIndex ? 'current' : '';
        const label = idx === 3 ? 'TITLE BOUT 🏆' : `BOUT ${idx + 1}`;
        return `
          <div class="ladder-node ${status}">
            <span class="ladder-bout-num">${idx < c.currentBoutIndex ? '✓ ' : ''}${label}</span>
            <span class="ladder-bout-name">${bot.name}</span>
            <span class="ladder-bout-sub">${bot.nickname}</span>
          </div>
        `;
      })
      .join('');

    this.overlay.innerHTML = `
      <div class="panel ladder-panel">
        <div class="panel-header">
          <h2 class="panel-title">WORKBENCH CIRCUIT LADDER</h2>
          <span class="kit-tag">Fighter: ${BOT_ROSTER[c.starterId].name}</span>
        </div>

        <div class="ladder-track">${nodesHtml}</div>

        <div class="quote-box">
          <strong>NEXT CHALLENGER — ${currentOpp.name.toUpperCase()}:</strong>
          "${currentOpp.introQuote}"
        </div>
        <div class="tip-box">
          <strong>COACH'S SCOUTING REPORT:</strong> ${currentOpp.cornerTip}
        </div>

        <div class="cta-row">
          <button id="btn-ladder-fight" class="btn btn-primary">
            STEP INTO THE RING (BOUT ${c.currentBoutIndex + 1}/4)
          </button>
        </div>
      </div>
    `;

    document.getElementById('btn-ladder-fight')!.addEventListener('click', () => {
      this.launchCurrentCircuitBout();
    });
  }

  private renderIntroOverlay(): void {
    const s = this.engine.state;
    const p1 = BOT_ROSTER[s.fighters[0].chassisId];
    const p2 = BOT_ROSTER[s.fighters[1].chassisId];
    const boutLabel =
      this.mode === 'versus'
        ? '2P WORKBENCH EXHIBITION'
        : this.circuit && this.circuit.currentBoutIndex === 3
          ? '🏆 LAB CHAMPIONSHIP TITLE BOUT 🏆'
          : `CIRCUIT BOUT ${(this.circuit?.currentBoutIndex ?? 0) + 1} OF 4`;

    this.overlay.innerHTML = `
      <div class="panel intro-panel">
        <div class="panel-header">
          <h2 class="panel-title">${boutLabel}</h2>
          <span class="kit-tag">First to 3 Head-Pops (TKO)</span>
        </div>

        <div class="vs-row">
          <div class="corner-card">
            <span class="kit-tag">IN THE LEFT CORNER</span>
            <div class="preview-wrap" style="width:130px;height:124px;">
              <canvas id="intro-canvas-0" class="preview-canvas" width="260" height="248"></canvas>
            </div>
            <div class="bot-name">${p1.name}</div>
            <div class="ladder-bout-sub">${p1.origin} • ${p1.record}</div>
          </div>

          <div class="vs-badge">VS</div>

          <div class="corner-card">
            <span class="kit-tag">IN THE RIGHT CORNER</span>
            <div class="preview-wrap" style="width:130px;height:124px;">
              <canvas id="intro-canvas-1" class="preview-canvas" width="260" height="248"></canvas>
            </div>
            <div class="bot-name">${p2.name}</div>
            <div class="ladder-bout-sub">${p2.origin} • ${p2.record}</div>
          </div>
        </div>

        <div class="quote-box">
          <strong>${p2.name}:</strong> "${p2.introQuote}"
        </div>
        ${
          this.mode === 'arcade'
            ? `<div class="tip-box"><strong>CORNER TIP:</strong> ${p2.cornerTip}</div>`
            : `<div class="tip-box"><strong>P1:</strong> A Dodge / S Block / D Jab / W Uppercut &nbsp;•&nbsp; <strong>P2:</strong> → Dodge / ↓ Block / ← Jab / ↑ Uppercut</div>`
        }

        <div class="cta-row">
          <button id="btn-ring-bell" class="btn btn-orange">DING! DING! FIGHT! (SPACE)</button>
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
  }

  private renderRoundBreakOverlay(): void {
    const s = this.engine.state;
    const p1 = BOT_ROSTER[s.fighters[0].chassisId];
    const p2 = BOT_ROSTER[s.fighters[1].chassisId];
    const goingSuddenDeath = s.round >= s.maxRounds;
    const banter = p2.betweenRoundQuotes[(s.round - 1) % p2.betweenRoundQuotes.length];

    this.overlay.innerHTML = `
      <div class="panel modal-panel">
        <h2 class="panel-title">
          ${goingSuddenDeath ? '⚡ TIED AFTER 3 ROUNDS! ⚡' : `END OF ROUND ${s.round}`}
        </h2>
        <div class="score-summary">
          <span class="score-pill" style="background:${p1.palette.primary};">${s.fighters[0].headPopsScored}</span>
          <span>–</span>
          <span class="score-pill" style="background:${p2.palette.primary};">${s.fighters[1].headPopsScored}</span>
        </div>
        <div class="quote-box"><strong>${p2.name}:</strong> "${banter}"</div>
        <div class="tip-box">
          <strong>CORNER ADVICE:</strong> ${
            goingSuddenDeath
              ? 'Sudden Death! Hydraulic pressure surges faster—one clean Head-Pop takes the entire match!'
              : p2.cornerTip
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
      this.circuit.currentBoutIndex >= this.circuit.opponents.length - 1;

    const headline = isCircuitComplete
      ? '🏆 NEW WORKBENCH CHAMPION! 🏆'
      : isArcade
        ? p1Won
          ? `VICTORY BY ${res.method}!`
          : `DEFEATED BY ${res.method}`
        : `PLAYER ${res.winnerSide + 1} (${winner.name.toUpperCase()}) WINS!`;

    this.overlay.innerHTML = `
      <div class="panel modal-panel">
        <h2 class="panel-title">${headline}</h2>
        <div class="score-summary">
          <span class="score-pill" style="background:${p1.palette.primary};">${res.scores[0]}</span>
          <span>–</span>
          <span class="score-pill" style="background:${p2.palette.primary};">${res.scores[1]}</span>
        </div>
        <div class="quote-box"><strong>${winner.name}:</strong> "${winner.victoryQuote}"</div>
        <div class="stats-strip">
          <span>⏱ ${res.elapsedSec}s</span>
          <span>✨ P1 Perfect Dodges: ${res.perfectDodges[0]}</span>
          <span>⚡ Hydro-Supers: ${res.supersLanded[0] + res.supersLanded[1]}</span>
        </div>
        ${
          isArcade && p1Won && !isCircuitComplete
            ? `<div class="tip-box">🔓 <strong>${p2.name}</strong> unlocked for Arcade selection! Ready for Bout ${(this.circuit?.currentBoutIndex ?? 0) + 2}?</div>`
            : isCircuitComplete
              ? `<div class="tip-box">🎉 You conquered the entire Lab Circuit in <strong>${this.circuit?.totalTimeSec}s</strong> and claimed the Championship Belt for <strong>${p1.name}</strong>!</div>`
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
      uppercutPressed: this.p1Queued.uppercut,
      dodgePressed: this.p1Queued.dodge,
      blockHeld: p1Block,
    };
    const p2: FighterInput = {
      jabPressed: this.p2Queued.jab,
      uppercutPressed: this.p2Queued.uppercut,
      dodgePressed: this.p2Queued.dodge,
      blockHeld: p2Block,
    };

    this.p1Queued.jab = false;
    this.p1Queued.uppercut = false;
    this.p1Queued.dodge = false;
    this.p2Queued.jab = false;
    this.p2Queued.uppercut = false;
    this.p2Queued.dodge = false;

    return [p1, p2];
  }

  private loop(now: number): void {
    const dt = Math.min(40, now - this.lastFrameTime);
    this.lastFrameTime = now;

    // Step active fight OR title-screen ambient robot sparring!
    if (this.screen === 'fight') {
      const [p1In, p2In] = this.consumeInputs();
      this.engine.step(dt, p1In, p2In);
    } else if (this.screen === 'title') {
      // Gentle attract-mode shadow boxing behind the title card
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

    const activeKeys = {
      p1: {
        dodge: this.heldKeys.has('KeyA') || (this.mode === 'arcade' && this.heldKeys.has('ArrowLeft')),
        block:
          this.heldKeys.has('KeyS') ||
          this.touchBlockHeld ||
          (this.mode === 'arcade' && this.heldKeys.has('ArrowDown')),
        jab: this.heldKeys.has('KeyD') || (this.mode === 'arcade' && this.heldKeys.has('ArrowRight')),
        uppercut: this.heldKeys.has('KeyW') || (this.mode === 'arcade' && this.heldKeys.has('ArrowUp')),
      },
      p2: {
        dodge: this.heldKeys.has('ArrowRight') || this.heldKeys.has('KeyL'),
        block: this.heldKeys.has('ArrowDown') || this.heldKeys.has('KeyK'),
        jab: this.heldKeys.has('ArrowLeft') || this.heldKeys.has('KeyJ'),
        uppercut: this.heldKeys.has('ArrowUp') || this.heldKeys.has('KeyI'),
      },
    };

    renderMatch(this.ctx, this.engine.state, now, activeKeys);

    // Render any live animated Head-Swapper / Intro preview canvases!
    for (const item of this.previewCanvases) {
      const pctx = item.canvas.getContext('2d');
      if (!pctx) continue;
      pctx.clearRect(0, 0, item.canvas.width, item.canvas.height);
      pctx.save();
      pctx.translate(item.canvas.width / 2, item.canvas.height - 24);
      drawBotPreview(pctx, item.chassis, item.head, now, item.facing);
      pctx.restore();
    }

    requestAnimationFrame((t) => this.loop(t));
  }
}

const appRoot = document.getElementById('app');
if (appRoot) {
  new WeirdGuyBoxingApp(appRoot);
}
