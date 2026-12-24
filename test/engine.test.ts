import { describe, expect, it } from 'vitest';
import { ARM, BOARD, CORNERS, WINDOWS, fullDeck } from '../shared/board.ts';
import {
  applyMove, canSeat, findSequences, isDead, newGame, targets, viewFor, type GameState, type Move,
} from '../shared/engine.ts';
import { chooseMove } from '../shared/bot.ts';

function seeded(seed: number) {
  return () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const rng = seeded(1);

/** A two-player game with a chosen hand for seat 0 and chips already on the board. */
function setup(hand: string[], chips: Record<number, number> = {}, sides = 2): GameState {
  const g = newGame(sides, sides, seeded(7));
  g.hands[0] = hand;
  for (const [cell, side] of Object.entries(chips)) g.chips[Number(cell)] = side;
  return g;
}
function play(g: GameState, move: Move, seat = 0): GameState {
  const r = applyMove(g, seat, move, rng);
  if (!r.ok) throw new Error(r.error);
  return r.state;
}

describe('board and deck', () => {
  it('winds each suit in order towards the middle, with twins opposite', () => {
    expect(new Set([...ARM, ...ARM.map((c) => 99 - c)]).size).toBe(96);
    expect(BOARD.every((c, i) => c === BOARD[99 - i])).toBe(true);
    // Each card touches the next one, apart from the step over a free corner.
    const gaps = ARM.slice(1).filter((c, i) => ![1, 10].includes(Math.abs(c - ARM[i]!)));
    expect(gaps).toEqual([19]);
    expect(ARM.slice(0, 13).map((c) => BOARD[c]).join(' ')).toBe('2H 3H 4H 5H 6H 7H 8H 9H TH QH KH AH 2C');
  });

  it('has four free corners and every non-jack card exactly twice', () => {
    expect(CORNERS.every((c) => BOARD[c] === 'FREE')).toBe(true);
    const counts = new Map<string, number>();
    for (const c of BOARD) counts.set(c, (counts.get(c) ?? 0) + 1);
    expect(counts.get('FREE')).toBe(4);
    counts.delete('FREE');
    expect(counts.size).toBe(48);
    expect([...counts.values()].every((n) => n === 2)).toBe(true);
    expect([...counts.keys()].some((c) => c[0] === 'J')).toBe(false);
  });
  it('uses two full decks and 192 possible lines', () => {
    expect(fullDeck()).toHaveLength(104);
    expect(new Set(fullDeck()).size).toBe(52);
    expect(WINDOWS).toHaveLength(192);
  });
});

describe('dealing', () => {
  it.each([[2, 2, 7], [3, 3, 6], [4, 2, 6], [6, 2, 5], [6, 3, 5], [8, 2, 4], [9, 3, 4], [10, 2, 3], [12, 3, 3]])(
    '%i players on %i sides get %i cards', (players, sides, size) => {
      const g = newGame(players, sides, rng);
      expect(g.hands.every((h) => h.length === size)).toBe(true);
      expect(g.deck.length).toBe(104 - players * size);
    });
  it('rejects uneven teams', () => {
    for (const [p, s] of [[1, 2], [3, 2], [5, 2], [4, 3], [14, 2], [4, 4]]) expect(canSeat(p!, s!)).toBe(false);
  });
});

describe('playing cards', () => {
  it('places a chip only on a matching open space, then draws and passes the turn', () => {
    const cell = BOARD.indexOf('7H');
    const g = setup(['7H', '2S']);
    const before = JSON.stringify(g);
    const next = play(g, { type: 'play', card: '7H', cell });
    expect(next.chips[cell]).toBe(0);
    expect(next.hands[0]).toHaveLength(2);
    expect(next.turn).toBe(1);
    expect(JSON.stringify(g)).toBe(before);
    expect(applyMove(g, 0, { type: 'play', card: '7H', cell: BOARD.indexOf('8H') }, rng).ok).toBe(false);
  });
  it('rejects wrong turn, cards not held, occupied and nonsense cells', () => {
    const cell = BOARD.indexOf('7H');
    const g = setup(['7H'], { [cell]: 1 });
    expect(applyMove(g, 1, { type: 'play', card: '7H', cell }, rng).ok).toBe(false);
    expect(applyMove(g, 0, { type: 'play', card: '9C', cell }, rng).ok).toBe(false);
    for (const bad of [cell, -1, 100, 1.5, NaN]) {
      expect(applyMove(g, 0, { type: 'play', card: '7H', cell: bad }, rng).ok).toBe(false);
    }
  });
  it('two-eyed jacks go on any open space except corners', () => {
    const g = setup(['JC'], { 11: 1 });
    expect(targets(g, 0, 'JC')).toHaveLength(95);
    expect(targets(g, 0, 'JD')).not.toContain(0);
  });
  it('one-eyed jacks remove rival chips but not own or locked ones', () => {
    const g = setup(['JS'], { 11: 1, 12: 0, 21: 1, 22: 1, 23: 1, 24: 1, 25: 1 });
    g.sequences = [{ side: 1, cells: [21, 22, 23, 24, 25] }];
    expect(targets(g, 0, 'JS')).toEqual([11]);
    const next = play(g, { type: 'play', card: 'JS', cell: 11 });
    expect(next.chips[11]).toBeNull();
    expect(next.last?.kind).toBe('remove');
  });
  it('swaps one dead card per turn and keeps the turn', () => {
    const [a, b] = [BOARD.indexOf('7H'), BOARD.lastIndexOf('7H')];
    const g = setup(['7H', '7H', '2S'], { [a]: 0, [b]: 1 });
    expect(isDead(g, '7H')).toBe(true);
    const next = play(g, { type: 'swap', card: '7H' });
    expect(next.turn).toBe(0);
    expect(next.hands[0]).toHaveLength(3);
    expect(applyMove(next, 0, { type: 'swap', card: '7H' }, rng).ok).toBe(false);
    expect(applyMove(g, 0, { type: 'swap', card: '2S' }, rng).ok).toBe(false);
  });
  it('reshuffles discards when the deck runs out', () => {
    const g = setup(['7H']);
    g.deck = [];
    g.discards = ['2S', '3S'];
    const next = play(g, { type: 'play', card: '7H', cell: BOARD.indexOf('7H') });
    expect(next.hands[0]).toHaveLength(1);
    expect(next.deck).toHaveLength(2);
    expect(next.discards).toHaveLength(0);
  });
});

describe('sequences', () => {
  it.each([
    ['row', [31, 32, 33, 34], 35], ['column', [13, 23, 33, 43], 53],
    ['diagonal', [22, 33, 44, 55], 66], ['other diagonal', [27, 36, 45, 54], 63],
    ['gap in the middle', [31, 32, 34, 35], 33],
  ])('finds a %s', (_n, have, last) => {
    const g = setup(['JC'], Object.fromEntries(have.map((c) => [c, 0])));
    expect(play(g, { type: 'play', card: 'JC', cell: last }).sequences).toHaveLength(1);
  });
  it('counts a free corner', () => {
    const g = setup(['JC'], { 1: 0, 2: 0, 3: 0 });
    expect(play(g, { type: 'play', card: 'JC', cell: 4 }).sequences[0]!.cells).toEqual([0, 1, 2, 3, 4]);
  });
  it('does not wrap round the edge of the board', () => {
    const g = setup(['JC'], { 17: 0, 18: 0, 19: 0, 20: 0 });
    expect(play(g, { type: 'play', card: 'JC', cell: 21 }).sequences).toHaveLength(0);
  });
  it('six in a row is still one sequence; nine is two', () => {
    const chips = { 21: 0, 22: 0, 23: 0, 24: 0, 25: 0 };
    const six = setup(['JC'], chips);
    six.sequences = [{ side: 0, cells: [21, 22, 23, 24, 25] }];
    expect(play(six, { type: 'play', card: 'JC', cell: 26 }).sequences).toHaveLength(1);
    const nine = setup(['JC'], { 20: 0, 21: 0, 22: 0, 23: 0, 25: 0, 26: 0, 27: 0, 28: 0 });
    const done = play(nine, { type: 'play', card: 'JC', cell: 24 });
    expect(done.sequences).toHaveLength(2);
    expect(done.winner).toBe(0);
  });
  it('crossing sequences may share one chip', () => {
    const g = setup(['JC'], { 31: 0, 32: 0, 34: 0, 35: 0, 13: 0, 23: 0, 43: 0, 53: 0, 33: 0 });
    expect(findSequences(g, 0, 33)).toHaveLength(2);
  });
  it('two sides need two sequences, three sides need one', () => {
    const chips = { 31: 0, 32: 0, 33: 0, 34: 0 };
    expect(play(setup(['JC'], chips, 2), { type: 'play', card: 'JC', cell: 35 }).over).toBe(false);
    const three = play(setup(['JC'], chips, 3), { type: 'play', card: 'JC', cell: 35 });
    expect(three.winner).toBe(0);
    expect(applyMove(three, 1, { type: 'play', card: three.hands[1]![0]!, cell: 50 }, rng).ok).toBe(false);
  });
});

describe('stuck games', () => {
  it('skips a player who cannot move', () => {
    const g = newGame(3, 3, seeded(3));
    g.hands = [['7H'], ['JS'], ['2S']];
    g.deck = ['3S'];
    // Seat 1 holds only a remove-jack. Lock the one chip on the board so it has no target.
    const cell = BOARD.indexOf('7H');
    g.sequences = [{ side: 2, cells: [cell] }];
    expect(play(g, { type: 'play', card: '7H', cell }).turn).toBe(2);
  });
  it('is a draw when nobody can move', () => {
    const g = setup(['JC']);
    g.hands = [['JC'], ['JC']];
    g.deck = ['JD'];
    g.chips = BOARD.map((c, i) => (c === 'FREE' || i === 50 ? null : (Math.floor(i / 10) + Math.floor((i % 10) / 2)) % 2));
    const end = play(g, { type: 'play', card: 'JC', cell: 50 });
    expect(end.over).toBe(true);
    expect(end.winner).toBeNull();
  });
});

describe('secrecy', () => {
  it("a view holds only that player's hand", () => {
    const v = viewFor(newGame(4, 2, rng), 2) as unknown as Record<string, unknown>;
    expect(v.hand).toHaveLength(6);
    for (const key of ['hands', 'deck', 'discards']) expect(v).not.toHaveProperty(key);
  });
});

describe('whole games between bots', () => {
  it.each([[2, 2], [3, 3], [4, 2], [6, 3], [12, 2]])('%i players on %i sides always finish legally', (players, sides) => {
    let wins = 0;
    for (let seed = 0; seed < 25; seed++) {
      const r = seeded(seed * 97 + players);
      let g = newGame(players, sides, r, seed);
      while (!g.over) {
        const move = chooseMove(viewFor(g, g.turn), r);
        expect(move).not.toBeNull();
        const res = applyMove(g, g.turn, move!, r);
        if (!res.ok) throw new Error(res.error);
        g = res.state;
        expect(g.moveNo).toBeLessThan(3000);
        expect(g.hands.flat().length + g.deck.length + g.discards.length).toBe(104);
      }
      if (g.winner !== null) wins++;
    }
    expect(wins).toBeGreaterThan(20);
  });
});
