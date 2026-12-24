// Uses the pictures, chips, messages, hints, sounds, rotation and scoreboard on screen, in Edge,
// against a running server (BASE). Set SHOTS to a folder to keep pictures of each step.
import assert from 'node:assert/strict';
import { writeFileSync } from 'node:fs';
import { BOARD, cardName, turned } from '../shared/board.ts';
import { chooseMove } from '../shared/bot.ts';
import type { ClientMessage, RoomView, ServerMessage } from '../shared/protocol.ts';
import { openEdge, sleep } from './edge.ts';

const BASE = process.env.BASE ?? 'http://localhost:8799';
const edge = await openEdge(Number(process.env.PORT ?? 9337));
const { run, until, cdp } = edge;
let wide = 0;
const size = (width: number, height: number) => cdp('Emulation.setDeviceMetricsOverride', { width: (wide = width), height, deviceScaleFactor: 1.5, mobile: true });
async function shot(name: string) {
  if (!process.env.SHOTS) return;
  await sleep(350);
  writeFileSync(`${process.env.SHOTS}/${name}.png`, Buffer.from((await cdp('Page.captureScreenshot')).result.data, 'base64'));
}
/** A real tap, because sound is only allowed after one. */
async function tap(what: string, pick: string) {
  const at = JSON.parse(await until(what, `(() => { const e = ${pick}; if (!e || e.disabled) return ''; e.scrollIntoView({ block: 'nearest' }); const r = e.getBoundingClientRect(); return JSON.stringify([r.x + r.width / 2, r.y + r.height / 2]); })()`));
  for (const type of ['mousePressed', 'mouseReleased']) await cdp('Input.dispatchMouseEvent', { type, x: at[0], y: at[1], button: 'left', clickCount: 1 });
}
const button = (text: string) => `[...document.querySelectorAll('dialog[open] button, main button')].find((b) => (b.getAttribute('aria-label') ?? b.textContent) === '${text}' && b.offsetParent)`;
/** Compares with the real screen: a page that is too wide makes innerWidth grow to match it. */
const fits = async (where: string) => assert.equal(await run(`[document.documentElement.scrollWidth > ${wide} && 'page', ...[...document.querySelectorAll('.bar *, .say *, .hand *, .people > .icon')].filter((e) => e.offsetParent && !e.closest('dialog') && (e.getBoundingClientRect().right > ${wide + 1} || e.getBoundingClientRect().left < -1)).map((e) => e.className || e.tagName)].filter(Boolean).join(', ')`), '', `${where} is wider than the screen`);
const sounds = () => run('window.__notes') as Promise<number>;

let bob: RoomView | null = null;
function joinAsBob(code: string) {
  const ws = new WebSocket(`${BASE.replace('http', 'ws')}/api/rooms/${code}/ws`);
  const send = (m: ClientMessage) => ws.send(JSON.stringify(m));
  ws.onopen = () => send({ t: 'hello', name: 'Bob', pic: 3 });
  ws.onmessage = (e) => { const m = JSON.parse(e.data) as ServerMessage; if (m.t === 'room') bob = m.room; };
  return { send, move: () => send({ t: 'move', moveNo: bob!.game!.moveNo, move: chooseMove(bob!.game!, Math.random)! }) };
}
async function bobSees(what: string, test: (r: RoomView) => boolean) {
  for (let i = 0; i < 100; i++, await sleep(50)) if (bob && test(bob)) return;
  throw new Error(`Bob never saw: ${what}`);
}

let code = 0;
try {
  await cdp('Page.addScriptToEvaluateOnNewDocument', { source: 'window.__notes = 0; const s = OscillatorNode.prototype.start; OscillatorNode.prototype.start = function (...a) { window.__notes++; return s.apply(this, a); };' });
  await size(390, 844);
  await edge.goto(BASE);
  await until('home', `!!document.querySelector('#name')`);
  await run(`localStorage.setItem('rj:name', 'Ann'); localStorage.setItem('rj:pic', '0')`);
  await edge.goto(BASE);
  await until('name kept', `document.querySelector('#name')?.value === 'Ann'`);
  assert.equal(await run(`!!${button('Family scores')}`), false);
  await tap('look', button('Choose your picture and chips'));
  await tap('picture', `document.querySelectorAll('.pics input')[5]`);
  await tap('faces', `document.querySelectorAll('.designs input')[2]`);
  await shot('1-look');
  await tap('done', button('Done'));
  await shot('2-home');
  await tap('new game', button('Start a new game'));
  const room = await until('lobby', `document.querySelector('.bigcode')?.textContent`) as string;
  const { send, move } = joinAsBob(room);
  await bobSees('both players', (r) => r.players.length === 2);
  assert.deepEqual(bob!.players.map((p) => p.pic), [5, 3]);
  await tap('no limit', `document.querySelectorAll('input[name=timer]')[3]`);
  await bobSees('no limit', (r) => r.turnSeconds === 0);
  await fits('The lobby');
  await shot('3-lobby');
  await tap('start', button('Start game'));
  await bobSees('the game', (r) => !!r.game);
  console.log('PASS picture and chip design are chosen and shown to others');

  await tap('hint', button('Hint'));
  await until('a lit space', `document.querySelectorAll('.cell.tip').length === 1`);
  await fits('The table');
  await shot('4-hint');
  const playTip = async () => {
    // A jack asks to confirm; any other card is played by tapping the lit space.
    await tap('play the hint', `document.querySelector('.cell.aim') ? document.querySelector('.say .btn') : document.querySelector('.cell.tip')`);
  };
  await playTip();
  await bobSees('the hinted move', (r) => r.game!.moveNo === 1);
  await sleep(200);
  assert.ok(await sounds() > 0, 'placing a chip makes a sound');
  console.log('PASS a hint lights up a move that can be played');

  send({ t: 'say', n: 1 });
  await until('message shown', `document.querySelector('.bubbles li')?.textContent.includes('Nice move!')`);
  await tap('chat', button('Send a message'));
  await shot('5-messages');
  await tap('good game', button('Good game!'));
  await until('own message', `document.querySelector('.bubbles')?.textContent.includes('You Good game!')`);
  await shot('6-bubbles');
  await until('messages clear', `!document.querySelector('.bubbles li')`);
  console.log('PASS messages appear and clear');

  await tap('mute', button('Sound'));
  const quiet = await sounds();
  move();
  await until('my turn', `!!${button('Hint')}`);
  await sleep(300);
  assert.equal(await sounds(), quiet, 'muted');
  await tap('unmute', button('Sound'));
  assert.ok(await sounds() > quiet);
  console.log('PASS sounds play, and mute silences them');

  const labels = `[...document.querySelectorAll('.cell')].map((c) => c.getAttribute('aria-label').split(',')[0])`;
  for (const turns of [1, 2, 3, 0]) {
    await tap('rotate', button('Turn the board'));
    await until('turned', `localStorage.getItem('rj:turns') === '${turns}'`);
    await sleep(50);
    const shown = await run(labels) as string[];
    BOARD.forEach((c, cell) => assert.equal(shown[turned(cell, turns)], c === 'FREE' ? 'Free corner' : cardName(c)));
  }
  await tap('rotate', button('Turn the board'));
  await edge.goto(`${BASE}/r/${room}`);
  await tap('hint again', button('Hint'));
  assert.equal(await run(`localStorage.getItem('rj:turns')`), '1');
  const place = await run(`[...document.querySelectorAll('.cell')].findIndex((c) => c.matches('.tip'))`) as number;
  await playTip();
  await bobSees('a move on the turned board', (r) => r.game!.moveNo === 3);
  assert.equal(turned(bob!.game!.last!.cell!, 1), place);
  await shot('7-turned');
  console.log('PASS the board turns, stays turned, and moves land where tapped');

  for (let i = 0; i < 400 && bob!.phase === 'playing'; i++) {
    const n = bob!.game!.moveNo;
    if (bob!.game!.turn === bob!.game!.seat) move();
    else {
      // Swapping a dead card is the one hint with no lit space.
      await until('hint or swap', `(() => { const b = ${button('Hint')} ?? ${button('Swap card')}; if (!b || b.disabled) return false; b.click(); return true; })()`);
      await until('played', `(() => { const b = [...document.querySelectorAll('.say .btn')].find((x) => /chip|Swap/.test(x.textContent)) ?? document.querySelector('.cell.tip'); if (!b || b.disabled) return false; b.click(); return true; })()`).catch(async (e) => {
        console.log('stuck on:', await run(`document.querySelector('.say').innerText + ' | buttons: ' + [...document.querySelectorAll('.say .btn')].map((b) => b.textContent + (b.disabled ? ' (off)' : '')).join(', ') + ' | hand: ' + [...document.querySelectorAll('.hand .card')].map((c) => c.getAttribute('aria-label') + (c.matches('.picked') ? '*' : '')).join('; ')`));
        throw e;
      });
    }
    await bobSees(`a move after ${n}`, (r) => r.phase === 'over' || r.game!.moveNo > n);
    if (i === 30) await shot('8-midgame');
  }
  await until('the result', `!!document.querySelector('.result h2')`);
  await sleep(500);
  await shot('9-result');
  await tap('scores', button('Family scores'));
  const rows = await until('scores', `(() => { const r = [...document.querySelectorAll('dialog[open] .scores tbody tr')].map((t) => t.innerText.replace(/\\s+/g, ' ')); return r.length && r.join('|'); })()`) as string;
  assert.match(rows, /Ann/); assert.match(rows, /Bob/);
  await shot('10-scores');
  await edge.goto(BASE);
  await tap('scores from the start screen', button('Family scores'));
  await tap('close', button('Close'));
  const family = bob!.family;
  await tap('next night', button('Start a new game'));
  const next = await until('new lobby', `document.querySelector('.bigcode')?.textContent`) as string;
  bob = null;
  joinAsBob(next);
  await bobSees('the same scoreboard', (r) => r.family === family);
  console.log('PASS the scoreboard fills in and carries on in the next game');

  await size(360, 640);
  await tap('three teams', `document.querySelectorAll('input[name=sides]')[1]`);
  await bobSees('three teams', (r) => r.sides === 3);
  await tap('computer', `document.querySelectorAll('.team')[2].querySelector('.team-actions .quiet')`);
  await bobSees('computer', (r) => r.players.length === 3);
  await fits('A three-team lobby');
  await tap('start', button('Start game'));
  await until('table', `!!document.querySelector('.table')`);
  await fits('A three-team table on a small phone');
  await shot('11-small');
  console.log('PASS everything fits a small phone with three teams');
} catch (e) {
  console.log('FAIL', e);
  await shot('failed');
  code = 1;
} finally {
  await edge.close();
}
process.exit(code);
