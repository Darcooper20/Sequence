import { useCallback, useEffect, useRef, useState } from 'preact/hooks';
import { CODE_PATTERN, type ClientMessage, type RoomView } from '../shared/protocol.ts';
import type { Said } from './chat.tsx';
import { Home } from './home.tsx';
import { Lobby } from './lobby.tsx';
import { RoomConnection, type Link } from './net.ts';
import { Solo } from './solo.tsx';
import { store } from './store.ts';
import { Table } from './table.tsx';
import { UpdatePrompt } from './update.tsx';

type Route = { at: 'home' } | { at: 'solo' } | { at: 'room'; code: string };

function currentRoute(): Route {
  if (location.pathname === '/solo') return { at: 'solo' };
  const code = /^\/r\/([^/]+)\/?$/.exec(location.pathname)?.[1]?.toUpperCase();
  return code && CODE_PATTERN.test(code) ? { at: 'room', code } : { at: 'home' };
}

export function App() {
  const [route, setRoute] = useState(currentRoute);
  const [notice, setNotice] = useState('');

  useEffect(() => {
    const back = () => setRoute(currentRoute());
    window.addEventListener('popstate', back);
    return () => window.removeEventListener('popstate', back);
  }, []);
  useEffect(() => {
    if (!notice) return;
    const t = setTimeout(() => setNotice(''), 5000);
    return () => clearTimeout(t);
  }, [notice]);

  const go = useCallback((path: string) => {
    if (path !== location.pathname) history.pushState(null, '', path);
    setRoute(currentRoute());
  }, []);

  // An invite link opened by someone new: ask for a name first.
  const needsName = route.at === 'room' && !store.token(route.code) && !store.name();

  return (
    <>
      <UpdatePrompt />
      {route.at === 'solo' ? <Solo onLeave={() => go('/')} />
        : route.at === 'room' && !needsName
          ? <Room key={route.code} code={route.code} onNotice={setNotice} onLeave={() => go('/')} />
          : <Home invite={route.at === 'room' ? route.code : ''} go={go} onNotice={setNotice} />}
      <div class="notice" role="alert" hidden={!notice}>{notice}</div>
    </>
  );
}

let saidCount = 0;

function Room({ code, onNotice, onLeave }: { code: string; onNotice(m: string): void; onLeave(): void }) {
  const [room, setRoom] = useState<RoomView | null>(null);
  const [link, setLink] = useState<Link>('connecting');
  const [said, setSaid] = useState<Said[]>([]);
  const conn = useRef<RoomConnection | null>(null);

  useEffect(() => {
    const c = new RoomConnection(code, store.name(), {
      onLink: setLink,
      onRoom: (r) => {
        store.setLast(code);
        // The first finished game decides which scoreboard this phone's own games use.
        if (r.phase === 'over' && !store.family()) store.setFamily(r.family);
        setRoom(r);
      },
      onSaid: (id, n) => {
        const key = ++saidCount;
        setSaid((all) => [...all.slice(-2), { key, id, n }]);
        setTimeout(() => setSaid((all) => all.filter((m) => m.key !== key)), 4000);
      },
      onError: (message, fatal) => {
        onNotice(message);
        if (fatal) { store.forget(code); onLeave(); }
      },
    });
    conn.current = c;
    return () => c.close();
  }, [code]);

  const send = useCallback((m: ClientMessage) => {
    if (!conn.current?.send(m)) onNotice('Not connected. Reconnecting now.');
  }, []);
  const leave = useCallback(() => {
    conn.current?.send({ t: 'leave' });
    // In a game the seat is kept, so leave the way back open.
    if (room?.phase !== 'playing') store.forget(code);
    onLeave();
  }, [room?.phase]);

  if (!room) {
    return (
      <main class="waiting">
        <p>{link === 'lost' ? 'Cannot reach the game. Trying again.' : `Joining game ${code}`}</p>
        <button class="btn quiet" onClick={onLeave}>Back to start</button>
      </main>
    );
  }
  return room.phase === 'lobby'
    ? <Lobby room={room} link={link} send={send} onLeave={leave} onNotice={onNotice} />
    : <Table room={room} link={link} send={send} onLeave={leave} said={said} />;
}
