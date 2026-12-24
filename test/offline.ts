// Checks install and offline support in headless Edge.
// Needs the game running. BASE can also point at the live site.
import assert from 'node:assert/strict';
import { openEdge } from './edge.ts';

const BASE = process.env.BASE ?? 'http://localhost:8787';
const edge = await openEdge(9333);
let code = 1;
try {
  await edge.goto(`${BASE}/`);
  await edge.until('page', `document.querySelector('.home') !== null`);
  await edge.until('service worker', `navigator.serviceWorker.getRegistration().then(r => !!r?.active)`);
  console.log('PASS service worker is active');
  const parsed = await edge.cdp('Page.getAppManifest');
  assert.deepEqual(parsed.result?.errors, [], JSON.stringify(parsed.error));
  const icons = await edge.run(`fetch('/manifest.webmanifest').then(r => r.json()).then(m => Promise.all(m.icons.map(async i => {
    const b = await createImageBitmap(await (await fetch(i.src)).blob()); return i.sizes === b.width + 'x' + b.height; })))`);
  assert.deepEqual(icons, [true, true, true]);
  console.log('PASS manifest and icons are valid');

  await edge.cdp('Network.emulateNetworkConditions', { offline: true, latency: 0, downloadThroughput: 0, uploadThroughput: 0 });
  await edge.goto(`${BASE}/solo`);
  await edge.until('offline board', `document.querySelectorAll('.cell').length === 100`);
  assert.equal(await edge.run(`document.fonts.load('16px "Bowlby One"').then((f) => f.length)`), 1);
  console.log('PASS the solo game opens with no network');
  code = 0;
} catch (e) {
  console.log('FAIL', e);
} finally {
  await edge.close();
}
process.exit(code);
