import { CODE_ALPHABET, CODE_LENGTH, CODE_PATTERN, FAMILY_PATTERN } from '../shared/protocol.ts';
import type { Env } from './room.ts';

export { Family } from './family.ts';
export { Room } from './room.ts';

function randomCode(): string {
  let code = '';
  while (code.length < CODE_LENGTH) {
    const byte = crypto.getRandomValues(new Uint8Array(1))[0]!;
    // Drop the uneven tail so every letter is equally likely.
    if (byte < 256 - (256 % CODE_ALPHABET.length)) code += CODE_ALPHABET[byte % CODE_ALPHABET.length];
  }
  return code;
}

export default {
  async fetch(request, env): Promise<Response> {
    const { pathname } = new URL(request.url);

    if (pathname === '/api/rooms' && request.method === 'POST') {
      const caller = request.headers.get('CF-Connecting-IP') ?? 'local';
      const { success } = await env.CREATE_LIMIT.limit({ key: caller });
      if (!success) return Response.json({ error: 'Too many new games. Wait a minute.' }, { status: 429 });
      const body = await request.json<{ family?: unknown } | null>().catch(() => null);
      const family = typeof body?.family === 'string' && FAMILY_PATTERN.test(body.family) ? body.family : crypto.randomUUID();
      for (let i = 0; i < 5; i++) {
        const code = randomCode();
        if (await env.ROOMS.getByName(code).open(code, family)) return Response.json({ code });
      }
      return Response.json({ error: 'Could not create a game. Try again.' }, { status: 503 });
    }

    const board = /^\/api\/family\/([^/]+)$/.exec(pathname)?.[1];
    if (board && request.method === 'GET') {
      if (!FAMILY_PATTERN.test(board)) return new Response('Not found', { status: 404 });
      const scores = await env.FAMILIES.getByName(board).scores();
      return Response.json({ scores }, { headers: { 'Cache-Control': 'no-store' } });
    }

    const match = /^\/api\/rooms\/([^/]+)\/ws$/.exec(pathname);
    if (match) {
      const code = match[1]!;
      if (!CODE_PATTERN.test(code)) return new Response('Not found', { status: 404 });
      if (request.headers.get('Upgrade')?.toLowerCase() !== 'websocket') {
        return new Response('Expected a WebSocket', { status: 426 });
      }
      return env.ROOMS.getByName(code).fetch(request);
    }
    return new Response('Not found', { status: 404 });
  },
} satisfies ExportedHandler<Env>;
