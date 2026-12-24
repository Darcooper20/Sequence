/** A card is rank + suit, e.g. "7H", "TS" (ten of spades), "JC". */
export type Card = string;

export const SUITS = ['H', 'C', 'D', 'S'] as const;
const BOARD_RANKS = ['2', '3', '4', '5', '6', '7', '8', '9', 'T', 'Q', 'K', 'A'] as const;

export const SIZE = 10;
export const CELLS = SIZE * SIZE;
export const FREE = 'FREE';
export const CORNERS: readonly number[] = [0, 9, 90, 99];

/** One arm of the double spiral: half of each ring, passing to the other side at every ring. */
export const ARM: readonly number[] = (() => {
  const path: number[] = [];
  for (let ring = 0; ring < SIZE / 2; ring++) {
    const far = SIZE - 1 - ring;
    const half: number[] = [];
    for (let col = ring; col <= far; col++) half.push(ring * SIZE + col);
    for (let row = ring + 1; row < far; row++) half.push(row * SIZE + far);
    path.push(...half.map((cell) => (ring % 2 === 0 ? cell : CELLS - 1 - cell)));
  }
  return path.filter((cell) => !CORNERS.includes(cell));
})();

/**
 * Our own layout: two spirals start at opposite corners and wind to the middle, each a full
 * set of cards with every suit in order. A card's twin is always directly opposite it.
 */
function buildBoard(): readonly string[] {
  const cards = SUITS.flatMap((s) => BOARD_RANKS.map((r) => r + s));
  const board: string[] = Array(CELLS).fill(FREE);
  ARM.forEach((cell, i) => {
    board[cell] = cards[i]!;
    board[CELLS - 1 - cell] = cards[i]!;
  });
  return board;
}

export const BOARD = buildBoard();

/** Every straight run of five cells. */
export const WINDOWS: readonly (readonly number[])[] = (() => {
  const out: number[][] = [];
  for (const [dr, dc] of [[0, 1], [1, 0], [1, 1], [1, -1]] as const) {
    for (let r = 0; r < SIZE; r++) {
      for (let c = 0; c < SIZE; c++) {
        const endR = r + dr * 4;
        const endC = c + dc * 4;
        if (endR >= SIZE || endC >= SIZE || endC < 0) continue;
        out.push([0, 1, 2, 3, 4].map((k) => (r + dr * k) * SIZE + c + dc * k));
      }
    }
  }
  return out;
})();

/** WINDOWS_AT[cell] = all runs of five passing through that cell. */
export const WINDOWS_AT: readonly (readonly (readonly number[])[])[] = Array.from(
  { length: CELLS },
  (_, cell) => WINDOWS.filter((w) => w.includes(cell)),
);

/** Where a space moves to when the board is turned clockwise by this many quarter turns. */
export function turned(cell: number, quarters: number): number {
  let row = Math.floor(cell / SIZE);
  let col = cell % SIZE;
  for (let i = 0; i < quarters; i++) [row, col] = [col, SIZE - 1 - row];
  return row * SIZE + col;
}

export const isCorner = (cell: number) => BOARD[cell] === FREE;
export const isWildJack = (card: Card) => card === 'JC' || card === 'JD';
export const isRemoveJack = (card: Card) => card === 'JS' || card === 'JH';
export const isJack = (card: Card) => card[0] === 'J';

export function fullDeck(): Card[] {
  const one = SUITS.flatMap((s) => [...BOARD_RANKS, 'J'].map((r) => r + s));
  return [...one, ...one];
}

const RANK_NAMES: Record<string, string> = { T: '10', J: 'jack', Q: 'queen', K: 'king', A: 'ace' };
const SUIT_NAMES: Record<string, string> = { S: 'spades', H: 'hearts', C: 'clubs', D: 'diamonds' };
export const cardName = (card: Card) =>
  `${RANK_NAMES[card[0]!] ?? card[0]} of ${SUIT_NAMES[card[1]!]}`;
export const rankLabel = (card: Card) => (card[0] === 'T' ? '10' : card[0]!);
