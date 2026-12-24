import { useEffect, useState } from 'preact/hooks';
import { CODE_LENGTH, CODE_PATTERN, MAX_NAME, cleanName } from '../shared/protocol.ts';
import { CardFace } from './art.tsx';
import { LookButton } from './look.tsx';
import { createRoom } from './net.ts';
import { RulesButton } from './rules.tsx';
import { ScoresButton } from './scores.tsx';
import { store } from './store.ts';

interface InstallEvent extends Event { prompt(): Promise<unknown> }
let installEvent: InstallEvent | null = null;
const installWatchers = new Set<() => void>();
function setInstall(e: InstallEvent | null) {
  installEvent = e;
  installWatchers.forEach((f) => f());
}
window.addEventListener('beforeinstallprompt', (e) => { e.preventDefault(); setInstall(e as InstallEvent); });
window.addEventListener('appinstalled', () => setInstall(null));

const isInstalled = () => matchMedia('(display-mode: standalone)').matches || 'standalone' in navigator && navigator.standalone === true;
const isApple = /iPhone|iPad/.test(navigator.userAgent);

function Install() {
  const [, refresh] = useState(0);
  useEffect(() => {
    const f = () => refresh((n) => n + 1);
    installWatchers.add(f);
    return () => { installWatchers.delete(f); };
  }, []);
  if (isInstalled()) return null;
  if (installEvent) {
    return <button class="btn quiet" onClick={async () => { await installEvent?.prompt(); setInstall(null); }}>Install the app</button>;
  }
  return isApple ? <p class="hint">To install, tap Share, then Add to Home Screen.</p> : null;
}

export function Home({ invite, go, onNotice }: { invite: string; go(path: string): void; onNotice(m: string): void }) {
  const [name, setName] = useState(store.name());
  const [code, setCode] = useState(invite);
  const [busy, setBusy] = useState(false);
  const last = store.last();
  const family = store.family();

  function ready(): boolean {
    const clean = cleanName(name);
    if (!clean) {
      onNotice('Enter your name first.');
      document.getElementById('name')?.focus();
      return false;
    }
    store.setName(clean);
    return true;
  }
  async function create() {
    if (!ready()) return;
    setBusy(true);
    try { go(`/r/${await createRoom()}`); }
    catch (e) { onNotice((e as Error).message); setBusy(false); }
  }
  function join(e: Event) {
    e.preventDefault();
    if (!ready()) return;
    if (CODE_PATTERN.test(code)) go(`/r/${code}`);
    else onNotice(`Game codes have ${CODE_LENGTH} letters. Check it and try again.`);
  }

  return (
    <main class="home">
      <div class="fan" aria-hidden="true">
        {['JS', 'JD', 'JC', 'JH'].map((c) => <div class="card" key={c}><CardFace card={c} /></div>)}
      </div>
      <h1>Rowdy Jacks</h1>
      <p class="lead">Play a card, place a chip, get five in a row.</p>

      <form class="panel" onSubmit={join}>
        <label for="name">Your name</label>
        <div class="join">
          <LookButton />
          <input id="name" value={name} maxLength={MAX_NAME} autocomplete="nickname" enterkeyhint="done"
            onInput={(e) => setName(e.currentTarget.value)} />
        </div>
        {!invite && <button type="button" class="btn" disabled={busy} onClick={create}>Start a new game</button>}
        <label for="code">{invite ? 'Game code' : 'Or join with a code'}</label>
        <div class="join">
          <input id="code" class="code" value={code} maxLength={CODE_LENGTH} autocomplete="off" autocapitalize="characters" spellcheck={false}
            onInput={(e) => setCode(e.currentTarget.value.toUpperCase().replace(/[^A-Z]/g, ''))} />
          <button class={invite ? 'btn' : 'btn second'}>Join game</button>
        </div>
      </form>

      <div class="extras">
        {last && !invite && <button class="btn second" onClick={() => go(`/r/${last}`)}>Return to game {last}</button>}
        <button class="btn quiet" onClick={() => go('/solo')}>Play the computer</button>
        {family && <ScoresButton family={family} />}
        <RulesButton />
        <Install />
      </div>
      <p class="version">Version {__APP_VERSION__}</p>
    </main>
  );
}
