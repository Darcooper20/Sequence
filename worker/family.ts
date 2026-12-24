import { DurableObject } from 'cloudflare:workers';
import type { Score } from '../shared/protocol.ts';
import type { Env } from './room.ts';

export interface GameResult {
  /** Unique per game, so a result sent twice counts once. */
  id: string;
  players: { name: string; pic: number; won: boolean }[];
}

interface Board { scores: Record<string, Score>; seen: string[] }

/**
 * One family's scoreboard. People are matched by name, so a score survives a new phone
 * and several children can share one tablet.
 */
export class Family extends DurableObject<Env> {
  private async load(): Promise<Board> {
    return (await this.ctx.storage.get<Board>('board')) ?? { scores: {}, seen: [] };
  }

  async record(result: GameResult) {
    const board = await this.load();
    if (board.seen.includes(result.id)) return;
    board.seen = [...board.seen, result.id].slice(-200);
    for (const p of result.players) {
      const key = `n:${p.name.toLowerCase()}`;
      const old = board.scores[key];
      board.scores[key] = {
        name: p.name, pic: p.pic, won: (old?.won ?? 0) + (p.won ? 1 : 0), played: (old?.played ?? 0) + 1,
      };
    }
    await this.ctx.storage.put('board', board);
  }

  async scores(): Promise<Score[]> {
    const { scores } = await this.load();
    return Object.values(scores).sort((a, b) => b.won - a.won || a.played - b.played || a.name.localeCompare(b.name));
  }
}
