// Plays real games over real WebSockets against a locally running server.
// Start it first:  npx wrangler dev --port 8799 --var TIME_SCALE:0.02
// Scenarios use separate rooms, so they run at the same time.
import assert from 'node:assert/strict';
import { chooseMove } from '../shared/bot.ts';
import type { ClientMessage, RoomView, Score, ServerMessage } from '../shared/protocol.ts';

const BASE = process.env.BASE ?? 'http://localhost:8799';

class Client {
  ws!: WebSocket;
  room: RoomView | null = null;
  token?: string;
  said: { id: string; n: number }[] = [];
  pic = 0;
  errors: { message: string; fatal?: boolean }[] = [];
  raw: string[] = [];
  auto = false;
  code: string;
  name: string;
  constructor(code: string, name: string) { this.code = code; this.name = name; }

  async connect(token = this.token) {
    this.ws = new WebSocket(`${BASE.replace('http', 'ws')}/api/rooms/${this.code}/ws`);
    this.ws.onmessage = (e) => {
      if (e.data === 'pong') return;
      this.raw.push(e.data);
      const m = JSON.parse(e.data) as ServerMessage;
      if (m.t === 'welcome') this.token = m.token;
      if (m.t === 'said') this.said.push({ id: m.id, n: m.n });
      if (m.t === 'error') this.errors.push(m);
      if (m.t === 'room') { this.room = m.room; if (this.auto) this.takeTurn(); }
    };
    await new Promise((ok, bad) => { this.ws.onopen = ok; this.ws.onerror = bad; });
    this.send({ t: 'hello', name: this.name, pic: this.pic, token });
    return this;
  }
  send(m: ClientMessage) { this.ws.send(JSON.stringify(m)); }
  takeTurn() {
    const g = this.room?.game;
    if (!g || g.over || g.turn !== g.seat) return;
    const move = chooseMove(g, Math.random);
    if (move) this.send({ t: 'move', moveNo: g.moveNo, move });
  }
  playOn() { this.auto = true; this.takeTurn(); }
}

async function until(what: string, test: () => unknown, ms = 40_000) {
  const end = Date.now() + ms;
  while (!test()) {
    if (Date.now() > end) throw new Error(`Timed out waiting for: ${what}`);
    await new Promise((r) => setTimeout(r, 10));
  }
}
/** Games vary a lot in length, so fail on a stall rather than on total time. */
async function untilOver(c: Client) {
  while (c.room!.phase !== 'over') {
    const { moveNo } = c.room!.game!;
    await until(`a move after move ${moveNo}`, () => c.room!.phase === 'over' || c.room!.game!.moveNo > moveNo, 10_000);
  }
}
async function newRoom(family?: string) {
  const r = await fetch(`${BASE}/api/rooms`, { method: 'POST', body: JSON.stringify({ family }) });
  assert.equal(r.status, 200);
  return ((await r.json()) as { code: string }).code;
}
async function scores(family: string) {
  const r = await fetch(`${BASE}/api/family/${family}`);
  assert.equal(r.status, 200);
  return ((await r.json()) as { scores: Score[] }).scores;
}
async function pair(turnSeconds = 60, family?: string) {
  const code = await newRoom(family);
  const a = await new Client(code, 'Ann').connect();
  await until('Ann in', () => a.room);
  const b = await new Client(code, 'Bob').connect();
  await until('both in', () => a.room!.players.length === 2 && b.room);
  if (turnSeconds !== a.room!.turnSeconds) {
    a.send({ t: 'config', sides: 2, turnSeconds });
    await until('timer set', () => a.room!.turnSeconds === turnSeconds);
  }
  a.send({ t: 'start' });
  await until('started', () => a.room!.game && b.room!.game);
  return { code, a, b };
}

const scenarios: Record<string, () => Promise<void>> = {
  async 'two people play a full game, then a rematch'() {
    const { a, b } = await pair();
    a.playOn(); b.playOn();
    await untilOver(a);
    await until('both see the end', () => b.room!.phase === 'over');
    assert.deepEqual(a.room!.game!.chips, b.room!.game!.chips);
    assert.equal(a.room!.wins[0]! + a.room!.wins[1]!, a.room!.game!.winner === null ? 0 : 1);
    a.auto = b.auto = false;
    a.send({ t: 'start' });
    await until('rematch', () => b.room!.phase === 'playing' && b.room!.game!.moveNo === 0);
    assert.equal(b.room!.game!.turn, 1, 'the other side starts the rematch');
  },
  async 'three teams with computer players finish'() {
    const a = await new Client(await newRoom(), 'Ann').connect();
    await until('in', () => a.room);
    a.send({ t: 'config', sides: 3, turnSeconds: 0 });
    for (const side of [1, 2, 0, 1, 2]) a.send({ t: 'addBot', side });
    await until('six', () => a.room!.players.length === 6);
    a.send({ t: 'start' });
    await until('dealt', () => a.room!.game);
    a.playOn();
    await untilOver(a);
  },
  async 'nobody receives another hand or token'() {
    const { a, b } = await pair();
    await until('turn', () => b.room!.game);
    assert.ok(b.raw.every((m) => !m.includes(a.token!)));
    const view = JSON.stringify(b.room);
    for (const key of ['"hands"', '"deck"', '"discards"', '"token"']) assert.ok(!view.includes(key), key);
  },
  async 'cheating and repeated taps are refused'() {
    const { a, b } = await pair(0);
    const g = a.room!.game!;
    const move = chooseMove(g, Math.random)!;
    b.send({ t: 'move', moveNo: 0, move: { type: 'play', card: b.room!.game!.hand[0]!, cell: 1 } });
    await until('wrong turn', () => b.errors.length === 1);
    a.send({ t: 'move', moveNo: 0, move });
    a.send({ t: 'move', moveNo: 0, move });
    await until('double tap refused', () => a.errors.length === 1);
    await until('one move', () => b.room!.game!.moveNo === 1);
    b.send({ t: 'start' });
    b.send({ t: 'remove', id: a.room!.you });
    await until('guest cannot run the room', () => b.errors.length === 3);
    assert.equal(a.room!.game!.moveNo, 1);
  },
  async 'junk does not harm the room'() {
    const { a, b } = await pair(0);
    for (const junk of ['', '{', 'null', '[]', '{"t":"move"}', '{"t":"move","moveNo":0,"move":{"type":"play","card":"__","cell":"x"}}', 'x'.repeat(50_000)]) b.ws.send(junk);
    b.ws.send(new Uint8Array([1, 2, 3]));
    a.send({ t: 'move', moveNo: 0, move: chooseMove(a.room!.game!, Math.random)! });
    await until('still works', () => b.room!.game!.moveNo === 1);
  },
  async 'a dropped player returns to the same hand'() {
    const { a, b } = await pair(0);
    const hand = b.room!.game!.hand;
    const seat = b.room!.game!.seat;
    b.ws.close();
    await until('shown offline', () => a.room!.players.some((p) => !p.online));
    b.room = null;
    await b.connect();
    await until('back', () => b.room?.game);
    assert.deepEqual(b.room!.game!.hand, hand);
    assert.equal(b.room!.game!.seat, seat);
    await until('shown online', () => a.room!.players.every((p) => p.online));
  },
  async 'the timer plays for someone who does nothing'() {
    const { a, b } = await pair(30);
    await until('timer moved for Ann', () => a.room!.game!.moveNo >= 1);
    assert.equal(a.room!.lastByComputer, true, 'the move is labelled');
    if (b.room!.game!.turn === b.room!.game!.seat) {
      const n = b.room!.game!.moveNo;
      b.takeTurn();
      await until('Bob moved', () => a.room!.game!.moveNo > n);
      assert.equal(a.room!.lastByComputer, false, "a person's own move is not");
    }
  },
  async 'without a turn limit, the computer never plays for a person'() {
    const a = await new Client(await newRoom(), 'Ann').connect();
    await until('in', () => a.room);
    assert.equal(a.room!.turnSeconds, 0, 'no limit unless the host picks one');
    const { a: ann, b } = await pair(0);
    ann.takeTurn();
    await until("Bob's turn", () => ann.room!.game!.moveNo === 1);
    b.ws.close();
    await until('away', () => ann.room!.players.some((p) => !p.online));
    await new Promise((r) => setTimeout(r, 3000)); // 150 seconds of game time
    assert.equal(ann.room!.game!.moveNo, 1);
  },
  async 'someone who drops out gets 60 seconds to come back'() {
    const { a, b } = await pair(30);
    a.takeTurn();
    await until("Bob's turn", () => a.room!.game!.moveNo === 1);
    b.ws.close();
    const start = Date.now();
    await until('computer stepped in', () => a.room!.game!.moveNo > 1);
    const waited = (Date.now() - start) / 20; // game seconds at TIME_SCALE 0.02
    assert.ok(waited > 55 && waited < 90, `waited ${waited} seconds`);
    assert.equal(a.room!.lastByComputer, true);
  },
  async 'someone who leaves keeps their place, until the host uses the computer'() {
    const { a, b } = await pair(0);
    b.send({ t: 'leave' });
    await until('away', () => a.room!.players.some((p) => !p.online));
    a.takeTurn();
    await until("Bob's turn", () => a.room!.game!.moveNo === 1);
    await new Promise((r) => setTimeout(r, 1500));
    assert.equal(a.room!.game!.moveNo, 1, 'the computer waits');
    const bob = a.room!.players.find((p) => p.name === 'Bob')!;
    assert.equal(bob.bot, false);
    a.send({ t: 'remove', id: bob.id });
    await until('computer replied', () => a.room!.game!.moveNo >= 2);
    assert.equal(a.room!.lastByComputer, true);
    await b.connect();
    await until('taken back', () => a.room!.players.every((p) => !p.bot));
  },
  async 'a rematch does not swap a person for the computer'() {
    const { a, b } = await pair(0);
    a.playOn(); b.playOn();
    await untilOver(a);
    a.auto = false;
    b.send({ t: 'leave' });
    await until('left', () => a.room!.players.some((p) => p.bot));
    a.send({ t: 'start' });
    await until('refused', () => a.errors.some((e) => /Bob has left/.test(e.message)));
    assert.equal(a.room!.phase, 'over');
    a.send({ t: 'lobby' });
    await until('lobby without Bob', () => a.room!.phase === 'lobby' && a.room!.players.length === 1);
  },
  async 'the game pauses when everyone is away'() {
    const { a, b } = await pair(30);
    a.ws.close(); b.ws.close();
    await new Promise((r) => setTimeout(r, 200));
    a.room = null;
    await a.connect();
    await until('back', () => a.room?.game);
    const n = a.room!.game!.moveNo;
    a.ws.close();
    await new Promise((r) => setTimeout(r, 2500));
    a.room = null;
    await a.connect();
    await until('back again', () => a.room?.game);
    assert.ok(a.room!.game!.moveNo - n <= 1, 'no moves while empty');
  },
  async 'the scoreboard carries on in a new room'() {
    let family: string | undefined;
    let won = 0;
    for (const night of [1, 2]) {
      const { a, b }: { a: Client; b: Client } = await pair(60, family);
      if (family) assert.equal(a.room!.family, family);
      family = a.room!.family;
      a.playOn(); b.playOn();
      await untilOver(a);
      if (a.room!.game!.winner !== null) won++;
      let board: Score[] = [];
      for (let i = 0; i < 50 && board[0]?.played !== night; i++) {
        board = await scores(family);
        await new Promise((r) => setTimeout(r, 100));
      }
      assert.deepEqual(board.map((s) => [s.name, s.played]).sort(), [['Ann', night], ['Bob', night]]);
      assert.equal(board[0]!.won + board[1]!.won, won);
    }
    assert.deepEqual(await scores(crypto.randomUUID()), []);
    assert.equal((await fetch(`${BASE}/api/family/nonsense`)).status, 404);
  },
  async 'messages reach everyone, without flooding'() {
    const { a, b } = await pair(0);
    a.ws.send('{"t":"say","n":99}');
    for (let i = 0; i < 10; i++) a.send({ t: 'say', n: 1 });
    await until('heard', () => a.said.length && b.said.length);
    await new Promise((r) => setTimeout(r, 300));
    assert.deepEqual(b.said, [{ id: a.room!.you, n: 1 }]);
  },
  async 'pictures show, and two people can share a name'() {
    const code = await newRoom();
    const one = new Client(code, 'Sam');
    one.pic = 3;
    await one.connect();
    await until('in', () => one.room);
    const two = new Client(code, 'sam');
    two.pic = 5;
    await two.connect();
    await until('both', () => one.room!.players.length === 2);
    one.send({ t: 'addBot', side: 0 });
    await until('computer', () => one.room!.players.length === 3);
    assert.deepEqual(one.room!.players.slice(0, 2).map((p) => [p.name, p.pic]), [['Sam', 3], ['sam 2', 5]]);
    assert.equal(one.room!.players[2]!.pic, -1);
  },
  async 'bad joins get a clear message'() {
    const none = await new Client('ZZZZZ', 'Zed').connect();
    await until('no such game', () => none.errors[0]?.fatal);
    assert.match(none.errors[0]!.message, /No game has that code/);
    const { code } = await pair();
    const late = await new Client(code, 'Late').connect();
    await until('started', () => late.errors[0]?.fatal);
    assert.match(late.errors[0]!.message, /already started/);
    const thief = await new Client(code, 'Thief').connect('not-a-real-token');
    await until('bad token refused', () => thief.errors[0]?.fatal);
    const full = await newRoom();
    const host = await new Client(full, 'Host').connect();
    await until('in', () => host.room);
    for (let i = 0; i < 11; i++) host.send({ t: 'addBot', side: i % 2 });
    await until('12', () => host.room!.players.length === 12);
    const extra = await new Client(full, 'Extra').connect();
    await until('full', () => extra.errors[0]?.fatal);
    assert.match(extra.errors[0]!.message, /full/);
    const uneven = await new Client(await newRoom(), 'Solo').connect();
    await until('in', () => uneven.room);
    uneven.send({ t: 'start' });
    await until('refused', () => uneven.errors.length === 1);
  },
};

// ONLY=text runs just the scenarios whose name contains it; SKIP=text leaves them out.
const { ONLY, SKIP } = process.env;
const chosen = Object.keys(scenarios).filter((n) => (!ONLY || n.includes(ONLY)) && (!SKIP || !n.includes(SKIP)));
const results = await Promise.allSettled(chosen.map((name) => scenarios[name]!()));
chosen.forEach((name, i) => {
  const r = results[i]!;
  console.log(r.status === 'fulfilled' ? `PASS ${name}` : `FAIL ${name}\n     ${r.reason?.stack ?? r.reason}`);
});
process.exit(results.some((r) => r.status === 'rejected') ? 1 : 0);
