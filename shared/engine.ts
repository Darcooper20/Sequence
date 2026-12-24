import {
  BOARD, CELLS, WINDOWS_AT, fullDeck, isCorner, isJack, isRemoveJack, isWildJack, type Card,
} from './board.ts';

export type Rng = () => number;

export type Move =
  | { type: 'play'; card: Card; cell: number }
  | { type: 'swap'; card: Card };

export interface Sequence { side: number; cells: number[] }

export interface LastMove {
  seat: number;
  kind: 'place' | 'remove' | 'swap';
  card: Card;
  cell: number | null;
  sequences: number;
}

export interface GameState {
  sides: number;
  /** hands[seat]; a seat's side is seat % sides, so turns alternate between sides. */
  hands: Card[][];
  deck: Card[];
  discards: Card[];
  chips: (number | null)[];
  sequences: Sequence[];
  turn: number;
  swapped: boolean;
  moveNo: number;
  last: LastMove | null;
  over: boolean;
  /** Winning side, or null while playing or after a draw. */
  winner: number | null;
}

/** What one player is allowed to see. */
export interface GameView extends Omit<GameState, 'hands' | 'deck' | 'discards'> {
  seat: number;
  hand: Card[];
  handCounts: number[];
  deckCount: number;
}

const HAND_SIZE: Record<number, number> = { 2: 7, 3: 6, 4: 6, 6: 5, 8: 4, 9: 4, 10: 3, 12: 3 };

export const canSeat = (players: number, sides: number) =>
  (sides === 2 || sides === 3) && players % sides === 0 && players in HAND_SIZE;
export const sideOf = (seat: number, sides: number) => seat % sides;
export const sequencesToWin = (sides: number) => (sides === 2 ? 2 : 1);

export function shuffle<T>(items: readonly T[], rng: Rng): T[] {
  const a = [...items];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [a[i], a[j]] = [a[j]!, a[i]!];
  }
  return a;
}

export function newGame(players: number, sides: number, rng: Rng, starter = 0): GameState {
  if (!canSeat(players, sides)) throw new Error(`Cannot seat ${players} players on ${sides} sides`);
  const deck = shuffle(fullDeck(), rng);
  const hands = Array.from({ length: players }, () => deck.splice(-HAND_SIZE[players]!));
  return {
    sides, hands, deck,
    discards: [],
    chips: Array(CELLS).fill(null),
    sequences: [],
    turn: starter % players,
    swapped: false,
    moveNo: 0,
    last: null,
    over: false,
    winner: null,
  };
}

type Position = Pick<GameState, 'chips' | 'sequences' | 'sides'>;

export const isLocked = (g: Position, cell: number) => g.sequences.some((s) => s.cells.includes(cell));

/** Cells where this side may use this card. */
export function targets(g: Position, side: number, card: Card): number[] {
  const out: number[] = [];
  for (let cell = 0; cell < CELLS; cell++) {
    if (isCorner(cell)) continue;
    const chip = g.chips[cell];
    const ok = isRemoveJack(card)
      ? chip !== null && chip !== side && !isLocked(g, cell)
      : chip === null && (isWildJack(card) || BOARD[cell] === card);
    if (ok) out.push(cell);
  }
  return out;
}

export const isDead = (g: Position, card: Card) =>
  !isJack(card) && BOARD.every((c, cell) => c !== card || g.chips[cell] !== null);

/** New sequences made by the chip just placed on `cell`. */
export function findSequences(g: Position, side: number, cell: number): Sequence[] {
  const found: Sequence[] = [];
  for (const w of WINDOWS_AT[cell]!) {
    if (!w.every((c) => isCorner(c) || g.chips[c] === side)) continue;
    const sharesTooMuch = [...g.sequences, ...found].some(
      (s) => s.side === side && w.filter((c) => !isCorner(c) && s.cells.includes(c)).length > 1,
    );
    if (!sharesTooMuch) found.push({ side, cells: [...w] });
  }
  return found;
}

function draw(g: GameState, seat: number, rng: Rng) {
  if (g.deck.length === 0) {
    g.deck = shuffle(g.discards, rng);
    g.discards = [];
  }
  const card = g.deck.pop();
  if (card) g.hands[seat]!.push(card);
}

function canAct(g: GameState, seat: number): boolean {
  const side = sideOf(seat, g.sides);
  return g.hands[seat]!.some(
    (card) => targets(g, side, card).length > 0 || (!g.swapped && isDead(g, card)),
  );
}

/** Skip anyone who cannot move. If a full round cannot move, the game is a draw. */
function settle(g: GameState) {
  let skipped = 0;
  while (!canAct(g, g.turn)) {
    if (++skipped > g.hands.length) {
      g.over = true;
      return;
    }
    g.turn = (g.turn + 1) % g.hands.length;
    g.swapped = false;
  }
}

export type MoveResult = { ok: true; state: GameState } | { ok: false; error: string };

/** Pure: returns a new state and never changes the one passed in. */
export function applyMove(state: GameState, seat: number, move: Move, rng: Rng): MoveResult {
  if (state.over) return { ok: false, error: 'The game is over.' };
  if (seat !== state.turn) return { ok: false, error: 'It is not your turn.' };
  const at = state.hands[seat]!.indexOf(move.card);
  if (at < 0) return { ok: false, error: 'That card is not in your hand.' };

  const g = structuredClone(state);
  const side = sideOf(seat, g.sides);

  if (move.type === 'swap') {
    if (g.swapped) return { ok: false, error: 'You can swap one dead card per turn.' };
    if (!isDead(g, move.card)) return { ok: false, error: 'That card still has an open space.' };
    g.hands[seat]!.splice(at, 1);
    g.discards.push(move.card);
    draw(g, seat, rng);
    g.swapped = true;
    g.last = { seat, kind: 'swap', card: move.card, cell: null, sequences: 0 };
    g.moveNo++;
    settle(g);
    return { ok: true, state: g };
  }

  if (!targets(g, side, move.card).includes(move.cell)) {
    return { ok: false, error: 'That card cannot be played there.' };
  }
  const removing = isRemoveJack(move.card);
  g.chips[move.cell] = removing ? null : side;
  const made = removing ? [] : findSequences(g, side, move.cell);
  g.sequences.push(...made);
  g.hands[seat]!.splice(at, 1);
  g.discards.push(move.card);
  draw(g, seat, rng);
  g.last = {
    seat, kind: removing ? 'remove' : 'place', card: move.card, cell: move.cell, sequences: made.length,
  };
  g.moveNo++;

  if (g.sequences.filter((s) => s.side === side).length >= sequencesToWin(g.sides)) {
    g.over = true;
    g.winner = side;
    return { ok: true, state: g };
  }
  g.turn = (g.turn + 1) % g.hands.length;
  g.swapped = false;
  settle(g);
  return { ok: true, state: g };
}

export function viewFor(g: GameState, seat: number): GameView {
  const { hands, deck, discards: _hidden, ...open } = g;
  return {
    ...open,
    seat,
    hand: hands[seat] ?? [],
    handCounts: hands.map((h) => h.length),
    deckCount: deck.length,
  };
}
