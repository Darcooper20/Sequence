import type { GameState } from '../shared/engine.ts';
import { FAMILY_PATTERN, PICTURES } from '../shared/protocol.ts';

/** Storage can be blocked or full. The game still works, it just forgets. */
function read(key: string): string | undefined {
  try { return localStorage.getItem(`rj:${key}`) ?? undefined; } catch { return undefined; }
}
function write(key: string, value: string | null) {
  try {
    if (value === null) localStorage.removeItem(`rj:${key}`);
    else localStorage.setItem(`rj:${key}`, value);
  } catch { /* see above */ }
}

/** A saved whole number below `count`, or undefined if there is none. */
function choice(key: string, count: number): number | undefined {
  const n = Number(read(key) ?? NaN);
  return Number.isInteger(n) && n >= 0 && n < count ? n : undefined;
}

export const store = {
  /** Starts as a random picture, so a new family does not all look the same. */
  pic(): number {
    const saved = choice('pic', PICTURES.length);
    if (saved !== undefined) return saved;
    const pick = Math.floor(Math.random() * PICTURES.length);
    write('pic', String(pick));
    return pick;
  },
  setPic: (n: number) => write('pic', String(n)),
  chips: (count: number) => choice('chips', count) ?? 0,
  setChips: (n: number) => write('chips', String(n)),
  /** Quarter turns of the board on this phone. */
  turns: () => choice('turns', 4) ?? 0,
  setTurns: (n: number) => write('turns', String(n)),
  muted: () => read('muted') === '1',
  setMuted: (v: boolean) => write('muted', v ? '1' : null),
  /** The scoreboard for games started on this phone. */
  family(): string | undefined {
    const id = read('family');
    return id && FAMILY_PATTERN.test(id) ? id : undefined;
  },
  setFamily: (id: string) => write('family', id),
  name: () => read('name') ?? '',
  setName: (v: string) => write('name', v),
  token: (code: string) => read(`token:${code}`),
  setToken: (code: string, v: string) => write(`token:${code}`, v),
  forget(code: string) {
    write(`token:${code}`, null);
    if (read('last') === code) write('last', null);
  },
  /** The game to offer to go back to. */
  last: () => read('last'),
  setLast: (code: string) => write('last', code),
  solo(): GameState | null {
    try { return JSON.parse(read('solo') ?? 'null') as GameState | null; } catch { return null; }
  },
  setSolo: (g: GameState | null) => write('solo', g && JSON.stringify(g)),
};
