import Peer, { type DataConnection, type PeerOptions } from 'peerjs';
import type { SfxEvent } from './audio';
import type { ArenaId, BotId, MatchState } from './types';

export type NetRole = 'host' | 'guest';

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

export type NetMessage =
  | { type: 'ping'; sentAt: number }
  | { type: 'pong'; sentAt: number }
  | { type: 'room_welcome'; yourPlayerId: string; room: OnlineRoomState }
  | { type: 'request_welcome' }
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
      jab: boolean;
      hook: boolean;
      cross: boolean;
      sweep: boolean;
      uppercut: boolean;
      hammer: boolean;
      dodge: boolean;
      blockHeld: boolean;
    }
  | { type: 'state_sync'; state: MatchState; sfx: SfxEvent[]; seq: number }
  | { type: 'rematch_vote'; ready: boolean }
  | { type: 'return_select'; room: OnlineRoomState };

const ROOM_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const PEER_PREFIX = 'wgb-v1-';

export function generateRoomCode(length = 4): string {
  let out = '';
  for (let i = 0; i < length; i++) {
    out += ROOM_ALPHABET[Math.floor(Math.random() * ROOM_ALPHABET.length)];
  }
  return out;
}

export function normalizeRoomCode(raw: string): string {
  return raw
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

  // Use reliable Google + Cloudflare STUN servers.
  // PeerJS's built-in us-0/eu-0.turn.peerjs.com domains no longer resolve in DNS,
  // so omitting them avoids 12 guaranteed ICE DNS lookup errors (code 701) per connection.
  return {
    pingInterval: 5000,
    config: {
      iceServers: [
        { urls: 'stun:stun.l.google.com:19302' },
        { urls: 'stun:stun1.l.google.com:19302' },
        { urls: 'stun:stun.cloudflare.com:3478' },
      ],
    },
  };
}

export interface OnlineNetCallbacks {
  onStatusChange: (status: NetStatus, detail?: string) => void;
  onMessage: (msg: NetMessage, fromPeerId: string) => void;
  onPingUpdate: (pingMs: number) => void;
  onPeerConnected?: (peerId: string) => void;
  onPeerDisconnected?: (peerId: string) => void;
}

const HOST_PENDING_TIMEOUT_MS = 25_000;
const GUEST_CONNECT_TIMEOUT_MS = 22_000;
const GUEST_RETRY_CONNECT_TIMEOUT_MS = 18_000;
const MAX_HOST_RECONNECT_ATTEMPTS = 5;
const MAX_GUEST_UNAVAILABLE_RETRIES = 3;

export class OnlineNetClient {
  private peer: Peer | null = null;
  // Host holds 0..(maxPlayers-1) OPEN guest connections; pending handshakes are tracked separately
  // so failed/aborted joins cannot leak slots or trigger false "room full" / "player left" events.
  private hostConn: DataConnection | null = null;
  private guestConns = new Map<string, DataConnection>();
  private pendingGuestConns = new Map<string, { conn: DataConnection; timer: number }>();
  private guestPings = new Map<string, number>();
  private callbacks: OnlineNetCallbacks;

  public role: NetRole | null = null;
  public roomCode = '';
  public maxPlayers: OnlineMaxPlayers = 4;
  public status: NetStatus = 'idle';
  public statusDetail = '';
  public pingMs: number | null = null;

  private pingTimer: number | null = null;
  private connectTimeout: number | null = null;
  private reconnectTimer: number | null = null;
  private guestRetryTimer: number | null = null;
  private idRetries = 0;
  private hostReconnectAttempts = 0;
  private hostRoomOpened = false;
  private hostUsedCustomCode = false;
  private guestJoinRetries = 0;
  private joinStage: 'signaling' | 'offering' | 'ice' | 'open' = 'signaling';

  constructor(callbacks: OnlineNetCallbacks) {
    this.callbacks = callbacks;
    document.addEventListener('visibilitychange', this.handleVisibilityChange);
    window.addEventListener('online', this.handleNetworkOnline);
  }

  private reviveHostSignaling(): void {
    if (this.role !== 'host' || !this.roomCode) return;

    // On iOS/Android, switching apps to text an invite link suspends WebSockets.
    // Reset retry budget on foreground/network return so friends (P2/P3/P4) can still join!
    this.hostReconnectAttempts = 0;

    if (this.peer && !this.peer.destroyed) {
      if (this.peer.disconnected && this.getOpenGuestCount() + 1 < this.maxPlayers) {
        this.clearReconnectTimer();
        if (this.getOpenGuestCount() === 0) {
          this.setStatus('waiting', `Reconnecting room ${this.roomCode}...`);
        }
        try {
          this.peer.reconnect();
        } catch {
          if (this.getOpenGuestCount() === 0) {
            this.startHostPeer(this.roomCode);
          }
        }
      }
    } else if (
      this.getOpenGuestCount() === 0 &&
      (this.status === 'waiting' || this.status === 'disconnected')
    ) {
      this.startHostPeer(this.roomCode);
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
    let count = 0;
    for (const c of this.guestConns.values()) {
      if (c.open) count += 1;
    }
    return count;
  }

  public getConnectedPeerIds(): string[] {
    const ids: string[] = [];
    for (const [id, c] of this.guestConns.entries()) {
      if (c.open) ids.push(id);
    }
    return ids;
  }

  public isConnected(): boolean {
    if (this.role === 'host') {
      return this.status === 'connected' && this.getOpenGuestCount() > 0;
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
    this.hostUsedCustomCode = Boolean(customCode);
    this.startHostPeer(customCode ? normalizeRoomCode(customCode) : generateRoomCode());
  }

  private rejectIncomingRoomFull(incoming: DataConnection): void {
    let closed = false;
    const closeNow = () => {
      if (closed) return;
      closed = true;
      window.clearTimeout(fallbackTimer);
      try {
        incoming.close();
      } catch {
        // Ignore
      }
    };
    const fallbackTimer = window.setTimeout(closeNow, 15_000);
    incoming.on('open', () => {
      try {
        incoming.send({ type: 'room_full', maxPlayers: this.maxPlayers } satisfies NetMessage);
      } catch {
        // Ignore
      }
      window.setTimeout(closeNow, 150);
    });
    incoming.on('error', closeNow);
    incoming.on('close', () => window.clearTimeout(fallbackTimer));
  }

  private getHostReadyDetail(code: string): string {
    return `Room ${code} ready (1/${this.maxPlayers} players)! Share the code or invite link with friends.`;
  }

  private startHostPeer(code: string): void {
    this.clearConnectTimeout();
    this.clearReconnectTimer();
    this.cleanupPeer();
    this.roomCode = code;
    this.setStatus('creating', `Opening ${this.maxPlayers}P room ${code} on signaling server...`);

    const peer = new Peer(`${PEER_PREFIX}${code}`, getPeerOptions());
    this.peer = peer;

    this.connectTimeout = window.setTimeout(() => {
      if (this.peer === peer && this.status === 'creating') {
        this.setStatus(
          'error',
          'Timed out reaching signaling server (0.peerjs.com). Check your connection or try again.',
        );
        this.cleanupPeer();
      }
    }, 15_000);

    peer.on('open', () => {
      if (this.peer !== peer) return;
      this.clearConnectTimeout();
      this.clearReconnectTimer();
      this.hostReconnectAttempts = 0;
      this.hostRoomOpened = true;
      // peer.reconnect() emits 'open' again; never downgrade an active connected match back to 'waiting'!
      if (this.getOpenGuestCount() > 0) {
        if (this.status !== 'connected') {
          this.setStatus('connected', `Connected in room ${this.roomCode}!`);
        }
        return;
      }
      this.setStatus('waiting', this.getHostReadyDetail(code));
    });

    peer.on('connection', (incoming) => {
      if (this.peer !== peer) return;
      const openSlotsUsed = 1 + this.getOpenGuestCount();
      if (openSlotsUsed >= this.maxPlayers) {
        this.rejectIncomingRoomFull(incoming);
        return;
      }
      if (!this.isConnected()) {
        this.setStatus('waiting', `Player joining room ${code}... establishing WebRTC link...`);
      }
      this.attachHostGuestConnection(incoming, peer);
    });

    peer.on('error', (err) => {
      if (this.peer !== peer) return;
      if (
        err.type === 'unavailable-id' &&
        !this.hostRoomOpened &&
        !this.hostUsedCustomCode &&
        this.idRetries < 4
      ) {
        this.idRetries += 1;
        this.clearConnectTimeout();
        peer.destroy();
        this.startHostPeer(generateRoomCode());
        return;
      }
      // Never interrupt an active match over a signaling error
      if (this.getOpenGuestCount() > 0) return;

      // PeerJS emits 'network' (or socket/server errors when _lastServerId is set) immediately
      // BEFORE emitting 'disconnected'. Keep status as 'waiting' so peer.on('disconnected')
      // runs the auto-reconnect loop instead of wiping the room code off-screen.
      if (
        this.hostRoomOpened &&
        this.status === 'waiting' &&
        !peer.destroyed &&
        (err.type === 'network' || err.type === 'server-error' || err.type === 'socket-error')
      ) {
        return;
      }

      this.clearConnectTimeout();
      this.clearReconnectTimer();
      this.cleanupPeer();
      this.setStatus('error', this.formatPeerError(err.type, err.message));
    });

    peer.on('disconnected', () => {
      if (this.peer !== peer || peer.destroyed) return;

      // Keep signaling alive with backoff while open slots remain so P3/P4 can join,
      // without interrupting active WebRTC matches.
      if (this.getOpenGuestCount() > 0) {
        if (
          this.getOpenGuestCount() + 1 < this.maxPlayers &&
          this.hostReconnectAttempts < MAX_HOST_RECONNECT_ATTEMPTS
        ) {
          this.hostReconnectAttempts += 1;
          const delay = Math.min(8000, 1000 * this.hostReconnectAttempts);
          this.clearReconnectTimer();
          this.reconnectTimer = window.setTimeout(() => {
            this.reconnectTimer = null;
            if (
              this.peer === peer &&
              !peer.destroyed &&
              peer.disconnected &&
              this.getOpenGuestCount() + 1 < this.maxPlayers
            ) {
              try {
                peer.reconnect();
              } catch {
                // Keep active P2P connections intact even if signaling fails
              }
            }
          }, delay);
        }
        return;
      }

      if (this.status === 'waiting') {
        if (this.hostReconnectAttempts < MAX_HOST_RECONNECT_ATTEMPTS) {
          this.hostReconnectAttempts += 1;
          const delay = Math.min(5000, 1000 * this.hostReconnectAttempts);
          this.setStatus(
            'waiting',
            `Room ${code} reconnecting to signaling (${this.hostReconnectAttempts}/${MAX_HOST_RECONNECT_ATTEMPTS})...`,
          );
          this.clearReconnectTimer();
          this.reconnectTimer = window.setTimeout(() => {
            this.reconnectTimer = null;
            if (
              this.peer === peer &&
              !peer.destroyed &&
              peer.disconnected &&
              this.getOpenGuestCount() === 0
            ) {
              try {
                peer.reconnect();
              } catch {
                this.setStatus(
                  'disconnected',
                  `Room ${code} lost signaling. Tap "Create Online Room" to open a new room.`,
                );
              }
            }
          }, delay);
        } else {
          this.setStatus(
            'disconnected',
            `Room ${code} paused while tab was inactive. Return to tab or tap "Create Online Room" to retry.`,
          );
        }
      }
    });
  }

  public joinRoom(rawCode: string): void {
    const code = normalizeRoomCode(rawCode);
    if (code.length < 3) {
      this.setStatus('error', 'Enter a valid 4-character room code.');
      return;
    }

    this.disconnect(false);
    this.role = 'guest';
    this.roomCode = code;
    this.guestJoinRetries = 0;
    this.joinStage = 'signaling';
    this.setStatus('joining', `Connecting to signaling server for room ${code}...`);

    const peer = new Peer(getPeerOptions());
    this.peer = peer;

    const armGuestTimeout = (timeoutMs: number) => {
      this.clearConnectTimeout();
      this.connectTimeout = window.setTimeout(() => {
        if (this.peer === peer && this.status === 'joining') {
          const msg =
            this.joinStage === 'signaling'
              ? 'Timed out reaching signaling server (0.peerjs.com). Check your internet/VPN and retry.'
              : this.joinStage === 'offering'
                ? `Room "${code}" did not respond. Make sure the Host still has the room open on screen!`
                : `Room "${code}" found, but direct WebRTC connection timed out (carrier NAT or strict firewall). Try Wi-Fi or tap Join again.`;
          this.setStatus('error', msg);
          this.cleanupPeer();
        }
      }, timeoutMs);
    };

    const dialHost = () => {
      if (this.peer !== peer || peer.destroyed || this.status !== 'joining') return;
      this.closeHostConnSilently();
      this.joinStage = 'offering';
      const retryNote =
        this.guestJoinRetries > 0
          ? ` (retry ${this.guestJoinRetries}/${MAX_GUEST_UNAVAILABLE_RETRIES})`
          : '';
      this.setStatus('joining', `Signaling ready — reaching room ${code}${retryNote}...`);
      armGuestTimeout(
        this.guestJoinRetries > 0 ? GUEST_RETRY_CONNECT_TIMEOUT_MS : GUEST_CONNECT_TIMEOUT_MS,
      );
      const conn = peer.connect(`${PEER_PREFIX}${code}`, {
        reliable: true,
        serialization: 'binary',
      });
      this.attachGuestToHostConnection(conn);
    };

    armGuestTimeout(GUEST_CONNECT_TIMEOUT_MS);

    peer.on('open', () => {
      if (this.peer !== peer || this.status !== 'joining') return;
      dialHost();
    });

    peer.on('error', (err) => {
      if (this.peer !== peer) return;
      if (this.isConnected()) return;

      // Transient peer-unavailable is common when the Host just switched back from texting the invite link.
      // Automatically retry a few times on the existing signaling socket before surfacing an error.
      if (
        err.type === 'peer-unavailable' &&
        this.status === 'joining' &&
        !peer.destroyed &&
        this.guestJoinRetries < MAX_GUEST_UNAVAILABLE_RETRIES
      ) {
        this.guestJoinRetries += 1;
        this.closeHostConnSilently();
        this.clearConnectTimeout();
        this.clearGuestRetryTimer();
        const delay = 1500 + (this.guestJoinRetries - 1) * 1000;
        this.setStatus(
          'joining',
          `Waiting for room ${code} to respond (retry ${this.guestJoinRetries}/${MAX_GUEST_UNAVAILABLE_RETRIES})...`,
        );
        this.guestRetryTimer = window.setTimeout(() => {
          this.guestRetryTimer = null;
          if (this.peer !== peer || peer.destroyed || this.status !== 'joining') return;
          if (peer.disconnected) {
            try {
              peer.reconnect();
            } catch {
              this.cleanupPeer();
              this.setStatus('error', this.formatPeerError(err.type, err.message));
            }
          } else {
            dialHost();
          }
        }, delay);
        return;
      }

      this.clearConnectTimeout();
      this.clearGuestRetryTimer();
      this.cleanupPeer();
      this.setStatus('error', this.formatPeerError(err.type, err.message));
    });
  }

  private closeHostConnSilently(): void {
    if (!this.hostConn) return;
    const prev = this.hostConn;
    this.hostConn = null;
    try {
      prev.close();
    } catch {
      // Ignore
    }
  }

  private attachHostGuestConnection(conn: DataConnection, ownerPeer: Peer): void {
    const peerId = conn.peer;
    const pendingKey = conn.connectionId || peerId;

    const removePending = () => {
      const entry = this.pendingGuestConns.get(pendingKey);
      if (entry && entry.conn === conn) {
        window.clearTimeout(entry.timer);
        this.pendingGuestConns.delete(pendingKey);
        return true;
      }
      return false;
    };

    const failPending = () => {
      if (!removePending()) return;
      try {
        conn.close();
      } catch {
        // Ignore
      }
      if (
        this.peer === ownerPeer &&
        this.getOpenGuestCount() === 0 &&
        this.pendingGuestConns.size === 0 &&
        this.status === 'waiting'
      ) {
        this.setStatus('waiting', this.getHostReadyDetail(this.roomCode));
      }
    };

    const handshakeTimer = window.setTimeout(failPending, HOST_PENDING_TIMEOUT_MS);
    this.pendingGuestConns.set(pendingKey, { conn, timer: handshakeTimer });

    const handleOpenClose = () => {
      if (this.guestConns.get(peerId) !== conn) return;
      this.guestConns.delete(peerId);
      this.guestPings.delete(peerId);
      this.recomputeHostPing();
      this.callbacks.onPeerDisconnected?.(peerId);
      if (this.getOpenGuestCount() === 0) {
        this.stopPingLoop();
        if (this.status === 'connected') {
          this.setStatus(
            'waiting',
            `All other players left. Room ${this.roomCode} is still open for friends!`,
          );
        }
        // Revive signaling if it dropped while the room was full/connected
        if (
          this.peer === ownerPeer &&
          !ownerPeer.destroyed &&
          ownerPeer.disconnected &&
          this.reconnectTimer === null
        ) {
          this.hostReconnectAttempts = 0;
          try {
            ownerPeer.reconnect();
          } catch {
            // Ignore
          }
        }
      }
    };

    conn.on('iceStateChanged', (iceState) => {
      if (iceState === 'failed' || iceState === 'closed') {
        if (this.guestConns.get(peerId) === conn) {
          handleOpenClose();
        } else {
          failPending();
        }
      }
    });

    conn.on('open', () => {
      removePending();
      if (this.peer !== ownerPeer) {
        try {
          conn.close();
        } catch {
          // Ignore
        }
        return;
      }

      // Re-check room capacity on open in case two guests handshaked simultaneously for the last slot
      if (!this.guestConns.has(peerId) && 1 + this.getOpenGuestCount() >= this.maxPlayers) {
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
        }, 150);
        return;
      }

      const existing = this.guestConns.get(peerId);
      if (existing && existing !== conn) {
        this.guestConns.delete(peerId);
        try {
          existing.close();
        } catch {
          // Ignore
        }
      }

      this.guestConns.set(peerId, conn);
      this.clearConnectTimeout();
      this.clearReconnectTimer();
      const wasConnected = this.status === 'connected';
      if (!wasConnected) {
        this.setStatus('connected', `Connected in room ${this.roomCode}!`);
      }
      this.startPingLoop();
      this.callbacks.onPeerConnected?.(peerId);
    });

    conn.on('data', (raw) => {
      if (this.guestConns.get(peerId) !== conn) return;
      if (!raw || typeof raw !== 'object' || !('type' in raw)) return;
      const msg = raw as NetMessage;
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
    });

    const handleCloseOrError = () => {
      if (this.guestConns.get(peerId) === conn) {
        handleOpenClose();
      } else {
        failPending();
      }
    };

    conn.on('close', handleCloseOrError);
    conn.on('error', handleCloseOrError);
  }

  private attachGuestToHostConnection(conn: DataConnection): void {
    this.hostConn = conn;

    conn.on('iceStateChanged', (iceState) => {
      if (this.hostConn !== conn) return;
      if (iceState === 'checking' && this.status === 'joining') {
        this.joinStage = 'ice';
        this.setStatus('joining', `Room ${this.roomCode} found — negotiating WebRTC link...`);
      } else if (iceState === 'failed') {
        this.clearConnectTimeout();
        this.clearGuestRetryTimer();
        this.stopPingLoop();
        const wasJoining = this.status === 'joining';
        this.cleanupPeer();
        if (wasJoining) {
          this.setStatus(
            'error',
            `Room "${this.roomCode}" found, but direct WebRTC connection failed (strict firewall or carrier NAT). Try Wi-Fi or retry.`,
          );
        } else if (this.status === 'connected') {
          this.setStatus('disconnected', 'WebRTC connection dropped. Tap Join to reconnect.');
        }
      }
    });

    conn.on('open', () => {
      if (this.hostConn !== conn) return;
      this.joinStage = 'open';
      this.guestJoinRetries = 0;
      this.clearConnectTimeout();
      this.clearReconnectTimer();
      this.clearGuestRetryTimer();
      this.setStatus('connected', `Connected to room ${this.roomCode}!`);
      this.startPingLoop();
    });

    conn.on('data', (raw) => {
      if (this.hostConn !== conn) return;
      if (!raw || typeof raw !== 'object' || !('type' in raw)) return;
      const msg = raw as NetMessage;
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
      if (msg.type === 'room_full') {
        this.clearConnectTimeout();
        this.clearGuestRetryTimer();
        this.cleanupPeer();
        this.setStatus(
          'error',
          `Room "${this.roomCode}" is full (${msg.maxPlayers}/${msg.maxPlayers} players).`,
        );
        return;
      }
      this.callbacks.onMessage(msg, 'host');
    });

    conn.on('close', () => {
      if (this.hostConn !== conn) return;
      this.clearConnectTimeout();
      this.clearGuestRetryTimer();
      this.stopPingLoop();
      this.hostConn = null;
      if (this.status === 'connected' || this.status === 'joining') {
        this.cleanupPeer();
        this.setStatus('disconnected', 'Host closed the room or disconnected.');
      }
    });

    conn.on('error', (err) => {
      if (this.hostConn !== conn) return;
      this.clearConnectTimeout();
      this.clearGuestRetryTimer();
      this.stopPingLoop();
      const wasJoining = this.status === 'joining';
      this.cleanupPeer();
      if (err.type === 'negotiation-failed' || wasJoining) {
        this.setStatus(
          'error',
          `Room "${this.roomCode}" found, but direct WebRTC connection failed (strict firewall or carrier NAT). Try Wi-Fi or retry.`,
        );
        return;
      }
      this.setStatus('error', `Connection error: ${err.message || 'WebRTC channel closed.'}`);
    });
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

  /** Host broadcasts to all connected guests; Guest sends to Host. */
  public send(msg: NetMessage): void {
    if (this.role === 'host') {
      for (const conn of this.guestConns.values()) {
        if (!conn.open) continue;
        try {
          conn.send(msg);
        } catch {
          // Ignore transient send errors while closing
        }
      }
      return;
    }
    if (!this.hostConn || !this.hostConn.open) return;
    try {
      this.hostConn.send(msg);
    } catch {
      // Ignore transient send errors while closing
    }
  }

  /** Host unicasts to a specific guest peerId. */
  public sendTo(peerId: string, msg: NetMessage): void {
    if (this.role !== 'host') return;
    const conn = this.guestConns.get(peerId);
    if (!conn || !conn.open) return;
    try {
      conn.send(msg);
    } catch {
      // Ignore transient send errors
    }
  }

  public disconnect(notifyIdle = true): void {
    this.clearConnectTimeout();
    this.clearReconnectTimer();
    this.clearGuestRetryTimer();
    this.stopPingLoop();
    this.cleanupPeer();
    this.role = null;
    this.roomCode = '';
    this.pingMs = null;
    this.hostReconnectAttempts = 0;
    this.hostRoomOpened = false;
    this.hostUsedCustomCode = false;
    this.guestJoinRetries = 0;
    if (notifyIdle) {
      this.setStatus('idle', '');
    }
  }

  private cleanupPeer(): void {
    this.closeHostConnSilently();
    for (const entry of this.pendingGuestConns.values()) {
      window.clearTimeout(entry.timer);
      try {
        entry.conn.close();
      } catch {
        // Ignore
      }
    }
    this.pendingGuestConns.clear();
    for (const c of this.guestConns.values()) {
      try {
        c.close();
      } catch {
        // Ignore
      }
    }
    this.guestConns.clear();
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
  }

  private startPingLoop(): void {
    this.stopPingLoop();
    this.send({ type: 'ping', sentAt: performance.now() });
    this.pingTimer = window.setInterval(() => {
      if (this.isConnected()) {
        this.send({ type: 'ping', sentAt: performance.now() });
      }
    }, 1500);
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

  private clearGuestRetryTimer(): void {
    if (this.guestRetryTimer !== null) {
      window.clearTimeout(this.guestRetryTimer);
      this.guestRetryTimer = null;
    }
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
        return 'Could not reach the WebRTC signaling server (0.peerjs.com). Check your internet/VPN.';
      case 'unavailable-id':
        return 'Room code already in use. Try creating a new room.';
      default:
        return fallback || 'Could not establish peer-to-peer connection.';
    }
  }
}
