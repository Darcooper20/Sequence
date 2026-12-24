// Publishes one release after another and checks that the app updates itself on opening, and asks during play.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { readFile, rm, writeFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { extname, join } from 'node:path';
import { openEdge, sleep } from './edge.ts';

const build = (version: string, outDir: string) => new Promise<void>((ok, bad) => {
  spawn(process.execPath, ['node_modules/vite/bin/vite.js', 'build', '--logLevel', 'error', '--outDir', outDir, '--emptyOutDir'],
    { env: { ...process.env, APP_VERSION: version }, stdio: 'inherit' }).on('exit', (c) => (c === 0 ? ok() : bad(new Error(`build ${version} failed`))));
});
// One at a time: Vite locks the project while it builds.
for (const n of [1, 2, 3]) await build(`${n}.0.0-test`, `dist-test-${n}`);

let live = 'dist-test-1';
/** Set to serve pages from another release, as a host can just after publishing. */
let stalePages: string | null = null;
const TYPES: Record<string, string> = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.png': 'image/png', '.woff2': 'font/woff2', '.webmanifest': 'application/manifest+json' };
const server = createServer(async (req, res) => {
  const path = new URL(req.url!, 'http://x').pathname;
  const file = extname(path) ? path : '/index.html';
  try {
    const body = await readFile(join(file === '/index.html' && stalePages ? stalePages : live, file));
    res.writeHead(200, { 'content-type': TYPES[extname(file)] ?? 'text/plain', 'cache-control': 'no-cache' }).end(body);
  } catch { res.writeHead(404).end(); }
}).listen(8788);

const edge = await openEdge(9334);
const version = `document.querySelector('.version')?.textContent`;
const prompt = `!!document.querySelector('.update')`;
let code = 1;
try {
  await edge.goto('http://localhost:8788/');
  await edge.until('release 1', `${version} === 'Version 1.0.0-test'`);
  await edge.until('service worker', `navigator.serviceWorker.getRegistration().then(r => !!r?.active)`);
  assert.equal(await edge.run(prompt), false);
  console.log('PASS a first visit does not ask to update');

  await edge.goto('http://localhost:8788/solo');
  await edge.until('board', `document.querySelectorAll('.cell').length === 100`);
  const game = `JSON.stringify(JSON.parse(localStorage.getItem('rj:solo')).hands[0])`;
  const hand = await edge.until('saved game', game);

  // Released while someone is playing: ask, and change nothing until they agree.
  for (const type of ['mousePressed', 'mouseReleased']) await edge.cdp('Input.dispatchMouseEvent', { type, x: 195, y: 400, button: 'left', clickCount: 1 });
  live = 'dist-test-2';
  await edge.run(`navigator.serviceWorker.getRegistration().then((r) => r.update()).then(() => true)`);
  await edge.until('update prompt', prompt);
  await sleep(1000);
  assert.equal(await edge.run(`document.querySelector('.update .btn').textContent`), 'Update now');
  if (process.env.SHOT) await writeFile(process.env.SHOT, Buffer.from((await edge.cdp('Page.captureScreenshot')).result.data, 'base64'));
  await edge.run(`[...document.querySelectorAll('.update button')].find(b => b.textContent === 'Later').click()`);
  await edge.until('prompt closed', `!document.querySelector('.update')`);
  assert.equal(await edge.run(`document.querySelectorAll('.cell').length`), 100);
  console.log('PASS a release during play asks first, and Later leaves the game alone');

  await edge.goto('http://localhost:8788/');
  await edge.until('release 2', `${version} === 'Version 2.0.0-test'`);
  await sleep(1000);
  assert.equal(await edge.run(prompt), false);
  await edge.goto('http://localhost:8788/solo');
  await edge.until('board', `document.querySelectorAll('.cell').length === 100`);
  assert.equal(await edge.run(game), hand);
  console.log('PASS opening the app updates it with no taps and keeps the saved game');

  const allowAnother = `sessionStorage.removeItem('rj:updated')`;
  await edge.run(allowAnother);
  live = 'dist-test-3';
  stalePages = 'dist-test-2';
  await edge.goto('http://localhost:8788/');
  await sleep(3000);
  assert.equal(await edge.run(prompt), false);
  assert.equal(await edge.run(version), 'Version 2.0.0-test');
  console.log('PASS a half-published release is not installed');

  stalePages = null;
  await edge.goto('http://localhost:8788/');
  await edge.until('release 3', `${version} === 'Version 3.0.0-test'`);
  console.log('PASS the finished release installs itself on the next opening');

  // Straight after an automatic update, another one asks, so a bad release cannot reload for ever.
  live = 'dist-test-1';
  await edge.goto('http://localhost:8788/');
  await edge.until('prompt', prompt);
  assert.equal(await edge.run(version), 'Version 3.0.0-test');
  await edge.run(`document.querySelector('.update .btn').click()`);
  await edge.until('the last release', `${version} === 'Version 1.0.0-test'`);
  console.log('PASS it never updates itself twice in a row, and Update now works');
  code = 0;
} catch (e) {
  console.log('FAIL', e);
} finally {
  await edge.close();
  server.close();
  await Promise.all(['dist-test-1', 'dist-test-2', 'dist-test-3'].map((d) => rm(d, { recursive: true, force: true })));
}
process.exit(code);
