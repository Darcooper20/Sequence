import { canSeat } from '../shared/engine.ts';
import { MAX_PLAYERS, TIMER_CHOICES, type ClientMessage, type RoomView } from '../shared/protocol.ts';
import { Chip, Picture, SIDE_NAMES } from './art.tsx';
import type { Link } from './net.ts';
import { RulesButton } from './rules.tsx';
import { ScoresButton } from './scores.tsx';

interface Props {
  room: RoomView;
  link: Link;
  send(m: ClientMessage): void;
  onLeave(): void;
  onNotice(m: string): void;
}

function whyNotReady(sizes: number[], sides: number): string | null {
  const total = sizes.reduce((a, b) => a + b, 0);
  if (sizes.some((n) => n !== sizes[0])) return 'Every team needs the same number of players. Add computer players to even them up.';
  return canSeat(total, sides) ? null : 'Add at least one player to each team.';
}

export function Lobby({ room, link, send, onLeave, onNotice }: Props) {
  const isHost = room.hostId === room.you;
  const me = room.players.find((p) => p.id === room.you)!;
  const teams = Array.from({ length: room.sides }, (_, s) => room.players.filter((p) => p.side === s));
  const blocked = whyNotReady(teams.map((t) => t.length), room.sides);
  const host = room.players.find((p) => p.id === room.hostId);

  async function invite() {
    const url = `${location.origin}/r/${room.code}`;
    try {
      if (navigator.share) await navigator.share({ title: 'Rowdy Jacks', text: `Join my game. The code is ${room.code}.`, url });
      else { await navigator.clipboard.writeText(url); onNotice('Invite link copied.'); }
    } catch (e) {
      if ((e as Error).name !== 'AbortError') onNotice(`Share this link: ${url}`);
    }
  }

  return (
    <main class="lobby">
      <header class="bar">
        <button class="btn quiet" onClick={onLeave}>Leave</button>
        {link !== 'open' && <span class="offline">Reconnecting</span>}
        <ScoresButton family={room.family} />
        <RulesButton />
      </header>

      <section class="invite">
        <p>Game code</p>
        <strong class="bigcode">{room.code}</strong>
        <button class="btn" onClick={invite}>Invite family</button>
      </section>

      <div class="teams">
        {teams.map((team, side) => (
          <section class={`team side-${side}`} key={side}>
            <h2><Chip side={side} />{SIDE_NAMES[side]}</h2>
            <ul>
              {team.map((p) => (
                <li key={p.id} class={p.online ? '' : 'away'}>
                  <span class="who">
                    <Picture pic={p.pic} /><b>{p.name}</b>
                    <small>{p.id === room.you ? 'You' : p.bot ? 'Computer' : p.online ? '' : 'Away'}{p.id === room.hostId && p.id !== room.you ? ' Host' : ''}</small>
                  </span>
                  {isHost && p.id !== room.you && (
                    <button class="icon" aria-label={`Remove ${p.name}`} onClick={() => send({ t: 'remove', id: p.id })}>
                      <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6 18 18M18 6 6 18" stroke="currentColor" stroke-width="2.500" stroke-linecap="round" /></svg>
                    </button>
                  )}
                </li>
              ))}
            </ul>
            <div class="team-actions">
              {me.side !== side && <button class="btn second" onClick={() => send({ t: 'side', side })}>Join {SIDE_NAMES[side]}</button>}
              {isHost && room.players.length < MAX_PLAYERS && (
                <button class="btn quiet" onClick={() => send({ t: 'addBot', side })}>Add computer</button>
              )}
            </div>
          </section>
        ))}
      </div>

      {isHost ? (
        <section class="setup">
          <fieldset>
            <legend>Teams</legend>
            {[2, 3].map((n) => (
              <label key={n}><input type="radio" name="sides" checked={room.sides === n}
                onChange={() => send({ t: 'config', sides: n, turnSeconds: room.turnSeconds })} /><span>{n}</span></label>
            ))}
          </fieldset>
          <fieldset>
            <legend>Time per turn</legend>
            {TIMER_CHOICES.map((s) => (
              <label key={s}><input type="radio" name="timer" checked={room.turnSeconds === s}
                onChange={() => send({ t: 'config', sides: room.sides, turnSeconds: s })} />
                <span>{s === 0 ? 'No limit' : s < 60 ? `${s} sec` : `${s / 60} min`}</span></label>
            ))}
          </fieldset>
          {room.turnSeconds > 0 && <p class="hint">If someone runs out of time, the computer plays that turn for them.</p>}
          <button class="btn start" disabled={blocked !== null} onClick={() => send({ t: 'start' })}>Start game</button>
          {blocked && <p class="hint">{blocked}</p>}
        </section>
      ) : <p class="hint" role="status">Waiting for {host?.name ?? 'the host'} to start the game.</p>}
    </main>
  );
}
