/**
 * Lightweight zero-dependency MQTT 3.1.1 over Secure WebSocket (WSS) relay client.
 *
 * Used as an automatic fallback transport alongside PeerJS WebRTC so friends can
 * ALWAYS join online rooms even across cellular 4G/5G CGNAT, symmetric NAT routers,
 * strict school/office firewalls, or PeerJS signaling hiccups.
 */

const RELAY_BROKERS = [
  'wss://broker.emqx.io:8084/mqtt',
  'wss://broker.hivemq.com:8884/mqtt',
] as const;

const textEncoder = new TextEncoder();
const textDecoder = new TextDecoder();

function encodeVarInt(value: number): number[] {
  const out: number[] = [];
  let n = value;
  do {
    let byte = n % 128;
    n = Math.floor(n / 128);
    if (n > 0) byte |= 0x80;
    out.push(byte);
  } while (n > 0);
  return out;
}

function encodeUtf8Field(str: string): Uint8Array {
  const bytes = textEncoder.encode(str);
  const out = new Uint8Array(2 + bytes.length);
  out[0] = (bytes.length >> 8) & 0xff;
  out[1] = bytes.length & 0xff;
  out.set(bytes, 2);
  return out;
}

function buildPacket(firstByte: number, bodyParts: Uint8Array[]): Uint8Array {
  let bodyLen = 0;
  for (const part of bodyParts) bodyLen += part.length;
  const remBytes = encodeVarInt(bodyLen);
  const out = new Uint8Array(1 + remBytes.length + bodyLen);
  out[0] = firstByte;
  out.set(remBytes, 1);
  let offset = 1 + remBytes.length;
  for (const part of bodyParts) {
    out.set(part, offset);
    offset += part.length;
  }
  return out;
}

function buildConnectPacket(clientId: string, keepAliveSec = 45): Uint8Array {
  // Variable header: Protocol Name "MQTT", Level 4 (3.1.1), Flags 0x02 (Clean Session), KeepAlive
  const varHeader = new Uint8Array([
    0x00,
    0x04,
    0x4d,
    0x51,
    0x54,
    0x54,
    0x04,
    0x02,
    (keepAliveSec >> 8) & 0xff,
    keepAliveSec & 0xff,
  ]);
  return buildPacket(0x10, [varHeader, encodeUtf8Field(clientId)]);
}

function buildSubscribePacket(packetId: number, topics: string[]): Uint8Array {
  const parts: Uint8Array[] = [new Uint8Array([(packetId >> 8) & 0xff, packetId & 0xff])];
  for (const topic of topics) {
    parts.push(encodeUtf8Field(topic), new Uint8Array([0x00])); // QoS 0
  }
  return buildPacket(0x82, parts);
}

function buildPublishPacket(topic: string, payloadText: string): Uint8Array {
  return buildPacket(0x30, [encodeUtf8Field(topic), textEncoder.encode(payloadText)]);
}

function buildPingReqPacket(): Uint8Array {
  return new Uint8Array([0xc0, 0x00]);
}

function buildDisconnectPacket(): Uint8Array {
  return new Uint8Array([0xe0, 0x00]);
}

export interface MqttRelayCallbacks {
  onReady: (brokerUrl: string) => void;
  onMessage: (topic: string, payloadText: string) => void;
  onDisconnected: () => void;
}

export class MqttWssRelay {
  public readonly clientId: string;
  private topics: string[];
  private callbacks: MqttRelayCallbacks;

  private ws: WebSocket | null = null;
  private brokerIdx = 0;
  private closed = false;
  private ready = false;
  private hasBeenReadyOnCurrentBroker = false;
  private consecutiveFailuresOnBroker = 0;
  private packetId = 1;
  private rxBuf: Uint8Array<ArrayBufferLike> = new Uint8Array(0);
  private pingTimer: number | null = null;
  private reconnectTimer: number | null = null;
  private connectTimer: number | null = null;
  private reconnectAttempt = 0;

  constructor(clientId: string, topics: string[], callbacks: MqttRelayCallbacks) {
    this.clientId = clientId;
    this.topics = [...topics];
    this.callbacks = callbacks;
  }

  public isReady(): boolean {
    return this.ready && this.ws !== null && this.ws.readyState === WebSocket.OPEN;
  }

  public getBrokerCount(): number {
    return RELAY_BROKERS.length;
  }

  public getCurrentBrokerUrl(): string {
    return RELAY_BROKERS[this.brokerIdx % RELAY_BROKERS.length];
  }

  public getBufferedAmount(): number {
    return this.ws ? this.ws.bufferedAmount : 0;
  }

  public connect(): void {
    this.closed = false;
    this.openBroker(this.brokerIdx);
  }

  public revive(): void {
    if (this.closed) return;
    if (this.isReady()) return;
    this.clearReconnectTimer();
    this.reconnectAttempt = 0;
    this.consecutiveFailuresOnBroker = 0;
    this.openBroker(this.brokerIdx);
  }

  /** Explicitly advance to the next backup broker (used by guests probing for a host on another broker). */
  public switchBroker(): boolean {
    if (this.closed || RELAY_BROKERS.length <= 1) return false;
    this.brokerIdx = (this.brokerIdx + 1) % RELAY_BROKERS.length;
    this.hasBeenReadyOnCurrentBroker = false;
    this.consecutiveFailuresOnBroker = 0;
    this.reconnectAttempt = 0;
    this.openBroker(this.brokerIdx);
    return true;
  }

  public publish(topic: string, payloadText: string): boolean {
    if (!this.isReady() || !this.ws) return false;
    try {
      this.ws.send(buildPublishPacket(topic, payloadText));
      return true;
    } catch {
      return false;
    }
  }

  public close(): void {
    this.closed = true;
    this.ready = false;
    this.hasBeenReadyOnCurrentBroker = false;
    this.consecutiveFailuresOnBroker = 0;
    this.clearTimers();
    if (this.ws) {
      const sock = this.ws;
      this.ws = null;
      sock.onopen = null;
      sock.onmessage = null;
      sock.onerror = null;
      sock.onclose = null;
      try {
        if (sock.readyState === WebSocket.OPEN) {
          sock.send(buildDisconnectPacket());
        }
        sock.close();
      } catch {
        // Ignore close errors
      }
    }
  }

  private detachAndCloseSocket(): void {
    if (!this.ws) return;
    const sock = this.ws;
    this.ws = null;
    sock.onopen = null;
    sock.onmessage = null;
    sock.onerror = null;
    sock.onclose = null;
    try {
      sock.close();
    } catch {
      // Ignore
    }
  }

  private openBroker(index: number): void {
    if (this.closed) return;
    this.clearTimers();
    this.ready = false;
    this.rxBuf = new Uint8Array(0);
    this.detachAndCloseSocket();

    const url = RELAY_BROKERS[index % RELAY_BROKERS.length];
    let ws: WebSocket;
    try {
      ws = new WebSocket(url, 'mqtt');
    } catch {
      this.scheduleReconnect();
      return;
    }
    ws.binaryType = 'arraybuffer';
    this.ws = ws;

    this.connectTimer = window.setTimeout(() => {
      if (this.ws === ws && !this.ready && !this.closed) {
        this.detachAndCloseSocket();
        this.scheduleReconnect();
      }
    }, 5500);

    ws.onopen = () => {
      if (this.ws !== ws || this.closed) return;
      try {
        ws.send(buildConnectPacket(this.clientId, 45));
      } catch {
        this.detachAndCloseSocket();
        this.scheduleReconnect();
      }
    };

    ws.onmessage = (ev) => {
      if (this.ws !== ws || this.closed) return;
      if (ev.data instanceof ArrayBuffer) {
        this.appendAndParse(new Uint8Array(ev.data), url);
      } else if (ev.data instanceof Blob) {
        ev.data
          .arrayBuffer()
          .then((buf) => {
            if (this.ws === ws && !this.closed) {
              this.appendAndParse(new Uint8Array(buf), url);
            }
          })
          .catch(() => {});
      }
    };

    ws.onerror = () => {
      // onclose will follow and trigger broker failover/reconnect
    };

    ws.onclose = () => {
      if (this.ws !== ws) return;
      this.ws = null;
      const wasReady = this.ready;
      this.ready = false;
      this.clearTimers();
      if (this.closed) return;
      if (wasReady) {
        this.callbacks.onDisconnected();
      }
      if (this.closed) return;
      this.scheduleReconnect();
    };
  }

  private scheduleReconnect(): void {
    if (this.closed) return;
    this.consecutiveFailuresOnBroker += 1;
    this.reconnectAttempt += 1;

    // Stay pinned to a previously working broker across transient drops (up to 3 attempts)
    // so hosts and guests don't split onto separate, non-bridged MQTT brokers.
    const stayOnSameBroker =
      this.hasBeenReadyOnCurrentBroker && this.consecutiveFailuresOnBroker <= 3;

    let delay: number;
    if (stayOnSameBroker) {
      delay =
        this.consecutiveFailuresOnBroker === 1
          ? 400
          : this.consecutiveFailuresOnBroker === 2
            ? 1000
            : 2000;
    } else {
      this.brokerIdx = (this.brokerIdx + 1) % RELAY_BROKERS.length;
      this.hasBeenReadyOnCurrentBroker = false;
      this.consecutiveFailuresOnBroker = 0;
      delay = this.reconnectAttempt <= 2 ? 400 : Math.min(4000, 750 * this.reconnectAttempt);
    }

    this.clearReconnectTimer();
    this.reconnectTimer = window.setTimeout(() => {
      if (!this.closed) {
        this.openBroker(this.brokerIdx);
      }
    }, delay);
  }

  private appendAndParse(chunk: Uint8Array, brokerUrl: string): void {
    if (this.rxBuf.length === 0) {
      this.rxBuf = chunk;
    } else {
      const merged = new Uint8Array(this.rxBuf.length + chunk.length);
      merged.set(this.rxBuf, 0);
      merged.set(chunk, this.rxBuf.length);
      this.rxBuf = merged;
    }

    let offset = 0;
    while (offset + 2 <= this.rxBuf.length) {
      const header = this.rxBuf[offset];
      let mult = 1;
      let remLen = 0;
      let idx = offset + 1;
      let encodedByte = 0;
      let incompleteVarInt = false;

      do {
        if (idx >= this.rxBuf.length) {
          incompleteVarInt = true;
          break;
        }
        encodedByte = this.rxBuf[idx++];
        remLen += (encodedByte & 0x7f) * mult;
        mult *= 128;
      } while ((encodedByte & 0x80) !== 0 && mult <= 128 * 128 * 128);

      if (incompleteVarInt) break;
      const packetEnd = idx + remLen;
      if (packetEnd > this.rxBuf.length) break;

      this.handlePacket(header, this.rxBuf.subarray(idx, packetEnd), brokerUrl);
      offset = packetEnd;
    }

    if (offset > 0) {
      this.rxBuf = offset >= this.rxBuf.length ? new Uint8Array(0) : this.rxBuf.slice(offset);
    }
  }

  private handlePacket(header: number, body: Uint8Array, brokerUrl: string): void {
    const packetType = header >> 4;
    if (packetType === 2) {
      // CONNACK: byte 1 is return code (0 = accepted)
      if (body.length >= 2 && body[1] === 0 && this.ws) {
        if (this.topics.length > 0) {
          const pid = this.packetId++;
          if (this.packetId > 65000) this.packetId = 1;
          try {
            this.ws.send(buildSubscribePacket(pid, this.topics));
          } catch {
            // Ignore
          }
        } else {
          this.markReady(brokerUrl);
        }
      } else {
        this.detachAndCloseSocket();
        this.scheduleReconnect();
      }
      return;
    }

    if (packetType === 9) {
      // SUBACK
      if (!this.ready) {
        this.markReady(brokerUrl);
      }
      return;
    }

    if (packetType === 3) {
      // PUBLISH
      if (body.length < 2) return;
      const topicLen = (body[0] << 8) | body[1];
      let pos = 2 + topicLen;
      if (pos > body.length) return;
      const topic = textDecoder.decode(body.subarray(2, pos));
      const qos = (header >> 1) & 0x03;
      if (qos > 0) pos += 2; // Skip 2-byte packet identifier for QoS 1/2
      if (pos > body.length) return;
      const payloadText = textDecoder.decode(body.subarray(pos));
      this.callbacks.onMessage(topic, payloadText);
    }
  }

  private markReady(brokerUrl: string): void {
    this.ready = true;
    this.hasBeenReadyOnCurrentBroker = true;
    this.consecutiveFailuresOnBroker = 0;
    this.reconnectAttempt = 0;
    this.clearConnectTimer();
    this.startPingLoop();
    this.callbacks.onReady(brokerUrl);
  }

  private startPingLoop(): void {
    this.clearPingTimer();
    this.pingTimer = window.setInterval(() => {
      if (this.isReady() && this.ws) {
        try {
          this.ws.send(buildPingReqPacket());
        } catch {
          // Ignore
        }
      }
    }, 15_000);
  }

  private clearPingTimer(): void {
    if (this.pingTimer !== null) {
      window.clearInterval(this.pingTimer);
      this.pingTimer = null;
    }
  }

  private clearConnectTimer(): void {
    if (this.connectTimer !== null) {
      window.clearTimeout(this.connectTimer);
      this.connectTimer = null;
    }
  }

  private clearReconnectTimer(): void {
    if (this.reconnectTimer !== null) {
      window.clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
  }

  private clearTimers(): void {
    this.clearPingTimer();
    this.clearConnectTimer();
    this.clearReconnectTimer();
  }
}
