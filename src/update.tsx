import { useEffect, useState } from 'preact/hooks';
import { registerSW } from 'virtual:pwa-register';

type Status = 'none' | 'ask' | 'updating';

const LONG_AWAY = 5 * 60_000;
const RETRY_AFTER = 60_000;

let status: Status = 'none';
let tell: ((s: Status) => void) | null = null;
function setStatus(s: Status) { status = s; tell?.(s); }

/** Whether the player has done anything since opening the app, or coming back after a while. */
let touched = false;
let leftAt = 0;
for (const type of ['pointerdown', 'keydown']) addEventListener(type, () => { touched = true; }, true);

/** False if an automatic update was tried moments ago, so a failing one cannot reload for ever. */
function mayUpdateAlone(): boolean {
  try {
    if (Date.now() - Number(sessionStorage.getItem('rj:updated') ?? 0) < RETRY_AFTER) return false;
    sessionStorage.setItem('rj:updated', String(Date.now()));
    return true;
  } catch { return false; }
}

registerSW({
  immediate: true,
  // Just opened: update straight away. In the middle of something: ask first.
  onNeedRefresh() { if (!touched && mayUpdateAlone()) void applyUpdate(); else setStatus('ask'); },
  onRegisteredSW(_url, r) {
    // Phones keep apps open for days, so also look whenever the app comes back on screen.
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState !== 'visible') { leftAt = Date.now(); return; }
      if (Date.now() - leftAt > LONG_AWAY) touched = false;
      if (navigator.onLine) r?.update().catch(() => {});
    });
  },
});

/** Reloads as soon as the waiting release has really taken over. */
async function applyUpdate() {
  setStatus('updating');
  let done = false;
  const reload = () => { if (!done) { done = true; location.reload(); } };
  // Never get stuck here. If this is too soon, the app simply asks.
  setTimeout(reload, 6000);
  const next = (await navigator.serviceWorker.getRegistration())?.waiting;
  if (!next) return reload();
  next.addEventListener('statechange', () => { if (next.state === 'activated' || next.state === 'redundant') reload(); });
  next.postMessage({ type: 'SKIP_WAITING' });
}

export function UpdatePrompt() {
  const [now, setNow] = useState(status);
  useEffect(() => {
    tell = setNow;
    setNow(status);
    return () => { tell = null; };
  }, []);
  if (now === 'none') return null;
  if (now === 'updating') return <section class="update" role="status"><p><b>Updating to the newest version.</b></p></section>;
  return (
    <section class="update" role="alert">
      <p><b>Update available.</b> Any game in progress is kept.</p>
      <button class="btn" onClick={() => void applyUpdate()}>Update now</button>
      <button class="btn quiet" onClick={() => setStatus('none')}>Later</button>
    </section>
  );
}
