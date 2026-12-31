import { ROUND_DURATION_MS } from './engine';
import { ARENAS, BOT_ROSTER, CORNER_PALETTES, getCornerPalettes } from './roster';
import type { ArenaId, BotId, BotPalette, FighterState, MatchState } from './types';

export const CANVAS_W = 960;
export const CANVAS_H = 540;
export const PORTRAIT_W = 600;
export const PORTRAIT_H = 490;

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

function mirrorStateForLeftPerspective(state: MatchState): MatchState {
  const fLeft: FighterState = { ...state.fighters[1], side: 0 };
  const fRight: FighterState = { ...state.fighters[0], side: 1 };
  return {
    ...state,
    fighters: [fLeft, fRight],
    scoreboardFlipTimerMs: [state.scoreboardFlipTimerMs[1], state.scoreboardFlipTimerMs[0]],
    particles: state.particles.map((p) => ({
      ...p,
      x: CANVAS_W - p.x,
      vx: -p.vx,
      rotation: -p.rotation,
    })),
    callouts: state.callouts.map((c) => ({
      ...c,
      x: CANVAS_W - c.x,
    })),
  };
}

function drawYouPointer(ctx: CanvasRenderingContext2D, f: FighterState, timeMs: number): void {
  const bob = Math.sin(timeMs * 0.009) * 5;
  const x = 355 + f.waistLean * 16;
  const y = 194 + bob;

  ctx.save();
  ctx.translate(x, y);

  ctx.fillStyle = '#1E78D6';
  ctx.strokeStyle = '#FEF08A';
  ctx.lineWidth = 2.6;
  roundRect(ctx, -36, -16, 72, 24, 10);
  ctx.fill();
  ctx.stroke();

  // Downward pointer chevron
  ctx.beginPath();
  ctx.moveTo(-7, 8);
  ctx.lineTo(7, 8);
  ctx.lineTo(0, 17);
  ctx.closePath();
  ctx.fillStyle = '#FEF08A';
  ctx.fill();
  ctx.strokeStyle = INK;
  ctx.lineWidth = 1.6;
  ctx.stroke();

  ctx.fillStyle = '#FFFFFF';
  ctx.font = '700 12px "Bungee", sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('★ YOU', 0, -3.5);
  ctx.restore();
}

export interface OnlineHudContext {
  localRole: 'left' | 'right' | 'spectator';
  leftBadge: string;
  rightBadge: string;
  spectatorBanner?: string;
}

export function renderMatch(
  ctx: CanvasRenderingContext2D,
  state: MatchState,
  timeMs: number,
  activeKeys?: { p1: Record<string, boolean>; p2: Record<string, boolean> },
  onlineCtx?: OnlineHudContext,
  portraitMode = false,
): void {
  // In Online rooms, mirror Fighter 1's view so BOTH active fighters fight from the
  // Left (Blue) corner using identical 1P controls; Spectators see the un-mirrored broadcast view!
  const isMirroredFighter = state.mode === 'online' && onlineCtx?.localRole === 'right';
  const viewState = isMirroredFighter ? mirrorStateForLeftPerspective(state) : state;

  const viewW = portraitMode ? PORTRAIT_W : CANVAS_W;
  const viewH = portraitMode ? PORTRAIT_H : CANVAS_H;
  const camX = portraitMode ? (PORTRAIT_W - CANVAS_W) / 2 : 0;

  ctx.save();
  ctx.fillStyle = '#0F172A';
  ctx.fillRect(0, 0, viewW, viewH);

  if (viewState.shakeMs > 0) {
    const mag = viewState.shakeIntensity * Math.min(1, viewState.shakeMs / 180);
    const sx = (Math.random() - 0.5) * mag * 2;
    const sy = (Math.random() - 0.5) * mag * 2;
    ctx.translate(sx, sy);
  }

  ctx.save();
  if (portraitMode) {
    ctx.translate(camX, 0);
  }

  const palettes = getCornerPalettes(viewState.mode);

  drawArenaBackdrop(ctx, viewState, timeMs);
  drawRingBack(ctx, viewState.arenaId, palettes);
  drawFlipScoreboard(ctx, viewState, timeMs, palettes);

  const f0 = viewState.fighters[0];
  const f1 = viewState.fighters[1];
  const p0Attacking = f0.action.endsWith('_active') || f0.action.endsWith('_windup');
  if (p0Attacking) {
    drawFighterOnRing(ctx, f1, timeMs, palettes[1]);
    drawFighterOnRing(ctx, f0, timeMs, palettes[0]);
  } else {
    drawFighterOnRing(ctx, f0, timeMs, palettes[0]);
    drawFighterOnRing(ctx, f1, timeMs, palettes[1]);
  }

  drawRingFrontRopes(ctx, viewState.arenaId, palettes);

  if (
    viewState.mode === 'online' &&
    onlineCtx?.localRole !== 'spectator' &&
    (viewState.phase === 'ready_banner' ||
      (viewState.phase === 'fighting' && viewState.roundTimeMs > ROUND_DURATION_MS - 4_000))
  ) {
    drawYouPointer(ctx, f0, timeMs);
  }

  drawParticles(ctx, viewState);
  drawCallouts(
    ctx,
    viewState,
    portraitMode ? -camX + 94 : undefined,
    portraitMode ? -camX + viewW - 94 : undefined,
  );

  ctx.restore();

  if (viewState.flashAlpha > 0.01) {
    ctx.save();
    ctx.globalAlpha = viewState.flashAlpha;
    ctx.fillStyle = viewState.flashColor;
    ctx.fillRect(-30, -30, viewW + 60, viewH + 60);
    ctx.restore();
  }

  ctx.restore();

  drawHud(ctx, viewState, timeMs, activeKeys, portraitMode, onlineCtx);
  if (viewState.phase === 'ready_banner') {
    drawCenterBanner(ctx, viewState.bannerText, viewState.bannerSubtext, timeMs, viewW, viewH);
  }
}

function drawArenaBackdrop(
  ctx: CanvasRenderingContext2D,
  state: MatchState,
  timeMs: number,
): void {
  if (state.arenaId === 'breakroom') {
    drawBreakroomBackdrop(ctx, timeMs);
  } else if (state.arenaId === 'hydro-lab') {
    drawHydroLabBackdrop(ctx, timeMs);
  } else {
    drawGarageWorkbenchBackdrop(ctx, timeMs);
  }

  // Handheld hydraulic control blocks at far left & far right with curved clear vinyl hoses!
  const palettes = getCornerPalettes(state.mode);
  drawHydraulicController(ctx, 0, state.fighters[0], timeMs, palettes[0]);
  drawHydraulicController(ctx, 1, state.fighters[1], timeMs, palettes[1]);
}

function drawGarageWorkbenchBackdrop(ctx: CanvasRenderingContext2D, timeMs: number): void {
  const wallGrad = ctx.createLinearGradient(0, 0, 0, 355);
  wallGrad.addColorStop(0, '#F5EFE2');
  wallGrad.addColorStop(0.75, '#EAE0CC');
  wallGrad.addColorStop(1, '#D8C8AE');
  ctx.fillStyle = wallGrad;
  ctx.fillRect(-30, -30, CANVAS_W + 60, 390);

  // Pegboard holes
  ctx.fillStyle = 'rgba(120, 102, 78, 0.16)';
  for (let y = 96; y <= 290; y += 26) {
    for (let x = 28; x <= CANVAS_W - 28; x += 28) {
      ctx.beginPath();
      ctx.arc(x, y, 2.2, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  // Blueprint poster
  ctx.save();
  ctx.translate(78, 134);
  ctx.rotate(-0.03);
  ctx.fillStyle = '#1E4E8C';
  ctx.strokeStyle = '#F8FAFC';
  ctx.lineWidth = 3;
  roundRect(ctx, 0, 0, 142, 96, 5);
  ctx.fill();
  ctx.stroke();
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

  // Workshop shelf & colored fluid bottles
  ctx.save();
  ctx.fillStyle = '#B08968';
  ctx.strokeStyle = INK;
  ctx.lineWidth = 2.5;
  roundRect(ctx, 735, 202, 185, 14, 4);
  ctx.fill();
  ctx.stroke();
  const bottleColors = ['#22D3EE', '#FB923C', '#84CC16'];
  bottleColors.forEach((col, i) => {
    const bx = 758 + i * 48;
    ctx.fillStyle = 'rgba(255,255,255,0.72)';
    roundRect(ctx, bx, 156, 26, 46, 6);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = col;
    roundRect(ctx, bx + 3, 174, 20, 25, 3);
    ctx.fill();
    ctx.fillStyle = '#475569';
    roundRect(ctx, bx + 5, 148, 16, 9, 2);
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

  ctx.strokeStyle = INK;
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.moveTo(-30, 344);
  ctx.lineTo(CANVAS_W + 30, 344);
  ctx.stroke();

  // Green STEM cutting mat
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

  drawSpareGear(ctx, 118, 456, 17, '#F59E0B', timeMs * 0.0002);
  drawSpareGear(ctx, 848, 452, 15, '#38BDF8', -timeMs * 0.00025);
}

function drawBreakroomBackdrop(ctx: CanvasRenderingContext2D, timeMs: number): void {
  // Warm subway-tile breakroom backsplash wall
  const wallGrad = ctx.createLinearGradient(0, 0, 0, 355);
  wallGrad.addColorStop(0, '#FFF7ED');
  wallGrad.addColorStop(1, '#FED7AA');
  ctx.fillStyle = wallGrad;
  ctx.fillRect(-30, -30, CANVAS_W + 60, 390);

  // Subway tiles
  ctx.strokeStyle = 'rgba(180, 120, 80, 0.22)';
  ctx.lineWidth = 1.5;
  for (let row = 0; row < 12; row++) {
    const y = 70 + row * 24;
    ctx.beginPath();
    ctx.moveTo(-20, y);
    ctx.lineTo(CANVAS_W + 20, y);
    ctx.stroke();
    const offset = row % 2 === 0 ? 0 : 28;
    for (let x = offset; x < CANVAS_W + 40; x += 56) {
      ctx.beginPath();
      ctx.moveTo(x, y);
      ctx.lineTo(x, y + 24);
      ctx.stroke();
    }
  }

  // Café menu chalkboard on left wall
  ctx.save();
  ctx.translate(64, 134);
  ctx.fillStyle = '#1E293B';
  ctx.strokeStyle = '#92400E';
  ctx.lineWidth = 5;
  roundRect(ctx, 0, 0, 154, 96, 6);
  ctx.fill();
  ctx.stroke();
  ctx.fillStyle = '#FDE047';
  ctx.font = '700 11px "Chakra Petch", sans-serif';
  ctx.fillText('BREAKROOM RING', 14, 24);
  ctx.fillStyle = '#F8FAFC';
  ctx.font = '600 9.5px "Chakra Petch", sans-serif';
  ctx.fillText('• SMOOTHIE SPECIAL', 14, 46);
  ctx.fillText('• TOASTED KNUCKLES', 14, 64);
  ctx.fillText('• 200% CAFFEINE!', 14, 82);
  ctx.restore();

  // Retro breakroom microwave & steaming mug on right side
  ctx.save();
  ctx.fillStyle = '#E2E8F0';
  ctx.strokeStyle = INK;
  ctx.lineWidth = 2.8;
  roundRect(ctx, 744, 174, 152, 86, 8);
  ctx.fill();
  ctx.stroke();
  ctx.fillStyle = '#1E293B';
  roundRect(ctx, 756, 188, 92, 58, 5);
  ctx.fill();
  ctx.fillStyle = '#22C55E';
  ctx.font = '700 11px "Chakra Petch", sans-serif';
  ctx.fillText('12:00', 854, 204);
  // Steaming coffee mug on top
  ctx.fillStyle = '#EF4444';
  roundRect(ctx, 774, 142, 28, 32, 4);
  ctx.fill();
  ctx.stroke();
  ctx.strokeStyle = 'rgba(255,255,255,0.75)';
  ctx.lineWidth = 2.2;
  const steamOff = Math.sin(timeMs * 0.005) * 4;
  ctx.beginPath();
  ctx.moveTo(784, 138);
  ctx.quadraticCurveTo(780 + steamOff, 126, 788, 116);
  ctx.moveTo(794, 138);
  ctx.quadraticCurveTo(798 - steamOff, 124, 792, 114);
  ctx.stroke();
  ctx.restore();

  // Granite breakroom countertop
  const counterGrad = ctx.createLinearGradient(0, 342, 0, CANVAS_H);
  counterGrad.addColorStop(0, '#CBD5E1');
  counterGrad.addColorStop(0.6, '#94A3B8');
  counterGrad.addColorStop(1, '#64748B');
  ctx.fillStyle = counterGrad;
  ctx.fillRect(-30, 342, CANVAS_W + 60, CANVAS_H - 310);

  ctx.strokeStyle = INK;
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.moveTo(-30, 344);
  ctx.lineTo(CANVAS_W + 30, 344);
  ctx.stroke();

  // Checkered diner placemat under the ring!
  ctx.save();
  ctx.beginPath();
  ctx.moveTo(92, 356);
  ctx.lineTo(868, 356);
  ctx.lineTo(932, 506);
  ctx.lineTo(28, 506);
  ctx.closePath();
  ctx.fillStyle = '#FEF2F2';
  ctx.fill();
  ctx.save();
  ctx.clip();
  ctx.fillStyle = '#DC2626';
  const tileW = 42;
  const tileH = 26;
  for (let r = 0; r < 7; r++) {
    for (let c = 0; c < 24; c++) {
      if ((r + c) % 2 === 0) {
        ctx.fillRect(20 + c * tileW, 354 + r * tileH, tileW, tileH);
      }
    }
  }
  ctx.restore();
  ctx.strokeStyle = INK;
  ctx.lineWidth = 3;
  ctx.stroke();
  ctx.restore();
}

function drawHydroLabBackdrop(ctx: CanvasRenderingContext2D, timeMs: number): void {
  // High-PSI Championship Lab — dark brushed steel & dramatic stadium floodlights!
  const wallGrad = ctx.createLinearGradient(0, 0, 0, 355);
  wallGrad.addColorStop(0, '#0F172A');
  wallGrad.addColorStop(0.65, '#1E293B');
  wallGrad.addColorStop(1, '#334155');
  ctx.fillStyle = wallGrad;
  ctx.fillRect(-30, -30, CANVAS_W + 60, 390);

  // Sweeping championship floodlight cones
  ctx.save();
  const sway = Math.sin(timeMs * 0.0014) * 38;
  for (const [lx, col] of [
    [220, 'rgba(250, 204, 21, 0.11)'],
    [740, 'rgba(56, 189, 248, 0.11)'],
  ] as const) {
    ctx.fillStyle = col;
    ctx.beginPath();
    ctx.moveTo(lx, 0);
    ctx.lineTo(lx - 130 + sway, 370);
    ctx.lineTo(lx + 130 + sway, 370);
    ctx.closePath();
    ctx.fill();
  }
  ctx.restore();

  // Giant analog 200-PSI gauges mounted on both sides of the test rig!
  for (const gx of [136, 824]) {
    ctx.save();
    ctx.translate(gx, 186);
    ctx.fillStyle = '#F8FAFC';
    ctx.strokeStyle = '#F59E0B';
    ctx.lineWidth = 5;
    ctx.beginPath();
    ctx.arc(0, 0, 44, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    ctx.strokeStyle = INK;
    ctx.lineWidth = 2;
    ctx.stroke();

    // Red danger zone arc
    ctx.strokeStyle = '#DC2626';
    ctx.lineWidth = 6;
    ctx.beginPath();
    ctx.arc(0, 0, 34, -0.5, 0.55);
    ctx.stroke();

    // Trembling pressure needle!
    const needleAngle = -0.35 + Math.sin(timeMs * 0.018 + gx) * 0.18;
    ctx.strokeStyle = '#DC2626';
    ctx.lineWidth = 3.5;
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.lineTo(Math.cos(needleAngle) * 30, Math.sin(needleAngle) * 30);
    ctx.stroke();
    ctx.fillStyle = INK;
    ctx.beginPath();
    ctx.arc(0, 0, 5.5, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = INK;
    ctx.font = '700 10px "Chakra Petch", sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('200 PSI', 0, 24);
    ctx.restore();
  }

  // Steel test bench surface
  const benchGrad = ctx.createLinearGradient(0, 342, 0, CANVAS_H);
  benchGrad.addColorStop(0, '#475569');
  benchGrad.addColorStop(0.65, '#334155');
  benchGrad.addColorStop(1, '#1E293B');
  ctx.fillStyle = benchGrad;
  ctx.fillRect(-30, 342, CANVAS_W + 60, CANVAS_H - 310);

  // Hazard yellow-black stripe along bench edge
  ctx.fillStyle = '#F59E0B';
  ctx.fillRect(-30, 342, CANVAS_W + 60, 8);
  ctx.strokeStyle = INK;
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.moveTo(-30, 342);
  ctx.lineTo(CANVAS_W + 30, 342);
  ctx.stroke();

  // Midnight-navy & gold championship test mat
  ctx.save();
  ctx.beginPath();
  ctx.moveTo(92, 356);
  ctx.lineTo(868, 356);
  ctx.lineTo(932, 506);
  ctx.lineTo(28, 506);
  ctx.closePath();
  const matGrad = ctx.createLinearGradient(0, 356, 0, 506);
  matGrad.addColorStop(0, '#1E3A8A');
  matGrad.addColorStop(1, '#0F172A');
  ctx.fillStyle = matGrad;
  ctx.fill();
  ctx.strokeStyle = '#F59E0B';
  ctx.lineWidth = 3.5;
  ctx.stroke();
  ctx.restore();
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
  pal: BotPalette = CORNER_PALETTES[side],
): void {
  const isLeft = side === 0;
  const cx = isLeft ? 78 : CANVAS_W - 78;
  const cy = 415;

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

  ctx.save();
  ctx.translate(cx, cy);
  ctx.fillStyle = pal.frame;
  ctx.strokeStyle = INK;
  ctx.lineWidth = 2.8;
  roundRect(ctx, -38, -22, 76, 48, 10);
  ctx.fill();
  ctx.stroke();

  ctx.fillStyle = pal.primary;
  roundRect(ctx, -32, -16, 64, 18, 6);
  ctx.fill();
  ctx.stroke();

  const jabPush =
    fighter.armJabExt > 0.1 ||
    fighter.armHookExt > 0.1 ||
    fighter.armCrossExt > 0.1 ||
    fighter.armSweepExt > 0.1
      ? 8
      : 0;
  const upperPush = fighter.armUpperExt > 0.1 || Math.abs(fighter.armHammerExt) > 0.1 ? 10 : 0;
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
  ctx.beginPath();
  ctx.moveTo(x0, y0);
  ctx.bezierCurveTo(cx1, cy1, cx2, cy2, x1, y1);
  ctx.strokeStyle = INK;
  ctx.lineWidth = width + 4;
  ctx.stroke();

  ctx.strokeStyle = 'rgba(241, 245, 249, 0.85)';
  ctx.lineWidth = width;
  ctx.stroke();

  ctx.strokeStyle = superCharged && Math.sin(timeMs * 0.02) > 0 ? '#FEF08A' : fluidColor;
  ctx.lineWidth = Math.max(3, width - 3.5);
  ctx.stroke();

  ctx.setLineDash([7, 14]);
  ctx.lineDashOffset = -(timeMs * (0.045 + pulse * 0.14 + (superCharged ? 0.09 : 0)));
  ctx.strokeStyle = glowColor;
  ctx.lineWidth = Math.max(2, width - 5.5);
  ctx.stroke();

  ctx.setLineDash([]);
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.52)';
  ctx.lineWidth = 1.8;
  ctx.stroke();
  ctx.restore();
}

function drawRingBack(
  ctx: CanvasRenderingContext2D,
  arenaId: ArenaId,
  palettes: [BotPalette, BotPalette] = CORNER_PALETTES,
): void {
  ctx.save();

  ctx.fillStyle = 'rgba(0, 0, 0, 0.28)';
  ctx.beginPath();
  ctx.ellipse(480, 444, 295, 30, 0, 0, Math.PI * 2);
  ctx.fill();

  ctx.fillStyle = arenaId === 'hydro-lab' ? '#1E293B' : arenaId === 'breakroom' ? '#991B1B' : '#334155';
  ctx.strokeStyle = INK;
  ctx.lineWidth = 3;
  roundRect(ctx, 204, 412, 552, 34, 8);
  ctx.fill();
  ctx.stroke();

  ctx.beginPath();
  ctx.moveTo(234, 372);
  ctx.lineTo(726, 372);
  ctx.lineTo(756, 418);
  ctx.lineTo(204, 418);
  ctx.closePath();
  const deckGrad = ctx.createLinearGradient(0, 372, 0, 418);
  if (arenaId === 'hydro-lab') {
    deckGrad.addColorStop(0, '#E2E8F0');
    deckGrad.addColorStop(1, '#CBD5E1');
  } else {
    deckGrad.addColorStop(0, '#F8FAFC');
    deckGrad.addColorStop(1, '#E2E8F0');
  }
  ctx.fillStyle = deckGrad;
  ctx.fill();
  ctx.stroke();

  ctx.strokeStyle = arenaId === 'hydro-lab' ? 'rgba(245, 158, 11, 0.45)' : 'rgba(30, 120, 214, 0.25)';
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.ellipse(480, 396, 78, 12, 0, 0, Math.PI * 2);
  ctx.stroke();

  // Mode-matched corner posts (Green/Purple in Practice; Blue/Orange elsewhere!)
  const postLeft = palettes[0].primary;
  const postRight = palettes[1].primary;
  for (const p of [
    { x: 242, col: postLeft },
    { x: 718, col: postRight },
  ]) {
    ctx.fillStyle = p.col;
    ctx.strokeStyle = INK;
    ctx.lineWidth = 2.6;
    roundRect(ctx, p.x - 9, 258, 18, 122, 6);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = '#F8FAFC';
    ctx.beginPath();
    ctx.arc(p.x, 258, 10, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
  }

  const ropeYs = [282, 314, 346];
  const ropeCols =
    arenaId === 'hydro-lab'
      ? ['#F59E0B', '#FEF08A', '#F59E0B']
      : ['#EF4444', '#F8FAFC', '#3B82F6'];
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

function drawRingFrontRopes(
  ctx: CanvasRenderingContext2D,
  arenaId: ArenaId,
  palettes: [BotPalette, BotPalette] = CORNER_PALETTES,
): void {
  ctx.save();
  const postLeft = palettes[0].primary;
  const postRight = palettes[1].primary;
  for (const p of [
    { x: 208, col: postLeft },
    { x: 752, col: postRight },
  ]) {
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

  ctx.strokeStyle = INK;
  ctx.lineWidth = 5;
  ctx.beginPath();
  ctx.moveTo(212, 396);
  ctx.quadraticCurveTo(480, 405, 748, 396);
  ctx.stroke();
  ctx.strokeStyle = arenaId === 'hydro-lab' ? '#FDE047' : 'rgba(248, 250, 252, 0.72)';
  ctx.lineWidth = 2.4;
  ctx.stroke();
  ctx.restore();
}

function drawFlipScoreboard(
  ctx: CanvasRenderingContext2D,
  state: MatchState,
  timeMs: number,
  palettes: [BotPalette, BotPalette] = CORNER_PALETTES,
): void {
  const cx = 480;
  const topY = 98;

  ctx.save();

  ctx.fillStyle = '#E2E8F0';
  ctx.strokeStyle = INK;
  ctx.lineWidth = 2.6;
  ctx.fillRect(cx - 72, topY + 72, 14, 122);
  ctx.strokeRect(cx - 72, topY + 72, 14, 122);
  ctx.fillRect(cx + 58, topY + 72, 14, 122);
  ctx.strokeRect(cx + 58, topY + 72, 14, 122);

  ctx.fillStyle = '#1E293B';
  roundRect(ctx, cx - 106, topY, 212, 86, 12);
  ctx.fill();
  ctx.stroke();

  ctx.fillStyle = state.arenaId === 'hydro-lab' ? '#FACC15' : '#F59E0B';
  roundRect(ctx, cx - 98, topY + 6, 196, 18, 5);
  ctx.fill();
  ctx.fillStyle = INK;
  ctx.font = '700 9.5px "Chakra Petch", sans-serif';
  ctx.textAlign = 'center';
  const arenaShort = ARENAS[state.arenaId].name.toUpperCase();
  const headerText = state.suddenDeath
    ? '⚡ SUDDEN DEATH — NEXT POP WINS ⚡'
    : `${arenaShort} • R${state.round}/${state.maxRounds}`;
  ctx.fillText(headerText, cx, topY + 18.5);

  const cards = [
    {
      x: cx - 88,
      score: state.fighters[0].headPopsScored,
      color: palettes[0].primary,
      flipMs: state.scoreboardFlipTimerMs[0],
    },
    {
      x: cx + 38,
      score: state.fighters[1].headPopsScored,
      color: palettes[1].primary,
      flipMs: state.scoreboardFlipTimerMs[1],
    },
  ];

  for (const card of cards) {
    ctx.save();
    const cardW = 50;
    const cardH = 52;
    const cardY = topY + 28;

    ctx.fillStyle = '#F8FAFC';
    roundRect(ctx, card.x, cardY, cardW, cardH, 6);
    ctx.fill();
    ctx.strokeStyle = INK;
    ctx.lineWidth = 2.4;
    ctx.stroke();

    const flipScaleY =
      card.flipMs > 0 ? Math.abs(Math.cos(((520 - card.flipMs) / 520) * Math.PI)) : 1;
    ctx.save();
    ctx.translate(card.x + cardW / 2, cardY + cardH / 2);
    ctx.scale(1, Math.max(0.12, flipScaleY));

    ctx.fillStyle = card.color;
    roundRect(ctx, -cardW / 2 + 3, -cardH / 2 + 3, cardW - 6, cardH - 6, 4);
    ctx.fill();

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

    ctx.strokeStyle = '#94A3B8';
    ctx.lineWidth = 2.4;
    for (const rx of [card.x + 12, card.x + 38]) {
      ctx.beginPath();
      ctx.arc(rx, cardY, 4.5, Math.PI, 0);
      ctx.stroke();
    }
    ctx.restore();
  }

  const secs = Math.ceil(state.roundTimeMs / 1000);
  const lowTime = secs <= 10 && state.phase === 'fighting';
  ctx.fillStyle = '#0F172A';
  roundRect(ctx, cx - 32, topY + 32, 64, 44, 7);
  ctx.fill();
  ctx.strokeStyle = lowTime && Math.sin(timeMs * 0.025) > 0 ? '#EF4444' : '#475569';
  ctx.lineWidth = 2;
  ctx.stroke();

  ctx.fillStyle = lowTime ? '#FCA5A5' : '#FEF08A';
  ctx.font =
    secs >= 100 ? '700 22px "Chakra Petch", sans-serif' : '700 26px "Chakra Petch", sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(String(secs).padStart(2, '0'), cx, topY + 55, 56);

  ctx.restore();
}

function drawFighterOnRing(
  ctx: CanvasRenderingContext2D,
  f: FighterState,
  timeMs: number,
  pal: BotPalette = CORNER_PALETTES[f.side],
): void {
  const baseX = f.side === 0 ? 355 : 605;
  const baseY = 398;
  const facing = f.side === 0 ? 1 : -1;

  ctx.save();
  ctx.translate(baseX, baseY);

  ctx.fillStyle = 'rgba(15, 23, 42, 0.25)';
  ctx.beginPath();
  ctx.ellipse(f.waistLean * 14 * facing, 2, 54, 11, 0, 0, Math.PI * 2);
  ctx.fill();

  drawHydraulicBot(ctx, f, facing, timeMs, 1, pal);

  // Shimmering resistance shield ring when a bot resists an attack!
  if (f.resistFlashMs > 0) {
    ctx.save();
    ctx.globalAlpha = Math.min(0.85, f.resistFlashMs / 220);
    ctx.strokeStyle = '#E0F2FE';
    ctx.lineWidth = 5;
    ctx.beginPath();
    ctx.arc(facing * 12, -104, 62 + (260 - f.resistFlashMs) * 0.08, -Math.PI * 0.65, Math.PI * 0.65);
    ctx.stroke();
    ctx.restore();
  }

  // Punch-Out!! telegraph bursts (distinct visual cues per attack height & type!)
  if (f.telegraphFlashMs > 0 && f.telegraphKind !== 'none') {
    const pulse = 0.5 + 0.5 * Math.sin(timeMs * 0.045);
    const gx =
      f.telegraphKind === 'hammer'
        ? facing * 24
        : f.telegraphKind === 'hook'
          ? facing * 64
          : f.telegraphKind === 'sweep'
            ? facing * 72
            : facing * 66;
    const gy =
      f.telegraphKind === 'hammer'
        ? -162
        : f.telegraphKind === 'hook'
          ? -46
          : f.telegraphKind === 'sweep'
            ? -78
            : f.telegraphKind === 'cross'
              ? -106
              : f.telegraphKind === 'jab' || f.telegraphKind === 'flurry'
                ? -115
                : -82;
    ctx.save();
    ctx.translate(gx, gy);
    if (f.telegraphKind === 'super') {
      drawStarburst(ctx, 0, 0, 34 + pulse * 10, 16, 10, '#FEF08A', '#F97316');
    } else if (f.telegraphKind === 'hammer') {
      drawStarburst(ctx, 0, 0, 30 + pulse * 8, 14, 9, '#E9D5FF', '#7C3AED');
      ctx.fillStyle = '#4C1D95';
      ctx.font = '700 17px "Bungee", sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText('!!', 0, 1);
    } else if (f.telegraphKind === 'uppercut') {
      drawStarburst(ctx, 0, 0, 24 + pulse * 7, 11, 8, '#FCA5A5', '#DC2626');
      ctx.fillStyle = '#FFFFFF';
      ctx.font = '700 18px "Bungee", sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText('!', 0, 1);
    } else if (f.telegraphKind === 'cross') {
      drawStarburst(ctx, 0, 0, 22 + pulse * 6, 10, 8, '#67E8F9', '#0891B2');
      ctx.fillStyle = '#083344';
      ctx.font = '700 14px "Bungee", sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText('>>', 0, 1);
    } else if (f.telegraphKind === 'sweep') {
      drawStarburst(ctx, 0, 0, 25 + pulse * 7, 11, 9, '#F9A8D4', '#BE185D');
      ctx.fillStyle = '#500724';
      ctx.font = '700 11.5px "Chakra Petch", sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText('WIDE', 0, 0.5);
    } else if (f.telegraphKind === 'hook') {
      drawStarburst(ctx, 0, 0, 22 + pulse * 6, 10, 7, '#5EEAD4', '#0F766E');
      ctx.fillStyle = '#042F2E';
      ctx.font = '700 13px "Chakra Petch", sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText('LOW', 0, 0.5);
    } else if (f.telegraphKind === 'flurry') {
      drawStarburst(ctx, 0, 0, 24 + pulse * 6, 10, 8, '#7DD3FC', '#0284C7');
      ctx.fillStyle = '#0C4A6E';
      ctx.font = '700 13px "Bungee", sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText('3x', 0, 1);
    } else {
      drawStarburst(ctx, 0, 0, 16 + pulse * 4, 7, 6, '#FEF08A', '#EAB308');
    }
    ctx.restore();
  }

  // Glowing cyan Lock-On / Piston-Flurry-Ready indicator after a Perfect Dodge!
  if (f.perfectDodgeTimerMs > 0 || f.nextAttackUndodgeable || f.currentAttackUndodgeable) {
    const pulse = 0.5 + 0.5 * Math.sin(timeMs * 0.032);
    ctx.save();
    ctx.globalAlpha = 0.55 + pulse * 0.35;
    ctx.strokeStyle = '#38BDF8';
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.ellipse(f.waistLean * 18 * facing, -98, 56 + pulse * 6, 76 + pulse * 6, 0, 0, Math.PI * 2);
    ctx.stroke();

    if (f.nextAttackUndodgeable && !f.isAi) {
      ctx.globalAlpha = 0.95;
      ctx.font = '700 10px "Chakra Petch", sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.lineWidth = 3.5;
      ctx.strokeStyle = '#0C4A6E';
      ctx.strokeText('UNDODGEABLE READY!', f.waistLean * 18 * facing, -182);
      ctx.fillStyle = '#7DD3FC';
      ctx.fillText('UNDODGEABLE READY!', f.waistLean * 18 * facing, -182);
    }
    ctx.restore();
  }

  // Counter-open dizzy stars
  if (f.counterWindowMs > 0 || f.action === 'guard_break') {
    ctx.save();
    ctx.translate(f.waistLean * 22 * facing, -176);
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
  scale = 0.96,
  paletteOverride?: BotPalette,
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
    flurryHitsApplied: 0,
    flurryStep: 0,
    dodgeCooldownMs: 0,
    perfectDodgeTimerMs: 0,
    whiffDodgeTimerMs: 0,
    feintBaitTimerMs: 0,
    nextAttackUndodgeable: false,
    currentAttackUndodgeable: false,
    counterWindowMs: 0,
    comboCount: 0,
    comboDecayMs: 0,
    lastAttackKind: null,
    repeatAttackCount: 0,
    repeatDecayMs: 0,
    currentAttackStale: 0,
    currentAttackMixup: false,
    rapidSwingCount: 0,
    rapidSwingDecayMs: 0,
    currentAttackOverheat: 0,
    blockHeldMs: 0,
    parryCooldownMs: 0,
    extraRecoverMs: 0,
    consecutiveHitsTaken: 0,
    hitstunDecayMs: 0,
    hurtFlashMs: 0,
    resistFlashMs: 0,
    telegraphFlashMs: 0,
    telegraphKind: 'none',
    waistLean: Math.sin(timeMs * 0.0025) * 0.08,
    guardRaise: 0,
    armJabExt: 0,
    armHookExt: 0,
    armCrossExt: 0,
    armSweepExt: 0,
    armUpperExt: 0,
    armHammerExt: 0,
    headTilt: 0,
    headSpringVel: 0,
    fluidPulse: 0.3,
    bobPhase: timeMs * 0.0055,
    gagTimerMs: 0,
  };
  drawHydraulicBot(ctx, dummy, facing, timeMs, scale, paletteOverride ?? CORNER_PALETTES[dummy.side]);
}

const PORTRAIT_DUMMY_BASE: Omit<FighterState, 'chassisId' | 'headId'> = {
  side: 0,
  isAi: false,
  hp: 100,
  maxHp: 100,
  pressure: 45,
  headPopsScored: 0,
  action: 'idle',
  actionTimerMs: 0,
  actionDurationMs: 0,
  actionHitApplied: false,
  flurryHitsApplied: 0,
  flurryStep: 0,
  dodgeCooldownMs: 0,
  perfectDodgeTimerMs: 0,
  whiffDodgeTimerMs: 0,
  feintBaitTimerMs: 0,
  nextAttackUndodgeable: false,
  currentAttackUndodgeable: false,
  counterWindowMs: 0,
  comboCount: 0,
  comboDecayMs: 0,
  lastAttackKind: null,
  repeatAttackCount: 0,
  repeatDecayMs: 0,
  currentAttackStale: 0,
  currentAttackMixup: false,
  rapidSwingCount: 0,
  rapidSwingDecayMs: 0,
  currentAttackOverheat: 0,
  blockHeldMs: 0,
  parryCooldownMs: 0,
  extraRecoverMs: 0,
  consecutiveHitsTaken: 0,
  hitstunDecayMs: 0,
  hurtFlashMs: 0,
  resistFlashMs: 0,
  telegraphFlashMs: 0,
  telegraphKind: 'none',
  waistLean: 0,
  guardRaise: 0,
  armJabExt: 0,
  armHookExt: 0,
  armCrossExt: 0,
  armSweepExt: 0,
  armUpperExt: 0,
  armHammerExt: 0,
  headTilt: 0,
  headSpringVel: 0,
  fluidPulse: 0.3,
  bobPhase: 0,
  gagTimerMs: 0,
};

export function drawBotPortrait(
  ctx: CanvasRenderingContext2D,
  botId: BotId,
  timeMs = 0,
): void {
  const w = ctx.canvas.width;
  const h = ctx.canvas.height;
  ctx.clearRect(0, 0, w, h);
  const dummy: FighterState = {
    ...PORTRAIT_DUMMY_BASE,
    chassisId: botId,
    headId: botId,
  };
  const scale = Math.min(w / 84, h / 92);
  ctx.save();
  ctx.translate(w * 0.5, h * 0.87);
  ctx.scale(scale, scale);
  drawInterchangeableHead(ctx, botId, dummy, timeMs, BOT_ROSTER[botId].palette);
  ctx.restore();
}

function drawHydraulicBot(
  ctx: CanvasRenderingContext2D,
  f: FighterState,
  facing: 1 | -1,
  timeMs: number,
  scale: number,
  pal: BotPalette = CORNER_PALETTES[f.side],
): void {
  const bob = Math.sin(f.bobPhase) * (f.chassisId === 'kangaroo-bot' ? 5.5 : 2.8);
  const superAura = f.pressure >= 100 || f.action === 'super_windup' || f.action === 'super_active';
  const flurryAura = f.action === 'flurry_windup' || f.action === 'flurry_active';
  const hammerAura = f.action === 'hammer_windup' || f.action === 'hammer_active';
  const crossAura = f.action === 'cross_windup' || f.action === 'cross_active';
  const sweepAura = f.action === 'sweep_windup' || f.action === 'sweep_active';

  ctx.save();
  ctx.scale(facing * scale, scale);

  if (superAura || flurryAura || hammerAura || crossAura || sweepAura) {
    const aPulse = 0.22 + 0.14 * Math.sin(timeMs * 0.018);
    ctx.save();
    ctx.globalAlpha = aPulse;
    ctx.fillStyle = flurryAura
      ? '#38BDF8'
      : hammerAura
        ? '#C084FC'
        : crossAura
          ? '#22D3EE'
          : sweepAura
            ? '#F472B6'
            : pal.fluidGlow;
    ctx.beginPath();
    ctx.ellipse(0, -96, 68, 92, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  // Molded plastic base slider
  ctx.fillStyle = pal.frame;
  ctx.strokeStyle = INK;
  ctx.lineWidth = 3;
  roundRect(ctx, -46, -16, 92, 18, 6);
  ctx.fill();
  ctx.stroke();

  ctx.fillStyle = pal.primary;
  roundRect(ctx, -38, -11, 76, 8, 3);
  ctx.fill();

  // Kangaroo-Bot spring tail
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

  // Articulated waist & hydraulic piston
  const waistShiftX = f.waistLean * 26;
  const waistAngle = f.waistLean * 0.24;
  const hookDip = Math.min(1, Math.abs(f.armHookExt)) * 12;

  ctx.fillStyle = pal.frameShade;
  ctx.strokeStyle = INK;
  ctx.lineWidth = 2.8;
  roundRect(ctx, -26, -54, 18, 40, 5);
  ctx.fill();
  ctx.stroke();
  roundRect(ctx, 8, -54, 18, 40, 5);
  ctx.fill();
  ctx.stroke();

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

  // Upper torso (dips down during low Body Hook!)
  ctx.save();
  ctx.translate(waistShiftX, -56 + bob + hookDip);
  ctx.rotate(waistAngle);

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

  drawArm(ctx, f, 'uppercut', timeMs, superAura, pal);
  drawTorsoChassis(ctx, f, timeMs, pal);

  // Spring-hinge neck + interchangeable head
  ctx.save();
  ctx.translate(2, -88);
  ctx.translate(-14, 4);
  ctx.rotate(-f.headTilt * 1.38);
  ctx.translate(14, -4);

  ctx.strokeStyle = '#64748B';
  ctx.lineWidth = 2.5;
  ctx.beginPath();
  ctx.moveTo(-6, 6);
  ctx.lineTo(6, 2);
  ctx.lineTo(-6, -2);
  ctx.lineTo(6, -6);
  ctx.stroke();

  drawInterchangeableHead(ctx, f.headId, f, timeMs, pal);
  ctx.restore();

  drawArm(ctx, f, 'jab', timeMs, superAura, pal);

  if (f.hurtFlashMs > 0) {
    ctx.save();
    ctx.globalAlpha = Math.min(0.45, f.hurtFlashMs / 240);
    ctx.fillStyle = '#FFFFFF';
    roundRect(ctx, -38, -96, 78, 98, 16);
    ctx.fill();
    ctx.restore();
  }

  ctx.restore();
  ctx.restore();
}

function drawTorsoChassis(
  ctx: CanvasRenderingContext2D,
  f: FighterState,
  timeMs: number,
  pal: BotPalette = CORNER_PALETTES[f.side],
): void {

  ctx.fillStyle = pal.frame;
  ctx.strokeStyle = INK;
  ctx.lineWidth = 3;
  roundRect(ctx, -30, -84, 60, 84, 12);
  ctx.fill();
  ctx.stroke();

  const plateGrad = ctx.createLinearGradient(-26, -82, 28, -10);
  plateGrad.addColorStop(0, pal.primaryLight);
  plateGrad.addColorStop(0.45, pal.primary);
  plateGrad.addColorStop(1, pal.primaryDark);
  ctx.fillStyle = plateGrad;

  if (
    f.chassisId === 'claw-cruncher' ||
    f.chassisId === 'pressure-king' ||
    f.chassisId === 'weird-guy-mech' ||
    f.chassisId === 'microwave-mike' ||
    f.chassisId === 'fridge-freezer' ||
    f.chassisId === 'washing-whirl' ||
    f.chassisId === 'anvil-tron' ||
    f.chassisId === 'mega-hydron'
  ) {
    ctx.beginPath();
    ctx.moveTo(-36, -82);
    ctx.lineTo(36, -82);
    ctx.lineTo(32, -14);
    ctx.lineTo(-32, -14);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
  } else {
    roundRect(ctx, -28, -78, 56, 64, 11);
    ctx.fill();
    ctx.stroke();
  }

  ctx.fillStyle = 'rgba(255, 255, 255, 0.28)';
  roundRect(ctx, -22, -73, 44, 12, 5);
  ctx.fill();

  // Chest pressure gauge window
  ctx.fillStyle = '#0F172A';
  ctx.strokeStyle = INK;
  ctx.lineWidth = 2.2;
  ctx.beginPath();
  ctx.arc(4, -46, 14, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();

  const pct = Math.max(0.08, f.pressure / 100);
  ctx.save();
  ctx.beginPath();
  ctx.arc(4, -46, 11.5, 0, Math.PI * 2);
  ctx.clip();
  ctx.fillStyle = f.pressure >= 100 && Math.sin(timeMs * 0.025) > 0 ? '#FEF08A' : pal.fluid;
  ctx.fillRect(-10, -46 + 12 - pct * 24, 28, pct * 24 + 2);
  ctx.restore();

  ctx.fillStyle = 'rgba(255,255,255,0.65)';
  ctx.beginPath();
  ctx.arc(0, -51, 3, 0, Math.PI * 2);
  ctx.fill();

  // Bot-specific chassis details
  if (f.chassisId === 'plunger-pal') {
    ctx.strokeStyle = '#94A3B8';
    ctx.lineWidth = 5;
    ctx.beginPath();
    ctx.moveTo(-24, -22);
    ctx.lineTo(24, -30);
    ctx.stroke();
  } else if (f.chassisId === 'toast-o-tron') {
    ctx.strokeStyle = '#1E293B';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(-29, -24);
    ctx.lineTo(29, -24);
    ctx.stroke();
  } else if (f.chassisId === 'magnet-head') {
    // Copper electromagnetic coil rings
    ctx.strokeStyle = '#D97706';
    ctx.lineWidth = 3;
    for (const cy of [-24, -18]) {
      ctx.beginPath();
      ctx.moveTo(-24, cy);
      ctx.lineTo(24, cy);
      ctx.stroke();
    }
  } else if (f.chassisId === 'drill-bit') {
    // Yellow-black hazard caution stripe band
    ctx.fillStyle = '#0F172A';
    ctx.fillRect(-26, -26, 52, 9);
    ctx.fillStyle = '#FACC15';
    for (let hx = -24; hx < 24; hx += 12) {
      ctx.beginPath();
      ctx.moveTo(hx, -17);
      ctx.lineTo(hx + 5, -26);
      ctx.lineTo(hx + 10, -26);
      ctx.lineTo(hx + 5, -17);
      ctx.closePath();
      ctx.fill();
    }
  } else if (f.chassisId === 'espresso-bot') {
    // Stainless steel café drip-tray grille
    ctx.fillStyle = '#CBD5E1';
    ctx.strokeStyle = INK;
    ctx.lineWidth = 2;
    roundRect(ctx, -22, -26, 44, 10, 3);
    ctx.fill();
    ctx.stroke();
    ctx.strokeStyle = '#475569';
    ctx.lineWidth = 1.6;
    for (let gx = -16; gx <= 16; gx += 6) {
      ctx.beginPath();
      ctx.moveTo(gx, -25);
      ctx.lineTo(gx, -17);
      ctx.stroke();
    }
  } else if (f.chassisId === 'gumball-bot') {
    // Shiny chrome coin-turn crank & chute plate
    ctx.fillStyle = '#E2E8F0';
    ctx.strokeStyle = INK;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(4, -22, 9, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = '#94A3B8';
    roundRect(ctx, -5, -24.5, 18, 5, 2);
    ctx.fill();
    ctx.stroke();
  } else if (f.chassisId === 'cactus-jack') {
    // Terracotta planter belt stripe with tiny green prickles
    ctx.fillStyle = '#C2410C';
    ctx.fillRect(-25, -26, 50, 8);
    ctx.fillStyle = '#22C55E';
    for (let sx = -18; sx <= 18; sx += 9) {
      ctx.beginPath();
      ctx.moveTo(sx, -26);
      ctx.lineTo(sx + 2.5, -31);
      ctx.lineTo(sx + 5, -26);
      ctx.fill();
    }
  } else if (f.chassisId === 'lamp-champ') {
    // Brass toggle-switch plate
    ctx.fillStyle = '#FACC15';
    ctx.strokeStyle = INK;
    ctx.lineWidth = 2;
    roundRect(ctx, -16, -26, 32, 9, 3);
    ctx.fill();
    ctx.stroke();
  } else if (f.chassisId === 'microwave-mike') {
    // Vent grille & 1200W badge bar
    ctx.fillStyle = '#1E293B';
    roundRect(ctx, -24, -26, 48, 10, 3);
    ctx.fill();
    ctx.fillStyle = '#4ADE80';
    ctx.fillRect(-18, -23, 12, 4);
    ctx.fillStyle = '#FACC15';
    ctx.fillRect(4, -23, 14, 4);
  } else if (f.chassisId === 'fan-fury') {
    // Retro desk fan speed-button bar (OFF / 1 / 2 / 3)
    ctx.fillStyle = '#E2E8F0';
    ctx.strokeStyle = INK;
    ctx.lineWidth = 2;
    roundRect(ctx, -22, -26, 44, 10, 3);
    ctx.fill();
    ctx.stroke();
    const btnColors = ['#94A3B8', '#38BDF8', '#22C55E', '#EF4444'];
    for (let i = 0; i < 4; i++) {
      ctx.fillStyle = btnColors[i];
      ctx.fillRect(-18 + i * 10, -24, 6, 6);
    }
  } else if (f.chassisId === 'clock-knocker') {
    // Brass clockwork wind-up key & gear band
    ctx.fillStyle = '#FACC15';
    ctx.strokeStyle = INK;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(-10, -21, 5.5, 0, Math.PI * 2);
    ctx.arc(10, -21, 5.5, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = '#D97706';
    roundRect(ctx, -6, -24, 12, 6, 2);
    ctx.fill();
    ctx.stroke();
  } else if (f.chassisId === 'fridge-freezer') {
    // Stainless ice-cube dispenser chute + frost trim
    ctx.fillStyle = '#0F172A';
    ctx.strokeStyle = INK;
    ctx.lineWidth = 2;
    roundRect(ctx, -20, -27, 40, 12, 3);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = '#BAE6FD';
    ctx.fillRect(-14, -24, 8, 6);
    ctx.fillRect(-3, -24, 8, 6);
    ctx.fillRect(8, -24, 8, 6);
  } else if (f.chassisId === 'vacuum-vortex') {
    // HEPA pleated intake grille & suction port collar
    ctx.fillStyle = '#334155';
    ctx.strokeStyle = INK;
    ctx.lineWidth = 2;
    roundRect(ctx, -22, -27, 44, 11, 3);
    ctx.fill();
    ctx.stroke();
    ctx.strokeStyle = '#E2E8F0';
    ctx.lineWidth = 1.8;
    for (let gx = -16; gx <= 16; gx += 6) {
      ctx.beginPath();
      ctx.moveTo(gx, -25);
      ctx.lineTo(gx, -18);
      ctx.stroke();
    }
  } else if (f.chassisId === 'popcorn-popper') {
    // Red-and-white carnival stripe trim & brass butter spout
    ctx.fillStyle = '#FFFBEB';
    ctx.strokeStyle = INK;
    ctx.lineWidth = 2;
    roundRect(ctx, -22, -27, 44, 11, 3);
    ctx.fill();
    ctx.fillStyle = '#EF4444';
    for (let sx = -18; sx <= 14; sx += 10) {
      ctx.fillRect(sx, -26, 5, 9);
    }
    ctx.stroke();
    ctx.fillStyle = '#FACC15';
    ctx.beginPath();
    ctx.arc(16, -21, 4, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
  } else if (f.chassisId === 'arcade-cabinet') {
    // Retro black coin-door plate with glowing 25¢ return slots
    ctx.fillStyle = '#0F172A';
    ctx.strokeStyle = INK;
    ctx.lineWidth = 2;
    roundRect(ctx, -22, -27, 44, 12, 3);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = '#F97316';
    roundRect(ctx, -14, -24, 9, 6, 1.5);
    ctx.fill();
    roundRect(ctx, 5, -24, 9, 6, 1.5);
    ctx.fill();
  } else if (f.chassisId === 'washing-whirl') {
    // Sudsy spin-vent panel & detergent drawer strip
    ctx.fillStyle = '#F8FAFC';
    ctx.strokeStyle = INK;
    ctx.lineWidth = 2;
    roundRect(ctx, -24, -27, 48, 11, 3);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = '#38BDF8';
    roundRect(ctx, -18, -24, 20, 5, 2);
    ctx.fill();
    ctx.fillStyle = '#22C55E';
    ctx.beginPath();
    ctx.arc(14, -21.5, 3, 0, Math.PI * 2);
    ctx.fill();
  } else if (f.chassisId === 'anvil-tron') {
    // Riveted forged-iron furnace belt with glowing ember vents
    ctx.fillStyle = '#1E293B';
    ctx.strokeStyle = INK;
    ctx.lineWidth = 2.2;
    roundRect(ctx, -26, -28, 52, 12, 3);
    ctx.fill();
    ctx.stroke();
    const ember = Math.sin(timeMs * 0.014) > 0 ? '#FB923C' : '#F97316';
    ctx.fillStyle = ember;
    for (const ex of [-16, -4, 8]) {
      roundRect(ctx, ex, -25, 8, 6, 1.5);
      ctx.fill();
    }
  } else if (f.chassisId === 'mega-hydron') {
    // 500-PSI APEX FINAL BOSS: Twin pressurized shoulder turbine stacks + golden reactor belt!
    const pulse = 0.65 + 0.35 * Math.sin(timeMs * 0.018);
    ctx.strokeStyle = INK;
    ctx.lineWidth = 2.6;

    // Left & Right twin pressurized glass exhaust towers
    for (const sx of [-46, 30]) {
      ctx.fillStyle = '#1E293B';
      roundRect(ctx, sx, -94, 16, 32, 4);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = '#FACC15';
      roundRect(ctx, sx - 2, -96, 20, 6, 2);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = sx < 0 ? '#22D3EE' : '#F97316';
      ctx.globalAlpha = pulse;
      roundRect(ctx, sx + 3, -87, 10, 20, 3);
      ctx.fill();
      ctx.globalAlpha = 1;
    }

    // Golden 500-PSI apex belt plate
    ctx.fillStyle = '#F59E0B';
    roundRect(ctx, -28, -28, 56, 12, 3);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = '#0F172A';
    roundRect(ctx, -18, -25, 36, 6, 2);
    ctx.fill();
    ctx.fillStyle = Math.sin(timeMs * 0.02) > 0 ? '#FEF08A' : '#EF4444';
    ctx.fillRect(-14, -24, 28, 4);
  } else if (f.chassisId === 'weird-guy-mech') {
    // Vol. #11 Ultra-Future Mech tribute: animated dual Lava (orange) & Water (cyan) shoulder pods + blinking LED panel!
    const lavaRage = f.hp > 0 && f.hp <= f.maxHp * 0.4;
    const lavaPulse = 0.5 + 0.5 * Math.sin(timeMs * (lavaRage ? 0.018 : 0.007));
    const waterPulse = 0.5 + 0.5 * Math.cos(timeMs * 0.008);

    // Left shoulder pod: 🔥 LAVA TANK
    if (lavaRage) {
      ctx.save();
      ctx.fillStyle = `rgba(249, 115, 22, ${(0.28 + lavaPulse * 0.28).toFixed(2)})`;
      ctx.beginPath();
      ctx.arc(-36, -75, 16 + lavaPulse * 3, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }
    ctx.fillStyle = '#1E293B';
    ctx.strokeStyle = INK;
    ctx.lineWidth = 2.4;
    roundRect(ctx, -44, -88, 16, 26, 4);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = lavaRage ? '#EF4444' : '#F97316';
    roundRect(ctx, -41, -83, 10, 16, 2);
    ctx.fill();
    // Rising molten lava glow & bubbles
    ctx.fillStyle = '#FACC15';
    const lavaBub1 = -69 - ((timeMs * 0.014) % 12);
    const lavaBub2 = -69 - (((timeMs * 0.014) + 6) % 12);
    ctx.beginPath();
    ctx.arc(-38, lavaBub1, lavaRage ? 2.2 : 1.6, 0, Math.PI * 2);
    ctx.arc(-34, lavaBub2, 1.4, 0, Math.PI * 2);
    ctx.fill();

    // Right shoulder pod: 💧 WATER TANK
    ctx.fillStyle = '#1E293B';
    roundRect(ctx, 28, -88, 16, 26, 4);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = '#0EA5E9';
    roundRect(ctx, 31, -83, 10, 16, 2);
    ctx.fill();
    ctx.fillStyle = '#67E8F9';
    const waterLevel = Math.round(6 + waterPulse * 3);
    roundRect(ctx, 31, -67 - waterLevel, 10, waterLevel, 2);
    ctx.fill();
    // Rising cool water bubbles
    ctx.fillStyle = '#E0F2FE';
    const watBub1 = -69 - ((timeMs * 0.012) % 12);
    const watBub2 = -69 - (((timeMs * 0.012) + 5) % 12);
    ctx.beginPath();
    ctx.arc(34, watBub1, 1.5, 0, Math.PI * 2);
    ctx.arc(38, watBub2, 1.3, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = '#F8FAFC';
    roundRect(ctx, -22, -28, 44, 12, 3);
    ctx.fill();
    ctx.stroke();
    const blink = Math.floor(timeMs / (lavaRage ? 80 : 125)) % 3;
    const leds = lavaRage ? ['#EF4444', '#F97316', '#FACC15'] : ['#EF4444', '#22D3EE', '#22C55E'];
    for (let i = 0; i < 3; i++) {
      ctx.fillStyle = leds[i];
      ctx.globalAlpha = blink === i ? 1 : 0.45;
      ctx.beginPath();
      ctx.arc(-12 + i * 12, -22, 3.2, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.globalAlpha = 1;
  } else if (f.chassisId === 'pressure-king') {
    // Royal crimson sash stripe
    ctx.fillStyle = '#DC2626';
    ctx.fillRect(-26, -24, 52, 8);
  }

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
  pal: BotPalette = CORNER_PALETTES[f.side],
): void {
  const isJab = armKind === 'jab';

  const shX = isJab ? -4 : 16;
  const shY = isJab ? -66 : -62;

  let gx: number;
  let gy: number;
  let punchAngle: number;

  const hammerAbs = Math.abs(f.armHammerExt);
  const hookAbs = Math.abs(f.armHookExt);
  const crossAbs = Math.abs(f.armCrossExt);
  const sweepAbs = Math.abs(f.armSweepExt);
  const isFlurry = f.action === 'flurry_active' || f.action === 'flurry_windup';

  if (hammerAbs > 0.04) {
    // Two-fisted Overhead Hammer Slam: BOTH arms rise high overhead, then crash violently downward!
    const offsetX = isJab ? -6 : 6;
    const offsetY = isJab ? 4 : -4;
    if (f.armHammerExt < 0) {
      const t = Math.min(1, -f.armHammerExt);
      const baseGx = isJab ? 46 : 36;
      const baseGy = isJab ? -62 : -34;
      gx = baseGx + (14 + offsetX - baseGx) * t;
      gy = baseGy + (-148 + offsetY - baseGy) * t;
      punchAngle = -1.25 * t;
    } else {
      const t = Math.min(1.2, f.armHammerExt);
      const baseGx = isJab ? 46 : 36;
      const baseGy = isJab ? -62 : -34;
      gx = baseGx + (146 + offsetX - baseGx) * Math.min(1, t);
      gy = baseGy + (-48 + offsetY - baseGy) * Math.min(1, t);
      punchAngle = 0.65 * Math.min(1, t);
    }
  } else if (isJab && crossAbs > 0.04) {
    // Piston Cross: sharp straight hydraulic jet lunge directly at opponent's windup!
    const baseGx = 46;
    const baseGy = -62;
    if (f.armCrossExt < 0) {
      const t = Math.min(1, -f.armCrossExt);
      gx = baseGx - 42 * t;
      gy = baseGy - 10 * t;
      punchAngle = -0.05;
    } else {
      const t = Math.min(1.25, f.armCrossExt);
      gx = baseGx + 140 * t;
      gy = baseGy - 20 * Math.min(1, t);
      punchAngle = -0.08;
    }
  } else if (isJab && sweepAbs > 0.04) {
    // Hydro-Sweep: wide horizontal whip arc that catches dodging opponents!
    const baseGx = 46;
    const baseGy = -62;
    if (f.armSweepExt < 0) {
      const t = Math.min(1, -f.armSweepExt);
      gx = baseGx - 62 * t;
      gy = baseGy + 16 * t;
      punchAngle = 0.5 * t;
    } else {
      const t = Math.min(1.2, f.armSweepExt);
      gx = baseGx + 132 * t;
      gy = baseGy + Math.sin(t * Math.PI) * 18 - 6;
      punchAngle = -0.22;
    }
  } else if (isJab && hookAbs > 0.04) {
    // Low sweeping Body Hook targeting opponent's waist hydraulic cylinder!
    const baseGx = 46;
    const baseGy = -62;
    if (f.armHookExt < 0) {
      const t = Math.min(1, -f.armHookExt);
      gx = baseGx - 32 * t;
      gy = baseGy + 46 * t;
      punchAngle = 0.35 * t;
    } else {
      const t = Math.min(1.2, f.armHookExt);
      gx = baseGx + 114 * t;
      gy = baseGy + 42 * Math.min(1, t);
      punchAngle = 0.14;
    }
  } else if (isJab) {
    const baseGx = 46;
    const baseGy = -62;
    const guardGx = 34;
    const guardGy = -96;
    gx = baseGx + (guardGx - baseGx) * f.guardRaise + f.armJabExt * 118;
    gy = baseGy + (guardGy - baseGy) * f.guardRaise - f.armJabExt * 18;
    punchAngle = f.armJabExt * -0.1;
  } else {
    const baseGx = 36;
    const baseGy = -34;
    const guardGx = 44;
    const guardGy = -76;
    if (f.armUpperExt < 0) {
      gx = baseGx + f.armUpperExt * 46;
      gy = baseGy - f.armUpperExt * 52;
    } else {
      gx = baseGx + (guardGx - baseGx) * f.guardRaise + f.armUpperExt * 104;
      gy = baseGy + (guardGy - baseGy) * f.guardRaise - f.armUpperExt * 86;
    }
    punchAngle = f.armUpperExt > 0 ? -0.65 : 0.25;
  }

  const elbowLift = hammerAbs > 0.04 && f.armHammerExt < 0 ? -18 : isJab ? 16 : 24;
  const midX = (shX + gx) * 0.45 - (isJab ? 6 : 12);
  const midY = (shY + gy) * 0.52 + elbowLift;

  ctx.save();
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';

  // Electric cyan jet streak on active Piston Cross!
  if (isJab && f.armCrossExt > 0.55) {
    ctx.save();
    ctx.strokeStyle = 'rgba(34, 211, 238, 0.85)';
    ctx.lineWidth = 14;
    ctx.beginPath();
    ctx.moveTo(18, -74);
    ctx.lineTo(gx - 8, gy);
    ctx.stroke();
    ctx.strokeStyle = '#E0F2FE';
    ctx.lineWidth = 5;
    ctx.stroke();
    ctx.restore();
  }

  // Wide magenta-gold whip arc on active Hydro-Sweep!
  if (isJab && f.armSweepExt > 0.55) {
    ctx.save();
    ctx.strokeStyle = 'rgba(244, 114, 182, 0.78)';
    ctx.lineWidth = 16;
    ctx.beginPath();
    ctx.moveTo(-18, -50);
    ctx.quadraticCurveTo(86, -24, gx - 6, gy);
    ctx.stroke();
    ctx.strokeStyle = 'rgba(254, 240, 138, 0.82)';
    ctx.lineWidth = 5.5;
    ctx.stroke();
    ctx.restore();
  }

  // Bold sweeping overhead arc trail on active Hammer Slam!
  if (isJab && f.armHammerExt > 0.55) {
    ctx.save();
    ctx.strokeStyle = 'rgba(192, 132, 252, 0.72)';
    ctx.lineWidth = 14;
    ctx.beginPath();
    ctx.arc(46, -68, 108, -Math.PI * 0.65, 0.18);
    ctx.stroke();
    ctx.strokeStyle = 'rgba(254, 240, 138, 0.75)';
    ctx.lineWidth = 5;
    ctx.stroke();
    ctx.restore();
  }

  // Low sweeping teal arc trail on active Body Hook!
  if (isJab && f.armHookExt > 0.55) {
    ctx.save();
    ctx.strokeStyle = 'rgba(94, 234, 212, 0.72)';
    ctx.lineWidth = 11;
    ctx.beginPath();
    ctx.moveTo(28, -14);
    ctx.quadraticCurveTo(96, 6, gx - 10, gy);
    ctx.stroke();
    ctx.restore();
  }

  ctx.strokeStyle = INK;
  ctx.lineWidth = 13;
  ctx.beginPath();
  ctx.moveTo(shX, shY);
  ctx.lineTo(midX, midY);
  ctx.lineTo(gx, gy);
  ctx.stroke();

  ctx.strokeStyle = pal.frame;
  ctx.lineWidth = 8;
  ctx.stroke();

  ctx.strokeStyle =
    hammerAbs > 0.1
      ? '#C084FC'
      : isJab && crossAbs > 0.1
        ? '#22D3EE'
        : isJab && sweepAbs > 0.1
          ? '#F472B6'
          : isFlurry
            ? '#38BDF8'
            : isJab && hookAbs > 0.1
              ? '#2DD4BF'
              : superAura && !isJab
                ? '#FEF08A'
                : pal.fluid;
  ctx.lineWidth = 3.2;
  ctx.beginPath();
  ctx.moveTo(midX, midY);
  ctx.lineTo(gx, gy);
  ctx.stroke();

  ctx.fillStyle = pal.primary;
  ctx.strokeStyle = INK;
  ctx.lineWidth = 2.4;
  ctx.beginPath();
  ctx.arc(midX, midY, 7, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();

  ctx.fillStyle = pal.primary;
  ctx.beginPath();
  ctx.arc(shX, shY, isJab ? 13 : 11, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();

  ctx.save();
  ctx.translate(gx, gy);
  ctx.rotate(punchAngle);

  const showBlur =
    (isJab && (f.armJabExt > 0.65 || f.armHookExt > 0.6 || f.armCrossExt > 0.6 || f.armSweepExt > 0.6)) ||
    (!isJab && f.armUpperExt > 0.6) ||
    f.armHammerExt > 0.6;
  if (showBlur) {
    ctx.save();
    ctx.globalAlpha = 0.6;
    ctx.fillStyle =
      f.armHammerExt > 0.6
        ? '#E9D5FF'
        : isJab && f.armCrossExt > 0.6
          ? '#67E8F9'
          : isJab && f.armSweepExt > 0.6
            ? '#F9A8D4'
            : isFlurry
              ? '#7DD3FC'
              : isJab && f.armHookExt > 0.6
                ? '#5EEAD4'
                : superAura && !isJab
                  ? '#FEF08A'
                  : pal.fluidGlow;
    ctx.beginPath();
    ctx.ellipse(-28, 4, 36, 15, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  if (
    (!isJab && (f.action === 'super_windup' || f.action === 'super_active')) ||
    f.action === 'hammer_windup' ||
    f.action === 'hammer_active'
  ) {
    ctx.save();
    ctx.strokeStyle =
      f.action === 'hammer_windup' || f.action === 'hammer_active' ? '#C084FC' : '#FEF08A';
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.arc(4, 0, 27 + Math.sin(timeMs * 0.04) * 4, 0, Math.PI * 2);
    ctx.stroke();
    ctx.restore();
  }

  ctx.fillStyle = pal.frame;
  ctx.strokeStyle = INK;
  ctx.lineWidth = 2.6;
  roundRect(ctx, -18, -11, 14, 22, 4);
  ctx.fill();
  ctx.stroke();

  const gGrad = ctx.createRadialGradient(8, -8, 3, 2, 0, 24);
  gGrad.addColorStop(0, pal.gloveHighlight);
  gGrad.addColorStop(1, pal.glove);
  ctx.fillStyle = gGrad;
  ctx.beginPath();
  ctx.ellipse(6, 0, 21, 17, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();

  ctx.beginPath();
  ctx.ellipse(2, -13, 10, 7, -0.25, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();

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
  paletteOverride?: (typeof CORNER_PALETTES)[number],
): void {
  const cornerPal = paletteOverride ?? CORNER_PALETTES[f.side];
  const isPopped = f.action === 'head_popped';
  const isHurt = f.hurtFlashMs > 0 || f.action === 'hitstun' || f.action === 'guard_break';

  ctx.save();
  ctx.strokeStyle = INK;
  ctx.lineWidth = 3;

  // Snap-fit hydraulic neck collar tinted to strict Left=Blue / Right=Orange corner!
  ctx.fillStyle = cornerPal.primary;
  roundRect(ctx, -16, -6, 32, 9, 3);
  ctx.fill();
  ctx.stroke();

  switch (headId) {
    case 'robo-boxer': {
      const antBend = isPopped ? Math.sin(timeMs * 0.04) * 10 : 0;
      ctx.beginPath();
      ctx.moveTo(0, -44);
      ctx.lineTo(antBend, -62);
      ctx.stroke();
      ctx.fillStyle = cornerPal.accent;
      ctx.beginPath();
      ctx.arc(antBend, -64, 5.5, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();

      const hGrad = ctx.createLinearGradient(-22, -46, 22, 0);
      hGrad.addColorStop(0, cornerPal.primaryLight);
      hGrad.addColorStop(0.55, cornerPal.primary);
      hGrad.addColorStop(1, cornerPal.primaryDark);
      ctx.fillStyle = hGrad;
      roundRect(ctx, -23, -46, 48, 44, 15);
      ctx.fill();
      ctx.stroke();

      ctx.fillStyle = '#F8FAFC';
      roundRect(ctx, -10, -16, 35, 14, 5);
      ctx.fill();
      ctx.stroke();

      ctx.fillStyle = '#0F172A';
      roundRect(ctx, -4, -36, 30, 17, 6);
      ctx.fill();
      ctx.stroke();

      ctx.fillStyle = isPopped ? '#EF4444' : isHurt ? '#FEF08A' : cornerPal.eye;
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

      ctx.fillStyle = cornerPal.accent;
      ctx.strokeStyle = INK;
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      ctx.arc(-14, -24, 7, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      break;
    }

    case 'kangaroo-bot': {
      const earFlop = isPopped ? Math.sin(timeMs * 0.035) * 0.55 - 0.5 : Math.sin(f.bobPhase) * 0.1;

      ctx.save();
      ctx.translate(-12, -40);
      ctx.rotate(-0.45 + earFlop);
      ctx.fillStyle = cornerPal.primaryDark;
      roundRect(ctx, -7, -28, 14, 30, 7);
      ctx.fill();
      ctx.stroke();
      ctx.restore();

      const kGrad = ctx.createLinearGradient(-22, -46, 34, 0);
      kGrad.addColorStop(0, cornerPal.primaryLight);
      kGrad.addColorStop(0.6, cornerPal.primary);
      kGrad.addColorStop(1, cornerPal.primaryDark);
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

      ctx.fillStyle = '#F8FAFC';
      roundRect(ctx, 14, -22, 18, 13, 4);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = INK;
      ctx.beginPath();
      ctx.arc(32, -21, 4.5, 0, Math.PI * 2);
      ctx.fill();

      ctx.save();
      ctx.translate(-3, -42);
      ctx.rotate(-0.18 + earFlop);
      ctx.fillStyle = cornerPal.primary;
      roundRect(ctx, -7, -30, 15, 32, 7);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = '#FEF3C7';
      roundRect(ctx, -3, -24, 7, 19, 3);
      ctx.fill();
      ctx.restore();

      ctx.fillStyle = '#1E293B';
      roundRect(ctx, 0, -34, 18, 13, 4);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = isPopped ? '#EF4444' : cornerPal.eye;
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
      const toastRise = isPopped ? 26 : f.gagTimerMs > 0 ? 16 : 5 + Math.sin(f.bobPhase) * 2;

      ctx.fillStyle = '#D97706';
      roundRect(ctx, -14, -48 - toastRise, 26, 26, 6);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = '#FDE68A';
      roundRect(ctx, -10, -44 - toastRise, 18, 18, 3);
      ctx.fill();

      const tGrad = ctx.createLinearGradient(-26, -46, 26, 0);
      tGrad.addColorStop(0, '#F8FAFC');
      tGrad.addColorStop(0.45, '#CBD5E1');
      tGrad.addColorStop(0.7, '#F1F5F9');
      tGrad.addColorStop(1, '#94A3B8');
      ctx.fillStyle = tGrad;
      roundRect(ctx, -26, -46, 52, 44, 10);
      ctx.fill();
      ctx.stroke();

      ctx.fillStyle = '#1E293B';
      roundRect(ctx, -18, -44, 34, 5, 2);
      ctx.fill();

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

      ctx.fillStyle = '#65A30D';
      ctx.beginPath();
      ctx.arc(-14, -15, 6.5, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      break;
    }

    case 'plunger-pal': {
      const wobble = isPopped ? Math.sin(timeMs * 0.045) * 0.35 : 0;
      ctx.save();
      ctx.rotate(wobble);

      ctx.fillStyle = '#D99B58';
      roundRect(ctx, -6, -74, 12, 34, 5);
      ctx.fill();
      ctx.stroke();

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

      ctx.fillStyle = '#B91C1C';
      roundRect(ctx, -30, -9, 60, 9, 4);
      ctx.fill();
      ctx.stroke();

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

    case 'sponge-slinger': {
      // Bright yellow scrub sponge with green scouring strip & soapy foam suds!
      const squish = isPopped ? 0.85 : 1 + Math.sin(f.bobPhase) * 0.04;
      ctx.save();
      ctx.scale(1 / squish, squish);

      // Soapy foam bubbles bubbling out the top
      const sudsLift = isPopped ? 10 : Math.sin(timeMs * 0.008) * 3;
      ctx.fillStyle = '#E0F2FE';
      for (const [bx, by, br] of [
        [-14, -52 - sudsLift, 9],
        [0, -56 - sudsLift, 11],
        [15, -51 - sudsLift, 8],
      ]) {
        ctx.beginPath();
        ctx.arc(bx, by, br, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
      }

      // Main yellow sponge body
      ctx.fillStyle = '#FACC15';
      roundRect(ctx, -26, -46, 52, 44, 8);
      ctx.fill();
      ctx.stroke();

      // Green scouring pad top bar
      ctx.fillStyle = '#15803D';
      roundRect(ctx, -26, -48, 52, 11, 5);
      ctx.fill();
      ctx.stroke();

      // Sponge pores
      ctx.fillStyle = '#CA8A04';
      for (const [px, py, pr] of [
        [-16, -28, 3.5],
        [-12, -13, 2.8],
        [18, -11, 3.2],
        [-2, -10, 2.4],
      ]) {
        ctx.beginPath();
        ctx.arc(px, py, pr, 0, Math.PI * 2);
        ctx.fill();
      }

      // Determined sudsy eyes
      ctx.fillStyle = '#FFFFFF';
      ctx.beginPath();
      ctx.arc(3, -24, 7.5, 0, Math.PI * 2);
      ctx.arc(18, -24, 7, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = INK;
      ctx.beginPath();
      ctx.arc(5, -24, 3.2, 0, Math.PI * 2);
      ctx.arc(20, -24, 3, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
      break;
    }

    case 'blender-bruiser': {
      // Clear glass blender pitcher filled with swirling berry smoothie + spinning steel blades!
      const lidPop = isPopped ? 22 : f.gagTimerMs > 0 ? 10 : 0;

      // Pitcher handle on back
      ctx.strokeStyle = INK;
      ctx.lineWidth = 6;
      ctx.beginPath();
      ctx.arc(-22, -26, 12, Math.PI * 0.5, Math.PI * 1.5);
      ctx.stroke();
      ctx.strokeStyle = '#94A3B8';
      ctx.lineWidth = 2.5;
      ctx.stroke();

      // Glass pitcher body
      ctx.fillStyle = 'rgba(241, 245, 249, 0.85)';
      ctx.strokeStyle = INK;
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.moveTo(-22, -46);
      ctx.lineTo(26, -46);
      ctx.lineTo(21, -2);
      ctx.lineTo(-19, -2);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();

      // Sloshing purple-pink berry smoothie inside!
      const slosh = Math.sin(timeMs * 0.015) * 4;
      ctx.save();
      ctx.beginPath();
      ctx.moveTo(-19, -32 + slosh);
      ctx.quadraticCurveTo(3, -38 - slosh, 23, -30 + slosh);
      ctx.lineTo(19, -5);
      ctx.lineTo(-16, -5);
      ctx.closePath();
      ctx.fillStyle = '#C026D3';
      ctx.fill();
      ctx.restore();

      // Spinning stainless blades near base
      ctx.save();
      ctx.translate(2, -13);
      ctx.rotate(timeMs * 0.025);
      ctx.strokeStyle = '#E2E8F0';
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.moveTo(-11, 0);
      ctx.lineTo(11, 0);
      ctx.stroke();
      ctx.restore();

      // Glowing yellow visor eyes on glass front
      ctx.fillStyle = '#0F172A';
      roundRect(ctx, -2, -32, 24, 13, 4);
      ctx.fill();
      ctx.fillStyle = isPopped ? '#EF4444' : '#FEF08A';
      ctx.beginPath();
      ctx.arc(5, -25.5, 3.6, 0, Math.PI * 2);
      ctx.arc(16, -25.5, 3.6, 0, Math.PI * 2);
      ctx.fill();

      // Black rubber blender lid (pops upward on hit/pop!)
      ctx.fillStyle = '#1E293B';
      roundRect(ctx, -26, -55 - lidPop, 54, 11, 4);
      ctx.fill();
      ctx.stroke();
      roundRect(ctx, -9, -62 - lidPop, 20, 8, 3);
      ctx.fill();
      ctx.stroke();
      break;
    }

    case 'claw-cruncher': {
      const snap = isPopped
        ? 0.45 + Math.sin(timeMs * 0.04) * 0.35
        : Math.abs(Math.sin(f.bobPhase * 1.3)) * 0.25;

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

      const cGrad = ctx.createLinearGradient(-26, -46, 26, 0);
      cGrad.addColorStop(0, cornerPal.primaryLight);
      cGrad.addColorStop(0.55, cornerPal.primary);
      cGrad.addColorStop(1, cornerPal.primaryDark);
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

      ctx.fillStyle = '#475569';
      roundRect(ctx, -4, -16, 28, 12, 3);
      ctx.fill();
      ctx.stroke();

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

    case 'magnet-head': {
      // Giant red-and-silver horseshoe magnet with crackling electric arc between the poles!
      // Outer red horseshoe U-shape
      ctx.fillStyle = '#DC2626';
      ctx.beginPath();
      ctx.moveTo(-26, -54);
      ctx.lineTo(-10, -54);
      ctx.lineTo(-10, -24);
      ctx.arc(2, -24, 12, Math.PI, 0, true);
      ctx.lineTo(14, -54);
      ctx.lineTo(30, -54);
      ctx.lineTo(30, -22);
      ctx.arc(2, -22, 28, 0, Math.PI, false);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();

      // Gleaming silver magnet tips (N / S poles)
      ctx.fillStyle = '#E2E8F0';
      roundRect(ctx, -26, -62, 16, 14, 3);
      ctx.fill();
      ctx.stroke();
      roundRect(ctx, 14, -62, 16, 14, 3);
      ctx.fill();
      ctx.stroke();

      // Crackling electric cyan arc jumping across top gap!
      if (!isPopped || Math.sin(timeMs * 0.05) > 0) {
        const zig = Math.sin(timeMs * 0.04) * 5;
        ctx.strokeStyle = '#38BDF8';
        ctx.lineWidth = 3;
        ctx.beginPath();
        ctx.moveTo(-10, -56);
        ctx.lineTo(-2, -62 + zig);
        ctx.lineTo(6, -50 - zig);
        ctx.lineTo(14, -56);
        ctx.stroke();
      }

      // Glowing visor eyes embedded in magnet curve
      ctx.fillStyle = '#0F172A';
      roundRect(ctx, -10, -22, 26, 13, 5);
      ctx.fill();
      ctx.fillStyle = isPopped ? '#EF4444' : '#38BDF8';
      ctx.beginPath();
      ctx.arc(-2, -15.5, 3.8, 0, Math.PI * 2);
      ctx.arc(9, -15.5, 3.8, 0, Math.PI * 2);
      ctx.fill();
      break;
    }

    case 'pressure-king': {
      // Ornate golden-brass pressure-cooker head + royal crown + red whistling relief valve!
      // Whistling valve stem on top
      const valveLift = isPopped ? 12 : Math.abs(Math.sin(timeMs * 0.02)) * 3;
      ctx.fillStyle = '#DC2626';
      roundRect(ctx, -6, -72 - valveLift, 14, 15, 4);
      ctx.fill();
      ctx.stroke();

      // Golden royal crown
      ctx.fillStyle = '#FACC15';
      ctx.beginPath();
      ctx.moveTo(-20, -44);
      ctx.lineTo(-24, -62);
      ctx.lineTo(-10, -52);
      ctx.lineTo(2, -66);
      ctx.lineTo(14, -52);
      ctx.lineTo(26, -62);
      ctx.lineTo(22, -44);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();

      // Heavy brass dome helmet
      const bGrad = ctx.createLinearGradient(-26, -46, 26, 0);
      bGrad.addColorStop(0, '#FEF08A');
      bGrad.addColorStop(0.5, '#D97706');
      bGrad.addColorStop(1, '#78350F');
      ctx.fillStyle = bGrad;
      roundRect(ctx, -26, -46, 54, 44, 14);
      ctx.fill();
      ctx.stroke();

      // Crimson royal brow band
      ctx.fillStyle = '#B91C1C';
      roundRect(ctx, -26, -42, 54, 8, 2);
      ctx.fill();
      ctx.stroke();

      // Glowing menacing red monarch eyes
      ctx.fillStyle = '#0F172A';
      roundRect(ctx, -4, -31, 30, 14, 4);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = isPopped ? '#FEF08A' : '#EF4444';
      ctx.beginPath();
      ctx.moveTo(2, -28);
      ctx.lineTo(12, -24);
      ctx.lineTo(2, -20);
      ctx.closePath();
      ctx.fill();
      ctx.beginPath();
      ctx.moveTo(23, -28);
      ctx.lineTo(14, -24);
      ctx.lineTo(23, -20);
      ctx.closePath();
      ctx.fill();

      // Mini side pressure gauge
      ctx.fillStyle = '#F8FAFC';
      ctx.beginPath();
      ctx.arc(-15, -20, 7, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.strokeStyle = '#DC2626';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(-15, -20);
      ctx.lineTo(-11, -24);
      ctx.stroke();
      break;
    }

    case 'drill-bit': {
      // Cordless yellow-and-charcoal power drill head with a spinning spiral drill-bit nose!
      const spinningFast =
        isPopped || f.action.endsWith('_windup') || f.action.endsWith('_active');
      const spinSpeed = spinningFast ? 0.04 : 0.012;
      const fluteOffset = (timeMs * spinSpeed) % 7;

      // Tapered silver spiral drill bit sticking out front
      ctx.fillStyle = '#CBD5E1';
      ctx.beginPath();
      ctx.moveTo(28, -32);
      ctx.lineTo(54, -26);
      ctx.lineTo(28, -20);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();

      // Animated spiral grooves along bit
      ctx.strokeStyle = '#475569';
      ctx.lineWidth = 2;
      for (let bx = 30 + (fluteOffset % 6); bx < 50; bx += 6) {
        ctx.beginPath();
        ctx.moveTo(bx, -31 + (bx - 28) * 0.16);
        ctx.lineTo(bx + 3, -21 - (bx - 28) * 0.16);
        ctx.stroke();
      }
      ctx.strokeStyle = INK;
      ctx.lineWidth = 3;

      // Dark-steel keyless 3-jaw chuck collar
      ctx.fillStyle = '#334155';
      roundRect(ctx, 18, -36, 13, 20, 3);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = '#64748B';
      ctx.fillRect(21, -33, 6, 4);
      ctx.fillRect(21, -24, 6, 4);

      // Main yellow drill motor barrel
      const dGrad = ctx.createLinearGradient(-26, -46, 20, 0);
      dGrad.addColorStop(0, '#FEF08A');
      dGrad.addColorStop(0.5, '#EAB308');
      dGrad.addColorStop(1, '#A16207');
      ctx.fillStyle = dGrad;
      roundRect(ctx, -26, -44, 48, 38, 11);
      ctx.fill();
      ctx.stroke();

      // Charcoal rubber overmold back cap + red speed switch
      ctx.fillStyle = '#1E293B';
      roundRect(ctx, -28, -42, 16, 34, 7);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = '#EF4444';
      roundRect(ctx, -10, -49, 16, 7, 3);
      ctx.fill();
      ctx.stroke();

      // Ventilation slots
      ctx.strokeStyle = '#1E293B';
      ctx.lineWidth = 2.4;
      for (const vy of [-36, -30, -24]) {
        ctx.beginPath();
        ctx.moveTo(-22, vy);
        ctx.lineTo(-15, vy);
        ctx.stroke();
      }
      ctx.strokeStyle = INK;
      ctx.lineWidth = 3;

      // Glowing cyan LED worklight eyes!
      ctx.fillStyle = '#0F172A';
      roundRect(ctx, -6, -34, 22, 14, 4);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = isPopped ? '#EF4444' : isHurt ? '#FEF08A' : '#38BDF8';
      ctx.beginPath();
      ctx.arc(1, -27, 4, 0, Math.PI * 2);
      ctx.arc(11, -27, 4, 0, Math.PI * 2);
      ctx.fill();
      break;
    }

    case 'espresso-bot': {
      // Retro crimson-and-chrome espresso boiler head with steaming side wand & brass portafilter!
      const steamSway = Math.sin(timeMs * 0.01) * 4;
      const steamBoost = isPopped ? 14 : 0;

      // Rising white steam wisps above top rail
      ctx.strokeStyle = 'rgba(248, 250, 252, 0.82)';
      ctx.lineWidth = 2.8;
      ctx.beginPath();
      ctx.moveTo(-12, -52);
      ctx.quadraticCurveTo(-16 + steamSway, -64 - steamBoost, -10, -74 - steamBoost);
      ctx.moveTo(8, -52);
      ctx.quadraticCurveTo(12 - steamSway, -66 - steamBoost, 6, -76 - steamBoost);
      ctx.stroke();
      ctx.strokeStyle = INK;
      ctx.lineWidth = 3;

      // Brass cup-warmer rail on top
      ctx.fillStyle = '#F59E0B';
      roundRect(ctx, -22, -54, 44, 7, 3);
      ctx.fill();
      ctx.stroke();

      // Retro crimson espresso machine dome body
      const eGrad = ctx.createLinearGradient(-26, -48, 26, 0);
      eGrad.addColorStop(0, '#F87171');
      eGrad.addColorStop(0.5, '#B91C1C');
      eGrad.addColorStop(1, '#7F1D1D');
      ctx.fillStyle = eGrad;
      roundRect(ctx, -25, -48, 50, 44, 10);
      ctx.fill();
      ctx.stroke();

      // Chrome side steam wand
      ctx.strokeStyle = '#E2E8F0';
      ctx.lineWidth = 4;
      ctx.beginPath();
      ctx.moveTo(-24, -28);
      ctx.lineTo(-33, -18);
      ctx.lineTo(-29, -8);
      ctx.stroke();
      ctx.strokeStyle = INK;
      ctx.lineWidth = 3;

      // Brass portafilter handle sticking out the chin
      ctx.fillStyle = '#92400E';
      roundRect(ctx, 4, -13, 30, 9, 4);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = '#FACC15';
      roundRect(ctx, -2, -16, 16, 12, 3);
      ctx.fill();
      ctx.stroke();

      // Dark café glass visor + glowing amber brew eyes
      ctx.fillStyle = '#0F172A';
      roundRect(ctx, -6, -38, 28, 16, 5);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = isPopped ? '#EF4444' : '#FEF08A';
      ctx.beginPath();
      ctx.arc(3, -30, 4.2, 0, Math.PI * 2);
      ctx.arc(15, -30, 4.2, 0, Math.PI * 2);
      ctx.fill();

      // Tiny 15-bar brew gauge on side
      ctx.fillStyle = '#F8FAFC';
      ctx.beginPath();
      ctx.arc(-15, -26, 6.5, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.strokeStyle = '#DC2626';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(-15, -26);
      ctx.lineTo(-12, -30);
      ctx.stroke();
      break;
    }

    case 'gumball-bot': {
      // Clear glass gumball-machine globe filled with bouncing rainbow gumballs!
      const rattle = isPopped || isHurt ? Math.sin(timeMs * 0.05) * 4.5 : Math.sin(f.bobPhase) * 1.4;

      // Glass globe outline & interior tint
      ctx.fillStyle = 'rgba(224, 242, 254, 0.72)';
      ctx.beginPath();
      ctx.arc(2, -34, 27, 0, Math.PI * 2);
      ctx.fill();

      // Colorful jostling gumballs inside the globe!
      ctx.save();
      ctx.beginPath();
      ctx.arc(2, -34, 24.5, 0, Math.PI * 2);
      ctx.clip();
      const balls: Array<[number, number, string]> = [
        [-12, -20, '#EF4444'],
        [-1, -18, '#3B82F6'],
        [12, -19, '#FACC15'],
        [-15, -31, '#22C55E'],
        [-3, -30, '#EC4899'],
        [10, -31, '#A855F7'],
        [-9, -43, '#F97316'],
        [4, -43, '#38BDF8'],
        [16, -41, '#EF4444'],
        [-2, -52, '#FACC15'],
      ];
      for (let i = 0; i < balls.length; i++) {
        const [bx, by, col] = balls[i];
        const jx = (i % 2 === 0 ? 1 : -1) * rattle * 0.55;
        const jy = (i % 3 === 0 ? -1 : 1) * Math.abs(rattle) * 0.6;
        ctx.fillStyle = col;
        ctx.strokeStyle = INK;
        ctx.lineWidth = 1.8;
        ctx.beginPath();
        ctx.arc(bx + jx, by + jy, 7, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
        ctx.fillStyle = 'rgba(255,255,255,0.6)';
        ctx.beginPath();
        ctx.arc(bx + jx - 2, by + jy - 2, 2, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();

      // Crisp globe rim + specular glass highlight
      ctx.strokeStyle = INK;
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.arc(2, -34, 27, 0, Math.PI * 2);
      ctx.stroke();

      ctx.strokeStyle = 'rgba(255, 255, 255, 0.78)';
      ctx.lineWidth = 3.5;
      ctx.beginPath();
      ctx.arc(2, -34, 21, -Math.PI * 0.85, -Math.PI * 0.45);
      ctx.stroke();

      // Cherry-red cast-iron top lid + chrome finial knob
      ctx.strokeStyle = INK;
      ctx.lineWidth = 2.8;
      ctx.fillStyle = '#E11D48';
      roundRect(ctx, -16, -65, 36, 9, 4);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = '#E2E8F0';
      ctx.beginPath();
      ctx.arc(2, -68, 5, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();

      // Cherry-red collar base + 25c coin slot jaw
      ctx.fillStyle = '#E11D48';
      roundRect(ctx, -20, -12, 44, 12, 4);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = '#E2E8F0';
      roundRect(ctx, 2, -10, 16, 8, 2);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = INK;
      ctx.fillRect(9, -8.5, 2.5, 5);

      // Expressive arcade visor eyes across front of globe!
      ctx.fillStyle = '#0F172A';
      roundRect(ctx, -2, -38, 26, 13, 5);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = isPopped ? '#EF4444' : '#FACC15';
      ctx.beginPath();
      ctx.arc(6, -31.5, 3.8, 0, Math.PI * 2);
      ctx.arc(17, -31.5, 3.8, 0, Math.PI * 2);
      ctx.fill();
      break;
    }

    case 'weird-guy-mech': {
      // The Weird Guy (from weird-guy-comics) frantically spamming the controls inside a glass mech cockpit!
      const isLavaRage =
        f.chassisId === 'weird-guy-mech' && f.hp > 0 && f.hp <= f.maxHp * 0.4;
      const isAttacking =
        f.action.endsWith('_windup') ||
        f.action.endsWith('_active') ||
        f.armJabExt > 0.12 ||
        f.armHookExt > 0.12 ||
        f.armCrossExt > 0.12 ||
        f.armSweepExt > 0.12 ||
        f.armUpperExt > 0.12 ||
        f.armHammerExt > 0.12;
      const isRaging =
        isPopped ||
        isLavaRage ||
        f.action === 'taunt' ||
        f.action === 'uppercut_windup' ||
        f.action === 'hammer_windup' ||
        f.action === 'super_windup' ||
        f.action === 'super_active';
      const stickPull =
        Math.max(
          Math.abs(f.armJabExt),
          Math.abs(f.armHookExt),
          Math.abs(f.armCrossExt),
          Math.abs(f.armSweepExt),
          Math.abs(f.armUpperExt),
          Math.abs(f.armHammerExt),
        ) * 5.5;

      // High-frequency frantic button/joystick mashing oscillation!
      const spamRate = isRaging ? 0.056 : isAttacking ? 0.048 : 0.036;
      const spamA = Math.sin(timeMs * spamRate);
      const spamB = Math.cos(timeMs * spamRate * 1.31);
      const mashStep = Math.floor(timeMs / (isRaging ? 55 : isAttacking ? 68 : 85));
      const activeBtn = mashStep % 3;

      const pilotBob = isPopped
        ? -12 + Math.sin(timeMs * 0.04) * 2.5
        : isHurt
          ? Math.sin(timeMs * 0.05) * 3
          : Math.sin(timeMs * spamRate * 0.52) * 1.7 - 0.6;
      const pilotJitterX = isPopped || isHurt ? 0 : Math.sin(timeMs * spamRate * 0.73) * 1.25;

      // Cockpit interior dark steel seat backplate
      ctx.fillStyle = '#334155';
      ctx.strokeStyle = INK;
      ctx.lineWidth = 2.6;
      ctx.beginPath();
      ctx.arc(1, -34, 30, Math.PI * 0.65, Math.PI * 1.55);
      ctx.lineTo(1, -10);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();

      // Translucent glass dome backdrop (glows warm lava-orange during Lava Rage!)
      if (!isPopped) {
        ctx.fillStyle = isLavaRage
          ? 'rgba(254, 215, 170, 0.68)'
          : 'rgba(224, 242, 254, 0.56)';
        ctx.beginPath();
        ctx.arc(1, -34, 30, 0, Math.PI * 2);
        ctx.fill();
      }

      // Armored steel cockpit base tub & flashing control dashboard
      ctx.fillStyle = '#475569';
      roundRect(ctx, -27, -15, 56, 15, 5);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = '#F97316';
      roundRect(ctx, -20, -11, 14, 5, 2);
      ctx.fill();
      ctx.fillStyle = '#22D3EE';
      roundRect(ctx, 8, -11, 14, 5, 2);
      ctx.fill();

      // Raised arcade button console on right rim of cockpit
      ctx.fillStyle = '#1E293B';
      ctx.strokeStyle = INK;
      ctx.lineWidth = 1.8;
      roundRect(ctx, 4, -18, 22, 6, 2);
      ctx.fill();
      ctx.stroke();

      // 3 rapidly mashed arcade buttons (Red, Yellow, Cyan) that physically depress & flash!
      const btnSpecs: Array<{ x: number; base: string; lit: string }> = [
        { x: 8, base: '#DC2626', lit: '#FCA5A5' },
        { x: 15, base: '#EAB308', lit: '#FEF08A' },
        { x: 22, base: '#06B6D4', lit: '#A5F3FC' },
      ];
      for (let bi = 0; bi < btnSpecs.length; bi++) {
        const b = btnSpecs[bi];
        const pressed = !isPopped && (activeBtn === bi || (isRaging && (mashStep + 1) % 3 === bi));
        const by = pressed ? -17.3 : -19.2;
        const bh = pressed ? 1.8 : 3.4;
        ctx.fillStyle = pressed ? b.lit : b.base;
        ctx.strokeStyle = INK;
        ctx.lineWidth = 1.3;
        roundRect(ctx, b.x - 2.6, by, 5.2, bh, 1.5);
        ctx.fill();
        ctx.stroke();
      }

      // Dual miniature hydraulic control joysticks whipping back & forth frantically!
      const joy1X = 11.5 + (isPopped ? 1.5 : spamA * 6.2 + stickPull * 0.45);
      const joy1Y = -26.5 - (isPopped ? 0 : Math.abs(spamB) * 2.2);
      const joy2X = 20.5 + (isPopped ? -1.5 : -spamB * 5.6 - stickPull * 0.35);
      const joy2Y = -25.2 - (isPopped ? 0 : Math.abs(spamA) * 2.2);

      // Motion-blur ghost sticks behind the whipping joysticks
      if (!isPopped) {
        ctx.save();
        ctx.globalAlpha = 0.28;
        ctx.strokeStyle = '#1E293B';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.moveTo(11, -17);
        ctx.lineTo(11.5 - spamA * 5.4, -26);
        ctx.moveTo(20, -17);
        ctx.lineTo(20.5 + spamB * 4.8, -25);
        ctx.stroke();
        ctx.restore();
      }

      ctx.strokeStyle = '#1E293B';
      ctx.lineWidth = 2.4;
      ctx.beginPath();
      ctx.moveTo(11, -17);
      ctx.lineTo(joy1X, joy1Y);
      ctx.moveTo(20, -17);
      ctx.lineTo(joy2X, joy2Y);
      ctx.stroke();
      ctx.fillStyle = '#EF4444';
      ctx.strokeStyle = INK;
      ctx.lineWidth = 1.3;
      ctx.beginPath();
      ctx.arc(joy1X, joy1Y - 0.8, 2.7, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = '#FACC15';
      ctx.beginPath();
      ctx.arc(joy2X, joy2Y - 0.8, 2.6, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();

      // === THE WEIRD GUY PILOT (faithful to weird-guy-comics!) ===
      ctx.save();
      ctx.translate(pilotJitterX, pilotBob);

      // Narrow vertical white oval stick-torso (slightly hunched over the controls!)
      ctx.fillStyle = '#FFFFFF';
      ctx.strokeStyle = '#1E1B24';
      ctx.lineWidth = 2.2;
      ctx.beginPath();
      ctx.ellipse(-4.5, -20.5, 4.5, 8.5, 0.14, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();

      // Frantically mashing stick arms! Alternates slamming arcade buttons & whipping joysticks!
      ctx.strokeStyle = '#1E1B24';
      ctx.lineWidth = 2.3;
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';

      if (isPopped) {
        // Flailing arms in comic panic when Head-Popped!
        const flail = Math.sin(timeMs * 0.06) * 5;
        ctx.beginPath();
        ctx.moveTo(-2, -23);
        ctx.lineTo(-14, -31 + flail);
        ctx.moveTo(0, -22);
        ctx.lineTo(14, -32 - flail);
        ctx.stroke();
      } else {
        // Arm 1 rapidly slams down on the active arcade button & whips stick 1
        const mashArm1Down = spamA > 0;
        const btnTargetX = btnSpecs[activeBtn].x;
        const hand1X = mashArm1Down ? btnTargetX - pilotJitterX : joy1X - pilotJitterX;
        const hand1Y = mashArm1Down ? -17.5 - pilotBob * 0.55 : joy1Y - pilotBob * 0.55;
        const elbow1X = (hand1X - 2) * 0.45;
        const elbow1Y = mashArm1Down ? -27.5 : -23.5 + spamB * 2.5;

        // Arm 2 furiously yanks joystick 2 & slams the alternate button out of phase
        const mashArm2Down = spamB > 0.15;
        const altBtnX = btnSpecs[(activeBtn + 1) % 3].x;
        const hand2X = mashArm2Down ? altBtnX - pilotJitterX : joy2X - pilotJitterX;
        const hand2Y = mashArm2Down ? -17.5 - pilotBob * 0.55 : joy2Y - pilotBob * 0.55;
        const elbow2X = (hand2X + 1) * 0.5;
        const elbow2Y = mashArm2Down ? -26.5 : -21.5 - spamA * 2.5;

        // Faint speed-blur ghost arms for unmistakable turbo button-mashing!
        ctx.save();
        ctx.globalAlpha = 0.34;
        ctx.lineWidth = 1.6;
        ctx.beginPath();
        ctx.moveTo(-2.5, -22.5);
        ctx.lineTo(elbow1X, elbow1Y - 4.5);
        ctx.lineTo(hand1X, hand1Y - 5);
        ctx.moveTo(-1, -20.5);
        ctx.lineTo(elbow2X, elbow2Y - 4);
        ctx.lineTo(hand2X, hand2Y - 4.5);
        ctx.stroke();
        ctx.restore();

        // Main frantic stick arms
        ctx.beginPath();
        ctx.moveTo(-2.5, -22.5);
        ctx.lineTo(elbow1X, elbow1Y);
        ctx.lineTo(hand1X, hand1Y);
        ctx.moveTo(-1, -20.5);
        ctx.lineTo(elbow2X, elbow2Y);
        ctx.lineTo(hand2X, hand2Y);
        ctx.stroke();

        // Little white comic fists hammering the controls
        ctx.fillStyle = '#FFFFFF';
        ctx.lineWidth = 1.6;
        ctx.beginPath();
        ctx.arc(hand1X, hand1Y, 2.3, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
        ctx.beginPath();
        ctx.arc(hand2X, hand2Y, 2.3, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();

        // Flickering comic tap-sparks ("*tap* *tap* *tap*!") popping off the buttons & sticks!
        ctx.save();
        ctx.strokeStyle = isLavaRage ? '#F97316' : '#FACC15';
        ctx.lineWidth = 1.7;
        const sparkX = mashArm1Down ? hand1X : hand2X;
        const sparkY = (mashArm1Down ? hand1Y : hand2Y) - 2;
        for (const [dx1, dy1, dx2, dy2] of [
          [-4.5, -3.5, -2, -1.5],
          [0, -6, 0, -2.5],
          [4.5, -3.5, 2, -1.5],
        ]) {
          ctx.beginPath();
          ctx.moveTo(sparkX + dx1, sparkY + dy1);
          ctx.lineTo(sparkX + dx2, sparkY + dy2);
          ctx.stroke();
        }
        ctx.restore();
      }

      // Oversized hand-drawn pure white round head (swells in Vol. #14 giant-head rage!)
      const headR = isRaging ? 17.5 : 15;
      const headCx = -1.5;
      const headCy = -39.5;
      ctx.fillStyle = '#FFFFFF';
      ctx.strokeStyle = '#1E1B24';
      ctx.lineWidth = 2.6;
      ctx.beginPath();
      ctx.arc(headCx, headCy, headR, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();

      // Tiny flying comic sweat drop off the back of his head from furiously spamming controls!
      if (!isPopped) {
        const sweatPhase = (timeMs * 0.0055) % 1;
        const swX = headCx - headR - 1 - sweatPhase * 7;
        const swY = headCy - 6 - Math.sin(sweatPhase * Math.PI) * 7 + sweatPhase * 4;
        ctx.save();
        ctx.globalAlpha = 1 - sweatPhase * 0.75;
        ctx.fillStyle = '#38BDF8';
        ctx.strokeStyle = '#0369A1';
        ctx.lineWidth = 1.1;
        ctx.beginPath();
        ctx.arc(swX, swY, 2.2, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
        ctx.restore();
      }

      // Two vertical ink-dash eyes (| |) locked intensely on the controls / opponent
      const eyeLookY = isPopped ? 0 : 1.2 + Math.abs(spamA) * 0.6;
      ctx.strokeStyle = '#1E1B24';
      ctx.lineWidth = 2.3;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(headCx - 0.5, headCy - 7.5 + eyeLookY);
      ctx.lineTo(headCx - 0.5, headCy - 2.5 + eyeLookY);
      ctx.moveTo(headCx + 8.5, headCy - 7.5 + eyeLookY);
      ctx.lineTo(headCx + 8.5, headCy - 2.5 + eyeLookY);
      ctx.stroke();

      // Signature GIANT protruding V-shaped unibrow (\/) vibrating with intense focus!
      const browJitter = isPopped ? 0 : spamB * 1.1;
      ctx.strokeStyle = '#1E1B24';
      ctx.lineWidth = 2.7;
      ctx.lineJoin = 'round';
      ctx.beginPath();
      ctx.moveTo(headCx - 6.5, headCy - headR - 6.5 + browJitter);
      ctx.lineTo(headCx + 4, headCy - 8.5 + browJitter * 0.5);
      ctx.lineTo(headCx + 14.5, headCy - headR - 6.5 - browJitter);
      ctx.stroke();

      // Iconic large vertical-oval open shouting mouth with red tongue (jitters as he spams!)
      const mouthRx = (isRaging ? 5.6 : 4.2) + (isPopped ? 0 : Math.abs(spamA) * 0.6);
      const mouthRy = (isRaging ? 7.6 : 5.4) + (isPopped ? 0 : Math.abs(spamB) * 0.9);
      const mouthCx = headCx + 4;
      const mouthCy = headCy + 6.5;
      ctx.fillStyle = '#1E1B24';
      ctx.beginPath();
      ctx.ellipse(mouthCx, mouthCy, mouthRx, mouthRy, 0, 0, Math.PI * 2);
      ctx.fill();

      // Red comic tongue inside open mouth
      ctx.fillStyle = '#DC2626';
      ctx.beginPath();
      ctx.ellipse(mouthCx, mouthCy + mouthRy * 0.42, mouthRx * 0.65, mouthRy * 0.34, 0, 0, Math.PI * 2);
      ctx.fill();

      // Comic rage/shock lines when popped!
      if (isPopped) {
        ctx.strokeStyle = '#DC2626';
        ctx.lineWidth = 2.2;
        for (const a of [-2.4, -1.8, -0.9, -0.3]) {
          ctx.beginPath();
          ctx.moveTo(headCx + Math.cos(a) * (headR + 4), headCy + Math.sin(a) * (headR + 4));
          ctx.lineTo(headCx + Math.cos(a) * (headR + 11), headCy + Math.sin(a) * (headR + 11));
          ctx.stroke();
        }
      }
      ctx.restore();

      // Glass cockpit canopy rim + specular reflection (hinges open backward when Head-Popped!)
      ctx.save();
      if (isPopped) {
        ctx.translate(-26, -24);
        ctx.rotate(-0.92);
        ctx.translate(26, 24);
      }
      ctx.strokeStyle = INK;
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.arc(1, -34, 30, Math.PI * 0.92, Math.PI * 2.08);
      ctx.stroke();

      // Curved glass sheen over front of dome
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.8)';
      ctx.lineWidth = 3.5;
      ctx.beginPath();
      ctx.arc(1, -34, 24, -Math.PI * 0.72, -Math.PI * 0.32);
      ctx.stroke();

      // Small red warning beacon on top of canopy rim
      ctx.fillStyle = isRaging && Math.sin(timeMs * 0.03) > 0 ? '#FEF08A' : '#EF4444';
      ctx.strokeStyle = INK;
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(1, -65, 4.5, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.restore();
      break;
    }

    case 'cactus-jack': {
      // Feisty potted saguaro cactus in a terracotta planter with a blooming pink flower on top!
      const bloomBounce = isPopped ? Math.sin(timeMs * 0.05) * 6 : Math.sin(f.bobPhase) * 2;

      // Little side cactus arm on back
      ctx.fillStyle = '#16A34A';
      roundRect(ctx, -30, -40, 12, 18, 6);
      ctx.fill();
      ctx.stroke();
      roundRect(ctx, -26, -28, 12, 9, 4);
      ctx.fill();
      ctx.stroke();

      // Main green ribbed saguaro body
      const cGrad = ctx.createLinearGradient(-20, -54, 22, -10);
      cGrad.addColorStop(0, '#4ADE80');
      cGrad.addColorStop(0.55, '#16A34A');
      cGrad.addColorStop(1, '#15803D');
      ctx.fillStyle = cGrad;
      roundRect(ctx, -19, -56, 40, 44, 18);
      ctx.fill();
      ctx.stroke();

      // Vertical cactus ribs
      ctx.strokeStyle = '#14532D';
      ctx.lineWidth = 2;
      for (const rx of [-7, 4, 14]) {
        ctx.beginPath();
        ctx.moveTo(rx, -52);
        ctx.lineTo(rx, -14);
        ctx.stroke();
      }
      // Prickly thorns along silhouette
      ctx.strokeStyle = '#FEF9C3';
      ctx.lineWidth = 2.2;
      for (const [tx, ty, dx, dy] of [
        [-19, -42, -5, -2],
        [-19, -28, -5, 1],
        [21, -44, 5, -2],
        [21, -30, 5, 1],
      ]) {
        ctx.beginPath();
        ctx.moveTo(tx, ty);
        ctx.lineTo(tx + dx, ty + dy);
        ctx.stroke();
      }

      ctx.strokeStyle = INK;
      ctx.lineWidth = 3;

      // Blooming pink flower on top!
      ctx.save();
      ctx.translate(2, -58 + bloomBounce);
      ctx.fillStyle = '#F472B6';
      for (let i = 0; i < 5; i++) {
        const a = (i * Math.PI * 2) / 5 + timeMs * (isPopped ? 0.015 : 0.001);
        ctx.beginPath();
        ctx.arc(Math.cos(a) * 7, Math.sin(a) * 5 - 3, 5.5, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
      }
      ctx.fillStyle = '#FACC15';
      ctx.beginPath();
      ctx.arc(0, -3, 4.5, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.restore();

      // Terracotta clay pot base & rim
      ctx.fillStyle = '#C2410C';
      ctx.beginPath();
      ctx.moveTo(-24, -15);
      ctx.lineTo(26, -15);
      ctx.lineTo(21, -1);
      ctx.lineTo(-19, -1);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = '#EA580C';
      roundRect(ctx, -27, -21, 56, 8, 3);
      ctx.fill();
      ctx.stroke();

      // Expressive fierce eyes
      ctx.fillStyle = '#FFFFFF';
      ctx.beginPath();
      ctx.arc(1, -35, 6.5, 0, Math.PI * 2);
      ctx.arc(15, -35, 6.2, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = isPopped ? '#EF4444' : INK;
      ctx.beginPath();
      ctx.arc(3, -35, 2.8, 0, Math.PI * 2);
      ctx.arc(17, -35, 2.8, 0, Math.PI * 2);
      ctx.fill();

      // Determined brows
      ctx.strokeStyle = INK;
      ctx.lineWidth = 2.8;
      ctx.beginPath();
      ctx.moveTo(-5, -43);
      ctx.lineTo(7, -40);
      ctx.moveTo(21, -43);
      ctx.lineTo(10, -40);
      ctx.stroke();
      break;
    }

    case 'lamp-champ': {
      // Retro articulated gooseneck desk lamp with corner-colored shade, glowing 100W bulb & cool shades!
      const chainSwing = Math.sin(timeMs * (isPopped ? 0.035 : 0.008)) * 8;
      const glarePulse = isPopped ? 0.35 : 0.75 + 0.25 * Math.sin(timeMs * 0.015);

      // Curved brass gooseneck stem
      ctx.strokeStyle = INK;
      ctx.lineWidth = 10;
      ctx.beginPath();
      ctx.moveTo(-6, -2);
      ctx.quadraticCurveTo(-24, -22, -16, -46);
      ctx.stroke();
      ctx.strokeStyle = '#FACC15';
      ctx.lineWidth = 5;
      ctx.stroke();

      // Glowing tungsten lightbulb peeking out front of shade!
      ctx.save();
      ctx.globalAlpha = 0.28 * glarePulse;
      ctx.fillStyle = '#FEF08A';
      ctx.beginPath();
      ctx.arc(14, -22, 24, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();

      ctx.strokeStyle = INK;
      ctx.lineWidth = 3;
      ctx.fillStyle = isPopped ? '#94A3B8' : '#FEF08A';
      ctx.beginPath();
      ctx.arc(11, -22, 16, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();

      // Bright filament glow inside bulb
      if (!isPopped) {
        ctx.strokeStyle = '#F97316';
        ctx.lineWidth = 2.2;
        ctx.beginPath();
        ctx.moveTo(5, -24);
        ctx.lineTo(10, -18);
        ctx.lineTo(15, -24);
        ctx.stroke();
      }

      // Retro flared metal lamp shade tinted in Blue (Left) or Orange (Right)!
      const lGrad = ctx.createLinearGradient(-22, -58, 28, -18);
      lGrad.addColorStop(0, cornerPal.primaryLight);
      lGrad.addColorStop(0.55, cornerPal.primary);
      lGrad.addColorStop(1, cornerPal.primaryDark);
      ctx.fillStyle = lGrad;
      ctx.strokeStyle = INK;
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.moveTo(-22, -46);
      ctx.quadraticCurveTo(-8, -64, 14, -52);
      ctx.lineTo(31, -24);
      ctx.lineTo(-14, -18);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();

      // Brass vent cap on top of shade
      ctx.fillStyle = '#F59E0B';
      roundRect(ctx, -18, -56, 18, 10, 4);
      ctx.fill();
      ctx.stroke();

      // Cool dark sunglasses across the glowing bulb!
      ctx.fillStyle = '#0F172A';
      roundRect(ctx, 1, -28, 12, 9, 2);
      ctx.fill();
      ctx.stroke();
      roundRect(ctx, 15, -28, 12, 9, 2);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = '#38BDF8';
      ctx.fillRect(4, -26, 4, 2.5);
      ctx.fillRect(18, -26, 4, 2.5);

      // Swinging brass pull-chain
      ctx.strokeStyle = '#F59E0B';
      ctx.lineWidth = 2.2;
      ctx.beginPath();
      ctx.moveTo(-8, -18);
      ctx.lineTo(-12 + chainSwing * 0.5, -2);
      ctx.stroke();
      ctx.fillStyle = '#FACC15';
      ctx.strokeStyle = INK;
      ctx.lineWidth = 1.8;
      ctx.beginPath();
      ctx.arc(-12 + chainSwing * 0.5, -1, 3.8, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      break;
    }

    case 'microwave-mike': {
      // Heavy 1200-Watt Microwave Oven head with glowing popcorn window & green LED timer!
      const doorPop = isPopped ? 0.25 : 0;

      // Main sturdy brushed-steel microwave box
      const mGrad = ctx.createLinearGradient(-28, -48, 28, -2);
      mGrad.addColorStop(0, '#F8FAFC');
      mGrad.addColorStop(0.55, '#CBD5E1');
      mGrad.addColorStop(1, '#94A3B8');
      ctx.fillStyle = mGrad;
      roundRect(ctx, -28, -48, 58, 45, 7);
      ctx.fill();
      ctx.stroke();

      // Corner-colored top racing trim strip (Blue on Left, Orange on Right!)
      ctx.fillStyle = cornerPal.primary;
      roundRect(ctx, -28, -50, 58, 9, 4);
      ctx.fill();
      ctx.stroke();

      // Dark microwave viewing window + glowing yellow interior & popping popcorn!
      ctx.save();
      if (doorPop > 0) {
        ctx.translate(-22, -26);
        ctx.rotate(-doorPop);
        ctx.translate(22, 26);
      }
      ctx.fillStyle = '#0F172A';
      roundRect(ctx, -22, -37, 34, 29, 4);
      ctx.fill();
      ctx.stroke();

      // Glowing yellow oven interior light
      ctx.fillStyle = isPopped ? 'rgba(239, 68, 68, 0.32)' : 'rgba(254, 240, 138, 0.24)';
      roundRect(ctx, -19, -34, 28, 23, 3);
      ctx.fill();

      // Expressive glowing green/amber visor eyes inside the microwave glass!
      ctx.fillStyle = isPopped ? '#EF4444' : isHurt ? '#FEF08A' : '#4ADE80';
      ctx.beginPath();
      ctx.arc(-10, -25, 4.2, 0, Math.PI * 2);
      ctx.arc(2, -25, 4.2, 0, Math.PI * 2);
      ctx.fill();

      // Bouncing popcorn kernels at bottom of glass!
      const popJiggle = Math.sin(timeMs * 0.024) * 2.5;
      ctx.fillStyle = '#FEF9C3';
      for (const [px, py] of [
        [-13, -15 + popJiggle],
        [-6, -16 - popJiggle],
        [1, -15 + popJiggle * 0.7],
      ]) {
        ctx.beginPath();
        ctx.arc(px, py, 3.2, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();

      // Right-hand digital timer & keypad panel!
      ctx.fillStyle = '#1E293B';
      roundRect(ctx, 15, -37, 12, 29, 3);
      ctx.fill();
      ctx.fillStyle = isPopped ? '#EF4444' : '#22C55E';
      ctx.fillRect(17, -34, 8, 5);
      ctx.fillStyle = '#94A3B8';
      for (let row = 0; row < 3; row++) {
        ctx.fillRect(17, -26 + row * 5, 3, 3);
        ctx.fillRect(22, -26 + row * 5, 3, 3);
      }
      // Corner-colored POP start button
      ctx.fillStyle = cornerPal.primary;
      ctx.fillRect(17, -11, 8, 2.5);
      break;
    }

    case 'fan-fury': {
      // Oscillating turbo tabletop fan head with spinning 4-blade turbine, chrome wire grille & hub eyes!
      const spinAngle = timeMs * (isPopped ? 0.045 : 0.016);

      // Rear motor housing cylinder in corner color (Blue on Left, Orange on Right!)
      ctx.fillStyle = cornerPal.primaryDark;
      roundRect(ctx, -30, -39, 18, 26, 6);
      ctx.fill();
      ctx.stroke();

      // Main circular fan shroud rim
      ctx.fillStyle = '#0F172A';
      ctx.beginPath();
      ctx.arc(3, -27, 27, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();

      // Inner metallic air chamber
      const fGrad = ctx.createRadialGradient(3, -27, 4, 3, -27, 25);
      fGrad.addColorStop(0, '#E0F2FE');
      fGrad.addColorStop(0.65, '#38BDF8');
      fGrad.addColorStop(1, '#0284C7');
      ctx.fillStyle = fGrad;
      ctx.beginPath();
      ctx.arc(3, -27, 23, 0, Math.PI * 2);
      ctx.fill();

      // Spinning 4-blade turbo propeller!
      ctx.save();
      ctx.translate(3, -27);
      ctx.rotate(spinAngle);
      for (let i = 0; i < 4; i++) {
        ctx.rotate(Math.PI / 2);
        ctx.fillStyle = i % 2 === 0 ? '#F8FAFC' : '#BAE6FD';
        ctx.strokeStyle = INK;
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.ellipse(11, 0, 10, 5.5, 0.28, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
      }
      ctx.restore();

      // Chrome wire safety cage spokes & concentric ring
      ctx.strokeStyle = 'rgba(248, 250, 252, 0.85)';
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.arc(3, -27, 16, 0, Math.PI * 2);
      ctx.stroke();
      for (let i = 0; i < 8; i++) {
        const a = (i * Math.PI) / 4;
        ctx.beginPath();
        ctx.moveTo(3 + Math.cos(a) * 10, -27 + Math.sin(a) * 10);
        ctx.lineTo(3 + Math.cos(a) * 23, -27 + Math.sin(a) * 23);
        ctx.stroke();
      }

      // Corner-colored outer cage bezel ring
      ctx.strokeStyle = cornerPal.primary;
      ctx.lineWidth = 4.5;
      ctx.beginPath();
      ctx.arc(3, -27, 25.5, 0, Math.PI * 2);
      ctx.stroke();
      ctx.strokeStyle = INK;
      ctx.lineWidth = 2.6;
      ctx.beginPath();
      ctx.arc(3, -27, 27.5, 0, Math.PI * 2);
      ctx.stroke();

      // Center hub badge with fierce eyes!
      ctx.fillStyle = cornerPal.primary;
      ctx.beginPath();
      ctx.arc(3, -27, 11.5, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();

      ctx.fillStyle = '#FFFFFF';
      ctx.beginPath();
      ctx.arc(0, -28, 3.8, 0, Math.PI * 2);
      ctx.arc(8.5, -28, 3.8, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = isPopped ? '#EF4444' : INK;
      ctx.beginPath();
      ctx.arc(1.2, -28, 1.8, 0, Math.PI * 2);
      ctx.arc(9.7, -28, 1.8, 0, Math.PI * 2);
      ctx.fill();
      break;
    }

    case 'clock-knocker': {
      // Classic twin-bell alarm clock head with hammering brass clapper, ticking hands & fierce brows!
      const bellBuzz = isPopped ? Math.sin(timeMs * 0.08) * 5 : Math.sin(timeMs * 0.025) * 1.4;
      const handAngle = timeMs * (isPopped ? 0.02 : 0.0025);

      // Twin brass alarm bells on top!
      ctx.fillStyle = '#FACC15';
      ctx.strokeStyle = INK;
      ctx.lineWidth = 2.8;
      for (const [bx, rot] of [
        [-17, -0.45],
        [21, 0.45],
      ] as const) {
        ctx.save();
        ctx.translate(bx + bellBuzz * 0.5, -48);
        ctx.rotate(rot);
        ctx.beginPath();
        ctx.arc(0, 0, 12, Math.PI, 0);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();
        ctx.restore();
      }

      // Oscillating top brass hammer clapper between the bells
      ctx.save();
      ctx.translate(2, -46);
      ctx.rotate(Math.sin(timeMs * (isPopped ? 0.09 : 0.018)) * (isPopped ? 0.65 : 0.25));
      ctx.strokeStyle = INK;
      ctx.lineWidth = 3.5;
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.lineTo(0, -14);
      ctx.stroke();
      ctx.fillStyle = '#EF4444';
      ctx.beginPath();
      ctx.arc(0, -15, 4.5, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.restore();

      // Corner-colored outer alarm clock casing (Blue on Left, Orange on Right!)
      const clkGrad = ctx.createLinearGradient(-24, -50, 28, -2);
      clkGrad.addColorStop(0, cornerPal.primaryLight);
      clkGrad.addColorStop(0.55, cornerPal.primary);
      clkGrad.addColorStop(1, cornerPal.primaryDark);
      ctx.fillStyle = clkGrad;
      ctx.strokeStyle = INK;
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.arc(2, -26, 25, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();

      // Cream vintage clock dial face
      ctx.fillStyle = '#FFFBEB';
      ctx.beginPath();
      ctx.arc(2, -26, 19.5, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();

      // 12/3/6/9 tick marks
      ctx.strokeStyle = '#334155';
      ctx.lineWidth = 2.2;
      for (let i = 0; i < 4; i++) {
        const a = (i * Math.PI) / 2;
        ctx.beginPath();
        ctx.moveTo(2 + Math.cos(a) * 14, -26 + Math.sin(a) * 14);
        ctx.lineTo(2 + Math.cos(a) * 18, -26 + Math.sin(a) * 18);
        ctx.stroke();
      }

      // Spinning clock hands
      ctx.strokeStyle = '#0F172A';
      ctx.lineWidth = 2.6;
      ctx.beginPath();
      ctx.moveTo(2, -26);
      ctx.lineTo(2 + Math.cos(handAngle) * 13, -26 + Math.sin(handAngle) * 13);
      ctx.stroke();
      ctx.strokeStyle = '#DC2626';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(2, -26);
      ctx.lineTo(2 + Math.cos(handAngle * 4) * 15, -26 + Math.sin(handAngle * 4) * 15);
      ctx.stroke();

      // Fierce eyes right on the clock dial
      ctx.fillStyle = '#FFFFFF';
      ctx.strokeStyle = INK;
      ctx.lineWidth = 2.2;
      ctx.beginPath();
      ctx.arc(-4, -31, 5, 0, Math.PI * 2);
      ctx.arc(10, -31, 5, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = isPopped ? '#EF4444' : INK;
      ctx.beginPath();
      ctx.arc(-2.5, -31, 2.2, 0, Math.PI * 2);
      ctx.arc(11.5, -31, 2.2, 0, Math.PI * 2);
      ctx.fill();

      // Angry V-brows
      ctx.strokeStyle = INK;
      ctx.lineWidth = 2.6;
      ctx.beginPath();
      ctx.moveTo(-10, -38);
      ctx.lineTo(0, -35);
      ctx.moveTo(16, -38);
      ctx.lineTo(6, -35);
      ctx.stroke();
      break;
    }

    case 'fridge-freezer': {
      // Chunky retro frosty mini-fridge head with icy freezer top, dangling icicles & glowing cryo eyes!
      const doorSwing = isPopped ? 0.3 : 0;

      // Main sturdy rounded retro fridge body tinted with icy sheen + corner trim!
      const frGrad = ctx.createLinearGradient(-26, -54, 28, -2);
      frGrad.addColorStop(0, '#F0F9FF');
      frGrad.addColorStop(0.55, '#BAE6FD');
      frGrad.addColorStop(1, '#7DD3FC');
      ctx.fillStyle = frGrad;
      ctx.strokeStyle = INK;
      ctx.lineWidth = 3;
      roundRect(ctx, -26, -54, 54, 52, 10);
      ctx.fill();
      ctx.stroke();

      // Corner-colored top retro crown stripe (Blue on Left, Orange on Right!)
      ctx.fillStyle = cornerPal.primary;
      roundRect(ctx, -26, -54, 54, 11, 7);
      ctx.fill();
      ctx.stroke();

      // Freezer / fridge divider seam
      ctx.strokeStyle = INK;
      ctx.lineWidth = 2.6;
      ctx.beginPath();
      ctx.moveTo(-25, -26);
      ctx.lineTo(27, -26);
      ctx.stroke();

      // Swinging freezer door panel with glowing icy eyes inside!
      ctx.save();
      if (doorSwing > 0) {
        ctx.translate(-24, -40);
        ctx.rotate(-doorSwing);
        ctx.translate(24, 40);
      }
      ctx.fillStyle = '#0C4A6E';
      roundRect(ctx, -18, -42, 38, 14, 4);
      ctx.fill();
      ctx.stroke();

      // Glowing icy cyan eyes inside frost slit!
      ctx.fillStyle = isPopped ? '#EF4444' : isHurt ? '#FEF08A' : '#67E8F9';
      ctx.beginPath();
      ctx.arc(-5, -35, 4.2, 0, Math.PI * 2);
      ctx.arc(10, -35, 4.2, 0, Math.PI * 2);
      ctx.fill();

      // Dangling crystal icicles along the freezer lip!
      ctx.fillStyle = '#E0F2FE';
      ctx.strokeStyle = '#0284C7';
      ctx.lineWidth = 1.6;
      for (const [ix, ih] of [
        [-16, 8],
        [-7, 11],
        [3, 7],
        [13, 10],
      ]) {
        ctx.beginPath();
        ctx.moveTo(ix - 3, -26);
        ctx.lineTo(ix + 3, -26);
        ctx.lineTo(ix, -26 + ih);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();
      }
      ctx.restore();

      // Vertical retro chrome fridge handle on front edge!
      ctx.fillStyle = '#F8FAFC';
      ctx.strokeStyle = INK;
      ctx.lineWidth = 2.2;
      roundRect(ctx, 19, -22, 6, 16, 3);
      ctx.fill();
      ctx.stroke();

      // Corner-colored freezer logo badge on lower door
      ctx.fillStyle = cornerPal.primary;
      roundRect(ctx, -14, -15, 24, 7, 3);
      ctx.fill();
      ctx.stroke();
      break;
    }

    case 'vacuum-vortex': {
      // Shop-vac cyclone canister head with clear spinning dust chamber, ribbed suction hose snout & glowing power-LED eyes!
      const swirlAngle = timeMs * (isPopped ? 0.025 : 0.011);
      const lidTilt = isPopped ? -0.28 : 0;

      // Clear glass cyclone dust canister body
      const canGrad = ctx.createLinearGradient(-22, -46, 22, -4);
      canGrad.addColorStop(0, '#E2E8F0');
      canGrad.addColorStop(0.5, '#CBD5E1');
      canGrad.addColorStop(1, '#94A3B8');
      ctx.fillStyle = canGrad;
      ctx.strokeStyle = INK;
      ctx.lineWidth = 3;
      roundRect(ctx, -22, -46, 44, 42, 9);
      ctx.fill();
      ctx.stroke();

      // Inner dark cyclone chamber window
      ctx.save();
      roundRect(ctx, -17, -34, 34, 24, 6);
      ctx.fillStyle = '#1E293B';
      ctx.fill();
      ctx.clip();

      // Spinning purple-gray vortex funnel rings
      ctx.strokeStyle = '#A78BFA';
      ctx.lineWidth = 2.2;
      for (let r = 0; r < 3; r++) {
        const y = -29 + r * 7;
        const w = 13 - r * 3 + Math.sin(swirlAngle + r * 1.4) * 2.5;
        ctx.beginPath();
        ctx.ellipse(0, y, Math.max(3, w), 3, 0, 0, Math.PI * 2);
        ctx.stroke();
      }
      // Swirling dust specks
      ctx.fillStyle = '#FDE047';
      for (let d = 0; d < 5; d++) {
        const a = swirlAngle * 1.5 + d * 1.25;
        const dx = Math.cos(a) * (10 - d * 1.3);
        const dy = -28 + d * 3.8 + Math.sin(a) * 2;
        ctx.beginPath();
        ctx.arc(dx, dy, 1.8, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();
      ctx.strokeStyle = INK;
      ctx.lineWidth = 2.2;
      roundRect(ctx, -17, -34, 34, 24, 6);
      ctx.stroke();

      // Flexible ribbed suction hose snout curling forward!
      const hoseWiggle = Math.sin(timeMs * 0.015) * (isPopped ? 5 : 1.8);
      ctx.strokeStyle = '#334155';
      ctx.lineWidth = 9;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(18, -22);
      ctx.quadraticCurveTo(32, -26 + hoseWiggle, 34, -14 + hoseWiggle);
      ctx.stroke();
      ctx.strokeStyle = INK;
      ctx.lineWidth = 2.2;
      ctx.beginPath();
      ctx.arc(34, -13 + hoseWiggle, 5.5, 0, Math.PI * 2);
      ctx.fillStyle = '#0F172A';
      ctx.fill();
      ctx.stroke();

      // Corner-colored motor dome lid + carry handle (pops crooked on Head-Pop!)
      ctx.save();
      if (lidTilt !== 0) {
        ctx.translate(-18, -44);
        ctx.rotate(lidTilt);
        ctx.translate(18, 44);
      }
      ctx.fillStyle = cornerPal.primary;
      ctx.strokeStyle = INK;
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.moveTo(-25, -42);
      ctx.quadraticCurveTo(-24, -60, 0, -60);
      ctx.quadraticCurveTo(24, -60, 25, -42);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();

      // Top carry handle
      ctx.strokeStyle = INK;
      ctx.lineWidth = 3.2;
      ctx.beginPath();
      ctx.moveTo(-10, -59);
      ctx.lineTo(-8, -66);
      ctx.lineTo(8, -66);
      ctx.lineTo(10, -59);
      ctx.stroke();

      // Fierce power-LED eyes on the motor hood
      ctx.fillStyle = '#0F172A';
      roundRect(ctx, -14, -52, 28, 9, 4);
      ctx.fill();
      ctx.fillStyle = isPopped ? '#EF4444' : isHurt ? '#FEF08A' : '#38BDF8';
      ctx.beginPath();
      ctx.arc(-5, -47.5, 3.3, 0, Math.PI * 2);
      ctx.arc(8, -47.5, 3.3, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
      break;
    }

    case 'popcorn-popper': {
      // Carnival glass popcorn kettle dome with red-and-white striped canopy & bouncing buttered kernels!
      const popSpeed = isPopped ? 0.028 : 0.012;

      // Clear glass cabinet frame
      ctx.fillStyle = 'rgba(254, 249, 195, 0.85)';
      ctx.strokeStyle = INK;
      ctx.lineWidth = 3;
      roundRect(ctx, -24, -50, 48, 46, 8);
      ctx.fill();
      ctx.stroke();

      // Corner-colored vertical frame struts
      ctx.fillStyle = cornerPal.primary;
      ctx.fillRect(-24, -50, 6, 46);
      ctx.fillRect(18, -50, 6, 46);

      // Bouncing golden-white popcorn kernels inside the glass chamber!
      const kernels: Array<[number, number, number]> = [
        [-11, -14, 0],
        [-3, -16, 1.3],
        [6, -13, 2.5],
        [12, -16, 3.7],
        [-7, -23, 0.8],
        [3, -24, 2.1],
      ];
      for (const [kx, ky, phase] of kernels) {
        const bounce = Math.abs(Math.sin(timeMs * popSpeed + phase)) * (isPopped ? 18 : 7);
        const py = ky - bounce;
        ctx.fillStyle = '#FEF9C3';
        ctx.strokeStyle = '#CA8A04';
        ctx.lineWidth = 1.6;
        ctx.beginPath();
        ctx.arc(kx, py, 4.5, 0, Math.PI * 2);
        ctx.arc(kx + 3, py - 2, 3.5, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
      }

      // Inner shiny brass kettle rim & popping lid
      const lidKick = isPopped ? -0.45 : Math.sin(timeMs * 0.016) * 0.1;
      ctx.save();
      ctx.translate(0, -10);
      ctx.rotate(lidKick);
      ctx.fillStyle = '#F59E0B';
      ctx.strokeStyle = INK;
      ctx.lineWidth = 2.2;
      roundRect(ctx, -14, -4, 28, 7, 3);
      ctx.fill();
      ctx.stroke();
      ctx.restore();

      // Striped red-and-white carnival canopy roof!
      ctx.fillStyle = '#FFFFFF';
      ctx.strokeStyle = INK;
      ctx.lineWidth = 2.8;
      ctx.beginPath();
      ctx.moveTo(-28, -48);
      ctx.lineTo(-22, -64);
      ctx.lineTo(22, -64);
      ctx.lineTo(28, -48);
      ctx.closePath();
      ctx.fill();

      ctx.save();
      ctx.clip();
      ctx.fillStyle = '#EF4444';
      for (let sx = -26; sx <= 22; sx += 12) {
        ctx.fillRect(sx, -66, 6, 20);
      }
      ctx.restore();
      ctx.stroke();

      // Gold canopy finial knob
      ctx.fillStyle = '#FACC15';
      ctx.beginPath();
      ctx.arc(0, -66, 4, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();

      // Expressive arcade eyes right on the front glass panel!
      ctx.fillStyle = '#FFFFFF';
      ctx.strokeStyle = INK;
      ctx.lineWidth = 2.2;
      ctx.beginPath();
      ctx.arc(-5, -35, 5.5, 0, Math.PI * 2);
      ctx.arc(10, -35, 5.5, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = isPopped ? '#EF4444' : INK;
      ctx.beginPath();
      ctx.arc(-3.5, -35, 2.5, 0, Math.PI * 2);
      ctx.arc(11.5, -35, 2.5, 0, Math.PI * 2);
      ctx.fill();
      break;
    }

    case 'arcade-cabinet': {
      // Retro CRT arcade cabinet head with glowing 1UP marquee, scanline pixel visor & mini button chin deck!
      const glitch = isPopped ? Math.sin(timeMs * 0.06) * 3 : 0;

      // Angled arcade cabinet head shell (corner-colored side panels!)
      ctx.fillStyle = cornerPal.primary;
      ctx.strokeStyle = INK;
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.moveTo(-24, -4);
      ctx.lineTo(-26, -54);
      ctx.lineTo(-18, -64);
      ctx.lineTo(24, -64);
      ctx.lineTo(26, -48);
      ctx.lineTo(22, -16);
      ctx.lineTo(28, -10);
      ctx.lineTo(26, -4);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();

      // Glowing backlit neon 1UP marquee top strip
      ctx.fillStyle = '#0F172A';
      roundRect(ctx, -20, -61, 41, 11, 3);
      ctx.fill();
      ctx.stroke();
      const marqueeGlow = Math.sin(timeMs * 0.014) > 0 ? '#FDE047' : '#38BDF8';
      ctx.fillStyle = marqueeGlow;
      ctx.fillRect(-15, -58, 5, 5);
      ctx.fillRect(-7, -58, 12, 5);
      ctx.fillStyle = '#F43F5E';
      ctx.fillRect(8, -58, 9, 5);

      // Curved recessed CRT bezel & screen
      ctx.fillStyle = '#020617';
      roundRect(ctx, -19, -46, 38, 30, 5);
      ctx.fill();
      ctx.stroke();

      // CRT scanlines
      ctx.strokeStyle = 'rgba(56, 189, 248, 0.18)';
      ctx.lineWidth = 1;
      for (let sy = -42; sy <= -19; sy += 4) {
        ctx.beginPath();
        ctx.moveTo(-17, sy);
        ctx.lineTo(17, sy);
        ctx.stroke();
      }

      // Pixel-art fighter visor eyes & mouth!
      if (isPopped) {
        // Glitching red X X pixel eyes on Head-Pop!
        ctx.strokeStyle = '#EF4444';
        ctx.lineWidth = 2.8;
        ctx.beginPath();
        ctx.moveTo(-11 + glitch, -38);
        ctx.lineTo(-3 + glitch, -30);
        ctx.moveTo(-3 + glitch, -38);
        ctx.lineTo(-11 + glitch, -30);
        ctx.moveTo(4 - glitch, -38);
        ctx.lineTo(12 - glitch, -30);
        ctx.moveTo(12 - glitch, -38);
        ctx.lineTo(4 - glitch, -30);
        ctx.stroke();
      } else {
        ctx.fillStyle = isHurt ? '#FEF08A' : '#4ADE80';
        ctx.fillRect(-11, -38, 8, 7);
        ctx.fillRect(5, -38, 8, 7);
        // Bright pixel shine dots
        ctx.fillStyle = '#FFFFFF';
        ctx.fillRect(-9, -37, 2.5, 2.5);
        ctx.fillRect(7, -37, 2.5, 2.5);
        // Pixel grin
        ctx.fillStyle = '#38BDF8';
        ctx.fillRect(-7, -25, 16, 3);
      }

      // Mini chin control deck with tiny red & yellow buttons!
      ctx.fillStyle = '#1E293B';
      roundRect(ctx, -16, -13, 38, 8, 2);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = '#EF4444';
      ctx.beginPath();
      ctx.arc(4, -9, 2.8, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#FACC15';
      ctx.beginPath();
      ctx.arc(12, -9, 2.8, 0, Math.PI * 2);
      ctx.fill();
      break;
    }

    case 'washing-whirl': {
      // Front-loading washing machine head with big chrome glass porthole, sloshing blue suds & tumbling sock!
      const spinAngle = timeMs * (isPopped ? 0.032 : 0.01);

      // Sturdy white-enamel washer cabinet
      const wGrad = ctx.createLinearGradient(-27, -56, 27, -2);
      wGrad.addColorStop(0, '#FFFFFF');
      wGrad.addColorStop(0.6, '#E2E8F0');
      wGrad.addColorStop(1, '#CBD5E1');
      ctx.fillStyle = wGrad;
      ctx.strokeStyle = INK;
      ctx.lineWidth = 3;
      roundRect(ctx, -27, -56, 54, 54, 8);
      ctx.fill();
      ctx.stroke();

      // Corner-colored top control console bar
      ctx.fillStyle = cornerPal.primary;
      roundRect(ctx, -27, -56, 54, 13, 6);
      ctx.fill();
      ctx.stroke();

      // Top cycle dial + indicator LEDs
      ctx.fillStyle = '#F8FAFC';
      ctx.beginPath();
      ctx.arc(14, -49.5, 4.5, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = isPopped ? '#EF4444' : '#4ADE80';
      ctx.beginPath();
      ctx.arc(-16, -49.5, 2.6, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#FACC15';
      ctx.beginPath();
      ctx.arc(-8, -49.5, 2.6, 0, Math.PI * 2);
      ctx.fill();

      // Big circular chrome glass porthole door!
      ctx.fillStyle = '#94A3B8';
      ctx.strokeStyle = INK;
      ctx.lineWidth = 2.8;
      ctx.beginPath();
      ctx.arc(2, -23, 18.5, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();

      // Inside porthole: sloshing soapy cyan water, tumbling sock & suds bubbles!
      ctx.save();
      ctx.beginPath();
      ctx.arc(2, -23, 14, 0, Math.PI * 2);
      ctx.fillStyle = '#0F172A';
      ctx.fill();
      ctx.clip();

      // Sloshing water wave
      const slosh = Math.sin(spinAngle) * 4;
      ctx.fillStyle = '#0284C7';
      ctx.beginPath();
      ctx.moveTo(-14, -22 + slosh);
      ctx.quadraticCurveTo(2, -28 - slosh, 18, -21 + slosh);
      ctx.lineTo(18, -6);
      ctx.lineTo(-14, -6);
      ctx.closePath();
      ctx.fill();

      // Tumbling red-striped sock spinning inside!
      ctx.save();
      ctx.translate(2, -23);
      ctx.rotate(spinAngle);
      ctx.fillStyle = '#F43F5E';
      roundRect(ctx, 4, -3, 7, 5, 2);
      ctx.fill();
      ctx.fillStyle = '#FFFFFF';
      ctx.beginPath();
      ctx.arc(-5, 5, 3.2, 0, Math.PI * 2);
      ctx.arc(-1, -7, 2.6, 0, Math.PI * 2);
      ctx.arc(7, 6, 2.2, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
      ctx.restore();

      // Determined squinting washer eyes peering along the upper porthole glass!
      ctx.fillStyle = '#FFFFFF';
      ctx.strokeStyle = INK;
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(-4, -27, 4.4, 0, Math.PI * 2);
      ctx.arc(9, -27, 4.4, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = isPopped ? '#EF4444' : INK;
      ctx.beginPath();
      ctx.arc(-2.5, -27, 2, 0, Math.PI * 2);
      ctx.arc(10.5, -27, 2, 0, Math.PI * 2);
      ctx.fill();

      // Extra overflowing foam bubbles when Head-Popped!
      if (isPopped) {
        ctx.fillStyle = '#E0F2FE';
        ctx.strokeStyle = '#38BDF8';
        ctx.lineWidth = 1.6;
        for (const [bx, by, br] of [
          [-16, -34, 5],
          [18, -32, 6],
          [6, -42, 4.5],
        ]) {
          ctx.beginPath();
          ctx.arc(bx, by, br, 0, Math.PI * 2);
          ctx.fill();
          ctx.stroke();
        }
      }
      break;
    }

    case 'anvil-tron': {
      // Heavy forged-iron blacksmith anvil head with jutting front horn, molten orange furnace visor & glowing exhaust embers!
      const furnacePulse = 0.72 + 0.28 * Math.sin(timeMs * 0.02);

      // Rear mini forge exhaust chimney puffing glowing embers
      ctx.fillStyle = '#334155';
      ctx.strokeStyle = INK;
      ctx.lineWidth = 2.4;
      roundRect(ctx, -28, -62, 10, 18, 2);
      ctx.fill();
      ctx.stroke();
      const emberY = -66 - ((timeMs * 0.02) % 10);
      ctx.fillStyle = isPopped ? '#FEF08A' : '#FB923C';
      ctx.beginPath();
      ctx.arc(-23, emberY, 3, 0, Math.PI * 2);
      ctx.fill();

      // Iconic blacksmith anvil silhouette (wide hardened top, tapering waist, jutting pointed horn forward!)
      const ironGrad = ctx.createLinearGradient(-28, -56, 34, -4);
      ironGrad.addColorStop(0, '#64748B');
      ironGrad.addColorStop(0.5, '#334155');
      ironGrad.addColorStop(1, '#0F172A');
      ctx.fillStyle = ironGrad;
      ctx.strokeStyle = INK;
      ctx.lineWidth = 3.2;
      ctx.beginPath();
      ctx.moveTo(-26, -54);
      ctx.lineTo(18, -54);
      // Pointed anvil horn jutting forward!
      ctx.quadraticCurveTo(32, -52, 38, -42);
      ctx.quadraticCurveTo(28, -32, 16, -32);
      ctx.lineTo(14, -14);
      ctx.lineTo(22, -4);
      ctx.lineTo(-24, -4);
      ctx.lineTo(-18, -16);
      ctx.lineTo(-26, -36);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();

      // Corner-colored hardened top crest armor strip
      ctx.fillStyle = cornerPal.primary;
      roundRect(ctx, -24, -55, 40, 8, 3);
      ctx.fill();
      ctx.stroke();

      // Glowing molten-orange furnace visor slit!
      ctx.fillStyle = '#0F172A';
      roundRect(ctx, -16, -39, 30, 12, 3);
      ctx.fill();
      ctx.stroke();

      ctx.fillStyle = isPopped ? '#FEF08A' : isHurt ? '#FFFFFF' : '#F97316';
      ctx.globalAlpha = furnacePulse;
      roundRect(ctx, -13, -36, 24, 6, 2);
      ctx.fill();
      ctx.globalAlpha = 1;

      // Fierce burning white-gold ember eyes inside the forge slit
      ctx.fillStyle = isPopped ? '#EF4444' : '#FEF08A';
      ctx.beginPath();
      ctx.arc(-5, -33, 2.8, 0, Math.PI * 2);
      ctx.arc(7, -33, 2.8, 0, Math.PI * 2);
      ctx.fill();

      // Forged iron rivets along the jaw base
      ctx.fillStyle = '#94A3B8';
      for (const rx of [-14, -4, 6, 14]) {
        ctx.beginPath();
        ctx.arc(rx, -10, 2.2, 0, Math.PI * 2);
        ctx.fill();
      }
      break;
    }

    case 'mega-hydron': {
      // 500-PSI APEX FINAL BOSS: Horned twin-turbine hydraulic overlord helmet with bubbling glass horns & red-zone crown gauge!
      const reactorPulse = 0.65 + 0.35 * Math.sin(timeMs * 0.022);
      const gaugeNeedle = -0.3 + Math.sin(timeMs * (isPopped ? 0.08 : 0.015)) * 0.55;

      // Twin curved pressurized glass hydraulic horns on left & right of helmet!
      ctx.strokeStyle = INK;
      ctx.lineWidth = 2.8;
      for (const dir of [-1, 1] as const) {
        ctx.save();
        ctx.scale(dir, 1);
        ctx.fillStyle = '#0F172A';
        ctx.beginPath();
        ctx.moveTo(22, -40);
        ctx.quadraticCurveTo(38, -50, 34, -68);
        ctx.lineTo(24, -64);
        ctx.quadraticCurveTo(27, -50, 18, -44);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();

        // Glowing pressurized fluid inside horn
        ctx.fillStyle = dir === -1 ? '#22D3EE' : '#F97316';
        ctx.globalAlpha = reactorPulse;
        ctx.beginPath();
        ctx.moveTo(24, -44);
        ctx.quadraticCurveTo(34, -52, 31, -64);
        ctx.lineTo(27, -62);
        ctx.quadraticCurveTo(29, -52, 22, -46);
        ctx.closePath();
        ctx.fill();
        ctx.globalAlpha = 1;
        ctx.restore();
      }

      // Main armored apex boss helmet tinted with corner color (Blue on Left, Orange on Right!) + obsidian steel
      const mhGrad = ctx.createLinearGradient(-30, -56, 30, 0);
      mhGrad.addColorStop(0, cornerPal.primaryLight);
      mhGrad.addColorStop(0.5, cornerPal.primary);
      mhGrad.addColorStop(1, '#1E293B');
      ctx.fillStyle = mhGrad;
      ctx.strokeStyle = INK;
      ctx.lineWidth = 3.2;
      ctx.beginPath();
      ctx.moveTo(-26, -48);
      ctx.lineTo(26, -48);
      ctx.lineTo(31, -18);
      ctx.lineTo(20, -2);
      ctx.lineTo(-20, -2);
      ctx.lineTo(-31, -18);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();

      // Golden imperial boss crown crest on forehead!
      ctx.fillStyle = '#FACC15';
      ctx.beginPath();
      ctx.moveTo(-22, -48);
      ctx.lineTo(-14, -63);
      ctx.lineTo(-4, -53);
      ctx.lineTo(2, -67);
      ctx.lineTo(8, -53);
      ctx.lineTo(18, -63);
      ctx.lineTo(24, -48);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();

      // Spinning 500-PSI red-zone pressure dial mounted right on the brow!
      ctx.fillStyle = '#FFFBEB';
      ctx.beginPath();
      ctx.arc(2, -47, 8.5, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.strokeStyle = '#EF4444';
      ctx.lineWidth = 2.4;
      ctx.beginPath();
      ctx.arc(2, -47, 6.2, -0.7, 0.9);
      ctx.stroke();
      ctx.strokeStyle = INK;
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(2, -47);
      ctx.lineTo(2 + Math.cos(gaugeNeedle) * 6.5, -47 + Math.sin(gaugeNeedle) * 6.5);
      ctx.stroke();

      // Menacing angular dark plasma visor slit!
      ctx.fillStyle = '#090D16';
      ctx.strokeStyle = INK;
      ctx.lineWidth = 2.8;
      ctx.beginPath();
      ctx.moveTo(-22, -36);
      ctx.lineTo(26, -36);
      ctx.lineTo(22, -21);
      ctx.lineTo(-18, -21);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();

      // Fierce glowing crimson/gold scanner eyes inside visor!
      ctx.fillStyle = isPopped ? '#EF4444' : isHurt ? '#FFFFFF' : '#FDE047';
      ctx.beginPath();
      ctx.moveTo(-14, -33);
      ctx.lineTo(-1, -29);
      ctx.lineTo(-12, -25);
      ctx.closePath();
      ctx.moveTo(20, -33);
      ctx.lineTo(7, -29);
      ctx.lineTo(18, -25);
      ctx.closePath();
      ctx.fill();

      // Articulated chrome steam-vent jaw grille!
      ctx.fillStyle = '#CBD5E1';
      roundRect(ctx, -14, -17, 30, 12, 3);
      ctx.fill();
      ctx.stroke();
      ctx.strokeStyle = '#0F172A';
      ctx.lineWidth = 2;
      for (let gx = -9; gx <= 11; gx += 5) {
        ctx.beginPath();
        ctx.moveTo(gx, -15);
        ctx.lineTo(gx, -7);
        ctx.stroke();
      }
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
    } else if (p.kind === 'gumball') {
      ctx.fillStyle = p.color;
      ctx.strokeStyle = INK;
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(0, 0, p.size, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = 'rgba(255, 255, 255, 0.72)';
      ctx.beginPath();
      ctx.arc(-p.size * 0.3, -p.size * 0.3, p.size * 0.28, 0, Math.PI * 2);
      ctx.fill();
    } else if (p.kind === 'bubble') {
      ctx.fillStyle = 'rgba(224, 242, 254, 0.55)';
      ctx.strokeStyle = '#38BDF8';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(0, 0, p.size, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = '#FFFFFF';
      ctx.beginPath();
      ctx.arc(-p.size * 0.3, -p.size * 0.3, p.size * 0.25, 0, Math.PI * 2);
      ctx.fill();
    } else if (p.kind === 'bolt') {
      ctx.strokeStyle = '#38BDF8';
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.moveTo(-p.size, -3);
      ctx.lineTo(-2, 4);
      ctx.lineTo(2, -4);
      ctx.lineTo(p.size, 3);
      ctx.stroke();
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

function drawCallouts(
  ctx: CanvasRenderingContext2D,
  state: MatchState,
  minX?: number,
  maxX?: number,
): void {
  for (const c of state.callouts) {
    const progress = 1 - c.lifeMs / c.maxLifeMs;
    const popScale = progress < 0.14 ? 0.6 + (progress / 0.14) * 0.55 : 1.0;
    const alpha = Math.min(1, c.lifeMs / 240);
    const drawX =
      minX !== undefined && maxX !== undefined ? Math.max(minX, Math.min(maxX, c.x)) : c.x;

    ctx.save();
    ctx.globalAlpha = Math.max(0, alpha);
    ctx.translate(drawX, c.y);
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
  portraitMode = false,
  onlineCtx?: OnlineHudContext,
): void {
  const isVersus = state.mode === 'versus';
  const isOnline = state.mode === 'online';
  const isPractice = state.mode === 'practice';
  const isSpectating = isOnline && onlineCtx?.localRole === 'spectator';
  const palettes = getCornerPalettes(state.mode);
  const localFighter = state.fighters[0];
  const p1FlurryReady = !isSpectating && localFighter.perfectDodgeTimerMs > 0;
  const p1SuperReady = !isSpectating && localFighter.pressure >= 100;

  const leftBadge =
    isOnline && onlineCtx
      ? onlineCtx.leftBadge
      : isPractice
        ? '★ YOU • GREEN'
        : isOnline
          ? '★ YOU • BLUE'
          : isVersus
            ? 'P1 • BLUE'
            : 'YOU • BLUE';
  const rightBadge =
    isOnline && onlineCtx
      ? onlineCtx.rightBadge
      : isPractice
        ? 'CPU • PURPLE'
        : isOnline
          ? 'OPP • ORANGE'
          : isVersus
            ? 'P2 • ORANGE'
            : 'CPU • ORANGE';

  if (portraitMode) {
    const panelW = 286;
    drawFighterHudPanel(
      ctx,
      state.fighters[0],
      10,
      8,
      false,
      timeMs,
      panelW,
      leftBadge,
      isOnline && !isSpectating,
      palettes[0],
    );
    drawFighterHudPanel(
      ctx,
      state.fighters[1],
      PORTRAIT_W - 10 - panelW,
      8,
      true,
      timeMs,
      panelW,
      rightBadge,
      false,
      palettes[1],
    );

    const localCornerPalette = palettes[0];
    const barW = PORTRAIT_W - 24;
    const barX = 12;
    const barY = PORTRAIT_H - 32;
    let statusText = 'HOOK=LOW • CROSS=INTERRUPT • SWEEP=ANTI-DODGE • HAMMER=PIERCE';
    let borderCol = localCornerPalette.primary;
    let textCol = '#E2E8F0';
    let bgCol = 'rgba(15, 23, 42, 0.88)';

    if (isSpectating) {
      statusText = onlineCtx?.spectatorBanner || '👁 LIVE SPECTATING — WAITING FOR YOUR TURN!';
      borderCol = '#F59E0B';
      textCol = '#FEF08A';
      bgCol = 'rgba(30, 27, 75, 0.94)';
    } else if (p1FlurryReady) {
      statusText = '⚡ FLURRY READY! TAP JAB FOR 3-HIT FLURRY! ⚡';
      borderCol = '#38BDF8';
      textCol = '#7DD3FC';
      bgCol = 'rgba(12, 74, 110, 0.94)';
    } else if (localFighter.nextAttackUndodgeable) {
      statusText = '🎯 LOCK-ON ACTIVE — NEXT ATTACK IS UNDODGEABLE!';
      borderCol = '#38BDF8';
      textCol = '#BAE6FD';
      bgCol = 'rgba(12, 74, 110, 0.92)';
    } else if (p1SuperReady) {
      statusText = '⚡ 100% PRESSURE! TAP UPPER FOR HYDRO-SUPER! ⚡';
      borderCol = '#FACC15';
      textCol = '#FEF08A';
      bgCol = 'rgba(113, 63, 18, 0.94)';
    } else if (isOnline) {
      statusText = '🌐 ONLINE MATCH — ★ YOU ARE LEFT (BLUE)';
      textCol = '#7DD3FC';
    }

    ctx.save();
    ctx.fillStyle = bgCol;
    ctx.strokeStyle = borderCol;
    ctx.lineWidth = 2;
    roundRect(ctx, barX, barY, barW, 24, 7);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = textCol;
    ctx.font = '700 10.5px "Chakra Petch", sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(statusText, PORTRAIT_W / 2, barY + 12.5, barW - 16);
    ctx.restore();
    return;
  }

  drawFighterHudPanel(
    ctx,
    state.fighters[0],
    18,
    12,
    false,
    timeMs,
    338,
    leftBadge,
    isOnline && !isSpectating,
    palettes[0],
  );
  drawFighterHudPanel(
    ctx,
    state.fighters[1],
    CANVAS_W - 356,
    12,
    true,
    timeMs,
    338,
    rightBadge,
    false,
    palettes[1],
  );

  if (isSpectating) {
    ctx.save();
    ctx.fillStyle = 'rgba(30, 27, 75, 0.92)';
    ctx.strokeStyle = '#F59E0B';
    ctx.lineWidth = 2;
    roundRect(ctx, 18, CANVAS_H - 36, CANVAS_W - 36, 28, 8);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = '#FEF08A';
    ctx.font = '700 12px "Chakra Petch", sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(
      onlineCtx?.spectatorBanner || '👁 LIVE SPECTATING — WAITING FOR YOUR TURN IN THE RING!',
      CANVAS_W / 2,
      CANVAS_H - 21.5,
      CANVAS_W - 60,
    );
    ctx.restore();
    return;
  }

  const p2FlurryReady = state.fighters[1].perfectDodgeTimerMs > 0;
  const p2SuperReady = state.fighters[1].pressure >= 100;
  const localKeys = activeKeys?.p1;

  ctx.save();
  const p1BoxX = isVersus ? 8 : 10;
  const p1BoxW = isVersus ? 468 : 644;
  const p1StepW = isVersus ? 53 : 75;
  const localCornerPalette = palettes[0];

  ctx.fillStyle = 'rgba(15, 23, 42, 0.88)';
  ctx.strokeStyle = localCornerPalette.primary;
  ctx.lineWidth = 1.6;
  roundRect(ctx, p1BoxX, CANVAS_H - 36, p1BoxW, 28, 8);
  ctx.fill();
  ctx.stroke();
  drawKeyStrip(
    ctx,
    p1BoxX + 7,
    CANVAS_H - 22,
    isVersus ? 'P1' : isOnline || isPractice ? 'YOU' : 'BLUE',
    localCornerPalette.primaryLight,
    [
      { key: 'A', label: isVersus ? 'DDG' : 'DODGE', active: Boolean(localKeys?.dodge) },
      { key: 'S', label: isVersus ? 'BLK' : 'BLOCK', active: Boolean(localKeys?.block) },
      {
        key: 'D',
        label: p1FlurryReady ? 'FLRY!' : 'JAB',
        active: Boolean(localKeys?.jab),
        highlight: p1FlurryReady,
        highlightColor: '#38BDF8',
      },
      {
        key: 'E',
        label: isVersus ? 'HOK' : 'HOOK',
        active: Boolean(localKeys?.hook),
        accentColor: '#5EEAD4',
      },
      {
        key: 'R',
        label: isVersus ? 'CRS' : 'CROSS',
        active: Boolean(localKeys?.cross),
        accentColor: '#67E8F9',
      },
      {
        key: 'F',
        label: isVersus ? 'SWP' : 'SWEEP',
        active: Boolean(localKeys?.sweep),
        accentColor: '#F9A8D4',
      },
      {
        key: 'W',
        label: p1SuperReady ? 'SUPR!' : isVersus ? 'UPR' : 'UPPER',
        active: Boolean(localKeys?.uppercut),
        highlight: p1SuperReady,
        highlightColor: '#FACC15',
      },
      {
        key: 'Q',
        label: isVersus ? 'HMR' : 'HAMMR',
        active: Boolean(localKeys?.hammer),
        accentColor: '#D8B4FE',
      },
    ],
    p1StepW,
    isVersus,
  );

  if (isVersus) {
    const p2BoxX = CANVAS_W - 476;
    ctx.fillStyle = 'rgba(15, 23, 42, 0.88)';
    ctx.strokeStyle = CORNER_PALETTES[1].primary;
    ctx.lineWidth = 1.6;
    roundRect(ctx, p2BoxX, CANVAS_H - 36, 468, 28, 8);
    ctx.fill();
    ctx.stroke();
    drawKeyStrip(
      ctx,
      p2BoxX + 7,
      CANVAS_H - 22,
      'P2',
      CORNER_PALETTES[1].primaryLight,
      [
        { key: '→', label: 'DDG', active: Boolean(activeKeys?.p2.dodge) },
        { key: '↓', label: 'BLK', active: Boolean(activeKeys?.p2.block) },
        {
          key: '←',
          label: p2FlurryReady ? 'FLRY!' : 'JAB',
          active: Boolean(activeKeys?.p2.jab),
          highlight: p2FlurryReady,
          highlightColor: '#38BDF8',
        },
        {
          key: 'U',
          label: 'HOK',
          active: Boolean(activeKeys?.p2.hook),
          accentColor: '#5EEAD4',
        },
        {
          key: 'P',
          label: 'CRS',
          active: Boolean(activeKeys?.p2.cross),
          accentColor: '#67E8F9',
        },
        {
          key: ';',
          label: 'SWP',
          active: Boolean(activeKeys?.p2.sweep),
          accentColor: '#F9A8D4',
        },
        {
          key: '↑',
          label: p2SuperReady ? 'SUPR!' : 'UPR',
          active: Boolean(activeKeys?.p2.uppercut),
          highlight: p2SuperReady,
          highlightColor: '#FACC15',
        },
        {
          key: 'O',
          label: 'HMR',
          active: Boolean(activeKeys?.p2.hammer),
          accentColor: '#D8B4FE',
        },
      ],
      53,
      true,
    );
  } else {
    ctx.fillStyle = 'rgba(15, 23, 42, 0.84)';
    roundRect(ctx, 662, CANVAS_H - 36, 288, 28, 8);
    ctx.fill();
    ctx.fillStyle = '#CBD5E1';
    ctx.font = '700 9.8px "Chakra Petch", sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(
      isOnline
        ? 'ONLINE 2P (★ YOU = LEFT BLUE) • R CROSS / F SWEEP'
        : 'R CROSS=INTERRUPT • F SWEEP=CATCH DODGE',
      806,
      CANVAS_H - 22,
      276,
    );
  }

  ctx.restore();
}

function drawKeyStrip(
  ctx: CanvasRenderingContext2D,
  x: number,
  cy: number,
  tag: string,
  tagColor: string,
  items: Array<{
    key: string;
    label: string;
    active: boolean;
    highlight?: boolean;
    highlightColor?: string;
    accentColor?: string;
  }>,
  stepW: number,
  compact: boolean,
): void {
  ctx.fillStyle = tagColor;
  ctx.font = compact ? '700 9.5px "Chakra Petch", sans-serif' : '700 10px "Chakra Petch", sans-serif';
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  ctx.fillText(tag, x, cy);

  let cursor = x + (compact ? 22 : 34);
  const capW = compact ? 16 : 18;
  for (const item of items) {
    const hiCol = item.highlightColor ?? '#FACC15';
    ctx.fillStyle = item.active ? '#38BDF8' : item.highlight ? hiCol : '#334155';
    roundRect(ctx, cursor, cy - 9, capW, 18, 4);
    ctx.fill();
    ctx.fillStyle = item.active || item.highlight ? INK : '#F8FAFC';
    ctx.font = compact ? '700 9.5px "Chakra Petch", sans-serif' : '700 10px "Chakra Petch", sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(item.key, cursor + capW / 2, cy + 0.5);

    ctx.fillStyle = item.highlight ? hiCol : item.accentColor ?? '#E2E8F0';
    ctx.font = compact ? '700 9px "Chakra Petch", sans-serif' : '700 9.5px "Chakra Petch", sans-serif';
    ctx.textAlign = 'left';
    ctx.fillText(item.label, cursor + capW + 3, cy + 0.5, stepW - capW - 5);
    cursor += stepW;
  }
}

function drawFighterHudPanel(
  ctx: CanvasRenderingContext2D,
  f: FighterState,
  x: number,
  y: number,
  alignRight: boolean,
  timeMs: number,
  panelW = 338,
  badgeLabel?: string,
  highlightYou = false,
  pal: BotPalette = CORNER_PALETTES[f.side],
): void {
  const w = panelW;
  const h = 82;
  const chassis = BOT_ROSTER[f.chassisId];
  const head = BOT_ROSTER[f.headId];

  ctx.save();

  ctx.fillStyle = 'rgba(24, 34, 48, 0.92)';
  ctx.strokeStyle = pal.primary;
  ctx.lineWidth = 2.8;
  roundRect(ctx, x, y, w, h, 10);
  ctx.fill();
  ctx.stroke();

  // Blue / Orange corner badge (with clear ★ YOU / OPP / CPU label)
  const badgeText = badgeLabel ?? (f.side === 0 ? 'BLUE' : 'ORANGE');
  ctx.font = '700 9px "Chakra Petch", sans-serif';
  const measuredW = Math.ceil(ctx.measureText(badgeText).width);
  const badgeW = Math.max(f.side === 0 ? 44 : 52, Math.min(92, measuredW + 12));
  const badgeX = alignRight ? x + 12 : x + w - 12 - badgeW;
  ctx.fillStyle = pal.primary;
  roundRect(ctx, badgeX, y + 5, badgeW, 15, 4);
  ctx.fill();
  if (highlightYou) {
    ctx.strokeStyle = '#FEF08A';
    ctx.lineWidth = 1.4;
    ctx.stroke();
  }
  ctx.fillStyle = highlightYou ? '#FEF08A' : '#FFFFFF';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(badgeText, badgeX + badgeW / 2, y + 13, badgeW - 6);

  const nameText =
    f.headId === f.chassisId
      ? chassis.name.toUpperCase()
      : `${chassis.name.toUpperCase()} + ${head.name.split('-')[0].toUpperCase()} HEAD`;

  ctx.fillStyle = '#F8FAFC';
  ctx.font = '700 13px "Chakra Petch", sans-serif';
  ctx.textAlign = alignRight ? 'right' : 'left';
  ctx.textBaseline = 'top';
  ctx.fillText(nameText, alignRight ? x + w - 12 : x + 12, y + 6, w - badgeW - 30);

  // Chassis HP bar
  const barX = x + 12;
  const barY = y + 24;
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
  ctx.strokeText(`CHASSIS HP ${Math.ceil(f.hp)}/${f.maxHp}`, barX + barW / 2, barY + barH / 2 + 0.5, barW - 8);
  ctx.fillStyle = '#FFFFFF';
  ctx.fillText(`CHASSIS HP ${Math.ceil(f.hp)}/${f.maxHp}`, barX + barW / 2, barY + barH / 2 + 0.5, barW - 8);

  // Hydraulic Pressure Gauge
  const pBarY = y + 44;
  const pBarH = 14;
  const pPct = Math.max(0, Math.min(1, f.pressure / 100));
  const superReady = f.pressure >= 100;

  ctx.fillStyle = '#0F172A';
  roundRect(ctx, barX, pBarY, barW, pBarH, 4);
  ctx.fill();

  const pFillW = Math.max(0, (barW - 4) * pPct);
  const pFillX = alignRight ? barX + barW - 2 - pFillW : barX + 2;
  ctx.fillStyle = superReady && Math.sin(timeMs * 0.022) > 0 ? '#FACC15' : pal.fluid;
  if (pFillW > 0) {
    roundRect(ctx, pFillX, pBarY + 2, pFillW, pBarH - 4, 3);
    ctx.fill();
  }

  const pLabel = superReady
    ? panelW < 300
      ? '⚡ HYDRO-SUPER READY! TAP UPPER ⚡'
      : '⚡ HYDRO-SUPER READY! PRESS UPPERCUT ⚡'
    : `HYDRAULIC PRESSURE ${Math.round(f.pressure)}%`;
  ctx.font = '700 9.5px "Chakra Petch", sans-serif';
  if (superReady) {
    ctx.fillStyle = INK;
    ctx.fillText(pLabel, barX + barW / 2, pBarY + pBarH / 2 + 0.5, barW - 8);
  } else {
    ctx.lineWidth = 3;
    ctx.strokeStyle = INK;
    ctx.strokeText(pLabel, barX + barW / 2, pBarY + pBarH / 2 + 0.5, barW - 8);
    ctx.fillStyle = '#F8FAFC';
    ctx.fillText(pLabel, barX + barW / 2, pBarY + pBarH / 2 + 0.5, barW - 8);
  }

  // Compact specialty trait strip right inside HUD card!
  ctx.font = '700 8.8px "Chakra Petch", sans-serif';
  ctx.textBaseline = 'middle';
  ctx.textAlign = 'left';
  ctx.fillStyle = '#7DD3FC';
  ctx.fillText(`🛡 ${chassis.trait.strongAgainst.toUpperCase()}`, barX + 2, y + 70, barW * 0.48);
  ctx.textAlign = 'right';
  ctx.fillStyle = '#FDE047';
  ctx.fillText(`⚡ ${chassis.trait.weakAgainst.toUpperCase()}`, barX + barW - 2, y + 70, barW * 0.48);

  ctx.restore();
}

function drawCenterBanner(
  ctx: CanvasRenderingContext2D,
  title: string,
  subtitle: string,
  timeMs: number,
  viewW = CANVAS_W,
  viewH = CANVAS_H,
): void {
  const pulse = 1 + Math.sin(timeMs * 0.014) * 0.035;
  const fitScale = viewW < 700 ? 0.88 : 1;
  ctx.save();
  ctx.translate(viewW / 2, viewH / 2 - 16);
  ctx.scale(pulse * fitScale, pulse * fitScale);

  ctx.fillStyle = 'rgba(15, 23, 42, 0.88)';
  ctx.strokeStyle = '#F59E0B';
  ctx.lineWidth = 4;
  roundRect(ctx, -240, -54, 480, subtitle ? 108 : 82, 16);
  ctx.fill();
  ctx.stroke();

  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.font = '700 44px "Bungee", sans-serif';
  ctx.lineWidth = 7;
  ctx.strokeStyle = INK;
  ctx.strokeText(title, 0, subtitle ? -12 : 2, 448);
  ctx.fillStyle = '#FEF08A';
  ctx.fillText(title, 0, subtitle ? -12 : 2, 448);

  if (subtitle) {
    ctx.font = '700 15px "Chakra Petch", sans-serif';
    ctx.fillStyle = '#E2E8F0';
    ctx.fillText(subtitle, 0, 28, 448);
  }
  ctx.restore();
}
