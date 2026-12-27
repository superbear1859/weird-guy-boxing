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

  // Keep Google + Cloudflare STUN AND PeerJS's US/EU TURN relays (UDP + TCP).
  // Passing custom iceServers without TURN replaces PeerJS defaults and breaks
  // cellular 4G/5G carrier-grade NAT and strict symmetric firewalls!
  return {
    pingInterval: 5000,
    config: {
      iceServers: [
        { urls: 'stun:stun.l.google.com:19302' },
        { urls: 'stun:stun1.l.google.com:19302' },
        { urls: 'stun:stun.cloudflare.com:3478' },
        {
          urls: [
            'turn:us-0.turn.peerjs.com:3478',
            'turn:us-0.turn.peerjs.com:3478?transport=tcp',
            'turn:eu-0.turn.peerjs.com:3478',
            'turn:eu-0.turn.peerjs.com:3478?transport=tcp',
          ],
          username: 'peerjs',
          credential: 'peerjsp',
        },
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

export class OnlineNetClient {
  private peer: Peer | null = null;
  // Host holds 0..(maxPlayers-1) guest connections; Guest holds its 1 host connection
  private hostConn: DataConnection | null = null;
  private guestConns = new Map<string, DataConnection>();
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
  private idRetries = 0;
  private hostReconnectAttempts = 0;
  private joinStage: 'signaling' | 'offering' | 'ice' | 'open' = 'signaling';

  constructor(callbacks: OnlineNetCallbacks) {
    this.callbacks = callbacks;
    document.addEventListener('visibilitychange', this.handleVisibilityChange);
  }

  private handleVisibilityChange = (): void => {
    if (document.visibilityState !== 'visible') return;
    if (this.role !== 'host' || !this.roomCode) return;

    // On iOS/Android, switching apps to text an invite link suspends WebSockets.
    // Revive signaling so additional friends (P2/P3/P4) can still join the room!
    if (this.peer && !this.peer.destroyed) {
      if (this.peer.disconnected && this.getOpenGuestCount() + 1 < this.maxPlayers) {
        if (!this.isConnected()) {
          this.setStatus('waiting', `Reconnecting room ${this.roomCode}...`);
        }
        try {
          this.peer.reconnect();
        } catch {
          if (!this.isConnected()) {
            this.startHostPeer(this.roomCode);
          }
        }
      }
    } else if (!this.isConnected() && (this.status === 'waiting' || this.status === 'disconnected')) {
      this.startHostPeer(this.roomCode);
    }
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
    this.startHostPeer(customCode ? normalizeRoomCode(customCode) : generateRoomCode());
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
      this.setStatus(
        'waiting',
        `Room ${code} ready (1/${this.maxPlayers} players)! Share the code or invite link with friends.`,
      );
    });

    peer.on('connection', (incoming) => {
      if (this.peer !== peer) return;
      const openSlotsUsed = 1 + this.guestConns.size;
      if (openSlotsUsed >= this.maxPlayers) {
        incoming.on('open', () => {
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
          }, 150);
        });
        return;
      }
      if (!this.isConnected()) {
        this.setStatus('waiting', `Player joining room ${code}... establishing WebRTC link...`);
      }
      this.attachHostGuestConnection(incoming);
    });

    peer.on('error', (err) => {
      if (this.peer !== peer) return;
      if (err.type === 'unavailable-id' && this.idRetries < 4) {
        this.idRetries += 1;
        this.clearConnectTimeout();
        peer.destroy();
        this.startHostPeer(generateRoomCode());
        return;
      }
      if (this.isConnected()) return;
      this.clearConnectTimeout();
      this.setStatus('error', this.formatPeerError(err.type, err.message));
    });

    peer.on('disconnected', () => {
      if (this.peer !== peer) return;
      // Keep signaling alive while open slots remain so P3/P4 can join, without interrupting active matches
      if (this.isConnected()) {
        if (this.getOpenGuestCount() + 1 < this.maxPlayers && !peer.destroyed) {
          try {
            peer.reconnect();
          } catch {
            // Ignore
          }
        }
        return;
      }
      if (this.status === 'waiting') {
        if (this.hostReconnectAttempts < 5 && !peer.destroyed) {
          this.hostReconnectAttempts += 1;
          const delay = Math.min(4000, 1000 * this.hostReconnectAttempts);
          this.setStatus(
            'waiting',
            `Room ${code} reconnecting to signaling (${this.hostReconnectAttempts}/5)...`,
          );
          this.clearReconnectTimer();
          this.reconnectTimer = window.setTimeout(() => {
            if (this.peer === peer && !peer.destroyed && peer.disconnected && !this.isConnected()) {
              try {
                peer.reconnect();
              } catch {
                this.startHostPeer(code);
              }
            }
          }, delay);
        } else {
          this.setStatus(
            'disconnected',
            `Room ${code} paused while tab was inactive. Tap "Create Online Room" to retry.`,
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
    this.joinStage = 'signaling';
    this.setStatus('joining', `Connecting to signaling server for room ${code}...`);

    const peer = new Peer(getPeerOptions());
    this.peer = peer;

    this.connectTimeout = window.setTimeout(() => {
      if (this.status === 'joining') {
        const msg =
          this.joinStage === 'signaling'
            ? 'Timed out reaching signaling server (0.peerjs.com). Check your internet/VPN and retry.'
            : this.joinStage === 'offering'
              ? `Room "${code}" did not respond. Make sure the Host still has the room open on screen!`
              : `Room "${code}" found, but WebRTC/TURN relay timed out (carrier NAT or strict firewall). Try Wi-Fi or tap Join again.`;
        this.setStatus('error', msg);
        this.cleanupPeer();
      }
    }, 22_000);

    peer.on('open', () => {
      if (this.peer !== peer) return;
      this.joinStage = 'offering';
      this.setStatus('joining', `Signaling ready — reaching room ${code}...`);
      const conn = peer.connect(`${PEER_PREFIX}${code}`, {
        reliable: true,
        serialization: 'binary',
      });
      this.attachGuestToHostConnection(conn);
    });

    peer.on('error', (err) => {
      if (this.peer !== peer) return;
      if (this.isConnected()) return;
      this.clearConnectTimeout();
      this.setStatus('error', this.formatPeerError(err.type, err.message));
    });
  }

  private attachHostGuestConnection(conn: DataConnection): void {
    const peerId = conn.peer;
    this.guestConns.set(peerId, conn);

    conn.on('open', () => {
      if (this.guestConns.get(peerId) !== conn) return;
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

    const handleClose = () => {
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
      }
    };

    conn.on('close', handleClose);
    conn.on('error', handleClose);
  }

  private attachGuestToHostConnection(conn: DataConnection): void {
    this.hostConn = conn;

    conn.on('iceStateChanged', (iceState) => {
      if (this.hostConn !== conn) return;
      if (iceState === 'checking' && this.status === 'joining') {
        this.joinStage = 'ice';
        this.setStatus('joining', `Room ${this.roomCode} found — negotiating WebRTC/TURN link...`);
      } else if (iceState === 'failed' && this.status === 'joining') {
        this.clearConnectTimeout();
        this.setStatus(
          'error',
          `Room "${this.roomCode}" found, but WebRTC/TURN relay failed (strict firewall or carrier NAT). Try Wi-Fi or retry.`,
        );
        this.cleanupPeer();
      }
    });

    conn.on('open', () => {
      if (this.hostConn !== conn) return;
      this.joinStage = 'open';
      this.clearConnectTimeout();
      this.clearReconnectTimer();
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
      this.stopPingLoop();
      this.hostConn = null;
      if (this.status === 'connected' || this.status === 'joining') {
        this.setStatus('disconnected', 'Host closed the room or disconnected.');
      }
    });

    conn.on('error', (err) => {
      if (this.hostConn !== conn) return;
      this.clearConnectTimeout();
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
    this.stopPingLoop();
    this.cleanupPeer();
    this.role = null;
    this.roomCode = '';
    this.pingMs = null;
    this.hostReconnectAttempts = 0;
    if (notifyIdle) {
      this.setStatus('idle', '');
    }
  }

  private cleanupPeer(): void {
    if (this.hostConn) {
      const c = this.hostConn;
      this.hostConn = null;
      try {
        c.close();
      } catch {
        // Ignore
      }
    }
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
