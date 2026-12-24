import { WINDOWS_AT, isCorner, isJack, isRemoveJack } from './board.ts';
import { isDead, sideOf, targets, type GameView, type Move } from './engine.ts';

// Value of a run of five by how many of its cells a side already holds.
const BUILD = [1, 5, 25, 140, 10_000];
const BLOCK = [0, 3, 18, 320, 4_000];
const JACK_COST = 120;

/** How much `side` gains from holding `cell`, given what it already has around it. */
function reach(g: GameView, side: number, cell: number, weights: number[]): number {
  let score = 0;
  for (const w of WINDOWS_AT[cell]!) {
    let mine = 0;
    let open = true;
    for (const c of w) {
      if (c === cell) continue;
      if (isCorner(c) || g.chips[c] === side) mine++;
      else if (g.chips[c] !== null) { open = false; break; }
    }
    if (!open) continue;
    const reused = g.sequences.some(
      (s) => s.side === side && w.filter((c) => !isCorner(c) && s.cells.includes(c)).length > 1,
    );
    if (!reused) score += weights[mine]!;
  }
  return score;
}

/** Picks a move using only what this player can see. Null only if no move exists. */
export function chooseMove(g: GameView, rng: () => number): Move | null {
  if (!g.swapped) {
    const dead = g.hand.find((card) => isDead(g, card));
    if (dead) return { type: 'swap', card: dead };
  }
  const side = sideOf(g.seat, g.sides);
  const rivals = Array.from({ length: g.sides }, (_, s) => s).filter((s) => s !== side);
  let best: Move | null = null;
  let bestScore = -Infinity;
  for (const card of new Set(g.hand)) {
    for (const cell of targets(g, side, card)) {
      let score = rng();
      if (isRemoveJack(card)) {
        score += reach(g, g.chips[cell]!, cell, BLOCK) + 0.5 * reach(g, side, cell, BUILD);
      } else {
        score += reach(g, side, cell, BUILD);
        for (const r of rivals) score += reach(g, r, cell, BLOCK);
      }
      if (isJack(card)) score -= JACK_COST;
      if (score > bestScore) {
        bestScore = score;
        best = { type: 'play', card, cell };
      }
    }
  }
  return best;
}
