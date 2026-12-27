import Peer, { type DataConnection, type PeerOptions } from 'peerjs';
import type { SfxEvent } from './audio';
import type { ArenaId, BotId, MatchState } from './types';

export type NetRole = 'host' | 'guest';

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
  | { type: 'select_sync'; chassis: BotId; head: BotId; ready: boolean; arenaId?: ArenaId }
  | {
      type: 'start_bout';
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
  | { type: 'return_select' };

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

function getPeerOptions(): PeerOptions {
  const params = new URLSearchParams(window.location.search);
  const customHost = params.get('peerHost');
  const opts: PeerOptions = {
    config: {
      iceServers: [
        { urls: 'stun:stun.l.google.com:19302' },
        { urls: 'stun:stun1.l.google.com:19302' },
      ],
    },
  };
  if (customHost) {
    opts.host = customHost;
    const portStr = params.get('peerPort');
    if (portStr) opts.port = Number(portStr);
    opts.path = params.get('peerPath') || '/peerjs';
    opts.secure = params.get('peerSecure') === 'true';
  }
  return opts;
}

export interface OnlineNetCallbacks {
  onStatusChange: (status: NetStatus, detail?: string) => void;
  onMessage: (msg: NetMessage) => void;
  onPingUpdate: (pingMs: number) => void;
}

export class OnlineNetClient {
  private peer: Peer | null = null;
  private conn: DataConnection | null = null;
  private callbacks: OnlineNetCallbacks;

  public role: NetRole | null = null;
  public roomCode = '';
  public status: NetStatus = 'idle';
  public statusDetail = '';
  public pingMs: number | null = null;

  private pingTimer: number | null = null;
  private connectTimeout: number | null = null;
  private idRetries = 0;

  constructor(callbacks: OnlineNetCallbacks) {
    this.callbacks = callbacks;
  }

  public isConnected(): boolean {
    return this.status === 'connected' && this.conn !== null && this.conn.open;
  }

  public hostRoom(customCode?: string): void {
    this.disconnect(false);
    this.role = 'host';
    this.idRetries = 0;
    this.startHostPeer(customCode ? normalizeRoomCode(customCode) : generateRoomCode());
  }

  private startHostPeer(code: string): void {
    this.roomCode = code;
    this.setStatus('creating', `Opening room ${code}...`);

    const peer = new Peer(`${PEER_PREFIX}${code}`, getPeerOptions());
    this.peer = peer;

    peer.on('open', () => {
      if (this.peer !== peer) return;
      this.setStatus('waiting', `Room ${code} ready! Share the code or invite link.`);
    });

    peer.on('connection', (incoming) => {
      if (this.peer !== peer) return;
      if (this.conn && this.conn.open) {
        incoming.close();
        return;
      }
      this.attachConnection(incoming);
    });

    peer.on('error', (err) => {
      if (this.peer !== peer) return;
      if (err.type === 'unavailable-id' && this.idRetries < 4) {
        this.idRetries += 1;
        peer.destroy();
        this.startHostPeer(generateRoomCode());
        return;
      }
      this.setStatus('error', this.formatPeerError(err.type, err.message));
    });

    peer.on('disconnected', () => {
      if (this.peer !== peer) return;
      if (this.status === 'waiting') {
        this.setStatus('disconnected', 'Signaling server disconnected. Try creating a new room.');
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
    this.setStatus('joining', `Connecting to room ${code}...`);

    const peer = new Peer(getPeerOptions());
    this.peer = peer;

    this.connectTimeout = window.setTimeout(() => {
      if (this.status === 'joining') {
        this.setStatus(
          'error',
          `Timed out connecting to room ${code}. Double-check the code or try again.`,
        );
        this.cleanupPeer();
      }
    }, 12_000);

    peer.on('open', () => {
      if (this.peer !== peer) return;
      const conn = peer.connect(`${PEER_PREFIX}${code}`, {
        reliable: true,
        serialization: 'binary',
      });
      this.attachConnection(conn);
    });

    peer.on('error', (err) => {
      if (this.peer !== peer) return;
      this.clearConnectTimeout();
      this.setStatus('error', this.formatPeerError(err.type, err.message));
    });
  }

  private attachConnection(conn: DataConnection): void {
    this.conn = conn;

    conn.on('open', () => {
      if (this.conn !== conn) return;
      this.clearConnectTimeout();
      this.setStatus('connected', `Connected to room ${this.roomCode}!`);
      this.startPingLoop();
    });

    conn.on('data', (raw) => {
      if (this.conn !== conn) return;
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
      this.callbacks.onMessage(msg);
    });

    conn.on('close', () => {
      if (this.conn !== conn) return;
      this.stopPingLoop();
      this.conn = null;
      if (this.status === 'connected' || this.status === 'joining') {
        this.setStatus('disconnected', 'Opponent disconnected from the room.');
      }
    });

    conn.on('error', (err) => {
      if (this.conn !== conn) return;
      this.clearConnectTimeout();
      this.setStatus('error', `Connection error: ${err.message || 'WebRTC channel closed.'}`);
    });
  }

  public send(msg: NetMessage): void {
    if (!this.conn || !this.conn.open) return;
    try {
      this.conn.send(msg);
    } catch {
      // Ignore transient send errors while closing
    }
  }

  public disconnect(notifyIdle = true): void {
    this.clearConnectTimeout();
    this.stopPingLoop();
    this.cleanupPeer();
    this.role = null;
    this.roomCode = '';
    this.pingMs = null;
    if (notifyIdle) {
      this.setStatus('idle', '');
    }
  }

  private cleanupPeer(): void {
    if (this.conn) {
      const c = this.conn;
      this.conn = null;
      try {
        c.close();
      } catch {
        // Ignore
      }
    }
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

  private setStatus(status: NetStatus, detail = ''): void {
    this.status = status;
    this.statusDetail = detail;
    this.callbacks.onStatusChange(status, detail);
  }

  private formatPeerError(type: string, fallback: string): string {
    switch (type) {
      case 'peer-unavailable':
        return `Room "${this.roomCode}" was not found. Make sure the Host has it open!`;
      case 'network':
      case 'server-error':
      case 'socket-error':
        return 'Could not reach the WebRTC signaling server. Check your internet connection.';
      case 'unavailable-id':
        return 'Room code already in use. Try creating a new room.';
      default:
        return fallback || 'Could not establish peer-to-peer connection.';
    }
  }
}
