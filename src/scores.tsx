import { useRef, useState } from 'preact/hooks';
import type { Score } from '../shared/protocol.ts';
import { Picture } from './art.tsx';
import { store } from './store.ts';

export function ScoresButton({ family }: { family: string }) {
  const ref = useRef<HTMLDialogElement>(null);
  const [scores, setScores] = useState<Score[] | 'loading' | 'failed'>('loading');
  const [mine, setMine] = useState(store.family);

  async function open() {
    setMine(store.family());
    setScores('loading');
    ref.current?.showModal();
    try {
      const res = await fetch(`/api/family/${family}`);
      if (!res.ok) throw new Error();
      setScores(((await res.json()) as { scores: Score[] }).scores);
    } catch { setScores('failed'); }
  }

  return (
    <>
      <button type="button" class="btn quiet" onClick={open}>Family scores</button>
      <dialog ref={ref} aria-label="Family scores">
        <h2 tabIndex={-1} autofocus>Family scores</h2>
        {scores === 'loading' ? <p role="status">Loading scores</p>
          : scores === 'failed' ? <p role="status">Cannot load the scores. Check your internet, then open this again.</p>
          : scores.length === 0 ? <p>No scores yet. Finish a game with at least two people to start the board.</p>
          : (
            <table class="scores">
              <thead><tr><th>Player</th><th>Won</th><th>Played</th></tr></thead>
              <tbody>
                {scores.map((s) => (
                  <tr key={s.name}><th scope="row"><Picture pic={s.pic} />{s.name}</th><td>{s.won}</td><td>{s.played}</td></tr>
                ))}
              </tbody>
            </table>
          )}
        <p class="fine">Scores go by name, so play with the same name each time.</p>
        <div class="row">
          <button type="button" class="btn" onClick={() => ref.current?.close()}>Close</button>
          {/* Someone who began their own board can move to the one the family uses. */}
          {mine && mine !== family && (
            <button type="button" class="btn second" onClick={() => { store.setFamily(family); setMine(family); }}>Use this board for my games</button>
          )}
        </div>
      </dialog>
    </>
  );
}
