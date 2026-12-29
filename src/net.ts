import Peer, { type DataConnection, type PeerOptions } from 'peerjs';
import type { SfxEvent } from './audio';
import type { VfxEvent } from './engine';
import { MqttWssRelay } from './relay';
import type {
  ArenaId,
  BotId,
  FighterAction,
  FighterBoutStats,
  FighterState,
  MatchPhase,
  MatchResult,
  MatchState,
} from './types';

export type NetRole = 'host' | 'guest';

export type NetTransport = 'p2p' | 'relay' | 'hybrid';

export type OnlineMaxPlayers = 2 | 3 | 4;

export type OnlineRotationMode = 'king' | 'rotate';

export type OnlineRoomPhase =
  | 'lobby'
  | 'select'
  | 'intro'
  | 'fight'
  | 'round-break'
  | 'match-over';

export interface OnlinePlayerSlot {
  id: string;
  seat: number; // 1..4 (P1..P4)
  name: string;
  chassis: BotId;
  head: BotId;
  ready: boolean;
  rematchReady: boolean;
  wins: number;
  streak: number;
}

export interface OnlineRoomState {
  roomCode: string;
  maxPlayers: OnlineMaxPlayers;
  rotationMode: OnlineRotationMode;
  players: OnlinePlayerSlot[];
  activePair: [string, string] | null;
  arenaId: ArenaId;
  randomArena: boolean;
  blindPick: boolean;
  bossesAllowed: boolean;
  noDuplicateBots: boolean;
  phase: OnlineRoomPhase;
  boutNumber: number;
  lastWinnerId: string | null;
}

export type NetStatus =
  | 'idle'
  | 'creating'
  | 'waiting'
  | 'joining'
  | 'connected'
  | 'disconnected'
  | 'error';

export type GuestPressKind =
  | 'jab'
  | 'hook'
  | 'cross'
  | 'sweep'
  | 'uppercut'
  | 'hammer'
  | 'dodge';

/** Ultra-compact per-fighter dynamic state (~100-140 bytes JSON vs ~1,300 bytes full FighterState). */
export interface CompactFighterSync {
  hp: number;
  pr: number; // pressure
  sc: number; // headPopsScored
  ac: FighterAction; // action
  at?: number; // actionTimerMs
  ad?: number; // actionDurationMs
  fs?: number; // flurryStep
  pd?: number; // perfectDodgeTimerMs
  nu?: 1; // nextAttackUndodgeable
  cu?: 1; // currentAttackUndodgeable
  cw?: number; // counterWindowMs
  hf?: number; // hurtFlashMs
  rf?: number; // resistFlashMs
  tf?: number; // telegraphFlashMs
  tk?: FighterState['telegraphKind']; // telegraphKind
  gt?: number; // gagTimerMs
  fp?: number; // fluidPulse
}

/** Ultra-compact match snapshot (~260-380 bytes JSON vs ~5,500-8,000 bytes full MatchState). */
export interface CompactStateSync {
  r: number; // round
  rt: number; // roundTimeMs
  sd?: 1; // suddenDeath
  p: MatchPhase; // phase
  pt?: number; // phaseTimerMs
  bt?: string; // bannerText (only during ready_banner)
  bs?: string; // bannerSubtext (only during ready_banner)
  hs?: number; // hitStopMs
  sm?: number; // slowMoMs
  sh?: number; // shakeMs
  si?: number; // shakeIntensity
  fa?: number; // flashAlpha
  fc?: string; // flashColor
  sf?: [number, number]; // scoreboardFlipTimerMs (only when active)
  te: number; // totalElapsedMs
  f: [CompactFighterSync, CompactFighterSync];
  ack?: [number, number]; // host's last received input seq for [side0, side1]
  stats?: [FighterBoutStats, FighterBoutStats]; // included on round_end / match_end
  res?: MatchResult | null; // included on match_end
}

export interface SendOptions {
  /** Use unreliable, unordered WebRTC fast channel when open (zero head-of-line blocking). */
  unreliable?: boolean;
  /** Skip sending if the socket/DataChannel send buffer is backed up (prevents bufferbloat). */
  droppable?: boolean;
}

export type NetMessage =
  | { type: 'ping'; sentAt: number }
  | { type: 'pong'; sentAt: number }
  | { type: 'join_hello' }
  | { type: 'relay_leave' }
  | { type: 'request_welcome' }
  | { type: 'room_welcome'; yourPlayerId: string; room: OnlineRoomState }
  | { type: 'room_state'; room: OnlineRoomState }
  | { type: 'room_full'; maxPlayers: number }
  | {
      type: 'player_pick';
      chassis: BotId;
      head: BotId;
      ready: boolean;
    }
  | {
      type: 'start_bout';
      room: OnlineRoomState;
      p1Chassis: BotId;
      p1Head: BotId;
      p2Chassis: BotId;
      p2Head: BotId;
      arenaId: ArenaId;
    }
  | { type: 'begin_fight' }
  | { type: 'resume_round' }
  | {
      type: 'guest_input';
      seq: number;
      blockHeld: boolean;
      presses?: Array<[number, GuestPressKind]>;
    }
  | { type: 'state_sync'; state: MatchState; sfx: SfxEvent[]; seq: number }
  | {
      type: 'state_tick';
      tick: CompactStateSync;
      sfx?: SfxEvent[];
      vfx?: VfxEvent[];
      seq: number;
    }
  | { type: 'rematch_vote'; ready: boolean }
  | { type: 'return_select'; room: OnlineRoomState };

interface RelayEnvelope {
  from: string;
  msg: NetMessage;
}

const ROOM_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const PEER_PREFIX = 'wgb-v1-';
const RELAY_TOPIC_PREFIX = 'wgb/v2/';

export function generateRoomCode(length = 4): string {
  let out = '';
  for (let i = 0; i < length; i++) {
    out += ROOM_ALPHABET[Math.floor(Math.random() * ROOM_ALPHABET.length)];
  }
  return out;
}

/**
 * Extracts and normalizes a room code — even if a friend pastes the full invite link!
 */
export function normalizeRoomCode(raw: string): string {
  const trimmed = raw.trim();
  const urlMatch = trimmed.match(/[?&]room=([a-zA-Z0-9]+)/i);
  const candidate = urlMatch ? urlMatch[1] : trimmed;
  return candidate
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, '')
    .slice(0, 8);
}

export function buildInviteUrl(code: string): string {
  const url = new URL(window.location.href);
  url.searchParams.set('room', code);
  return url.toString();
}

/**
 * Pure helper: updates wins/streaks and computes the rotated queue + next activePair
 * after a match ends in a 2-, 3-, or 4-player online room.
 */
export function rotateOnlineRoomAfterMatch(
  room: OnlineRoomState,
  winnerSide: 0 | 1,
): OnlineRoomState {
  if (!room.activePair || room.players.length < 2) return room;
  const [leftId, rightId] = room.activePair;
  const winnerId = winnerSide === 0 ? leftId : rightId;
  const loserId = winnerSide === 0 ? rightId : leftId;

  const updatedPlayers = room.players.map((p) => {
    if (p.id === winnerId) {
      return { ...p, wins: p.wins + 1, streak: p.streak + 1, ready: false, rematchReady: false };
    }
    if (p.id === loserId) {
      return { ...p, streak: 0, ready: false, rematchReady: false };
    }
    return { ...p, ready: false, rematchReady: false };
  });

  if (updatedPlayers.length === 2) {
    return {
      ...room,
      players: updatedPlayers,
      activePair: [leftId, rightId],
      lastWinnerId: winnerId,
    };
  }

  const byId = new Map(updatedPlayers.map((p) => [p.id, p]));
  const leftPlayer = byId.get(leftId);
  const rightPlayer = byId.get(rightId);
  const winner = byId.get(winnerId);
  const loser = byId.get(loserId);
  const waiting = updatedPlayers.filter((p) => p.id !== leftId && p.id !== rightId);

  if (!leftPlayer || !rightPlayer || !winner || !loser || waiting.length === 0) {
    return { ...room, players: updatedPlayers, lastWinnerId: winnerId };
  }

  let reordered: OnlinePlayerSlot[];
  if (room.rotationMode === 'king') {
    // King of the Ring (Winner Stays On): Winner defends against next waiting challenger; loser goes to back!
    const nextChallenger = waiting[0];
    reordered = [winner, nextChallenger, ...waiting.slice(1), loser];
  } else if (updatedPlayers.length >= 4 && waiting.length >= 2) {
    // 4P Tournament Rotate: waiting pair steps right in while both previous fighters rotate to the back!
    reordered = [waiting[0], waiting[1], ...waiting.slice(2), winner, loser];
  } else {
    // 3P Fair Rotate: right fighter stays vs waiting player, left fighter rotates to the back (P1vP2 -> P2vP3 -> P3vP1)!
    reordered = [rightPlayer, waiting[0], ...waiting.slice(1), leftPlayer];
  }

  return {
    ...room,
    players: reordered,
    activePair: [reordered[0].id, reordered[1].id],
    lastWinnerId: winnerId,
  };
}

/**
 * Pure helper: when noDuplicateBots is enabled, ensures every player in the room
 * has a distinct bot chassis by reassigning any duplicate picks to the first open allowed bot.
 */
export function enforceNoDuplicateBots(
  room: OnlineRoomState,
  allowedIds: BotId[],
): OnlineRoomState {
  if (!room.noDuplicateBots) return room;
  const taken = new Set<BotId>();
  let changed = false;
  const nextPlayers = room.players.map((p) => {
    if (!taken.has(p.chassis)) {
      taken.add(p.chassis);
      return p;
    }
    const replacement = allowedIds.find((id) => !taken.has(id));
    if (!replacement) {
      taken.add(p.chassis);
      return p;
    }
    changed = true;
    taken.add(replacement);
    const wasStock = p.head === p.chassis;
    return {
      ...p,
      chassis: replacement,
      head: wasStock ? replacement : p.head,
      ready: false,
    };
  });
  return changed ? { ...room, players: nextPlayers } : room;
}

function getPeerOptions(): PeerOptions {
  const params = new URLSearchParams(window.location.search);
  const customHost = params.get('peerHost');

  if (customHost) {
    const opts: PeerOptions = {
      host: customHost,
      path: params.get('peerPath') || '/peerjs',
      secure: params.get('peerSecure') === 'true',
      config: {
        iceServers: [{ urls: 'stun:stun.l.google.com:19302' }],
      },
    };
    const portStr = params.get('peerPort');
    if (portStr) opts.port = Number(portStr);
    return opts;
  }

  // Fast, verified STUN servers only (trimmed to avoid slow ICE gathering delays
  // from dead/unreachable public TURN relays that could trip the Cloud Relay failover timer).
  // If NAT/firewall still blocks WebRTC, guests automatically fail over to our WSS Cloud Relay!
  return {
    pingInterval: 5000,
    config: {
      iceCandidatePoolSize: 2,
      iceServers: [
        { urls: 'stun:stun.l.google.com:19302' },
        { urls: 'stun:stun.cloudflare.com:3478' },
      ],
    },
  };
}

const FAST_CHANNEL_ID = 10;
const MAX_DROPPABLE_BUFFER_BYTES = 12_288;

function randomRelayClientId(prefix: string): string {
  return `${prefix}_${Math.random().toString(36).slice(2, 10)}`;
}

export interface OnlineNetCallbacks {
  onStatusChange: (status: NetStatus, detail?: string) => void;
  onMessage: (msg: NetMessage, fromPeerId: string) => void;
  onPingUpdate: (pingMs: number) => void;
  onPeerConnected?: (peerId: string) => void;
  onPeerDisconnected?: (peerId: string) => void;
}

export class OnlineNetClient {
  private peer: Peer | null = null;
  private relay: MqttWssRelay | null = null;

  // Host holds open WebRTC guests in guestConns (reliable control) + guestFastConns
  // (pre-negotiated ordered:false maxRetransmits:0 fast channel for zero HOL blocking),
  // half-open ones in pendingGuestConns, and WSS Cloud Relay guests in relayGuests.
  private hostConn: DataConnection | null = null;
  private hostFastConn: RTCDataChannel | null = null;
  private pendingGuestConns = new Map<string, { conn: DataConnection; timer: number }>();
  private guestConns = new Map<string, DataConnection>();
  private guestFastConns = new Map<string, RTCDataChannel>();
  private relayGuests = new Map<string, { lastSeen: number }>();
  private guestPings = new Map<string, number>();

  private callbacks: OnlineNetCallbacks;

  public role: NetRole | null = null;
  public roomCode = '';
  public maxPlayers: OnlineMaxPlayers = 4;
  public status: NetStatus = 'idle';
  public statusDetail = '';
  public pingMs: number | null = null;
  public transport: NetTransport | null = null;

  private pingTimer: number | null = null;
  private connectTimeout: number | null = null;
  private reconnectTimer: number | null = null;
  private helloTimer: number | null = null;
  private relaySweepTimer: number | null = null;

  private idRetries = 0;
  private hostReconnectAttempts = 0;
  private hostRoomOpened = false;
  private hostUsedCustomCode = false;
  private guestRelayClientId = '';
  private guestRelayConnected = false;
  private guestLastHostSeen = 0;
  private guestUsingRelay = false;
  private guestWelcomeReceived = false;
  private guestHelloAttempts = 0;
  private guestTriedAltBroker = false;
  private hostPeerOpen = false;
  private hostRelayOpen = false;

  constructor(callbacks: OnlineNetCallbacks) {
    this.callbacks = callbacks;
    document.addEventListener('visibilitychange', this.handleVisibilityChange);
    window.addEventListener('online', this.handleNetworkOnline);
    window.addEventListener('beforeunload', this.handleBeforeUnload);
  }

  private handleBeforeUnload = (): void => {
    if (this.relay && this.relay.isReady() && this.roomCode) {
      if (this.role === 'host') {
        this.publishRelayBroadcast({ type: 'relay_leave' });
      } else if (this.role === 'guest' && this.guestUsingRelay) {
        this.publishRelayToHost({ type: 'relay_leave' });
      }
    }
  };

  private reviveHostSignaling(): void {
    if (this.role !== 'host' || !this.roomCode) return;

    // On iOS/Android, switching apps to text an invite link suspends WebSockets.
    // Revive BOTH PeerJS signaling and Cloud Relay with the exact same room code!
    this.hostReconnectAttempts = 0;
    this.relay?.revive();

    if (this.peer && !this.peer.destroyed) {
      if (this.peer.disconnected && this.getOpenGuestCount() + 1 < this.maxPlayers) {
        this.clearReconnectTimer();
        try {
          this.peer.reconnect();
        } catch {
          if (!this.isConnected()) {
            this.startHostPeerOnly(this.roomCode);
          }
        }
      }
    } else if (!this.isConnected() && (this.status === 'waiting' || this.status === 'disconnected')) {
      this.startHostServices(this.roomCode);
    }
  }

  private handleVisibilityChange = (): void => {
    if (document.visibilityState !== 'visible') return;
    this.reviveHostSignaling();
  };

  private handleNetworkOnline = (): void => {
    this.reviveHostSignaling();
  };

  public getOpenGuestCount(): number {
    let count = this.relayGuests.size;
    for (const c of this.guestConns.values()) {
      if (c.open) count += 1;
    }
    return count;
  }

  public hasRelayGuests(): boolean {
    return this.relayGuests.size > 0;
  }

  public isUsingRelay(): boolean {
    return this.role === 'guest' ? this.guestUsingRelay : this.relayGuests.size > 0;
  }

  public getConnectedPeerIds(): string[] {
    const ids: string[] = [];
    for (const [id, c] of this.guestConns.entries()) {
      if (c.open) ids.push(id);
    }
    for (const id of this.relayGuests.keys()) {
      if (!ids.includes(id)) ids.push(id);
    }
    return ids;
  }

  public isConnected(): boolean {
    if (this.role === 'host') {
      return this.status === 'connected' && this.getOpenGuestCount() > 0;
    }
    if (this.guestUsingRelay) {
      return this.status === 'connected' && this.guestRelayConnected && (this.relay?.isReady() ?? false);
    }
    return this.status === 'connected' && this.hostConn !== null && this.hostConn.open;
  }

  public setMaxPlayers(maxPlayers: OnlineMaxPlayers): void {
    this.maxPlayers = maxPlayers;
  }

  public hostRoom(maxPlayers: OnlineMaxPlayers = this.maxPlayers, customCode?: string): void {
    this.disconnect(false);
    this.role = 'host';
    this.maxPlayers = maxPlayers;
    this.idRetries = 0;
    this.hostReconnectAttempts = 0;
    this.hostRoomOpened = false;
    const normalizedCustom = customCode ? normalizeRoomCode(customCode) : '';
    this.hostUsedCustomCode = normalizedCustom.length > 0;
    this.startHostServices(normalizedCustom || generateRoomCode());
  }

  private startHostServices(code: string): void {
    this.clearAllTimers();
    this.cleanupPeerAndRelay();
    this.roomCode = code;
    this.hostPeerOpen = false;
    this.hostRelayOpen = false;
    this.transport = null;
    this.setStatus('creating', `Opening ${this.maxPlayers}P room ${code}...`);

    this.connectTimeout = window.setTimeout(() => {
      if (this.role === 'host' && this.status === 'creating' && !this.hostPeerOpen && !this.hostRelayOpen) {
        this.setStatus(
          'error',
          'Timed out reaching online servers. Check your internet connection and tap Retry.',
        );
        this.cleanupPeerAndRelay();
      }
    }, 15_000);

    this.startHostRelay(code);
    this.startHostPeerOnly(code);
    this.startHostRelaySweep();
  }

  private markHostReadyIfNeeded(code: string): void {
    if (this.role !== 'host' || this.roomCode !== code) return;
    this.hostRoomOpened = true;
    this.updateHostTransportBadge();
    if (this.status === 'creating') {
      this.clearConnectTimeout();
      this.setStatus(
        'waiting',
        `Room ${code} ready (1/${this.maxPlayers} players)! Share the code or invite link with friends.`,
      );
    }
  }

  private updateHostTransportBadge(): void {
    if (this.role !== 'host') return;
    const hasP2p = this.guestConns.size > 0;
    const hasRelay = this.relayGuests.size > 0;
    if (hasP2p && hasRelay) {
      this.transport = 'hybrid';
    } else if (hasRelay) {
      this.transport = 'relay';
    } else if (hasP2p || this.hostPeerOpen) {
      this.transport = 'p2p';
    } else if (this.hostRelayOpen) {
      this.transport = 'relay';
    }
  }

  private startHostRelay(code: string): void {
    const toHostTopic = `${RELAY_TOPIC_PREFIX}${code}/tohost`;
    const relay = new MqttWssRelay(randomRelayClientId('wgbh'), [toHostTopic], {
      onReady: () => {
        if (this.relay !== relay) return;
        this.hostRelayOpen = true;
        this.markHostReadyIfNeeded(code);
      },
      onMessage: (_topic, payloadText) => {
        if (this.relay !== relay) return;
        this.handleHostRelayPayload(payloadText);
      },
      onDisconnected: () => {
        if (this.relay !== relay) return;
        this.hostRelayOpen = false;
      },
    });
    this.relay = relay;
    relay.connect();
  }

  private handleHostRelayPayload(payloadText: string): void {
    let env: RelayEnvelope;
    try {
      env = JSON.parse(payloadText) as RelayEnvelope;
    } catch {
      return;
    }
    if (!env || typeof env.from !== 'string' || !env.msg || typeof env.msg.type !== 'string') {
      return;
    }
    const peerId = env.from;
    const msg = env.msg;
    if (peerId === 'host') return;

    if (msg.type === 'relay_leave') {
      this.removeRelayGuest(peerId);
      return;
    }

    const existing = this.relayGuests.get(peerId);
    if (!existing) {
      if (msg.type !== 'join_hello') return;
      if (1 + this.getOpenGuestCount() >= this.maxPlayers) {
        this.publishRelayToGuest(peerId, { type: 'room_full', maxPlayers: this.maxPlayers });
        return;
      }
      this.relayGuests.set(peerId, { lastSeen: performance.now() });
      this.clearConnectTimeout();
      this.updateHostTransportBadge();
      if (this.status !== 'connected') {
        this.setStatus('connected', `Connected in room ${this.roomCode}!`);
      }
      this.startPingLoop();
      this.callbacks.onPeerConnected?.(peerId);
      return;
    }

    existing.lastSeen = performance.now();

    if (msg.type === 'join_hello') {
      // Guest retrying handshake: re-send room_welcome idempotently
      this.callbacks.onPeerConnected?.(peerId);
      return;
    }
    if (msg.type === 'ping') {
      this.sendTo(peerId, { type: 'pong', sentAt: msg.sentAt });
      return;
    }
    if (msg.type === 'pong') {
      const rtt = Math.max(1, Math.round(performance.now() - msg.sentAt));
      this.guestPings.set(peerId, rtt);
      this.recomputeHostPing();
      return;
    }

    this.callbacks.onMessage(msg, peerId);
  }

  private removeRelayGuest(peerId: string): void {
    if (!this.relayGuests.has(peerId)) return;
    this.relayGuests.delete(peerId);
    this.guestPings.delete(peerId);
    this.recomputeHostPing();
    this.updateHostTransportBadge();
    this.callbacks.onPeerDisconnected?.(peerId);
    if (this.getOpenGuestCount() === 0) {
      this.stopPingLoop();
      if (this.status === 'connected') {
        this.setStatus(
          'waiting',
          `All other players left. Room ${this.roomCode} is still open for friends!`,
        );
      }
    }
  }

  private startHostRelaySweep(): void {
    if (this.relaySweepTimer !== null) window.clearInterval(this.relaySweepTimer);
    this.relaySweepTimer = window.setInterval(() => {
      if (this.role !== 'host') return;
      const now = performance.now();
      for (const [peerId, info] of Array.from(this.relayGuests.entries())) {
        if (now - info.lastSeen > 14_000) {
          this.removeRelayGuest(peerId);
        }
      }
    }, 3500);
  }

  private startHostPeerOnly(code: string): void {
    if (this.peer) {
      const old = this.peer;
      this.peer = null;
      try {
        old.destroy();
      } catch {
        // Ignore
      }
    }

    const peer = new Peer(`${PEER_PREFIX}${code}`, getPeerOptions());
    this.peer = peer;

    peer.on('open', () => {
      if (this.peer !== peer) return;
      this.hostPeerOpen = true;
      this.hostReconnectAttempts = 0;
      this.markHostReadyIfNeeded(code);
    });

    peer.on('connection', (incoming) => {
      if (this.peer !== peer) return;
      const peerId = incoming.peer;
      // Only count actually open guests (never ghost half-open connections!)
      const alreadyHere = this.guestConns.has(peerId) || this.relayGuests.has(peerId);
      if (!alreadyHere && 1 + this.getOpenGuestCount() >= this.maxPlayers) {
        const rejectTimer = window.setTimeout(() => {
          try {
            incoming.close();
          } catch {
            // Ignore
          }
        }, 15_000);
        const clearRejectTimer = () => window.clearTimeout(rejectTimer);
        incoming.on('open', () => {
          clearRejectTimer();
          try {
            incoming.send({ type: 'room_full', maxPlayers: this.maxPlayers } satisfies NetMessage);
          } catch {
            // Ignore
          }
          window.setTimeout(() => {
            try {
              incoming.close();
            } catch {
              // Ignore
            }
          }, 200);
        });
        incoming.on('close', clearRejectTimer);
        incoming.on('error', clearRejectTimer);
        return;
      }
      if (!this.isConnected()) {
        this.setStatus('waiting', `Player joining room ${code}... establishing WebRTC link...`);
      }
      this.attachHostGuestConnection(incoming);
    });

    peer.on('error', (err) => {
      if (this.peer !== peer) return;
      if (
        err.type === 'unavailable-id' &&
        !this.hostRoomOpened &&
        !this.hostUsedCustomCode &&
        this.idRetries < 4 &&
        !this.isConnected()
      ) {
        this.idRetries += 1;
        this.startHostServices(generateRoomCode());
        return;
      }
      // If Cloud Relay is already open, still coming up during initial room creation
      // (e.g. firewall blocks PeerJS signaling), or guests are connected, keep the room alive silently!
      if (
        this.hostRelayOpen ||
        this.isConnected() ||
        (err.type !== 'unavailable-id' && this.status === 'creating' && this.relay !== null)
      ) {
        this.hostPeerOpen = false;
        this.updateHostTransportBadge();
        return;
      }
      // PeerJS emits 'network'/'socket-error'/'server-error' BEFORE 'disconnected'.
      // When the room is already open in 'waiting' (even if Cloud Relay is blocked),
      // let peer.on('disconnected') run its backoff reconnect instead of killing the room.
      if (
        this.hostRoomOpened &&
        this.status === 'waiting' &&
        !peer.destroyed &&
        (err.type === 'network' || err.type === 'server-error' || err.type === 'socket-error')
      ) {
        this.hostPeerOpen = false;
        this.updateHostTransportBadge();
        return;
      }
      this.clearConnectTimeout();
      this.setStatus('error', this.formatPeerError(err.type, err.message));
    });

    peer.on('disconnected', () => {
      if (this.peer !== peer) return;
      this.hostPeerOpen = false;
      // Keep signaling alive with backoff while open slots remain so P2/P3/P4 can join
      if (this.getOpenGuestCount() + 1 < this.maxPlayers && !peer.destroyed) {
        if (this.hostReconnectAttempts < 8) {
          this.hostReconnectAttempts += 1;
          const delay = Math.min(5000, 1000 * this.hostReconnectAttempts);
          this.clearReconnectTimer();
          this.reconnectTimer = window.setTimeout(() => {
            if (this.peer === peer && !peer.destroyed && peer.disconnected) {
              try {
                peer.reconnect();
              } catch {
                if (!this.isConnected()) {
                  this.startHostPeerOnly(code);
                }
              }
            }
          }, delay);
        }
      }
    });
  }

  public joinRoom(rawCode: string, forceRelay = false): void {
    const code = normalizeRoomCode(rawCode);
    if (code.length < 3) {
      this.setStatus('error', 'Enter a valid 4-character room code (or paste the invite link).');
      return;
    }

    this.disconnect(false);
    this.role = 'guest';
    this.roomCode = code;
    this.guestWelcomeReceived = false;
    this.guestRelayConnected = false;
    this.guestUsingRelay = false;

    const urlForceRelay =
      forceRelay || new URLSearchParams(window.location.search).get('relay') === '1';
    if (urlForceRelay) {
      this.startGuestRelay(code, `Connecting to room ${code} via Cloud Relay...`);
      return;
    }

    this.setStatus('joining', `Connecting to room ${code}...`);

    const peer = new Peer(getPeerOptions());
    this.peer = peer;

    // Fast 5.5s direct P2P race: if blocked by NAT/firewall/5G or signaling stall, auto-switch to Cloud Relay!
    this.connectTimeout = window.setTimeout(() => {
      if (this.role === 'guest' && this.status === 'joining' && !this.guestUsingRelay) {
        this.startGuestRelay(
          code,
          `Direct P2P taking long — switching to Cloud Relay for room ${code}...`,
        );
      }
    }, 5500);

    peer.on('open', () => {
      if (this.peer !== peer || this.guestUsingRelay) return;
      this.setStatus('joining', `Reaching room ${code} (Direct P2P)...`);
      const conn = peer.connect(`${PEER_PREFIX}${code}`, {
        reliable: true,
        serialization: 'json',
      });
      this.attachGuestToHostConnection(conn);
    });

    peer.on('error', () => {
      if (this.peer !== peer || this.guestUsingRelay) return;
      if (this.isConnected()) return;
      // Immediately fail over to Cloud Relay on ANY PeerJS signaling/peer-unavailable error!
      this.startGuestRelay(
        code,
        `Switching to Cloud Relay for room ${code}...`,
      );
    });
  }

  private startGuestRelay(code: string, statusMsg: string): void {
    if (this.role !== 'guest' || this.roomCode !== code) return;
    this.clearAllTimers();
    this.cleanupPeerAndRelay();

    this.guestUsingRelay = true;
    this.guestRelayConnected = false;
    this.guestWelcomeReceived = false;
    this.guestHelloAttempts = 0;
    this.guestTriedAltBroker = false;
    this.guestRelayClientId = randomRelayClientId('wgbg');
    this.transport = 'relay';
    this.setStatus('joining', statusMsg);

    const myTopic = `${RELAY_TOPIC_PREFIX}${code}/g/${this.guestRelayClientId}`;
    const allTopic = `${RELAY_TOPIC_PREFIX}${code}/all`;

    this.connectTimeout = window.setTimeout(() => {
      if (this.role === 'guest' && this.status === 'joining') {
        this.clearAllTimers();
        this.cleanupPeerAndRelay();
        this.setStatus(
          'error',
          `Room "${code}" did not respond. Make sure the Host still has room ${code} open on screen, then tap Join again.`,
        );
      }
    }, 14_000);

    const relay = new MqttWssRelay(this.guestRelayClientId, [myTopic, allTopic], {
      onReady: () => {
        if (this.relay !== relay) return;
        this.guestHelloAttempts = 0;
        if (!this.guestWelcomeReceived) {
          this.setStatus('joining', `Cloud Relay connected — joining room ${code}...`);
          this.startGuestHelloLoop();
        }
      },
      onMessage: (_topic, payloadText) => {
        if (this.relay !== relay) return;
        this.handleGuestRelayPayload(payloadText);
      },
      onDisconnected: () => {
        if (this.relay !== relay) return;
        if (this.guestRelayConnected && this.status === 'connected') {
          this.clearAllTimers();
          this.guestRelayConnected = false;
          this.cleanupPeerAndRelay();
          this.setStatus('disconnected', 'Cloud Relay connection dropped. Tap Join to reconnect.');
        }
      },
    });
    this.relay = relay;
    relay.connect();
  }

  private handleGuestRelayPayload(payloadText: string): void {
    let env: RelayEnvelope;
    try {
      env = JSON.parse(payloadText) as RelayEnvelope;
    } catch {
      return;
    }
    if (!env || env.from !== 'host' || !env.msg || typeof env.msg.type !== 'string') {
      return;
    }
    const msg = env.msg;
    this.guestLastHostSeen = performance.now();

    if (msg.type === 'relay_leave') {
      this.clearAllTimers();
      this.guestRelayConnected = false;
      this.cleanupPeerAndRelay();
      if (this.status === 'connected' || this.status === 'joining') {
        this.setStatus('disconnected', 'Host closed the room.');
      }
      return;
    }

    if (msg.type === 'room_full') {
      this.clearAllTimers();
      this.cleanupPeerAndRelay();
      this.setStatus(
        'error',
        `Room "${this.roomCode}" is full (${msg.maxPlayers}/${msg.maxPlayers} players).`,
      );
      return;
    }

    if (msg.type === 'ping') {
      this.send({ type: 'pong', sentAt: msg.sentAt });
      return;
    }
    if (msg.type === 'pong') {
      const rtt = Math.max(1, Math.round(performance.now() - msg.sentAt));
      this.pingMs = rtt;
      this.callbacks.onPingUpdate(rtt);
      return;
    }

    if (msg.type === 'room_welcome') {
      this.guestWelcomeReceived = true;
      this.clearHelloTimer();
      this.clearConnectTimeout();
      if (!this.guestRelayConnected) {
        this.guestRelayConnected = true;
        this.transport = 'relay';
        this.setStatus('connected', `Connected to room ${this.roomCode} (Cloud Relay)!`);
        this.startPingLoop();
        this.startGuestRelayHeartbeatCheck();
      }
    }

    this.callbacks.onMessage(msg, 'host');
  }

  private startGuestRelayHeartbeatCheck(): void {
    if (this.relaySweepTimer !== null) window.clearInterval(this.relaySweepTimer);
    this.guestLastHostSeen = performance.now();
    this.relaySweepTimer = window.setInterval(() => {
      if (this.role !== 'guest' || !this.guestUsingRelay || !this.guestRelayConnected) return;
      if (performance.now() - this.guestLastHostSeen > 15_000) {
        this.clearAllTimers();
        this.guestRelayConnected = false;
        this.cleanupPeerAndRelay();
        this.setStatus('disconnected', 'Lost contact with Host. Tap Join to reconnect.');
      }
    }, 3500);
  }

  private startGuestHelloLoop(): void {
    this.clearHelloTimer();
    const sendHello = () => {
      if (this.role !== 'guest' || this.guestWelcomeReceived) {
        this.clearHelloTimer();
        return;
      }
      if (this.guestUsingRelay) {
        if (
          !this.guestTriedAltBroker &&
          this.guestHelloAttempts >= 3 &&
          this.relay &&
          this.relay.getBrokerCount() > 1
        ) {
          this.guestTriedAltBroker = true;
          this.guestHelloAttempts = 0;
          this.clearHelloTimer();
          this.setStatus(
            'joining',
            `Checking backup Cloud Relay for room ${this.roomCode}...`,
          );
          this.relay.switchBroker();
          return;
        }
        this.guestHelloAttempts += 1;
        this.publishRelayToHost({ type: 'join_hello' });
      } else if (this.hostConn && this.hostConn.open) {
        try {
          this.hostConn.send({ type: 'join_hello' } satisfies NetMessage);
        } catch {
          // Ignore
        }
      }
    };
    sendHello();
    if (this.role === 'guest' && !this.guestWelcomeReceived) {
      this.helloTimer = window.setInterval(sendHello, 1100);
    }
  }

  private attachHostGuestConnection(conn: DataConnection): void {
    const peerId = conn.peer;

    // Clean up any stale pending attempt from the same peerId
    const prevPending = this.pendingGuestConns.get(peerId);
    if (prevPending) {
      window.clearTimeout(prevPending.timer);
      this.pendingGuestConns.delete(peerId);
      try {
        prevPending.conn.close();
      } catch {
        // Ignore
      }
    }

    const pendingTimer = window.setTimeout(() => {
      const entry = this.pendingGuestConns.get(peerId);
      if (entry && entry.conn === conn) {
        this.pendingGuestConns.delete(peerId);
        try {
          conn.close();
        } catch {
          // Ignore
        }
      }
    }, 12_000);
    this.pendingGuestConns.set(peerId, { conn, timer: pendingTimer });

    const clearPending = () => {
      const entry = this.pendingGuestConns.get(peerId);
      if (entry && entry.conn === conn) {
        window.clearTimeout(entry.timer);
        this.pendingGuestConns.delete(peerId);
      }
    };

    conn.on('iceStateChanged', (iceState) => {
      if (iceState === 'failed' || iceState === 'closed') {
        clearPending();
        handleClose();
      }
    });

    const handleHostMessage = (raw: unknown) => {
      if (this.guestConns.get(peerId) !== conn) return;
      if (!raw || typeof raw !== 'object' || !('type' in raw)) return;
      const msg = raw as NetMessage;
      if (msg.type === 'join_hello') {
        this.callbacks.onPeerConnected?.(peerId);
        return;
      }
      if (msg.type === 'ping') {
        this.sendTo(peerId, { type: 'pong', sentAt: msg.sentAt }, { unreliable: true });
        return;
      }
      if (msg.type === 'pong') {
        const rtt = Math.max(1, Math.round(performance.now() - msg.sentAt));
        this.guestPings.set(peerId, rtt);
        this.recomputeHostPing();
        return;
      }
      this.callbacks.onMessage(msg, peerId);
    };

    const closeGuestFastChannel = () => {
      const fast = this.guestFastConns.get(peerId);
      if (fast) {
        this.guestFastConns.delete(peerId);
        try {
          fast.onmessage = null;
          fast.onclose = null;
          fast.onerror = null;
          fast.close();
        } catch {
          // Ignore
        }
      }
    };

    conn.on('open', () => {
      clearPending();
      const alreadyHere = this.guestConns.has(peerId) || this.relayGuests.has(peerId);
      if (!alreadyHere && 1 + this.getOpenGuestCount() >= this.maxPlayers) {
        try {
          conn.send({ type: 'room_full', maxPlayers: this.maxPlayers } satisfies NetMessage);
        } catch {
          // Ignore
        }
        window.setTimeout(() => {
          try {
            conn.close();
          } catch {
            // Ignore
          }
        }, 200);
        return;
      }

      // Close any replaced previous open connection for the same peerId
      const oldConn = this.guestConns.get(peerId);
      if (oldConn && oldConn !== conn) {
        closeGuestFastChannel();
        try {
          oldConn.close();
        } catch {
          // Ignore
        }
      }

      this.guestConns.set(peerId, conn);
      this.openFastChannelForPeer(conn, peerId, handleHostMessage);
      this.clearConnectTimeout();
      this.clearReconnectTimer();
      this.updateHostTransportBadge();
      if (this.status !== 'connected') {
        this.setStatus('connected', `Connected in room ${this.roomCode}!`);
      }
      this.startPingLoop();
      this.callbacks.onPeerConnected?.(peerId);
    });

    conn.on('data', handleHostMessage);

    const handleClose = () => {
      clearPending();
      if (this.guestConns.get(peerId) !== conn) return;
      closeGuestFastChannel();
      this.guestConns.delete(peerId);
      this.guestPings.delete(peerId);
      this.recomputeHostPing();
      this.updateHostTransportBadge();
      this.callbacks.onPeerDisconnected?.(peerId);
      if (this.getOpenGuestCount() === 0) {
        this.stopPingLoop();
        if (this.status === 'connected') {
          this.setStatus(
            'waiting',
            `All other players left. Room ${this.roomCode} is still open for friends!`,
          );
        }
      }
    };

    conn.on('close', handleClose);
    conn.on('error', handleClose);
  }

  private openFastChannelForPeer(
    conn: DataConnection,
    peerId: string | null,
    onMessage: (raw: unknown) => void,
  ): void {
    try {
      const pc = (conn as unknown as { peerConnection?: RTCPeerConnection }).peerConnection;
      if (!pc || pc.signalingState === 'closed' || pc.connectionState === 'closed') return;
      const fast = pc.createDataChannel('wgb-fast', {
        negotiated: true,
        id: FAST_CHANNEL_ID,
        ordered: false,
        maxRetransmits: 0,
      });
      fast.onmessage = (ev) => {
        if (typeof ev.data !== 'string') return;
        try {
          onMessage(JSON.parse(ev.data));
        } catch {
          // Ignore malformed fast-channel packets
        }
      };
      fast.onclose = () => {
        if (peerId === null) {
          if (this.hostFastConn === fast) this.hostFastConn = null;
        } else if (this.guestFastConns.get(peerId) === fast) {
          this.guestFastConns.delete(peerId);
        }
      };
      fast.onerror = () => {
        // Fallback seamlessly to reliable DataConnection
      };
      if (peerId === null) {
        this.hostFastConn = fast;
      } else {
        this.guestFastConns.set(peerId, fast);
      }
    } catch {
      // Older browser or closed PeerConnection: fall back seamlessly to reliable DataConnection
    }
  }

  private attachGuestToHostConnection(conn: DataConnection): void {
    this.hostConn = conn;

    const handleGuestMessage = (raw: unknown) => {
      if (this.hostConn !== conn || this.guestUsingRelay) return;
      if (!raw || typeof raw !== 'object' || !('type' in raw)) return;
      const msg = raw as NetMessage;
      if (msg.type === 'ping') {
        this.send({ type: 'pong', sentAt: msg.sentAt }, { unreliable: true });
        return;
      }
      if (msg.type === 'pong') {
        const rtt = Math.max(1, Math.round(performance.now() - msg.sentAt));
        this.pingMs = rtt;
        this.callbacks.onPingUpdate(rtt);
        return;
      }
      if (msg.type === 'room_full') {
        this.clearAllTimers();
        this.cleanupPeerAndRelay();
        this.setStatus(
          'error',
          `Room "${this.roomCode}" is full (${msg.maxPlayers}/${msg.maxPlayers} players).`,
        );
        return;
      }
      if (msg.type === 'room_welcome') {
        this.guestWelcomeReceived = true;
        this.clearHelloTimer();
      }
      this.callbacks.onMessage(msg, 'host');
    };

    conn.on('iceStateChanged', (iceState) => {
      if (this.hostConn !== conn || this.guestUsingRelay) return;
      if (iceState === 'checking' && this.status === 'joining') {
        this.setStatus('joining', `Room ${this.roomCode} found — negotiating direct WebRTC link...`);
      } else if (iceState === 'failed' && this.status === 'joining') {
        this.startGuestRelay(
          this.roomCode,
          `Direct P2P blocked by firewall/NAT — switching to Cloud Relay...`,
        );
      }
    });

    conn.on('open', () => {
      if (this.hostConn !== conn || this.guestUsingRelay) return;
      this.clearConnectTimeout();
      this.clearReconnectTimer();
      this.transport = 'p2p';
      this.openFastChannelForPeer(conn, null, handleGuestMessage);
      this.setStatus('connected', `Connected to room ${this.roomCode}!`);
      this.startPingLoop();
      this.startGuestHelloLoop();
    });

    conn.on('data', handleGuestMessage);

    conn.on('close', () => {
      if (this.hostConn !== conn || this.guestUsingRelay) return;
      this.stopPingLoop();
      this.clearHelloTimer();
      this.hostConn = null;
      if (this.hostFastConn) {
        try {
          this.hostFastConn.close();
        } catch {
          // Ignore
        }
        this.hostFastConn = null;
      }
      if (this.status === 'joining') {
        this.startGuestRelay(this.roomCode, `Switching to Cloud Relay for room ${this.roomCode}...`);
      } else if (this.status === 'connected') {
        this.clearAllTimers();
        this.cleanupPeerAndRelay();
        this.setStatus('disconnected', 'Host closed the room or disconnected.');
      }
    });

    conn.on('error', () => {
      if (this.hostConn !== conn || this.guestUsingRelay) return;
      if (this.status === 'joining') {
        this.startGuestRelay(this.roomCode, `Switching to Cloud Relay for room ${this.roomCode}...`);
      } else if (this.status === 'connected') {
        this.clearAllTimers();
        this.cleanupPeerAndRelay();
        this.setStatus('disconnected', 'Connection interrupted.');
      }
    });
  }

  private publishRelayToHost(msg: NetMessage): void {
    if (!this.relay || !this.roomCode || !this.guestRelayClientId) return;
    const topic = `${RELAY_TOPIC_PREFIX}${this.roomCode}/tohost`;
    const env: RelayEnvelope = { from: this.guestRelayClientId, msg };
    this.relay.publish(topic, JSON.stringify(env));
  }

  private publishRelayToGuest(peerId: string, msg: NetMessage): void {
    if (!this.relay || !this.roomCode) return;
    const topic = `${RELAY_TOPIC_PREFIX}${this.roomCode}/g/${peerId}`;
    const env: RelayEnvelope = { from: 'host', msg };
    this.relay.publish(topic, JSON.stringify(env));
  }

  private publishRelayBroadcast(msg: NetMessage): void {
    if (!this.relay || !this.roomCode) return;
    const topic = `${RELAY_TOPIC_PREFIX}${this.roomCode}/all`;
    const env: RelayEnvelope = { from: 'host', msg };
    this.relay.publish(topic, JSON.stringify(env));
  }

  private recomputeHostPing(): void {
    if (this.guestPings.size === 0) {
      this.pingMs = null;
      return;
    }
    let sum = 0;
    for (const v of this.guestPings.values()) sum += v;
    const avg = Math.max(1, Math.round(sum / this.guestPings.size));
    this.pingMs = avg;
    this.callbacks.onPingUpdate(avg);
  }

  private sendOverWebRtc(
    conn: DataConnection,
    fast: RTCDataChannel | undefined | null,
    msg: NetMessage,
    encodedFastJson: string | null,
    opts?: SendOptions,
  ): void {
    if (opts?.unreliable && fast && fast.readyState === 'open') {
      if (opts.droppable && fast.bufferedAmount > MAX_DROPPABLE_BUFFER_BYTES) {
        return;
      }
      try {
        fast.send(encodedFastJson ?? JSON.stringify(msg));
        return;
      } catch {
        // Fall through to reliable channel
      }
    }
    if (!conn.open) return;
    if (opts?.droppable) {
      const dc = (conn as unknown as { dataChannel?: RTCDataChannel }).dataChannel;
      if (dc && dc.bufferedAmount > MAX_DROPPABLE_BUFFER_BYTES) {
        return;
      }
    }
    try {
      conn.send(msg);
    } catch {
      // Ignore transient send errors while closing
    }
  }

  /** Host broadcasts to all connected guests (WebRTC + Cloud Relay); Guest sends to Host. */
  public send(msg: NetMessage, opts?: SendOptions): void {
    if (this.role === 'host') {
      let encodedFastJson: string | null = null;
      if (opts?.unreliable && this.guestFastConns.size > 0) {
        encodedFastJson = JSON.stringify(msg);
      }
      for (const [peerId, conn] of this.guestConns.entries()) {
        this.sendOverWebRtc(conn, this.guestFastConns.get(peerId), msg, encodedFastJson, opts);
      }
      if (this.relayGuests.size > 0 && this.relay?.isReady()) {
        if (!opts?.droppable || this.relay.getBufferedAmount() <= MAX_DROPPABLE_BUFFER_BYTES) {
          this.publishRelayBroadcast(msg);
        }
      }
      return;
    }
    if (this.guestUsingRelay) {
      if (this.guestRelayConnected && this.relay?.isReady()) {
        if (!opts?.droppable || this.relay.getBufferedAmount() <= MAX_DROPPABLE_BUFFER_BYTES) {
          this.publishRelayToHost(msg);
        }
      }
      return;
    }
    if (!this.hostConn) return;
    this.sendOverWebRtc(this.hostConn, this.hostFastConn, msg, null, opts);
  }

  /** Host unicasts to a specific guest peerId (auto-routed over WebRTC or Cloud Relay). */
  public sendTo(peerId: string, msg: NetMessage, opts?: SendOptions): void {
    if (this.role !== 'host') return;
    if (this.relayGuests.has(peerId)) {
      if (this.relay?.isReady()) {
        if (!opts?.droppable || this.relay.getBufferedAmount() <= MAX_DROPPABLE_BUFFER_BYTES) {
          this.publishRelayToGuest(peerId, msg);
        }
      }
      return;
    }
    const conn = this.guestConns.get(peerId);
    if (!conn) return;
    this.sendOverWebRtc(conn, this.guestFastConns.get(peerId), msg, null, opts);
  }

  public disconnect(notifyIdle = true): void {
    if (this.relay && this.relay.isReady() && this.roomCode) {
      if (this.role === 'host' && this.relayGuests.size > 0) {
        this.publishRelayBroadcast({ type: 'relay_leave' });
      } else if (this.role === 'guest' && this.guestUsingRelay && this.guestRelayConnected) {
        this.publishRelayToHost({ type: 'relay_leave' });
      }
    }
    this.clearAllTimers();
    this.cleanupPeerAndRelay();
    this.role = null;
    this.roomCode = '';
    this.pingMs = null;
    this.transport = null;
    this.hostReconnectAttempts = 0;
    this.hostRoomOpened = false;
    this.hostUsedCustomCode = false;
    this.hostPeerOpen = false;
    this.hostRelayOpen = false;
    this.guestRelayConnected = false;
    this.guestUsingRelay = false;
    this.guestWelcomeReceived = false;
    this.guestHelloAttempts = 0;
    this.guestTriedAltBroker = false;
    if (notifyIdle) {
      this.setStatus('idle', '');
    }
  }

  private cleanupPeerAndRelay(): void {
    for (const entry of this.pendingGuestConns.values()) {
      window.clearTimeout(entry.timer);
      try {
        entry.conn.close();
      } catch {
        // Ignore
      }
    }
    this.pendingGuestConns.clear();

    if (this.hostFastConn) {
      const f = this.hostFastConn;
      this.hostFastConn = null;
      try {
        f.onmessage = null;
        f.onclose = null;
        f.onerror = null;
        f.close();
      } catch {
        // Ignore
      }
    }
    if (this.hostConn) {
      const c = this.hostConn;
      this.hostConn = null;
      try {
        c.close();
      } catch {
        // Ignore
      }
    }
    for (const f of this.guestFastConns.values()) {
      try {
        f.onmessage = null;
        f.onclose = null;
        f.onerror = null;
        f.close();
      } catch {
        // Ignore
      }
    }
    this.guestFastConns.clear();
    for (const c of this.guestConns.values()) {
      try {
        c.close();
      } catch {
        // Ignore
      }
    }
    this.guestConns.clear();
    this.relayGuests.clear();
    this.guestPings.clear();

    if (this.peer) {
      const p = this.peer;
      this.peer = null;
      try {
        p.destroy();
      } catch {
        // Ignore
      }
    }
    if (this.relay) {
      const r = this.relay;
      this.relay = null;
      r.close();
    }
  }

  private startPingLoop(): void {
    this.stopPingLoop();
    const interval = this.guestUsingRelay || this.relayGuests.size > 0 ? 2000 : 1500;
    this.send({ type: 'ping', sentAt: performance.now() }, { unreliable: true, droppable: true });
    this.pingTimer = window.setInterval(() => {
      if (this.isConnected()) {
        this.send({ type: 'ping', sentAt: performance.now() }, { unreliable: true, droppable: true });
      }
    }, interval);
  }

  private stopPingLoop(): void {
    if (this.pingTimer !== null) {
      window.clearInterval(this.pingTimer);
      this.pingTimer = null;
    }
  }

  private clearConnectTimeout(): void {
    if (this.connectTimeout !== null) {
      window.clearTimeout(this.connectTimeout);
      this.connectTimeout = null;
    }
  }

  private clearReconnectTimer(): void {
    if (this.reconnectTimer !== null) {
      window.clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
  }

  private clearHelloTimer(): void {
    if (this.helloTimer !== null) {
      window.clearInterval(this.helloTimer);
      this.helloTimer = null;
    }
  }

  private clearRelaySweepTimer(): void {
    if (this.relaySweepTimer !== null) {
      window.clearInterval(this.relaySweepTimer);
      this.relaySweepTimer = null;
    }
  }

  private clearAllTimers(): void {
    this.clearConnectTimeout();
    this.clearReconnectTimer();
    this.clearHelloTimer();
    this.clearRelaySweepTimer();
    this.stopPingLoop();
  }

  private setStatus(status: NetStatus, detail = ''): void {
    this.status = status;
    this.statusDetail = detail;
    this.callbacks.onStatusChange(status, detail);
  }

  private formatPeerError(type: string, fallback: string): string {
    switch (type) {
      case 'peer-unavailable':
        return `Room "${this.roomCode}" was not found. Make sure the Host still has the room open!`;
      case 'network':
      case 'server-error':
      case 'socket-error':
        return 'Could not reach the online server. Check your internet/VPN and retry.';
      case 'unavailable-id':
        return 'Room code already in use. Try creating a new room.';
      default:
        return fallback || 'Could not establish online connection.';
    }
  }
}
