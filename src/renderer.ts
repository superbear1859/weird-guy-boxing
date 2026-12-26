import { BOT_ROSTER } from './roster';
import type { BotId, FighterState, MatchState } from './types';

export const CANVAS_W = 960;
export const CANVAS_H = 540;

const INK = '#182230';

function roundRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
): void {
  const rad = Math.min(r, Math.abs(w) / 2, Math.abs(h) / 2);
  ctx.beginPath();
  ctx.moveTo(x + rad, y);
  ctx.arcTo(x + w, y, x + w, y + h, rad);
  ctx.arcTo(x + w, y + h, x, y + h, rad);
  ctx.arcTo(x, y + h, x, y, rad);
  ctx.arcTo(x, y, x + w, y, rad);
  ctx.closePath();
}

export function renderMatch(
  ctx: CanvasRenderingContext2D,
  state: MatchState,
  timeMs: number,
  activeKeys?: { p1: Record<string, boolean>; p2: Record<string, boolean> },
): void {
  ctx.save();

  // Camera shake
  if (state.shakeMs > 0) {
    const mag = state.shakeIntensity * Math.min(1, state.shakeMs / 180);
    const sx = (Math.random() - 0.5) * mag * 2;
    const sy = (Math.random() - 0.5) * mag * 2;
    ctx.translate(sx, sy);
  }

  drawWorkbenchBackdrop(ctx, state, timeMs);
  drawRingBack(ctx);
  drawFlipScoreboard(ctx, state, timeMs);

  // Draw fighters (attacker on top so punches overlap cleanly!)
  const f0 = state.fighters[0];
  const f1 = state.fighters[1];
  const p0Attacking = f0.action.endsWith('_active') || f0.action.endsWith('_windup');
  if (p0Attacking) {
    drawFighterOnRing(ctx, f1, timeMs);
    drawFighterOnRing(ctx, f0, timeMs);
  } else {
    drawFighterOnRing(ctx, f0, timeMs);
    drawFighterOnRing(ctx, f1, timeMs);
  }

  drawRingFrontRopes(ctx);
  drawParticles(ctx, state);
  drawCallouts(ctx, state);

  // Screen flash on huge impacts / Head-Pops
  if (state.flashAlpha > 0.01) {
    ctx.save();
    ctx.globalAlpha = state.flashAlpha;
    ctx.fillStyle = state.flashColor;
    ctx.fillRect(-30, -30, CANVAS_W + 60, CANVAS_H + 60);
    ctx.restore();
  }

  ctx.restore();

  // HUD & Banners stay crisp without camera shake
  drawHud(ctx, state, timeMs, activeKeys);
  if (state.phase === 'ready_banner') {
    drawCenterBanner(ctx, state.bannerText, state.bannerSubtext, timeMs);
  }
}

function drawWorkbenchBackdrop(
  ctx: CanvasRenderingContext2D,
  state: MatchState,
  timeMs: number,
): void {
  // Warm bright STEM workshop wall
  const wallGrad = ctx.createLinearGradient(0, 0, 0, 355);
  wallGrad.addColorStop(0, '#F5EFE2');
  wallGrad.addColorStop(0.75, '#EAE0CC');
  wallGrad.addColorStop(1, '#D8C8AE');
  ctx.fillStyle = wallGrad;
  ctx.fillRect(-30, -30, CANVAS_W + 60, 390);

  // Subtle pegboard holes across upper wall
  ctx.fillStyle = 'rgba(120, 102, 78, 0.16)';
  for (let y = 84; y <= 290; y += 26) {
    for (let x = 28; x <= CANVAS_W - 28; x += 28) {
      ctx.beginPath();
      ctx.arc(x, y, 2.2, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  // Workshop blueprint poster on left wall
  ctx.save();
  ctx.translate(78, 128);
  ctx.rotate(-0.03);
  ctx.fillStyle = '#1E4E8C';
  ctx.strokeStyle = '#F8FAFC';
  ctx.lineWidth = 3;
  roundRect(ctx, 0, 0, 142, 100, 5);
  ctx.fill();
  ctx.stroke();
  // Blueprint piston diagram
  ctx.strokeStyle = 'rgba(186, 230, 253, 0.7)';
  ctx.lineWidth = 1.6;
  ctx.strokeRect(16, 24, 52, 24);
  ctx.beginPath();
  ctx.moveTo(68, 36);
  ctx.lineTo(118, 36);
  ctx.arc(118, 36, 9, 0, Math.PI * 2);
  ctx.moveTo(16, 66);
  ctx.lineTo(122, 66);
  ctx.moveTo(16, 78);
  ctx.lineTo(94, 78);
  ctx.stroke();
  ctx.fillStyle = '#BAE6FD';
  ctx.font = '700 9px "Chakra Petch", sans-serif';
  ctx.fillText('HYDRO-LINK MK.II', 16, 17);
  ctx.restore();

  // Workshop shelf & jar on right wall
  ctx.save();
  ctx.fillStyle = '#B08968';
  ctx.strokeStyle = INK;
  ctx.lineWidth = 2.5;
  roundRect(ctx, 735, 198, 185, 14, 4);
  ctx.fill();
  ctx.stroke();
  // Small fluid bottles on shelf
  const bottleColors = ['#22D3EE', '#FB923C', '#84CC16'];
  bottleColors.forEach((col, i) => {
    const bx = 758 + i * 48;
    ctx.fillStyle = 'rgba(255,255,255,0.72)';
    roundRect(ctx, bx, 152, 26, 46, 6);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = col;
    roundRect(ctx, bx + 3, 170, 20, 25, 3);
    ctx.fill();
    ctx.fillStyle = '#475569';
    roundRect(ctx, bx + 5, 144, 16, 9, 2);
    ctx.fill();
    ctx.stroke();
  });
  ctx.restore();

  // Wooden workbench surface
  const benchGrad = ctx.createLinearGradient(0, 342, 0, CANVAS_H);
  benchGrad.addColorStop(0, '#D4A373');
  benchGrad.addColorStop(0.65, '#BC8A5F');
  benchGrad.addColorStop(1, '#8B5E3C');
  ctx.fillStyle = benchGrad;
  ctx.fillRect(-30, 342, CANVAS_W + 60, CANVAS_H - 310);

  // Workbench back edge line
  ctx.strokeStyle = INK;
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.moveTo(-30, 344);
  ctx.lineTo(CANVAS_W + 30, 344);
  ctx.stroke();

  // Self-healing green STEM cutting mat (trapezoid perspective)
  ctx.save();
  ctx.beginPath();
  ctx.moveTo(92, 356);
  ctx.lineTo(868, 356);
  ctx.lineTo(932, 506);
  ctx.lineTo(28, 506);
  ctx.closePath();
  const matGrad = ctx.createLinearGradient(0, 356, 0, 506);
  matGrad.addColorStop(0, '#1B6B58');
  matGrad.addColorStop(1, '#124D40');
  ctx.fillStyle = matGrad;
  ctx.fill();
  ctx.strokeStyle = INK;
  ctx.lineWidth = 3;
  ctx.stroke();

  // Cutting mat border & ruler ticks
  ctx.strokeStyle = 'rgba(209, 250, 229, 0.25)';
  ctx.lineWidth = 1.2;
  ctx.beginPath();
  ctx.moveTo(106, 366);
  ctx.lineTo(854, 366);
  ctx.lineTo(906, 494);
  ctx.lineTo(54, 494);
  ctx.closePath();
  ctx.stroke();

  for (let i = 0; i <= 24; i++) {
    const t = i / 24;
    const x = 68 + t * (892 - 68);
    const len = i % 4 === 0 ? 11 : 6;
    ctx.beginPath();
    ctx.moveTo(x, 494);
    ctx.lineTo(x, 494 - len);
    ctx.stroke();
  }
  ctx.restore();

  // Scattered plastic spare gears on workbench corners
  drawSpareGear(ctx, 118, 456, 17, '#F59E0B', timeMs * 0.0002);
  drawSpareGear(ctx, 848, 452, 15, '#38BDF8', -timeMs * 0.00025);

  // Handheld hydraulic control blocks at far left & far right with curved clear vinyl hoses!
  drawHydraulicController(ctx, 0, state.fighters[0], timeMs);
  drawHydraulicController(ctx, 1, state.fighters[1], timeMs);
}

function drawSpareGear(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  r: number,
  color: string,
  angle: number,
): void {
  ctx.save();
  ctx.translate(cx, cy);
  ctx.scale(1, 0.58);
  ctx.rotate(angle);
  ctx.fillStyle = color;
  ctx.strokeStyle = INK;
  ctx.lineWidth = 2.2;
  ctx.beginPath();
  const teeth = 8;
  for (let i = 0; i < teeth * 2; i++) {
    const rad = i % 2 === 0 ? r : r * 0.72;
    const a = (Math.PI * i) / teeth;
    const px = Math.cos(a) * rad;
    const py = Math.sin(a) * rad;
    if (i === 0) ctx.moveTo(px, py);
    else ctx.lineTo(px, py);
  }
  ctx.closePath();
  ctx.fill();
  ctx.stroke();
  ctx.fillStyle = '#124D40';
  ctx.beginPath();
  ctx.arc(0, 0, r * 0.3, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();
  ctx.restore();
}

function drawHydraulicController(
  ctx: CanvasRenderingContext2D,
  side: 0 | 1,
  fighter: FighterState,
  timeMs: number,
): void {
  const pal = BOT_ROSTER[fighter.chassisId].palette;
  const isLeft = side === 0;
  const cx = isLeft ? 78 : CANVAS_W - 78;
  const cy = 415;

  // Curved vinyl hose from handheld controller into the bot base!
  const botBaseX = isLeft ? 315 : 645;
  const botBaseY = 408;
  const cp1x = isLeft ? 155 : CANVAS_W - 155;
  const cp1y = 485;
  const cp2x = isLeft ? 235 : CANVAS_W - 235;
  const cp2y = 465;

  drawClearHydraulicTube(
    ctx,
    cx + (isLeft ? 30 : -30),
    cy + 12,
    cp1x,
    cp1y,
    cp2x,
    cp2y,
    botBaseX,
    botBaseY,
    pal.fluid,
    pal.fluidGlow,
    fighter.fluidPulse,
    fighter.pressure >= 100,
    timeMs,
    10,
  );

  // Second upper hose
  drawClearHydraulicTube(
    ctx,
    cx + (isLeft ? 24 : -24),
    cy - 4,
    cp1x + (isLeft ? 10 : -10),
    cp1y - 34,
    cp2x,
    cp2y - 36,
    botBaseX + (isLeft ? 10 : -10),
    botBaseY - 28,
    pal.fluid,
    pal.fluidGlow,
    fighter.fluidPulse,
    fighter.pressure >= 100,
    timeMs + 400,
    8,
  );

  // Handheld plastic piston controller block
  ctx.save();
  ctx.translate(cx, cy);
  ctx.fillStyle = pal.frame;
  ctx.strokeStyle = INK;
  ctx.lineWidth = 2.8;
  roundRect(ctx, -38, -22, 76, 48, 10);
  ctx.fill();
  ctx.stroke();

  // Colored top bezel
  ctx.fillStyle = pal.primary;
  roundRect(ctx, -32, -16, 64, 18, 6);
  ctx.fill();
  ctx.stroke();

  // Two plunger pistons sticking up that depress when punching/dodging!
  const jabPush = fighter.armJabExt > 0.1 ? 8 : 0;
  const upperPush = fighter.armUpperExt > 0.1 ? 10 : 0;
  const dodgePush = fighter.waistLean < -0.3 ? 8 : 0;

  const plungers = [
    { x: -18, push: jabPush, col: pal.accent },
    { x: 0, push: upperPush, col: pal.fluid },
    { x: 18, push: dodgePush, col: pal.primaryLight },
  ];
  for (const pl of plungers) {
    ctx.fillStyle = '#CBD5E1';
    ctx.fillRect(pl.x - 4, -36 + pl.push, 8, 22 - pl.push);
    ctx.strokeRect(pl.x - 4, -36 + pl.push, 8, 22 - pl.push);
    ctx.fillStyle = pl.col;
    roundRect(ctx, pl.x - 8, -42 + pl.push, 16, 9, 4);
    ctx.fill();
    ctx.stroke();
  }
  ctx.restore();
}

function drawClearHydraulicTube(
  ctx: CanvasRenderingContext2D,
  x0: number,
  y0: number,
  cx1: number,
  cy1: number,
  cx2: number,
  cy2: number,
  x1: number,
  y1: number,
  fluidColor: string,
  glowColor: string,
  pulse: number,
  superCharged: boolean,
  timeMs: number,
  width: number,
): void {
  ctx.save();
  ctx.lineCap = 'round';

  // Outer ink outline
  ctx.beginPath();
  ctx.moveTo(x0, y0);
  ctx.bezierCurveTo(cx1, cy1, cx2, cy2, x1, y1);
  ctx.strokeStyle = INK;
  ctx.lineWidth = width + 4;
  ctx.stroke();

  // Clear vinyl outer casing
  ctx.strokeStyle = 'rgba(241, 245, 249, 0.85)';
  ctx.lineWidth = width;
  ctx.stroke();

  // Colored hydraulic fluid core
  ctx.strokeStyle = superCharged && Math.sin(timeMs * 0.02) > 0 ? '#FEF08A' : fluidColor;
  ctx.lineWidth = Math.max(3, width - 3.5);
  ctx.stroke();

  // Animated sloshing fluid bubbles / pressure surge dashes
  ctx.setLineDash([7, 14]);
  ctx.lineDashOffset = -(timeMs * (0.045 + pulse * 0.14 + (superCharged ? 0.09 : 0)));
  ctx.strokeStyle = glowColor;
  ctx.lineWidth = Math.max(2, width - 5.5);
  ctx.stroke();

  // Glossy vinyl specular highlight
  ctx.setLineDash([]);
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.52)';
  ctx.lineWidth = 1.8;
  ctx.stroke();
  ctx.restore();
}

function drawRingBack(ctx: CanvasRenderingContext2D): void {
  // Tabletop plastic ring base platform
  ctx.save();

  // Drop shadow on cutting mat
  ctx.fillStyle = 'rgba(0, 0, 0, 0.28)';
  ctx.beginPath();
  ctx.ellipse(480, 444, 295, 30, 0, 0, Math.PI * 2);
  ctx.fill();

  // Ring apron (front bevel)
  ctx.fillStyle = '#334155';
  ctx.strokeStyle = INK;
  ctx.lineWidth = 3;
  roundRect(ctx, 204, 412, 552, 34, 8);
  ctx.fill();
  ctx.stroke();

  // Ring canvas deck
  ctx.beginPath();
  ctx.moveTo(234, 372);
  ctx.lineTo(726, 372);
  ctx.lineTo(756, 418);
  ctx.lineTo(204, 418);
  ctx.closePath();
  const deckGrad = ctx.createLinearGradient(0, 372, 0, 418);
  deckGrad.addColorStop(0, '#F8FAFC');
  deckGrad.addColorStop(1, '#E2E8F0');
  ctx.fillStyle = deckGrad;
  ctx.fill();
  ctx.stroke();

  // Center ring medallion
  ctx.strokeStyle = 'rgba(30, 120, 214, 0.25)';
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.ellipse(480, 396, 78, 12, 0, 0, Math.PI * 2);
  ctx.stroke();

  // Back corner posts
  const backPosts = [
    { x: 242, col: '#2563EB' },
    { x: 718, col: '#EA580C' },
  ];
  for (const p of backPosts) {
    ctx.fillStyle = p.col;
    ctx.strokeStyle = INK;
    ctx.lineWidth = 2.6;
    roundRect(ctx, p.x - 9, 258, 18, 122, 6);
    ctx.fill();
    ctx.stroke();
    // Knob cap
    ctx.fillStyle = '#F8FAFC';
    ctx.beginPath();
    ctx.arc(p.x, 258, 10, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
  }

  // Back ring ropes
  const ropeYs = [282, 314, 346];
  const ropeCols = ['#EF4444', '#F8FAFC', '#3B82F6'];
  ropeYs.forEach((ry, idx) => {
    ctx.strokeStyle = INK;
    ctx.lineWidth = 7;
    ctx.beginPath();
    ctx.moveTo(244, ry);
    ctx.lineTo(716, ry);
    ctx.stroke();
    ctx.strokeStyle = ropeCols[idx];
    ctx.lineWidth = 3.5;
    ctx.stroke();
  });

  ctx.restore();
}

function drawRingFrontRopes(ctx: CanvasRenderingContext2D): void {
  // Subtle front corner posts at edges so bots stay 100% unobstructed!
  ctx.save();
  const frontPosts = [
    { x: 208, col: '#2563EB' },
    { x: 752, col: '#EA580C' },
  ];
  for (const p of frontPosts) {
    ctx.fillStyle = p.col;
    ctx.strokeStyle = INK;
    ctx.lineWidth = 2.8;
    roundRect(ctx, p.x - 10, 354, 20, 82, 6);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = '#F8FAFC';
    ctx.beginPath();
    ctx.arc(p.x, 354, 11, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
  }

  // Low front cable cord
  ctx.strokeStyle = INK;
  ctx.lineWidth = 5;
  ctx.beginPath();
  ctx.moveTo(212, 396);
  ctx.quadraticCurveTo(480, 405, 748, 396);
  ctx.stroke();
  ctx.strokeStyle = 'rgba(248, 250, 252, 0.72)';
  ctx.lineWidth = 2.4;
  ctx.stroke();
  ctx.restore();
}

function drawFlipScoreboard(
  ctx: CanvasRenderingContext2D,
  state: MatchState,
  timeMs: number,
): void {
  // Tabletop plastic flip-card scoreboard right behind center ring!
  const cx = 480;
  const topY = 92;

  ctx.save();

  // Stand legs into ring apron
  ctx.fillStyle = '#E2E8F0';
  ctx.strokeStyle = INK;
  ctx.lineWidth = 2.6;
  ctx.fillRect(cx - 72, topY + 72, 14, 128);
  ctx.strokeRect(cx - 72, topY + 72, 14, 128);
  ctx.fillRect(cx + 58, topY + 72, 14, 128);
  ctx.strokeRect(cx + 58, topY + 72, 14, 128);

  // Main tabletop scoreboard body
  ctx.fillStyle = '#1E293B';
  roundRect(ctx, cx - 104, topY, 208, 86, 12);
  ctx.fill();
  ctx.stroke();

  // Yellow STEM lab header bar
  ctx.fillStyle = '#F59E0B';
  roundRect(ctx, cx - 96, topY + 6, 192, 18, 5);
  ctx.fill();
  ctx.fillStyle = INK;
  ctx.font = '700 10px "Chakra Petch", sans-serif';
  ctx.textAlign = 'center';
  const headerText = state.suddenDeath
    ? '⚡ SUDDEN DEATH — NEXT POP WINS ⚡'
    : `HEAD-POP SCOREBOARD • ROUND ${state.round}/${state.maxRounds}`;
  ctx.fillText(headerText, cx, topY + 18.5);

  // P1 & P2 flip cards
  const cards = [
    {
      x: cx - 88,
      score: state.fighters[0].headPopsScored,
      color: BOT_ROSTER[state.fighters[0].chassisId].palette.primary,
      flipMs: state.scoreboardFlipTimerMs[0],
    },
    {
      x: cx + 38,
      score: state.fighters[1].headPopsScored,
      color: BOT_ROSTER[state.fighters[1].chassisId].palette.primary,
      flipMs: state.scoreboardFlipTimerMs[1],
    },
  ];

  for (const card of cards) {
    ctx.save();
    const cardW = 50;
    const cardH = 52;
    const cardY = topY + 28;

    // Card backing
    ctx.fillStyle = '#F8FAFC';
    roundRect(ctx, card.x, cardY, cardW, cardH, 6);
    ctx.fill();
    ctx.strokeStyle = INK;
    ctx.lineWidth = 2.4;
    ctx.stroke();

    // Flip animation squeeze when point scored!
    const flipScaleY =
      card.flipMs > 0 ? Math.abs(Math.cos(((520 - card.flipMs) / 520) * Math.PI)) : 1;
    ctx.save();
    ctx.translate(card.x + cardW / 2, cardY + cardH / 2);
    ctx.scale(1, Math.max(0.12, flipScaleY));

    ctx.fillStyle = card.color;
    roundRect(ctx, -cardW / 2 + 3, -cardH / 2 + 3, cardW - 6, cardH - 6, 4);
    ctx.fill();

    // Center hinge crease
    ctx.strokeStyle = 'rgba(0,0,0,0.22)';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(-cardW / 2 + 4, 0);
    ctx.lineTo(cardW / 2 - 4, 0);
    ctx.stroke();

    ctx.fillStyle = '#FFFFFF';
    ctx.font = '700 31px "Bungee", sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(String(card.score), 0, 2);
    ctx.restore();

    // Metal spiral rings on top of flip card
    ctx.strokeStyle = '#94A3B8';
    ctx.lineWidth = 2.4;
    for (const rx of [card.x + 12, card.x + 38]) {
      ctx.beginPath();
      ctx.arc(rx, cardY, 4.5, Math.PI, 0);
      ctx.stroke();
    }
    ctx.restore();
  }

  // Center digital round clock
  const secs = Math.ceil(state.roundTimeMs / 1000);
  const lowTime = secs <= 10 && state.phase === 'fighting';
  ctx.fillStyle = '#0F172A';
  roundRect(ctx, cx - 32, topY + 32, 64, 44, 7);
  ctx.fill();
  ctx.strokeStyle = lowTime && Math.sin(timeMs * 0.025) > 0 ? '#EF4444' : '#475569';
  ctx.lineWidth = 2;
  ctx.stroke();

  ctx.fillStyle = lowTime ? '#FCA5A5' : '#FEF08A';
  ctx.font = '700 26px "Chakra Petch", sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(String(secs).padStart(2, '0'), cx, topY + 55);

  ctx.restore();
}

function drawFighterOnRing(
  ctx: CanvasRenderingContext2D,
  f: FighterState,
  timeMs: number,
): void {
  const baseX = f.side === 0 ? 355 : 605;
  const baseY = 398;
  const facing = f.side === 0 ? 1 : -1;

  ctx.save();
  ctx.translate(baseX, baseY);

  // Base shadow on tabletop ring
  ctx.fillStyle = 'rgba(15, 23, 42, 0.25)';
  ctx.beginPath();
  ctx.ellipse(f.waistLean * 14 * facing, 2, 54, 11, 0, 0, Math.PI * 2);
  ctx.fill();

  drawHydraulicBot(ctx, f, facing, timeMs, 1);

  // Telegraph & Counter status rings right around the bot!
  if (f.telegraphFlashMs > 0 && f.telegraphKind !== 'none') {
    const pulse = 0.5 + 0.5 * Math.sin(timeMs * 0.045);
    const gx = facing * 66;
    const gy = f.telegraphKind === 'jab' ? -115 : -82;
    ctx.save();
    ctx.translate(gx, gy);
    if (f.telegraphKind === 'super') {
      drawStarburst(ctx, 0, 0, 34 + pulse * 10, 16, 10, '#FEF08A', '#F97316');
    } else if (f.telegraphKind === 'uppercut') {
      drawStarburst(ctx, 0, 0, 24 + pulse * 7, 11, 8, '#FCA5A5', '#DC2626');
      ctx.fillStyle = '#FFFFFF';
      ctx.font = '700 18px "Bungee", sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText('!', 0, 1);
    } else {
      drawStarburst(ctx, 0, 0, 16 + pulse * 4, 7, 6, '#FEF08A', '#EAB308');
    }
    ctx.restore();
  }

  // Counter-open dizzy stars when opponent whiffed or got guard-cracked
  if (f.counterWindowMs > 0 || f.action === 'guard_break') {
    ctx.save();
    ctx.translate(f.waistLean * 22 * facing, -172);
    for (let i = 0; i < 3; i++) {
      const a = timeMs * 0.01 + (i * Math.PI * 2) / 3;
      const sx = Math.cos(a) * 28;
      const sy = Math.sin(a) * 8;
      drawStarburst(ctx, sx, sy, 8, 3.5, 5, '#FEF08A', '#D97706');
    }
    ctx.restore();
  }

  ctx.restore();
}

export function drawBotPreview(
  ctx: CanvasRenderingContext2D,
  chassisId: BotId,
  headId: BotId,
  timeMs: number,
  facing: 1 | -1 = 1,
): void {
  const dummy: FighterState = {
    side: facing === 1 ? 0 : 1,
    chassisId,
    headId,
    isAi: false,
    hp: 100,
    maxHp: 100,
    pressure: 45,
    headPopsScored: 0,
    action: 'idle',
    actionTimerMs: 0,
    actionDurationMs: 0,
    actionHitApplied: false,
    dodgeCooldownMs: 0,
    perfectDodgeTimerMs: 0,
    counterWindowMs: 0,
    comboCount: 0,
    comboDecayMs: 0,
    hurtFlashMs: 0,
    telegraphFlashMs: 0,
    telegraphKind: 'none',
    waistLean: Math.sin(timeMs * 0.0025) * 0.08,
    guardRaise: 0,
    armJabExt: 0,
    armUpperExt: 0,
    headTilt: 0,
    headSpringVel: 0,
    fluidPulse: 0.3,
    bobPhase: timeMs * 0.0055,
    gagTimerMs: 0,
  };
  drawHydraulicBot(ctx, dummy, facing, timeMs, 1.22);
}

function drawHydraulicBot(
  ctx: CanvasRenderingContext2D,
  f: FighterState,
  facing: 1 | -1,
  timeMs: number,
  scale: number,
): void {
  const chassis = BOT_ROSTER[f.chassisId];
  const pal = chassis.palette;
  const bob = Math.sin(f.bobPhase) * (f.chassisId === 'kangaroo-bot' ? 5.5 : 2.8);
  const superAura = f.pressure >= 100 || f.action === 'super_windup' || f.action === 'super_active';

  ctx.save();
  ctx.scale(facing * scale, scale);

  // Subtle glowing hydraulic overload aura when Super is ready!
  if (superAura) {
    const aPulse = 0.22 + 0.14 * Math.sin(timeMs * 0.018);
    ctx.save();
    ctx.globalAlpha = aPulse;
    ctx.fillStyle = pal.fluidGlow;
    ctx.beginPath();
    ctx.ellipse(0, -96, 68, 92, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  // 1. MOLDED PLASTIC BASE SLIDER (keeps toy grounded on the tabletop ring)
  ctx.fillStyle = pal.frame;
  ctx.strokeStyle = INK;
  ctx.lineWidth = 3;
  roundRect(ctx, -46, -16, 92, 18, 6);
  ctx.fill();
  ctx.stroke();

  // Colored base trim + screw pin
  ctx.fillStyle = pal.primary;
  roundRect(ctx, -38, -11, 76, 8, 3);
  ctx.fill();

  // Kangaroo-Bot's signature mechanical spring tail!
  if (f.chassisId === 'kangaroo-bot') {
    ctx.save();
    ctx.translate(-32, -32);
    ctx.rotate(-0.2 + Math.sin(f.bobPhase) * 0.12);
    ctx.fillStyle = pal.primary;
    ctx.strokeStyle = INK;
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.quadraticCurveTo(-36, -6, -48, 22);
    ctx.lineTo(-34, 24);
    ctx.quadraticCurveTo(-24, 8, 4, 14);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    ctx.restore();
  }

  // 2. ARTICULATED WAIST HYDRAULIC PISTON & LOWER LEGS
  const waistShiftX = f.waistLean * 26;
  const waistAngle = f.waistLean * 0.24;

  // Exposed white mechanical hip linkage + reciprocating hydraulic syringe!
  ctx.fillStyle = pal.frameShade;
  ctx.strokeStyle = INK;
  ctx.lineWidth = 2.8;
  roundRect(ctx, -26, -54, 18, 40, 5);
  ctx.fill();
  ctx.stroke();
  roundRect(ctx, 8, -54, 18, 40, 5);
  ctx.fill();
  ctx.stroke();

  // Center hydraulic waist cylinder (visibly extends/compresses on dodge & lunge!)
  ctx.save();
  ctx.strokeStyle = INK;
  ctx.lineWidth = 2.4;
  ctx.fillStyle = 'rgba(248, 250, 252, 0.9)';
  roundRect(ctx, -7, -56, 14, 40, 4);
  ctx.fill();
  ctx.stroke();
  const fluidH = Math.max(8, Math.min(34, 20 + f.waistLean * 12));
  ctx.fillStyle = pal.fluid;
  ctx.fillRect(-4.5, -18 - fluidH, 9, fluidH);
  ctx.restore();

  // 3. UPPER TORSO (pivots at waist joint!)
  ctx.save();
  ctx.translate(waistShiftX, -56 + bob);
  ctx.rotate(waistAngle);

  // Back curved clear hydraulic tube running from waist up into the back shoulder
  drawClearHydraulicTube(
    ctx,
    -24,
    24,
    -58,
    -10,
    -52,
    -54,
    -16,
    -68,
    pal.fluid,
    pal.fluidGlow,
    f.fluidPulse,
    superAura,
    timeMs,
    7.5,
  );

  // Back Arm (Uppercut arm — hangs lower, launches upward on Uppercut/Super!)
  drawArm(ctx, f, 'uppercut', timeMs, superAura);

  // TORSO CHASSIS
  drawTorsoChassis(ctx, f, timeMs);

  // SPRING-HINGE NECK + INTERCHANGEABLE HEAD!
  ctx.save();
  ctx.translate(2, -88);
  // Mechanical hinge pivot at back of neck so head snaps backward like the real toy!
  ctx.translate(-14, 4);
  ctx.rotate(-f.headTilt * 1.38); // Snaps cleanly ~80 deg backward when popped!
  ctx.translate(14, -4);

  // Visible neck spring coil when tilted back
  ctx.strokeStyle = '#64748B';
  ctx.lineWidth = 2.5;
  ctx.beginPath();
  ctx.moveTo(-6, 6);
  ctx.lineTo(6, 2);
  ctx.lineTo(-6, -2);
  ctx.lineTo(6, -6);
  ctx.stroke();

  drawInterchangeableHead(ctx, f.headId, f, timeMs);
  ctx.restore();

  // Front Arm (Jab arm — crisp forward piston strike + high block shield!)
  drawArm(ctx, f, 'jab', timeMs, superAura);

  // Hurt flash overlay silhouette tint
  if (f.hurtFlashMs > 0) {
    ctx.save();
    ctx.globalAlpha = Math.min(0.45, f.hurtFlashMs / 240);
    ctx.fillStyle = '#FFFFFF';
    roundRect(ctx, -38, -96, 78, 98, 16);
    ctx.fill();
    ctx.restore();
  }

  ctx.restore(); // end upper torso
  ctx.restore(); // end bot
}

function drawTorsoChassis(
  ctx: CanvasRenderingContext2D,
  f: FighterState,
  timeMs: number,
): void {
  const pal = BOT_ROSTER[f.chassisId].palette;

  // White snap-fit structural frame
  ctx.fillStyle = pal.frame;
  ctx.strokeStyle = INK;
  ctx.lineWidth = 3;
  roundRect(ctx, -30, -84, 60, 84, 12);
  ctx.fill();
  ctx.stroke();

  // Colored snap-on armor chest plate
  const plateGrad = ctx.createLinearGradient(-26, -82, 28, -10);
  plateGrad.addColorStop(0, pal.primaryLight);
  plateGrad.addColorStop(0.45, pal.primary);
  plateGrad.addColorStop(1, pal.primaryDark);
  ctx.fillStyle = plateGrad;

  if (f.chassisId === 'claw-cruncher') {
    // Heavy chunky angled carapace
    ctx.beginPath();
    ctx.moveTo(-36, -82);
    ctx.lineTo(36, -82);
    ctx.lineTo(32, -16);
    ctx.lineTo(-32, -16);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
  } else {
    roundRect(ctx, -28, -78, 56, 64, 11);
    ctx.fill();
    ctx.stroke();
  }

  // Glossy plastic highlight stripe
  ctx.fillStyle = 'rgba(255, 255, 255, 0.28)';
  roundRect(ctx, -22, -73, 44, 12, 5);
  ctx.fill();

  // Chest pressure gauge / lab core window!
  ctx.fillStyle = '#0F172A';
  ctx.strokeStyle = INK;
  ctx.lineWidth = 2.2;
  ctx.beginPath();
  ctx.arc(4, -46, 14, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();

  // Glowing fluid level inside chest window
  const pct = Math.max(0.08, f.pressure / 100);
  ctx.save();
  ctx.beginPath();
  ctx.arc(4, -46, 11.5, 0, Math.PI * 2);
  ctx.clip();
  ctx.fillStyle = f.pressure >= 100 && Math.sin(timeMs * 0.025) > 0 ? '#FEF08A' : pal.fluid;
  ctx.fillRect(-10, -46 + 12 - pct * 24, 28, pct * 24 + 2);
  ctx.restore();

  // Gauge needle / glare
  ctx.fillStyle = 'rgba(255,255,255,0.65)';
  ctx.beginPath();
  ctx.arc(0, -51, 3, 0, Math.PI * 2);
  ctx.fill();

  // Bot-specific torso quirk details
  if (f.chassisId === 'plunger-pal') {
    // Silver duct tape X across PVC torso
    ctx.strokeStyle = '#94A3B8';
    ctx.lineWidth = 5;
    ctx.beginPath();
    ctx.moveTo(-24, -22);
    ctx.lineTo(24, -30);
    ctx.stroke();
  } else if (f.chassisId === 'toast-o-tron') {
    // Zip-tie bands
    ctx.strokeStyle = '#1E293B';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(-29, -24);
    ctx.lineTo(29, -24);
    ctx.stroke();
  }

  // Screw pins
  ctx.fillStyle = '#CBD5E1';
  for (const [sx, sy] of [
    [-20, -68],
    [20, -68],
    [-20, -22],
    [20, -22],
  ]) {
    ctx.beginPath();
    ctx.arc(sx, sy, 2.8, 0, Math.PI * 2);
    ctx.fill();
  }
}

function drawArm(
  ctx: CanvasRenderingContext2D,
  f: FighterState,
  armKind: 'jab' | 'uppercut',
  timeMs: number,
  superAura: boolean,
): void {
  const pal = BOT_ROSTER[f.chassisId].palette;
  const isJab = armKind === 'jab';

  // Shoulder anchor
  const shX = isJab ? -4 : 16;
  const shY = isJab ? -66 : -62;

  // Calculate glove target position based on jab / uppercut / guard
  let gx: number;
  let gy: number;

  if (isJab) {
    // Front jab arm
    const baseGx = 46;
    const baseGy = -62;
    const guardGx = 34;
    const guardGy = -96;

    gx = baseGx + (guardGx - baseGx) * f.guardRaise + f.armJabExt * 118;
    gy = baseGy + (guardGy - baseGy) * f.guardRaise - f.armJabExt * 18;
  } else {
    // Back uppercut arm
    const baseGx = 36;
    const baseGy = -34;
    const guardGx = 44;
    const guardGy = -76;

    if (f.armUpperExt < 0) {
      // Winding down low for dramatic Punch-Out!! uppercut coil!
      gx = baseGx + f.armUpperExt * 46;
      gy = baseGy - f.armUpperExt * 52;
    } else {
      // Exploding forward and upward!
      gx = baseGx + (guardGx - baseGx) * f.guardRaise + f.armUpperExt * 104;
      gy = baseGy + (guardGy - baseGy) * f.guardRaise - f.armUpperExt * 86;
    }
  }

  // Mechanical hydraulic arm linkage (upper arm + piston forearm)
  const midX = (shX + gx) * 0.45 - (isJab ? 6 : 12);
  const midY = (shY + gy) * 0.52 + (isJab ? 16 : 24);

  ctx.save();
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';

  // Hydraulic hose along arm
  ctx.strokeStyle = INK;
  ctx.lineWidth = 13;
  ctx.beginPath();
  ctx.moveTo(shX, shY);
  ctx.lineTo(midX, midY);
  ctx.lineTo(gx, gy);
  ctx.stroke();

  // White mechanical arm bar
  ctx.strokeStyle = pal.frame;
  ctx.lineWidth = 8;
  ctx.stroke();

  // Colored hydraulic fluid core strip along forearm piston
  ctx.strokeStyle = superAura && !isJab ? '#FEF08A' : pal.fluid;
  ctx.lineWidth = 3.2;
  ctx.beginPath();
  ctx.moveTo(midX, midY);
  ctx.lineTo(gx, gy);
  ctx.stroke();

  // Elbow mechanical joint pin
  ctx.fillStyle = pal.primary;
  ctx.strokeStyle = INK;
  ctx.lineWidth = 2.4;
  ctx.beginPath();
  ctx.arc(midX, midY, 7, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();

  // Shoulder pauldrons
  ctx.fillStyle = pal.primary;
  ctx.beginPath();
  ctx.arc(shX, shY, isJab ? 13 : 11, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();

  // Chunky boxing glove!
  ctx.save();
  ctx.translate(gx, gy);
  const punchAngle = isJab
    ? f.armJabExt * -0.1
    : f.armUpperExt > 0
      ? -0.65
      : 0.25;
  ctx.rotate(punchAngle);

  // Motion swoosh trail on active punches!
  if ((isJab && f.armJabExt > 0.65) || (!isJab && f.armUpperExt > 0.6)) {
    ctx.save();
    ctx.globalAlpha = 0.55;
    ctx.fillStyle = superAura && !isJab ? '#FEF08A' : pal.fluidGlow;
    ctx.beginPath();
    ctx.ellipse(-28, 4, 34, 14, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  // Super glowing ring around uppercut glove
  if (!isJab && (f.action === 'super_windup' || f.action === 'super_active')) {
    ctx.save();
    ctx.strokeStyle = '#FEF08A';
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.arc(4, 0, 27 + Math.sin(timeMs * 0.04) * 4, 0, Math.PI * 2);
    ctx.stroke();
    ctx.restore();
  }

  // Wrist cuff
  ctx.fillStyle = pal.frame;
  ctx.strokeStyle = INK;
  ctx.lineWidth = 2.6;
  roundRect(ctx, -18, -11, 14, 22, 4);
  ctx.fill();
  ctx.stroke();

  // Main padded boxing glove
  const gGrad = ctx.createRadialGradient(8, -8, 3, 2, 0, 24);
  gGrad.addColorStop(0, pal.gloveHighlight);
  gGrad.addColorStop(1, pal.glove);
  ctx.fillStyle = gGrad;
  ctx.beginPath();
  ctx.ellipse(6, 0, 21, 17, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();

  // Thumb lobe
  ctx.beginPath();
  ctx.ellipse(2, -13, 10, 7, -0.25, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();

  // Specular toy shine
  ctx.fillStyle = 'rgba(255, 255, 255, 0.42)';
  ctx.beginPath();
  ctx.ellipse(10, -7, 7, 3.8, -0.3, 0, Math.PI * 2);
  ctx.fill();

  ctx.restore();
  ctx.restore();
}

function drawInterchangeableHead(
  ctx: CanvasRenderingContext2D,
  headId: BotId,
  f: FighterState,
  timeMs: number,
): void {
  const headPal = BOT_ROSTER[headId].palette;
  const isPopped = f.action === 'head_popped';
  const isHurt = f.hurtFlashMs > 0 || f.action === 'hitstun' || f.action === 'guard_break';

  ctx.save();
  ctx.strokeStyle = INK;
  ctx.lineWidth = 3;

  switch (headId) {
    case 'robo-boxer': {
      // Iconic Thames & Kosmos Blue Robo-Boxer visor helmet!
      // Antenna on top (wobbles wildly on head-pop!)
      const antBend = isPopped ? Math.sin(timeMs * 0.04) * 10 : 0;
      ctx.beginPath();
      ctx.moveTo(0, -44);
      ctx.lineTo(antBend, -62);
      ctx.stroke();
      ctx.fillStyle = headPal.accent;
      ctx.beginPath();
      ctx.arc(antBend, -64, 5.5, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();

      // Blue dome helmet
      const hGrad = ctx.createLinearGradient(-22, -46, 22, 0);
      hGrad.addColorStop(0, headPal.primaryLight);
      hGrad.addColorStop(0.55, headPal.primary);
      hGrad.addColorStop(1, headPal.primaryDark);
      ctx.fillStyle = hGrad;
      roundRect(ctx, -23, -46, 48, 44, 15);
      ctx.fill();
      ctx.stroke();

      // White faceplate jaw guard
      ctx.fillStyle = '#F8FAFC';
      roundRect(ctx, -10, -16, 35, 14, 5);
      ctx.fill();
      ctx.stroke();

      // Sleek dark visor strip
      ctx.fillStyle = '#0F172A';
      roundRect(ctx, -4, -36, 30, 17, 6);
      ctx.fill();
      ctx.stroke();

      // Glowing cyan robo-eyes (turn into X_X when head popped!)
      ctx.fillStyle = isPopped ? '#EF4444' : isHurt ? '#FEF08A' : headPal.eye;
      if (isPopped) {
        ctx.strokeStyle = '#FCA5A5';
        ctx.lineWidth = 2.6;
        ctx.beginPath();
        ctx.moveTo(3, -31);
        ctx.lineTo(11, -23);
        ctx.moveTo(11, -31);
        ctx.lineTo(3, -23);
        ctx.moveTo(16, -31);
        ctx.lineTo(24, -23);
        ctx.moveTo(24, -31);
        ctx.lineTo(16, -23);
        ctx.stroke();
      } else {
        roundRect(ctx, 2, -31, 9, 7, 2);
        ctx.fill();
        roundRect(ctx, 14, -31, 9, 7, 2);
        ctx.fill();
      }

      // Ear bolt
      ctx.fillStyle = headPal.accent;
      ctx.strokeStyle = INK;
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      ctx.arc(-14, -24, 7, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      break;
    }

    case 'kangaroo-bot': {
      // Iconic Thames & Kosmos Orange Kangaroo-Bot mechanical head!
      const earFlop = isPopped ? Math.sin(timeMs * 0.035) * 0.55 - 0.5 : Math.sin(f.bobPhase) * 0.1;

      // Back mechanical kangaroo ear
      ctx.save();
      ctx.translate(-12, -40);
      ctx.rotate(-0.45 + earFlop);
      ctx.fillStyle = headPal.primaryDark;
      roundRect(ctx, -7, -28, 14, 30, 7);
      ctx.fill();
      ctx.stroke();
      ctx.restore();

      // Main orange robo-kangaroo cranium + snout
      const kGrad = ctx.createLinearGradient(-22, -46, 34, 0);
      kGrad.addColorStop(0, headPal.primaryLight);
      kGrad.addColorStop(0.6, headPal.primary);
      kGrad.addColorStop(1, headPal.primaryDark);
      ctx.fillStyle = kGrad;
      ctx.beginPath();
      ctx.moveTo(-22, -42);
      ctx.lineTo(16, -42);
      ctx.lineTo(35, -24);
      ctx.lineTo(32, -8);
      ctx.lineTo(10, -2);
      ctx.lineTo(-22, -4);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();

      // White snout stripe & nose tip
      ctx.fillStyle = '#F8FAFC';
      roundRect(ctx, 14, -22, 18, 13, 4);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = INK;
      ctx.beginPath();
      ctx.arc(32, -21, 4.5, 0, Math.PI * 2);
      ctx.fill();

      // Front mechanical kangaroo ear
      ctx.save();
      ctx.translate(-3, -42);
      ctx.rotate(-0.18 + earFlop);
      ctx.fillStyle = headPal.primary;
      roundRect(ctx, -7, -30, 15, 32, 7);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = '#FEF3C7';
      roundRect(ctx, -3, -24, 7, 19, 3);
      ctx.fill();
      ctx.restore();

      // Determined mechanical eye visor
      ctx.fillStyle = '#1E293B';
      roundRect(ctx, 0, -34, 18, 13, 4);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = isPopped ? '#EF4444' : headPal.eye;
      if (isPopped) {
        ctx.strokeStyle = '#FEF08A';
        ctx.lineWidth = 2.4;
        ctx.beginPath();
        ctx.moveTo(4, -31);
        ctx.lineTo(14, -24);
        ctx.moveTo(14, -31);
        ctx.lineTo(4, -24);
        ctx.stroke();
      } else {
        ctx.beginPath();
        ctx.arc(10, -27.5, 4.2, 0, Math.PI * 2);
        ctx.fill();
      }
      break;
    }

    case 'toast-o-tron': {
      // Chrome 2-slice toaster head — toast slices pop up when stunned or popped!
      const toastRise = isPopped ? 26 : f.gagTimerMs > 0 ? 16 : 5 + Math.sin(f.bobPhase) * 2;

      // Golden toast slices sticking out top!
      ctx.fillStyle = '#D97706';
      roundRect(ctx, -14, -48 - toastRise, 26, 26, 6);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = '#FDE68A';
      roundRect(ctx, -10, -44 - toastRise, 18, 18, 3);
      ctx.fill();

      // Shiny chrome toaster body
      const tGrad = ctx.createLinearGradient(-26, -46, 26, 0);
      tGrad.addColorStop(0, '#F8FAFC');
      tGrad.addColorStop(0.45, '#CBD5E1');
      tGrad.addColorStop(0.7, '#F1F5F9');
      tGrad.addColorStop(1, '#94A3B8');
      ctx.fillStyle = tGrad;
      roundRect(ctx, -26, -46, 52, 44, 10);
      ctx.fill();
      ctx.stroke();

      // Dark top toast slot
      ctx.fillStyle = '#1E293B';
      roundRect(ctx, -18, -44, 34, 5, 2);
      ctx.fill();

      // Goofy grumpy toaster eyes & heating-element grill mouth
      ctx.fillStyle = '#0F172A';
      ctx.beginPath();
      ctx.arc(2, -26, 6, 0, Math.PI * 2);
      ctx.arc(17, -26, 6, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = isPopped ? '#EF4444' : '#FB923C';
      ctx.beginPath();
      ctx.arc(3, -26, 3, 0, Math.PI * 2);
      ctx.arc(18, -26, 3, 0, Math.PI * 2);
      ctx.fill();

      // Browning dial on side
      ctx.fillStyle = '#65A30D';
      ctx.beginPath();
      ctx.arc(-14, -15, 6.5, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      break;
    }

    case 'plunger-pal': {
      // Wooden handle sticking out top of a red rubber sink plunger head!
      const wobble = isPopped ? Math.sin(timeMs * 0.045) * 0.35 : 0;
      ctx.save();
      ctx.rotate(wobble);

      // Wooden plunger handle
      ctx.fillStyle = '#D99B58';
      roundRect(ctx, -6, -74, 12, 34, 5);
      ctx.fill();
      ctx.stroke();

      // Red rubber suction dome!
      const pGrad = ctx.createRadialGradient(-6, -34, 4, 0, -22, 30);
      pGrad.addColorStop(0, '#F87171');
      pGrad.addColorStop(0.65, '#DC2626');
      pGrad.addColorStop(1, '#991B1B');
      ctx.fillStyle = pGrad;
      ctx.beginPath();
      ctx.moveTo(-27, -3);
      ctx.quadraticCurveTo(-28, -44, 0, -44);
      ctx.quadraticCurveTo(28, -44, 27, -3);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();

      // Rubber suction rim flare
      ctx.fillStyle = '#B91C1C';
      roundRect(ctx, -30, -9, 60, 9, 4);
      ctx.fill();
      ctx.stroke();

      // Stuck-on googly angry eyes!
      ctx.fillStyle = '#FFFFFF';
      ctx.beginPath();
      ctx.arc(4, -24, 8, 0, Math.PI * 2);
      ctx.arc(19, -24, 7, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = INK;
      const pupilOff = isPopped ? Math.sin(timeMs * 0.04) * 3 : 2;
      ctx.beginPath();
      ctx.arc(4 + pupilOff, -24, 3.2, 0, Math.PI * 2);
      ctx.arc(19 + pupilOff, -24, 2.8, 0, Math.PI * 2);
      ctx.fill();

      // Angry taped-on eyebrows
      ctx.strokeStyle = INK;
      ctx.lineWidth = 3.2;
      ctx.beginPath();
      ctx.moveTo(-3, -34);
      ctx.lineTo(11, -30);
      ctx.moveTo(26, -34);
      ctx.lineTo(14, -30);
      ctx.stroke();

      ctx.restore();
      break;
    }

    case 'claw-cruncher': {
      // Heavyweight crimson crab-visor mech helmet with snapping wrench-claw antennae!
      const snap = isPopped
        ? 0.45 + Math.sin(timeMs * 0.04) * 0.35
        : Math.abs(Math.sin(f.bobPhase * 1.3)) * 0.25;

      // Twin snapping claw-antennae on top
      for (const dir of [-1, 1]) {
        ctx.save();
        ctx.translate(dir * 12, -44);
        ctx.rotate(dir * (0.2 + snap));
        ctx.fillStyle = '#94A3B8';
        ctx.beginPath();
        ctx.arc(0, -14, 10, 0.4, Math.PI * 2 - 0.4);
        ctx.lineTo(0, -14);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();
        ctx.restore();
      }

      // Armored crimson helmet
      const cGrad = ctx.createLinearGradient(-26, -46, 26, 0);
      cGrad.addColorStop(0, headPal.primaryLight);
      cGrad.addColorStop(0.55, headPal.primary);
      cGrad.addColorStop(1, headPal.primaryDark);
      ctx.fillStyle = cGrad;
      ctx.beginPath();
      ctx.moveTo(-26, -12);
      ctx.lineTo(-22, -46);
      ctx.lineTo(24, -46);
      ctx.lineTo(28, -14);
      ctx.lineTo(18, -2);
      ctx.lineTo(-18, -2);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();

      // Heavy steel jaw vent
      ctx.fillStyle = '#475569';
      roundRect(ctx, -4, -16, 28, 12, 3);
      ctx.fill();
      ctx.stroke();

      // Glowing yellow crab-visor eyes
      ctx.fillStyle = '#0F172A';
      roundRect(ctx, -4, -36, 30, 15, 4);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = isPopped ? '#EF4444' : '#FDE047';
      ctx.beginPath();
      ctx.arc(5, -28.5, 4.5, 0, Math.PI * 2);
      ctx.arc(18, -28.5, 4.5, 0, Math.PI * 2);
      ctx.fill();
      break;
    }
  }

  ctx.restore();
}

function drawStarburst(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  outerR: number,
  innerR: number,
  points: number,
  fill: string,
  stroke: string,
): void {
  ctx.save();
  ctx.beginPath();
  for (let i = 0; i < points * 2; i++) {
    const r = i % 2 === 0 ? outerR : innerR;
    const a = (Math.PI * i) / points - Math.PI / 2;
    const px = cx + Math.cos(a) * r;
    const py = cy + Math.sin(a) * r;
    if (i === 0) ctx.moveTo(px, py);
    else ctx.lineTo(px, py);
  }
  ctx.closePath();
  ctx.fillStyle = fill;
  ctx.fill();
  ctx.strokeStyle = stroke;
  ctx.lineWidth = 2;
  ctx.stroke();
  ctx.restore();
}

function drawParticles(ctx: CanvasRenderingContext2D, state: MatchState): void {
  for (const p of state.particles) {
    ctx.save();
    ctx.globalAlpha = Math.max(0, Math.min(1, p.alpha));
    ctx.translate(p.x, p.y);
    ctx.rotate(p.rotation);

    if (p.kind === 'toast') {
      // Flying slice of buttered toast!
      ctx.fillStyle = '#B45309';
      ctx.strokeStyle = INK;
      ctx.lineWidth = 2;
      roundRect(ctx, -p.size * 0.55, -p.size * 0.55, p.size * 1.1, p.size * 1.1, 4);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = '#FDE68A';
      roundRect(ctx, -p.size * 0.4, -p.size * 0.4, p.size * 0.8, p.size * 0.8, 2);
      ctx.fill();
      ctx.fillStyle = '#FACC15';
      ctx.fillRect(-4, -4, 8, 8);
    } else if (p.kind === 'star') {
      drawStarburst(ctx, 0, 0, p.size, p.size * 0.45, 5, p.color, INK);
    } else if (p.kind === 'droplet') {
      ctx.fillStyle = p.color;
      ctx.strokeStyle = INK;
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.arc(0, 0, p.size * 0.65, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    } else if (p.kind === 'puff') {
      ctx.fillStyle = p.color;
      ctx.beginPath();
      ctx.arc(0, 0, p.size, 0, Math.PI * 2);
      ctx.fill();
    } else {
      ctx.fillStyle = p.color;
      ctx.fillRect(-p.size, -p.size * 0.3, p.size * 2, p.size * 0.6);
    }

    ctx.restore();
  }
}

function drawCallouts(ctx: CanvasRenderingContext2D, state: MatchState): void {
  for (const c of state.callouts) {
    const progress = 1 - c.lifeMs / c.maxLifeMs;
    const popScale = progress < 0.14 ? 0.6 + (progress / 0.14) * 0.55 : 1.0;
    const alpha = Math.min(1, c.lifeMs / 240);

    ctx.save();
    ctx.globalAlpha = Math.max(0, alpha);
    ctx.translate(c.x, c.y);
    ctx.scale(c.scale * popScale, c.scale * popScale);
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';

    ctx.font = '700 24px "Bungee", sans-serif';
    ctx.lineWidth = 6;
    ctx.strokeStyle = c.stroke;
    ctx.strokeText(c.text, 0, 0);
    ctx.fillStyle = c.color;
    ctx.fillText(c.text, 0, 0);

    if (c.subtext) {
      ctx.font = '700 13px "Chakra Petch", sans-serif';
      ctx.lineWidth = 4;
      ctx.strokeStyle = INK;
      ctx.strokeText(c.subtext, 0, 22);
      ctx.fillStyle = '#FFFFFF';
      ctx.fillText(c.subtext, 0, 22);
    }

    ctx.restore();
  }
}

function drawHud(
  ctx: CanvasRenderingContext2D,
  state: MatchState,
  timeMs: number,
  activeKeys?: { p1: Record<string, boolean>; p2: Record<string, boolean> },
): void {
  drawFighterHudPanel(ctx, state.fighters[0], 20, 14, false, timeMs);
  drawFighterHudPanel(ctx, state.fighters[1], CANVAS_W - 352, 14, true, timeMs);

  // Subtle bottom control legend ribbon
  ctx.save();
  ctx.fillStyle = 'rgba(15, 23, 42, 0.84)';
  roundRect(ctx, 18, CANVAS_H - 36, 405, 28, 8);
  ctx.fill();
  drawKeyStrip(
    ctx,
    28,
    CANVAS_H - 22,
    'P1',
    [
      { key: 'A', label: 'DODGE', active: Boolean(activeKeys?.p1.dodge) },
      { key: 'S', label: 'BLOCK', active: Boolean(activeKeys?.p1.block) },
      { key: 'D', label: 'JAB', active: Boolean(activeKeys?.p1.jab) },
      {
        key: 'W',
        label: state.fighters[0].pressure >= 100 ? 'SUPER!' : 'UPPER',
        active: Boolean(activeKeys?.p1.uppercut),
        highlight: state.fighters[0].pressure >= 100,
      },
    ],
  );

  if (state.mode === 'versus') {
    ctx.fillStyle = 'rgba(15, 23, 42, 0.84)';
    roundRect(ctx, CANVAS_W - 423, CANVAS_H - 36, 405, 28, 8);
    ctx.fill();
    drawKeyStrip(
      ctx,
      CANVAS_W - 413,
      CANVAS_H - 22,
      'P2',
      [
        { key: '→', label: 'DODGE', active: Boolean(activeKeys?.p2.dodge) },
        { key: '↓', label: 'BLOCK', active: Boolean(activeKeys?.p2.block) },
        { key: '←', label: 'JAB', active: Boolean(activeKeys?.p2.jab) },
        {
          key: '↑',
          label: state.fighters[1].pressure >= 100 ? 'SUPER!' : 'UPPER',
          active: Boolean(activeKeys?.p2.uppercut),
          highlight: state.fighters[1].pressure >= 100,
        },
      ],
    );
  } else {
    ctx.fillStyle = 'rgba(15, 23, 42, 0.78)';
    roundRect(ctx, CANVAS_W - 314, CANVAS_H - 36, 296, 28, 8);
    ctx.fill();
    ctx.fillStyle = '#CBD5E1';
    ctx.font = '600 11px "Chakra Petch", sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('TIP: ARROW KEYS ALSO WORK IN 1P MODE', CANVAS_W - 166, CANVAS_H - 22);
  }

  ctx.restore();
}

function drawKeyStrip(
  ctx: CanvasRenderingContext2D,
  x: number,
  cy: number,
  tag: string,
  items: Array<{ key: string; label: string; active: boolean; highlight?: boolean }>,
): void {
  ctx.fillStyle = '#F59E0B';
  ctx.font = '700 11px "Chakra Petch", sans-serif';
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  ctx.fillText(tag, x, cy);

  let cursor = x + 28;
  for (const item of items) {
    ctx.fillStyle = item.active
      ? '#38BDF8'
      : item.highlight
        ? '#FACC15'
        : '#334155';
    roundRect(ctx, cursor, cy - 9, 22, 18, 4);
    ctx.fill();
    ctx.fillStyle = item.active || item.highlight ? INK : '#F8FAFC';
    ctx.font = '700 11px "Chakra Petch", sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(item.key, cursor + 11, cy + 0.5);

    ctx.fillStyle = item.highlight ? '#FEF08A' : '#E2E8F0';
    ctx.textAlign = 'left';
    ctx.fillText(item.label, cursor + 26, cy + 0.5);
    cursor += 91;
  }
}

function drawFighterHudPanel(
  ctx: CanvasRenderingContext2D,
  f: FighterState,
  x: number,
  y: number,
  alignRight: boolean,
  timeMs: number,
): void {
  const w = 332;
  const h = 68;
  const chassis = BOT_ROSTER[f.chassisId];
  const head = BOT_ROSTER[f.headId];
  const pal = chassis.palette;

  ctx.save();

  // Backing plate
  ctx.fillStyle = 'rgba(24, 34, 48, 0.9)';
  ctx.strokeStyle = INK;
  ctx.lineWidth = 2.5;
  roundRect(ctx, x, y, w, h, 10);
  ctx.fill();
  ctx.stroke();

  // Name & optional head-swap label
  const nameText =
    f.headId === f.chassisId
      ? chassis.name.toUpperCase()
      : `${chassis.name.toUpperCase()} + ${head.name.split('-')[0].toUpperCase()} HEAD`;

  ctx.fillStyle = '#F8FAFC';
  ctx.font = '700 13px "Chakra Petch", sans-serif';
  ctx.textAlign = alignRight ? 'right' : 'left';
  ctx.textBaseline = 'top';
  ctx.fillText(nameText, alignRight ? x + w - 12 : x + 12, y + 7);

  // Chassis HP bar
  const barX = x + 12;
  const barY = y + 26;
  const barW = w - 24;
  const barH = 16;
  const hpPct = Math.max(0, Math.min(1, f.hp / f.maxHp));

  ctx.fillStyle = '#0F172A';
  roundRect(ctx, barX, barY, barW, barH, 5);
  ctx.fill();

  const fillW = Math.max(0, (barW - 4) * hpPct);
  const fillX = alignRight ? barX + barW - 2 - fillW : barX + 2;
  ctx.fillStyle = hpPct < 0.28 ? '#EF4444' : hpPct < 0.55 ? '#F59E0B' : '#22C55E';
  if (fillW > 0) {
    roundRect(ctx, fillX, barY + 2, fillW, barH - 4, 3);
    ctx.fill();
  }

  ctx.font = '700 10px "Chakra Petch", sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.lineWidth = 3;
  ctx.strokeStyle = INK;
  ctx.strokeText(`CHASSIS HP ${Math.ceil(f.hp)}/${f.maxHp}`, barX + barW / 2, barY + barH / 2 + 0.5);
  ctx.fillStyle = '#FFFFFF';
  ctx.fillText(`CHASSIS HP ${Math.ceil(f.hp)}/${f.maxHp}`, barX + barW / 2, barY + barH / 2 + 0.5);

  // Hydraulic Pressure Gauge
  const pBarY = y + 47;
  const pBarH = 14;
  const pPct = Math.max(0, Math.min(1, f.pressure / 100));
  const superReady = f.pressure >= 100;

  ctx.fillStyle = '#0F172A';
  roundRect(ctx, barX, pBarY, barW, pBarH, 4);
  ctx.fill();

  const pFillW = Math.max(0, (barW - 4) * pPct);
  const pFillX = alignRight ? barX + barW - 2 - pFillW : barX + 2;
  ctx.fillStyle =
    superReady && Math.sin(timeMs * 0.022) > 0 ? '#FACC15' : pal.fluid;
  if (pFillW > 0) {
    roundRect(ctx, pFillX, pBarY + 2, pFillW, pBarH - 4, 3);
    ctx.fill();
  }

  const pLabel = superReady
    ? '⚡ HYDRO-SUPER READY! PRESS UPPERCUT ⚡'
    : `HYDRAULIC PRESSURE ${Math.round(f.pressure)}%`;
  ctx.font = '700 9.5px "Chakra Petch", sans-serif';
  if (superReady) {
    ctx.fillStyle = INK;
    ctx.fillText(pLabel, barX + barW / 2, pBarY + pBarH / 2 + 0.5);
  } else {
    ctx.lineWidth = 3;
    ctx.strokeStyle = INK;
    ctx.strokeText(pLabel, barX + barW / 2, pBarY + pBarH / 2 + 0.5);
    ctx.fillStyle = '#F8FAFC';
    ctx.fillText(pLabel, barX + barW / 2, pBarY + pBarH / 2 + 0.5);
  }

  ctx.restore();
}

function drawCenterBanner(
  ctx: CanvasRenderingContext2D,
  title: string,
  subtitle: string,
  timeMs: number,
): void {
  const pulse = 1 + Math.sin(timeMs * 0.014) * 0.035;
  ctx.save();
  ctx.translate(CANVAS_W / 2, CANVAS_H / 2 - 20);
  ctx.scale(pulse, pulse);

  ctx.fillStyle = 'rgba(15, 23, 42, 0.88)';
  ctx.strokeStyle = '#F59E0B';
  ctx.lineWidth = 4;
  roundRect(ctx, -230, -54, 460, subtitle ? 108 : 82, 16);
  ctx.fill();
  ctx.stroke();

  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.font = '700 44px "Bungee", sans-serif';
  ctx.lineWidth = 7;
  ctx.strokeStyle = INK;
  ctx.strokeText(title, 0, subtitle ? -12 : 2);
  ctx.fillStyle = '#FEF08A';
  ctx.fillText(title, 0, subtitle ? -12 : 2);

  if (subtitle) {
    ctx.font = '700 15px "Chakra Petch", sans-serif';
    ctx.fillStyle = '#E2E8F0';
    ctx.fillText(subtitle, 0, 28);
  }
  ctx.restore();
}
