import { useEffect, useState } from 'preact/hooks';
import { registerSW } from 'virtual:pwa-register';

let ready = false;
let tell: (() => void) | null = null;
let registration: ServiceWorkerRegistration | undefined;

registerSW({
  immediate: true,
  onNeedRefresh() { ready = true; tell?.(); },
  onRegisteredSW(_url, r) {
    registration = r;
    // Phones keep apps open for days, so also look whenever the app comes back on screen.
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'visible' && navigator.onLine) r?.update().catch(() => {});
    });
  },
});

/** Reloads as soon as the waiting release has really taken over. */
function applyUpdate() {
  let done = false;
  const reload = () => { if (!done) { done = true; location.reload(); } };
  const next = registration?.waiting;
  if (!next) return reload();
  next.addEventListener('statechange', () => { if (next.state === 'activated' || next.state === 'redundant') reload(); });
  next.postMessage({ type: 'SKIP_WAITING' });
  // Never leave the button stuck. If this is too soon, the app simply asks again.
  setTimeout(reload, 6000);
}

export function UpdatePrompt() {
  const [show, setShow] = useState(ready);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    tell = () => setShow(true);
    if (ready) setShow(true);
    return () => { tell = null; };
  }, []);
  if (!show) return null;
  return (
    <section class="update" role="alert">
      <p><b>Update available.</b> Any game in progress is kept.</p>
      <button class="btn" disabled={busy} onClick={() => { setBusy(true); applyUpdate(); }}>{busy ? 'Updating' : 'Update now'}</button>
      <button class="btn quiet" onClick={() => setShow(false)}>Later</button>
    </section>
  );
}
