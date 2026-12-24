import { useEffect, useState } from 'preact/hooks';
import { chooseMove } from '../shared/bot.ts';
import { applyMove, newGame, viewFor, type GameState, type Move } from '../shared/engine.ts';
import type { ClientMessage, RoomView } from '../shared/protocol.ts';
import { store } from './store.ts';
import { Table } from './table.tsx';

const rng = () => crypto.getRandomValues(new Uint32Array(1))[0]! / 2 ** 32;
const deal = () => newGame(2, 2, rng, rng() < 0.5 ? 0 : 1);

/** One person against the computer. Runs on the phone, so it works with no internet. */
export function Solo({ onLeave }: { onLeave(): void }) {
  const [game, setGame] = useState<GameState>(() => {
    const saved = store.solo();
    return saved && !saved.over ? saved : deal();
  });

  function play(seat: number, move: Move) {
    setGame((g) => {
      const r = applyMove(g, seat, move, rng);
      return r.ok ? r.state : g;
    });
  }
  useEffect(() => {
    store.setSolo(game);
    if (game.over || game.turn !== 1) return;
    const t = setTimeout(() => {
      const move = chooseMove(viewFor(game, 1), rng);
      if (move) play(1, move);
    }, 1000);
    return () => clearTimeout(t);
  }, [game]);

  const room: RoomView = {
    code: '', phase: game.over ? 'over' : 'playing', sides: 2, turnSeconds: 0, you: 'you', hostId: 'you', wins: [], family: '',
    players: [
      { id: 'you', name: store.name() || 'You', pic: store.pic(), bot: false, side: 0, online: true },
      { id: 'bot', name: 'Computer', pic: -1, bot: true, side: 1, online: true },
    ],
    game: viewFor(game, 0), timeLeft: null,
  };
  function send(m: ClientMessage) {
    if (m.t === 'move') play(0, m.move);
    if (m.t === 'start') setGame(deal());
  }
  return <Table room={room} link="open" send={send} onLeave={onLeave} solo />;
}
