// Drives headless Edge with a throwaway profile.
import { spawn } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const EDGE = process.env.BROWSER ?? 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe';
export const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

export async function openEdge(port: number) {
  const profile = mkdtempSync(join(tmpdir(), 'rj-edge-'));
  const edge = spawn(EDGE, ['--headless=new', `--remote-debugging-port=${port}`, `--user-data-dir=${profile}`, '--no-first-run', '--window-size=390,844', 'about:blank'], { stdio: 'ignore' });
  let page: { webSocketDebuggerUrl: string } | undefined;
  for (let i = 0; i < 60 && !page; i++) {
    await sleep(250);
    const list = await fetch(`http://127.0.0.1:${port}/json`).then((r) => r.json()).catch(() => []) as { type: string; webSocketDebuggerUrl: string }[];
    page = list.find((t) => t.type === 'page');
  }
  if (!page) throw new Error('Edge did not start');
  const ws = new WebSocket(page.webSocketDebuggerUrl);
  await new Promise((r) => { ws.onopen = r; });
  let id = 0;
  const waiting = new Map<number, (v: any) => void>();
  ws.onmessage = (e) => { const m = JSON.parse(e.data); waiting.get(m.id)?.(m); };
  const cdp = (method: string, params = {}) => new Promise<any>((r) => { waiting.set(++id, r); ws.send(JSON.stringify({ id, method, params })); });
  const run = async (expression: string) => (await cdp('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true })).result?.result?.value;
  /** Waits for a page expression to become truthy and returns it. */
  const until = async (what: string, expression: string, ms = 15_000) => {
    for (const end = Date.now() + ms; Date.now() < end; await sleep(100)) {
      const v = await run(expression);
      if (v) return v;
    }
    throw new Error(`Timed out waiting for: ${what}`);
  };
  await cdp('Page.enable');
  await cdp('Network.enable');
  return {
    cdp, run, until,
    goto: (url: string) => cdp('Page.navigate', { url }),
    async close() {
      edge.kill();
      await sleep(800);
      try { rmSync(profile, { recursive: true, force: true, maxRetries: 5 }); } catch { /* Edge may still hold it */ }
    },
  };
}
