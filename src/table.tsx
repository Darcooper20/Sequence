import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'preact/hooks';
import { BOARD, SIZE, cardName, isJack, isRemoveJack, rankLabel, turned, type Card } from '../shared/board.ts';
import { chooseMove } from '../shared/bot.ts';
import { isDead, isLocked, sequencesToWin, sideOf, targets, type GameView, type Move } from '../shared/engine.ts';
import type { ClientMessage, RoomView } from '../shared/protocol.ts';
import { CardFace, Chip, Icon, Picture, SIDE_NAMES, Suit, isRed } from './art.tsx';
import { Bubbles, ChatButton, type Said } from './chat.tsx';
import type { Link } from './net.ts';
import { RulesButton } from './rules.tsx';
import { ScoresButton } from './scores.tsx';
import { isMuted, play, setMuted } from './sound.ts';
import { store } from './store.ts';

interface Props {
  room: RoomView;
  link: Link;
  send(m: ClientMessage): void;
  onLeave(): void;
  solo?: boolean;
  said?: Said[];
}

const NOBODY: Said[] = [];

/** Plays a sound for each change, but not for the position the screen opened on. */
function useSounds(g: GameView, side: number, myTurn: boolean, said: Said[]) {
  const seen = useRef(g);
  useEffect(() => {
    const before = seen.current;
    seen.current = g;
    if (before === g || (before.moveNo === g.moveNo && before.turn === g.turn)) return;
    if (g.over) { if (!before.over) play(g.winner === side ? 'win' : 'lose'); return; }
    if (g.moveNo > before.moveNo && g.last) play(g.last.sequences ? 'five' : g.last.kind);
    if (myTurn && before.turn !== g.turn) play('turn');
  }, [g]);
  const newest = said.at(-1)?.key;
  useEffect(() => { if (newest) play('message'); }, [newest]);
}

function SoundButton() {
  const [off, setOff] = useState(isMuted);
  return (
    <button type="button" class="icon" aria-label="Sound" aria-pressed={!off} onClick={() => { setMuted(!off); setOff(!off); }}>
      <Icon name={off ? 'mute' : 'sound'} />
    </button>
  );
}

/** Keeps the screen on while a game is open. */
function useWakeLock() {
  useEffect(() => {
    let lock: WakeLockSentinel | null = null;
    let gone = false;
    const ask = async () => {
      if (document.visibilityState !== 'visible') return;
      try {
        lock = await navigator.wakeLock?.request('screen');
        if (gone) void lock?.release();
      } catch { /* not allowed, for example on low battery */ }
    };
    void ask();
    document.addEventListener('visibilitychange', ask);
    return () => {
      gone = true;
      document.removeEventListener('visibilitychange', ask);
      void lock?.release();
    };
  }, []);
}

function Countdown({ room }: { room: RoomView }) {
  const [left, setLeft] = useState<number | null>(null);
  useEffect(() => {
    if (room.timeLeft === null) { setLeft(null); return; }
    const end = performance.now() + room.timeLeft;
    const tick = () => setLeft(Math.max(0, Math.ceil((end - performance.now()) / 1000)));
    tick();
    const t = setInterval(tick, 250);
    return () => clearInterval(t);
  }, [room]);
  if (left === null) return null;
  return (
    <span class={`clock ${left <= 10 ? 'late' : ''}`} aria-hidden="true">
      {Math.floor(left / 60)}:{String(left % 60).padStart(2, '0')}
    </span>
  );
}

function describeLast(room: RoomView, g: GameView): string {
  if (!g.last) return '';
  const { seat, kind, card, cell, sequences } = g.last;
  let who = seat === g.seat ? 'You' : room.players[seat]?.name ?? 'Someone';
  if (room.lastByComputer) who = `Computer, for ${seat === g.seat ? 'you' : who},`;
  if (kind === 'swap') return `${who} swapped a dead ${cardName(card)}.`;
  const where = cardName(BOARD[cell!]!);
  if (kind === 'remove') return `${who} removed the chip on the ${where}.`;
  return `${who} played the ${isJack(card) ? `wild jack on the ${where}` : where}.${sequences ? ' Five in a row!' : ''}`;
}

export function Table({ room, link, send, onLeave, solo, said = NOBODY }: Props) {
  const g = room.game!;
  const side = sideOf(g.seat, g.sides);
  const myTurn = !g.over && g.turn === g.seat;
  const [picked, setPicked] = useState<number | null>(null);
  const [aim, setAim] = useState<number | null>(null);
  const [tip, setTip] = useState<number | null>(null);
  const [turns, setTurns] = useState(store.turns);
  const [sent, setSent] = useState(false);
  const confirmLeave = useRef<HTMLDialogElement>(null);
  const strip = useRef<HTMLUListElement>(null);
  useWakeLock();
  useSounds(g, side, myTurn, said);

  // A new position clears any half-made choice; any reply lets the player act again.
  // Layout effects, so this happens before the new turn shows and cannot undo a quick tap.
  useLayoutEffect(() => { setPicked(null); setAim(null); setTip(null); }, [g.moveNo, g.turn, room.phase]);
  useLayoutEffect(() => setSent(false), [room]);
  useEffect(() => { if (myTurn && navigator.userActivation?.hasBeenActive) navigator.vibrate?.(60); }, [myTurn]);
  useEffect(() => {
    strip.current?.children[g.turn]?.scrollIntoView({ block: 'nearest', inline: 'center' });
  }, [g.turn]);

  const card: Card | null = picked === null ? null : g.hand[picked] ?? null;
  const dead = card !== null && isDead(g, card);
  const open = useMemo(() => new Set(card ? targets(g, side, card) : []), [g, card]);
  const canPlay = myTurn && !sent && link === 'open';

  function act(move: Move) {
    setSent(true);
    send({ t: 'move', moveNo: g.moveNo, move });
  }
  /** Uses the computer player's own judgement, and only what this player can see. */
  function hint() {
    const move = chooseMove(g, () => 0);
    if (!move) return;
    setPicked(g.hand.indexOf(move.card));
    setAim(move.type === 'play' && isJack(move.card) ? move.cell : null);
    setTip(move.type === 'play' ? move.cell : null);
  }
  function rotate() {
    const next = (turns + 1) % 4;
    store.setTurns(next);
    setTurns(next);
  }
  function tapCell(cell: number) {
    if (!card || !canPlay || !open.has(cell)) return;
    // Jacks have many targets packed close together, so ask before using one.
    if (isJack(card)) setAim(cell);
    else act({ type: 'play', card, cell });
  }

  const turnOf = room.players[g.turn];
  const prompt = link !== 'open' ? 'Connection lost. Reconnecting.'
    : !myTurn ? `${turnOf?.name}'s turn${turnOf?.bot && !solo ? ' (computer)' : turnOf && !turnOf.online ? ' (away)' : ''}`
    : !card ? 'Your turn. Pick a card.'
    : dead ? (g.swapped ? 'Dead card. You have already swapped this turn.' : 'Dead card. Both spaces are taken.')
    : tip !== null ? `Hint: ${isRemoveJack(card) ? 'remove the chip that is lit up' : 'play on the space that is lit up'}.`
    : open.size === 0 ? 'No chip to remove yet. Pick another card.'
    : isRemoveJack(card) ? 'Tap a rival chip to remove.'
    : 'Tap a space to place your chip.';
  const isHost = room.hostId === room.you;
  const won = g.winner === side;

  return (
    <main class="table">
      <header class="bar">
        <button class="btn quiet" onClick={() => (g.over ? onLeave() : confirmLeave.current?.showModal())}>Leave</button>
        <ul class="score" aria-label={`First to ${sequencesToWin(g.sides)}`}>
          {Array.from({ length: g.sides }, (_, s) => {
            const made = g.sequences.filter((q) => q.side === s).length;
            return (
              <li key={s} class={`side-${s}`} aria-label={`${SIDE_NAMES[s]}: ${made} of ${sequencesToWin(g.sides)} rows`}>
                <Chip side={s} />
                {Array.from({ length: sequencesToWin(g.sides) }, (_, i) => <i key={i} class={i < made ? 'made' : ''} />)}
              </li>
            );
          })}
        </ul>
        <div class="tools">
          <button type="button" class="icon" aria-label="Turn the board" onClick={rotate}><Icon name="rotate" /></button>
          <SoundButton />
          <RulesButton icon />
        </div>
      </header>

      <div class="people">
      <ul class="players" ref={strip}>
        {room.players.map((p, seat) => (
          <li key={p.id} class={`${seat === g.turn && !g.over ? 'active' : ''} ${p.online ? '' : 'away'}`}
            aria-current={seat === g.turn && !g.over ? 'true' : undefined}>
            <Chip side={sideOf(seat, g.sides)} />
            <Picture pic={p.pic} />
            <span>{seat === g.seat ? 'You' : p.name}</span>
            {p.bot && !solo && <small>Computer</small>}
            {isHost && !solo && !p.bot && seat !== g.seat && !p.online && !g.over && (
              <button class="btn quiet small" onClick={() => send({ t: 'remove', id: p.id })}>Use computer</button>
            )}
          </li>
        ))}
      </ul>
      {!solo && <ChatButton disabled={link !== 'open'} onSay={(n) => send({ t: 'say', n })} />}
      </div>

      <div class="board-area">
        <Bubbles said={said} players={room.players} you={room.you} />
        <div class={`board side-${side} ${card && !dead ? 'choosing' : ''}`} role="group" aria-label="Board">
          {BOARD.map((_, place) => {
            const cell = turned(place, (4 - turns) % 4);
            const c = BOARD[cell]!;
            const chip = g.chips[cell];
            const free = c === 'FREE';
            const target = open.has(cell);
            const label = free ? 'Free corner'
              : `${cardName(c)}, row ${Math.floor(place / SIZE) + 1}, column ${(place % SIZE) + 1}, ${chip === null ? 'open' : SIDE_NAMES[chip!]}${isLocked(g, cell) ? ', locked' : ''}`;
            return (
              <button key={cell} type="button" aria-label={label} disabled={!target || !canPlay} onClick={() => tapCell(cell)}
                class={`cell ${free ? 'free' : isRed(c) ? 'red' : ''} ${target ? 'target' : ''} ${aim === cell ? 'aim' : ''} ${tip === cell ? 'tip' : ''} ${g.last?.cell === cell ? 'last' : ''}`}>
                {free
                  ? <svg viewBox="0 0 24 24" aria-hidden="true"><path d="m12 2 3 6.800 7.300.700-5.500 4.900 1.600 7.200L12 17.800l-6.400 3.800 1.600-7.200L1.700 9.500 9 8.800Z" fill="currentColor" /></svg>
                  : <span class="spot"><b>{rankLabel(c)}</b><Suit suit={c[1]!} /></span>}
                {chip !== null && <Chip side={chip!} />}
              </button>
            );
          })}
          <svg class="lines" viewBox="0 0 10 10" preserveAspectRatio="none" aria-hidden="true">
            {g.sequences.map((s, i) => {
              const [a, b] = [turned(s.cells[0]!, turns), turned(s.cells[4]!, turns)];
              const p = { x1: (a % SIZE) + 0.5, y1: Math.floor(a / SIZE) + 0.5, x2: (b % SIZE) + 0.5, y2: Math.floor(b / SIZE) + 0.5 };
              return <g key={i} class={`side-${s.side}`}><line {...p} class="edge" /><line {...p} class="core" /></g>;
            })}
          </svg>
        </div>
      </div>

      {g.over ? (
        <section class="result" role="status">
          <h2>{g.winner === null ? 'It is a draw' : won ? 'You win!' : `${SIDE_NAMES[g.winner]} wins`}</h2>
          {room.wins.length > 0 && <p>Games won: {room.wins.map((w, s) => `${SIDE_NAMES[s]} ${w}`).join(', ')}</p>}
          {isHost ? (
            <div class="row">
              <button class="btn" onClick={() => send({ t: 'start' })}>Play again</button>
              {!solo && <button class="btn second" onClick={() => send({ t: 'lobby' })}>Change teams</button>}
            </div>
          ) : <p class="hint">Waiting for {room.players.find((p) => p.id === room.hostId)?.name ?? 'the host'} to start the next game.</p>}
          {!solo && <ScoresButton family={room.family} />}
        </section>
      ) : (
        <>
          <section class={`say ${myTurn ? 'mine' : ''}`}>
            <div role="status">
              <strong>{prompt}</strong>
              <span>{describeLast(room, g)}</span>
            </div>
            <Countdown room={room} />
            {canPlay && aim === null && tip === null && !(dead && !g.swapped) && <button class="btn second" onClick={hint}>Hint</button>}
            {dead && !g.swapped && <button class="btn" disabled={!canPlay} onClick={() => act({ type: 'swap', card: card! })}>Swap card</button>}
            {aim !== null && card && (
              <button class="btn" disabled={!canPlay} onClick={() => act({ type: 'play', card, cell: aim })}>
                {isRemoveJack(card) ? 'Remove chip' : 'Place chip'}
              </button>
            )}
          </section>
          <div class="hand" role="group" aria-label="Your cards">
            {g.hand.map((c, i) => (
              <button key={`${i}${c}`} type="button" aria-pressed={picked === i} disabled={!myTurn}
                aria-label={`${cardName(c)}${isJack(c) ? (isRemoveJack(c) ? ', removes a chip' : ', wild') : isDead(g, c) ? ', dead card' : ''}`}
                class={`card ${picked === i ? 'picked' : ''} ${isDead(g, c) ? 'dead' : ''}`}
                onClick={() => { setAim(null); setTip(null); setPicked(picked === i ? null : i); }}>
                <CardFace card={c} />
              </button>
            ))}
          </div>
        </>
      )}

      <dialog ref={confirmLeave} aria-label="Leave the game?">
        <h2>Leave the game?</h2>
        <p>{solo ? 'Your game is saved on this phone.' : room.turnSeconds === 0 ? 'Your place is kept until you come back.' : 'Your place is kept. If your time runs out, the computer plays that turn.'}</p>
        <form method="dialog" class="row">
          <button class="btn">Keep playing</button>
          <button class="btn second" onClick={onLeave}>Leave game</button>
        </form>
      </dialog>
    </main>
  );
}
