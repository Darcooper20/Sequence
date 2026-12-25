import type { GameView, Move } from './engine.ts';

export const MAX_PLAYERS = 12;
export const MAX_NAME = 16;
export const TIMER_CHOICES = [30, 60, 120, 0] as const; // seconds; 0 = no limit
/** No vowels or look-alikes, so codes are easy to read out and never spell words. */
export const CODE_ALPHABET = 'BCDFGHJKLMNPQRSTVWXZ';
export const CODE_LENGTH = 5;
export const CODE_PATTERN = new RegExp(`^[${CODE_ALPHABET}]{${CODE_LENGTH}}$`);

/** Pictures and messages are sent as positions in these lists, so only ever add to the end. */
export const PICTURES = ['🦊', '🐼', '🐸', '🦁', '🐙', '🦄', '🐯', '🐨', '🐷', '🐵', '🐶', '🐱', '🦉', '🐢', '🦖', '🐝'] as const;
/** Fixed messages: quick to send mid-game, and nothing unkind can be typed. */
export const SAYINGS = [
  'Good game!', 'Nice move!', 'Hurry up!', 'Oops!', 'So lucky!', 'Watch out!',
  '👏', '😂', '😮', '😭', '🔥', '❤️',
] as const;
/** A scoreboard's address. Knowing it is what lets someone see that scoreboard. */
export const FAMILY_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

export interface Score { name: string; pic: number; won: number; played: number }

export interface PlayerView {
  id: string;
  name: string;
  /** Position in PICTURES, or -1 for computer players. */
  pic: number;
  /** True for computer players, and for a person whose seat the host gave to the computer. */
  bot: boolean;
  side: number;
  online: boolean;
}

export interface RoomView {
  code: string;
  phase: 'lobby' | 'playing' | 'over';
  sides: number;
  turnSeconds: number;
  you: string;
  hostId: string | null;
  /** Lobby: join order. In a game: seat order, so players[game.turn] is to move. */
  players: PlayerView[];
  /** Games won by each side since the room opened. */
  wins: number[];
  /** The scoreboard this room's games count towards. Empty when playing alone. */
  family: string;
  game: GameView | null;
  /** The last move was made by the computer on behalf of a person. */
  lastByComputer?: boolean;
  /** Milliseconds left in this turn when the message was sent, or null for no limit. */
  timeLeft: number | null;
}

export type ClientMessage =
  | { t: 'hello'; name: string; pic?: number; token?: string }
  | { t: 'side'; side: number; id?: string }
  | { t: 'config'; sides: number; turnSeconds: number }
  | { t: 'addBot'; side: number }
  | { t: 'remove'; id: string }
  | { t: 'start' }
  | { t: 'move'; moveNo: number; move: Move }
  | { t: 'say'; n: number }
  | { t: 'lobby' }
  | { t: 'leave' };

export type ServerMessage =
  | { t: 'welcome'; token: string }
  | { t: 'room'; room: RoomView }
  | { t: 'said'; id: string; n: number }
  /** fatal: this connection cannot join, so do not reconnect. */
  | { t: 'error'; message: string; fatal?: boolean };

export function cleanName(raw: unknown): string {
  if (typeof raw !== 'string') return '';
  return [...raw.replace(/[\p{C}\s]+/gu, ' ').trim()].slice(0, MAX_NAME).join('').trim();
}

const isInt = (v: unknown): v is number => Number.isInteger(v);
const isIn = (v: unknown, list: readonly unknown[]): v is number => isInt(v) && v >= 0 && v < list.length;
const isStr = (v: unknown, max: number): v is string => typeof v === 'string' && v.length <= max;

/** Turns untrusted text into a message, or null if it is not one we understand. */
export function parseClientMessage(raw: unknown): ClientMessage | null {
  if (typeof raw !== 'string' || raw.length > 1024) return null;
  let m: any;
  try { m = JSON.parse(raw); } catch { return null; }
  if (typeof m !== 'object' || m === null) return null;
  switch (m.t) {
    case 'hello':
      return m.token === undefined || isStr(m.token, 64)
        ? { t: 'hello', name: cleanName(m.name), pic: isIn(m.pic, PICTURES) ? m.pic : undefined, token: m.token } : null;
    case 'side':
      return isInt(m.side) && (m.id === undefined || isStr(m.id, 64)) ? { t: 'side', side: m.side, id: m.id } : null;
    case 'config':
      return isInt(m.sides) && isInt(m.turnSeconds)
        ? { t: 'config', sides: m.sides, turnSeconds: m.turnSeconds } : null;
    case 'addBot':
      return isInt(m.side) ? { t: 'addBot', side: m.side } : null;
    case 'remove':
      return isStr(m.id, 64) ? { t: 'remove', id: m.id } : null;
    case 'say':
      return isIn(m.n, SAYINGS) ? { t: 'say', n: m.n } : null;
    case 'move': {
      const v = m.move;
      if (!isInt(m.moveNo) || typeof v !== 'object' || v === null || !isStr(v.card, 2)) return null;
      if (v.type === 'swap') return { t: 'move', moveNo: m.moveNo, move: { type: 'swap', card: v.card } };
      if (v.type === 'play' && isInt(v.cell)) {
        return { t: 'move', moveNo: m.moveNo, move: { type: 'play', card: v.card, cell: v.cell } };
      }
      return null;
    }
    case 'start': case 'lobby': case 'leave':
      return { t: m.t };
    default:
      return null;
  }
}
