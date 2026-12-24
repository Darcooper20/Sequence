import { useRef } from 'preact/hooks';
import { SAYINGS, type PlayerView } from '../shared/protocol.ts';
import { Icon, Picture } from './art.tsx';

export interface Said { key: number; id: string; n: number }

export function ChatButton({ disabled, onSay }: { disabled: boolean; onSay(n: number): void }) {
  const ref = useRef<HTMLDialogElement>(null);
  return (
    <>
      <button type="button" class="icon" aria-label="Send a message" disabled={disabled} onClick={() => ref.current?.showModal()}><Icon name="chat" /></button>
      <dialog ref={ref} aria-label="Send a message" onClick={(e) => { if (e.target === ref.current) ref.current?.close(); }}>
        <h2 tabIndex={-1} autofocus>Send a message</h2>
        <div class="sayings">
          {SAYINGS.map((s, n) => (
            <button key={s} type="button" class={/\w/.test(s) ? 'btn second' : 'btn second emoji'}
              onClick={() => { onSay(n); ref.current?.close(); }}>{s}</button>
          ))}
        </div>
        <button type="button" class="btn quiet" onClick={() => ref.current?.close()}>Cancel</button>
      </dialog>
    </>
  );
}

export function Bubbles({ said, players, you }: { said: Said[]; players: PlayerView[]; you: string }) {
  return (
    <ul class="bubbles" aria-live="polite">
      {said.map((m) => {
        const p = players.find((x) => x.id === m.id);
        return p && <li key={m.key}><Picture pic={p.pic} /><b>{p.id === you ? 'You' : p.name}</b> {SAYINGS[m.n]}</li>;
      })}
    </ul>
  );
}
