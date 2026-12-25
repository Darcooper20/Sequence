import { DurableObject } from 'cloudflare:workers';
import { chooseMove } from '../shared/bot.ts';
import { applyMove, canSeat, newGame, viewFor, type GameState, type Move } from '../shared/engine.ts';
import {
  MAX_NAME, MAX_PLAYERS, TIMER_CHOICES, parseClientMessage,
  type ClientMessage, type RoomView, type ServerMessage,
} from '../shared/protocol.ts';
import type { GameResult } from './family.ts';

export interface Env {
  ROOMS: DurableObjectNamespace<import('./room.ts').Room>;
  FAMILIES: DurableObjectNamespace<import('./family.ts').Family>;
  CREATE_LIMIT: RateLimit;
  /** Tests shrink this so turn timers and computer players run quickly. */
  TIME_SCALE: string;
}

interface Player {
  id: string;
  /** Secret held on that player's device. Null for computer players. */
  token: string | null;
  name: string;
  pic: number;
  side: number;
  /** The host handed this seat to the computer, or the person left once the game was over. */
  covered: boolean;
}

interface RoomState {
  code: string;
  phase: 'lobby' | 'playing' | 'over';
  sides: number;
  turnSeconds: number;
  players: Player[];
  wins: number[];
  gamesPlayed: number;
  family: string;
  /** Finished games the scoreboard has not confirmed yet. */
  unscored: GameResult[];
  game: GameState | null;
  /** When the current turn must be played by the computer. Null = wait. */
  turnDue: number | null;
  /** This turn was already extended for someone who dropped out. */
  waited?: boolean;
  /** The last move was the computer's, on behalf of a person. */
  lastByComputer?: boolean;
  expires: number;
}

const BOT_DELAY = 1_100;
/** How long someone who drops out has to come back, when turns are timed. */
const ABSENT_WAIT = 60_000;
const SCORE_RETRY = 30_000;
const SAY_EVERY = 800;
const ROOM_LIFETIME = 24 * 60 * 60 * 1000;
const BOT_NAMES = ['Ada', 'Bix', 'Cleo', 'Dot', 'Ezra', 'Fitz', 'Gus', 'Hattie', 'Ike', 'Juno', 'Kit', 'Lark'];

const rng = () => crypto.getRandomValues(new Uint32Array(1))[0]! / 2 ** 32;
const isBot = (p: Player) => p.token === null || p.covered;

export class Room extends DurableObject<Env> {
  private room: RoomState | null = null;
  private lastSaid = new Map<string, number>();

  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    ctx.setWebSocketAutoResponse(new WebSocketRequestResponsePair('ping', 'pong'));
    ctx.blockConcurrencyWhile(async () => {
      this.room = (await ctx.storage.get<RoomState>('room')) ?? null;
      if (this.room && !this.room.family) {
        // A room saved before scoreboards and pictures existed.
        this.room.family = crypto.randomUUID();
        this.room.unscored = [];
        for (const p of this.room.players) p.pic = p.token === null ? -1 : 0;
      }
    });
  }

  /** Claims this code. False if a game already uses it. */
  async open(code: string, family: string): Promise<boolean> {
    if (this.room) return false;
    this.room = {
      code, phase: 'lobby', sides: 2, turnSeconds: 0, players: [], wins: [0, 0, 0],
      gamesPlayed: 0, family, unscored: [], game: null, turnDue: null, expires: Date.now() + ROOM_LIFETIME,
    };
    await this.save();
    return true;
  }

  override async fetch(): Promise<Response> {
    const { 0: client, 1: server } = new WebSocketPair();
    this.ctx.acceptWebSocket(server);
    return new Response(null, { status: 101, webSocket: client });
  }

  override async webSocketMessage(ws: WebSocket, raw: string | ArrayBuffer) {
    const msg = parseClientMessage(raw);
    if (!msg) return;
    if (!this.room) {
      return this.send(ws, { t: 'error', message: 'No game has that code. Check it and try again.', fatal: true });
    }
    if (msg.t === 'hello') return this.join(ws, msg);
    const me = this.room.players.find((p) => p.id === this.idOf(ws));
    if (!me) return;
    if (msg.t === 'say') return this.say(this.room, me, msg.n);
    const problem = this.handle(this.room, me, msg);
    if (problem) {
      this.send(ws, { t: 'error', message: problem });
      // Resend the true state so a stale screen corrects itself.
      return this.send(ws, { t: 'room', room: this.viewOf(this.room, me.id) });
    }
    await this.commit();
  }

  override async webSocketClose(ws: WebSocket) {
    await this.dropped(ws);
  }

  override async webSocketError(ws: WebSocket) {
    await this.dropped(ws);
  }

  override async alarm() {
    const r = this.room;
    if (!r) return;
    const now = Date.now();
    if (now >= r.expires && this.online().size === 0) {
      this.room = null;
      await this.ctx.storage.deleteAll();
      return;
    }
    if (r.phase === 'playing' && r.game && r.turnDue !== null && now >= r.turnDue) {
      const seat = r.game.turn;
      const move = chooseMove(viewFor(r.game, seat), rng);
      if (move) this.play(r, seat, move, true);
      await this.commit();
      return;
    }
    await this.save();
    await this.sendScores();
  }

  private async join(ws: WebSocket, msg: Extract<ClientMessage, { t: 'hello' }>) {
    const r = this.room!;
    let me = msg.token ? r.players.find((p) => p.token === msg.token) : undefined;
    // Taking a seat back from the computer mid-turn starts that turn's time afresh.
    const tookBack = !!me?.covered && !!r.game && r.players[r.game.turn] === me;
    if (me) {
      me.covered = false;
      if (msg.name && r.phase === 'lobby') me.name = this.freeName(r, msg.name, me);
      me.pic = msg.pic ?? me.pic;
    } else {
      const refuse = r.phase !== 'lobby' ? 'That game has already started.'
        : r.players.length >= MAX_PLAYERS ? 'That game is full.'
        : !msg.name ? 'Enter your name to join.' : null;
      if (refuse) return this.send(ws, { t: 'error', message: refuse, fatal: true });
      me = { id: crypto.randomUUID(), token: crypto.randomUUID(), name: this.freeName(r, msg.name), pic: msg.pic ?? 0, side: this.smallestSide(r), covered: false };
      r.players.push(me);
    }
    ws.serializeAttachment(me.id);
    this.send(ws, { t: 'welcome', token: me.token! });
    this.setTurnClock(r, !tookBack);
    await this.commit();
  }

  /** Applies one request. Returns a message for the player if it is refused. */
  private handle(r: RoomState, me: Player, msg: ClientMessage): string | null {
    const isHost = me.id === this.hostId(r);
    switch (msg.t) {
      case 'move':
        if (r.phase !== 'playing' || !r.game) return 'No game is being played.';
        if (msg.moveNo !== r.game.moveNo) return 'The board changed first. Try again.';
        return this.play(r, r.players.indexOf(me), msg.move);
      case 'side': {
        const target = msg.id && isHost ? r.players.find((p) => p.id === msg.id) : me;
        if (r.phase !== 'lobby' || !target || msg.side < 0 || msg.side >= r.sides) return 'You cannot change team now.';
        target.side = msg.side;
        return null;
      }
      case 'config':
        if (!isHost || r.phase !== 'lobby') return 'Only the host can change the setup.';
        if ((msg.sides !== 2 && msg.sides !== 3) || !TIMER_CHOICES.some((s) => s === msg.turnSeconds)) return 'That setup is not available.';
        if (msg.sides !== r.sides) {
          r.sides = msg.sides;
          r.wins = [0, 0, 0];
          r.players.forEach((p, i) => { p.side = i % r.sides; });
        }
        r.turnSeconds = msg.turnSeconds;
        return null;
      case 'addBot': {
        if (!isHost || r.phase !== 'lobby') return 'Only the host can add computer players.';
        if (r.players.length >= MAX_PLAYERS) return 'The game is full.';
        if (msg.side < 0 || msg.side >= r.sides) return 'That team is not available.';
        const name = BOT_NAMES.find((n) => r.players.every((p) => p.name !== n)) ?? 'Computer';
        r.players.push({ id: crypto.randomUUID(), token: null, name, pic: -1, side: msg.side, covered: false });
        return null;
      }
      case 'remove': {
        const target = r.players.find((p) => p.id === msg.id);
        if (!isHost || !target || target === me) return 'You cannot remove that player.';
        this.depart(r, target, 'The host removed you from the game.');
        return null;
      }
      case 'start':
        if (!isHost) return 'Only the host can start the game.';
        if (r.phase === 'playing') return 'The game has already started.';
        return this.start(r);
      case 'lobby':
        if (!isHost || r.phase !== 'over') return 'Only the host can change teams, once the game ends.';
        r.phase = 'lobby';
        r.game = null;
        // People who left for good do not keep a place.
        r.players = r.players.filter((p) => !p.covered);
        return null;
      case 'leave':
        this.depart(r, me, null);
        return null;
      default:
        return null;
    }
  }

  private start(r: RoomState): string | null {
    // Never deal a person's seat to the computer without the host choosing that.
    const gone = r.players.find((p) => p.covered);
    if (gone) return `${gone.name} has left. Tap Change teams to set up the next game.`;
    const teams = Array.from({ length: r.sides }, (_, s) => r.players.filter((p) => p.side === s));
    if (teams.some((t) => t.length !== teams[0]!.length)) return 'Every team needs the same number of players.';
    if (!canSeat(r.players.length, r.sides)) return 'Add more players to start.';
    // Seat teams alternately: blue, red, blue, red.
    r.players = teams[0]!.flatMap((_, i) => teams.map((t) => t[i]!));
    r.game = newGame(r.players.length, r.sides, rng, r.gamesPlayed);
    r.gamesPlayed++;
    r.phase = 'playing';
    this.setTurnClock(r);
    return null;
  }

  private play(r: RoomState, seat: number, move: Move, byComputer = false): string | null {
    const result = applyMove(r.game!, seat, move, rng);
    if (!result.ok) return result.error;
    r.game = result.state;
    r.lastByComputer = byComputer && r.players[seat]!.token !== null;
    if (r.game.over) {
      r.phase = 'over';
      if (r.game.winner !== null) r.wins[r.game.winner]!++;
      // Beating only the computer does not count, and nor does a seat someone walked away from.
      const people = r.players.filter((p) => !isBot(p));
      if (people.length > 1) {
        r.unscored.push({
          id: crypto.randomUUID(),
          players: people.map((p) => ({ name: p.name, pic: p.pic, won: p.side === r.game!.winner })),
        });
      }
    }
    this.setTurnClock(r);
    return null;
  }

  private say(r: RoomState, me: Player, n: number) {
    const now = Date.now();
    if (now - (this.lastSaid.get(me.id) ?? 0) < SAY_EVERY) return;
    this.lastSaid.set(me.id, now);
    for (const ws of this.ctx.getWebSockets()) {
      const id = this.idOf(ws);
      if (id && r.players.some((p) => p.id === id)) this.send(ws, { t: 'said', id: me.id, n });
    }
  }

  /** Scores go by name, so two people called Sam become Sam and Sam 2. */
  private freeName(r: RoomState, name: string, me?: Player): string {
    const taken = new Set(r.players.filter((p) => p !== me && p.token).map((p) => p.name.toLowerCase()));
    let free = name;
    for (let n = 2; taken.has(free.toLowerCase()); n++) free = `${[...name].slice(0, MAX_NAME - 3).join('')} ${n}`;
    return free;
  }

  /** Passes finished games to the scoreboard. If that fails, the alarm tries again. */
  private async sendScores() {
    const r = this.room;
    if (!r?.unscored.length) return;
    try {
      for (const result of [...r.unscored]) {
        await this.env.FAMILIES.getByName(r.family).record(result);
        r.unscored = r.unscored.filter((x) => x.id !== result.id);
      }
      await this.save();
    } catch (e) {
      console.error('Could not save scores', e);
    }
  }

  private depart(r: RoomState, p: Player, notice: string | null) {
    if (r.phase === 'lobby') r.players = r.players.filter((x) => x !== p);
    // Leaving mid-game keeps the seat for that person. Only the host can hand it to the computer.
    else if (p.token && (notice || r.phase === 'over')) p.covered = true;
    for (const ws of this.ctx.getWebSockets()) {
      if (this.idOf(ws) !== p.id) continue;
      if (notice) this.send(ws, { t: 'error', message: notice, fatal: true });
      ws.serializeAttachment(null);
      ws.close(1000, 'left');
    }
    this.setTurnClock(r, true);
  }

  private async dropped(ws: WebSocket) {
    const known = this.idOf(ws) !== null;
    ws.serializeAttachment(null);
    if (!known || !this.room) return;
    this.setTurnClock(this.room, true);
    await this.commit();
  }

  /**
   * Decides when the computer plays the current turn. For a person that is only when the
   * host set a turn limit and it ran out. `keep` is for changes in who is connected: the
   * same turn carries on, and dropping out adds time to come back, once per turn.
   */
  private setTurnClock(r: RoomState, keep = false) {
    const online = this.online();
    // Nobody is watching, so pause until someone returns.
    if (r.phase !== 'playing' || !r.game || online.size === 0) {
      r.turnDue = null;
      return;
    }
    const now = Date.now();
    const scale = Number(this.env.TIME_SCALE);
    const p = r.players[r.game.turn]!;
    const running = keep ? r.turnDue : null;
    if (isBot(p)) {
      r.turnDue = Math.min(running ?? Infinity, now + BOT_DELAY * scale);
      return;
    }
    if (r.turnSeconds === 0) {
      r.turnDue = null;
      return;
    }
    if (running === null) r.waited = false;
    r.turnDue = running ?? now + r.turnSeconds * 1000 * scale;
    if (!online.has(p.id) && !r.waited) {
      r.turnDue = Math.max(r.turnDue, now + ABSENT_WAIT * scale);
      r.waited = true;
    }
  }

  private smallestSide(r: RoomState): number {
    const sizes = Array.from({ length: r.sides }, (_, s) => r.players.filter((p) => p.side === s).length);
    return sizes.indexOf(Math.min(...sizes));
  }

  /** The earliest person to join. If they are offline, the next person online stands in. */
  private hostId(r: RoomState): string | null {
    const people = r.players.filter((p) => !isBot(p));
    const online = this.online();
    return (people.find((p) => online.has(p.id)) ?? people[0])?.id ?? null;
  }

  private idOf(ws: WebSocket): string | null {
    return (ws.deserializeAttachment() as string | null) ?? null;
  }

  private online(): Set<string> {
    return new Set(this.ctx.getWebSockets().map((ws) => this.idOf(ws)).filter((id) => id !== null));
  }

  private viewOf(r: RoomState, id: string): RoomView {
    const online = this.online();
    const seat = r.players.findIndex((p) => p.id === id);
    return {
      code: r.code, phase: r.phase, sides: r.sides, turnSeconds: r.turnSeconds,
      you: id, hostId: this.hostId(r), wins: r.wins.slice(0, r.sides), family: r.family,
      lastByComputer: r.lastByComputer ?? false,
      players: r.players.map((p) => ({
        id: p.id, name: p.name, pic: p.pic, side: p.side, bot: isBot(p), online: p.token === null || online.has(p.id),
      })),
      game: r.game ? viewFor(r.game, seat) : null,
      timeLeft: r.turnDue === null || isBot(r.players[r.game!.turn]!) ? null : Math.max(0, r.turnDue - Date.now()),
    };
  }

  private send(ws: WebSocket, msg: ServerMessage) {
    try { ws.send(JSON.stringify(msg)); } catch { /* already closed */ }
  }

  /** Saves, then tells everyone. */
  private async commit() {
    const r = this.room!;
    r.expires = Date.now() + ROOM_LIFETIME;
    await this.save();
    for (const ws of this.ctx.getWebSockets()) {
      const id = this.idOf(ws);
      if (id && r.players.some((p) => p.id === id)) this.send(ws, { t: 'room', room: this.viewOf(r, id) });
    }
    await this.sendScores();
  }

  private async save() {
    const r = this.room!;
    await this.ctx.storage.put('room', r);
    // If people are still connected at expiry, look again later rather than in a tight loop.
    if (r.expires <= Date.now()) r.expires = Date.now() + ROOM_LIFETIME;
    await this.ctx.storage.setAlarm(r.turnDue ?? (r.unscored.length ? Date.now() + SCORE_RETRY : r.expires));
  }
}
