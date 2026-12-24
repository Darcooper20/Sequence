/** A card is rank + suit, e.g. "7H", "TS" (ten of spades), "JC". */
export type Card = string;

export const SUITS = ['H', 'C', 'D', 'S'] as const;
const BOARD_RANKS = ['2', '3', '4', '5', '6', '7', '8', '9', 'T', 'Q', 'K', 'A'] as const;

export const SIZE = 10;
export const CELLS = SIZE * SIZE;
export const FREE = 'FREE';
export const CORNERS: readonly number[] = [0, 9, 90, 99];

/** The family's chosen layout. Every card appears twice; the corners are free. */
export const BOARD: readonly string[] = `
  FREE TS QS KS AS 2D 3D 4D 5D FREE
  9S   TH 9H 8H 7H 6H 5H 4H 3H 6D
  8S   QH 7D 8D 9D TD QD KD 2H 7D
  7S   KH 6D 2C AH KH QH AD 2S 8D
  6S   AH 5D 3C 4H 3H TH AC 3S 9D
  5S   2C 4D 4C 5H 2H 9H KC 4S TD
  4S   3C 3D 5C 6H 7H 8H QC 5S QD
  3S   4C 2D 6C 7C 8C 9C TC 6S KD
  2S   5C AS KS QS TS 9S 8S 7S AD
  FREE 6C 7C 8C 9C TC QC KC AC FREE
`.trim().split(/\s+/);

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
