import type { ClientMessage, RoomView, ServerMessage } from '../shared/protocol.ts';
import { store } from './store.ts';

export type Link = 'connecting' | 'open' | 'lost';

interface Handlers {
  onRoom(room: RoomView): void;
  onSaid(id: string, n: number): void;
  onLink(link: Link): void;
  onError(message: string, fatal: boolean): void;
}

const PING_EVERY = 15_000;
const PONG_WITHIN = 6_000;

/** A room connection that heals itself when a phone sleeps or changes network. */
export class RoomConnection {
  private ws: WebSocket | null = null;
  private tries = 0;
  private retry = 0;
  private pinger = 0;
  private pongDue = 0;
  private closed = false;
  readonly code: string;
  private name: string;
  private on: Handlers;

  constructor(code: string, name: string, on: Handlers) {
    this.code = code;
    this.name = name;
    this.on = on;
    document.addEventListener('visibilitychange', this.wake);
    window.addEventListener('online', this.wake);
    this.connect();
  }

  send(msg: ClientMessage): boolean {
    if (this.ws?.readyState !== WebSocket.OPEN) return false;
    this.ws.send(JSON.stringify(msg));
    return true;
  }

  close() {
    this.closed = true;
    document.removeEventListener('visibilitychange', this.wake);
    window.removeEventListener('online', this.wake);
    this.drop();
  }

  private connect() {
    this.drop();
    this.on.onLink(this.tries === 0 ? 'connecting' : 'lost');
    const ws = new WebSocket(`${location.origin.replace(/^http/, 'ws')}/api/rooms/${this.code}/ws`);
    this.ws = ws;
    ws.onopen = () => {
      this.send({ t: 'hello', name: this.name, pic: store.pic(), token: store.token(this.code) });
      this.pinger = window.setInterval(() => this.ping(), PING_EVERY);
    };
    ws.onmessage = (e) => {
      clearTimeout(this.pongDue);
      this.pongDue = 0;
      if (e.data === 'pong') return;
      const msg = JSON.parse(e.data) as ServerMessage;
      if (msg.t === 'welcome') {
        store.setToken(this.code, msg.token);
      } else if (msg.t === 'room') {
        this.tries = 0;
        this.on.onLink('open');
        this.on.onRoom(msg.room);
      } else if (msg.t === 'said') {
        this.on.onSaid(msg.id, msg.n);
      } else if (msg.t === 'error') {
        if (msg.fatal) this.close();
        this.on.onError(msg.message, msg.fatal ?? false);
      }
    };
    ws.onclose = () => { if (ws === this.ws) this.lost(); };
  }

  private lost() {
    this.drop();
    if (this.closed) return;
    this.tries++;
    this.on.onLink('lost');
    const wait = Math.min(8_000, 400 * 2 ** this.tries) * (0.7 + Math.random() * 0.6);
    this.retry = window.setTimeout(() => this.connect(), wait);
  }

  private ping() {
    if (this.ws?.readyState !== WebSocket.OPEN || this.pongDue) return;
    this.ws.send('ping');
    this.pongDue = window.setTimeout(() => this.lost(), PONG_WITHIN);
  }

  /** Back on screen or online: check the line now instead of waiting. */
  private wake = () => {
    if (document.visibilityState !== 'visible' || this.closed) return;
    if (this.ws?.readyState === WebSocket.OPEN) this.ping();
    else if (this.ws?.readyState !== WebSocket.CONNECTING) this.connect();
  };

  private drop() {
    clearTimeout(this.retry);
    clearInterval(this.pinger);
    clearTimeout(this.pongDue);
    this.pongDue = 0;
    const old = this.ws;
    this.ws = null;
    old?.close();
  }
}

export async function createRoom(): Promise<string> {
  let res: Response;
  try {
    res = await fetch('/api/rooms', { method: 'POST', body: JSON.stringify({ family: store.family() }) });
  } catch {
    throw new Error('No connection. Check your internet and try again.');
  }
  const body = (await res.json().catch(() => ({}))) as { code?: string; error?: string };
  if (!body.code) throw new Error(body.error ?? 'Could not create a game. Try again.');
  return body.code;
}
