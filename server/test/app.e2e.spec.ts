/** Runs the real app against a real Postgres (TEST_DATABASE_URL) and a fake z.ai. */
import { randomUUID } from 'node:crypto';
import { createServer, IncomingMessage, Server, ServerResponse } from 'node:http';
import { AddressInfo } from 'node:net';

process.env.DATABASE_URL = process.env.TEST_DATABASE_URL ?? 'postgres://kestrel:kestrel@localhost:5432/kestrel_test';
process.env.EMBEDDING_PROVIDER = 'off';
process.env.INGEST_API_KEY = 'ingest';
process.env.ZAI_API_KEY = 'test';
process.env.ZAI_MODELS = 'first,second';
process.env.ZAI_RETRY_DELAY_MS = '10';

import { Test } from '@nestjs/testing';
import { ThrottlerStorage } from '@nestjs/throttler';
import type { NestExpressApplication } from '@nestjs/platform-express';
import request from 'supertest';
import { DataSource } from 'typeorm';

type Handler = (body: any, res: ServerResponse) => unknown;
const chunk = (text: string) => `data: ${JSON.stringify({ choices: [{ delta: { content: text } }] })}\n\n`;
const answer = (text: string): Handler => (_, res) => res.end(`${chunk(text)}data: [DONE]\n\n`);
const fail = (status: number, code: string): Handler => (_, res) => {
  res.statusCode = status;
  res.end(JSON.stringify({ error: { code, message: 'x' } }));
};

let llm: Server;
let handler: Handler;
let calls: any[] = [];
let app: NestExpressApplication;
let db: DataSource;
const client = randomUUID();
const URL_A = 'https://help.test/hc/en-us/articles/1-YouTube';

const http = () => request(app.getHttpServer());
const get = (path: string, id = client) => http().get(`/api${path}`).set('X-Client-Id', id);
const post = (path: string, body: object = {}, id = client) =>
  http().post(`/api${path}`).set('X-Client-Id', id).send(body);
const events = (text: string) =>
  text
    .split('\n\n')
    .filter((e) => e.startsWith('event:'))
    .map((e) => ({ event: e.match(/^event: (.*)$/m)![1], data: JSON.parse(e.match(/^data: (.*)$/m)![1]) }));
const send = async (conversation: string, content = 'YouTube video?', clientMessageId: string = randomUUID()) => {
  const res = await post(`/conversations/${conversation}/messages`, { content, clientMessageId });
  return { status: res.status, body: res.body, events: events(res.text) };
};
const waitFor = async (check: () => unknown) => {
  for (let i = 0; i < 200; i++) {
    if (await check()) return;
    await new Promise((r) => setTimeout(r, 10));
  }
  throw new Error('Timed out');
};

beforeAll(async () => {
  llm = createServer((req: IncomingMessage, res) => {
    let raw = '';
    req.on('data', (d) => (raw += d));
    req.on('end', () => {
      const body = JSON.parse(raw);
      calls.push(body);
      handler(body, res);
    });
  }).listen(0);
  process.env.ZAI_BASE_URL = `http://127.0.0.1:${(llm.address() as AddressInfo).port}`;

  const reset = await new DataSource({ type: 'postgres', url: process.env.DATABASE_URL }).initialize();
  await reset.query('DROP SCHEMA public CASCADE; CREATE SCHEMA public');
  await reset.destroy();

  const { AppModule } = await import('../src/app.module');
  const { setup } = await import('../src/setup');
  const module = await Test.createTestingModule({ imports: [AppModule] })
    .overrideProvider(ThrottlerStorage)
    .useValue({ increment: async () => ({ totalHits: 1, timeToExpire: 1, isBlocked: false, timeToBlockExpire: 0 }) })
    .compile();
  app = setup(module.createNestApplication<NestExpressApplication>());
  app.useLogger(false);
  await app.init();
  await app.listen(0);
  db = app.get(DataSource);
});
afterAll(async () => {
  await app?.close();
  llm?.closeAllConnections();
  llm?.close();
});
beforeEach(() => {
  calls = [];
  handler = answer(`Use the app.\n\nArticle URL: ${URL_A}\nArticle URL: https://made.up/x`);
});

describe('documents API', () => {
  const put = (key: string, markdown = '# YouTube\n\nPaste the YouTube video link.') =>
    http().put('/api/kb/documents/1').set('Authorization', `Bearer ${key}`).send({ title: 'YouTube', url: URL_A, markdown });

  it('needs the key', async () => {
    await put('wrong').expect(401);
    await http().get('/api/kb/documents').expect(401);
  });

  it('creates, replaces and reports documents', async () => {
    expect((await put('ingest', 'old').expect(200)).body).toMatchObject({ created: true, chunks: 1 });
    expect((await put('ingest').expect(200)).body).toMatchObject({ created: false, chunks: 1 });
    expect((await http().get('/api/status')).body).toMatchObject({ model: 'first', documents: 1, chunks: 1 });
  });
});

describe('chat', () => {
  it('streams ack, words and the stored reply, with verified citations', async () => {
    const id = randomUUID();
    const res = await send(id);
    expect(res.events.map((e) => e.event)).toEqual(['ack', 'snapshot', 'phase', 'delta', 'end']);
    expect(res.events.at(-1)!.data.message).toMatchObject({
      status: 'done',
      citations: [{ title: 'YouTube', url: URL_A }],
    });
    expect(calls[0]).toMatchObject({ model: 'first', stream: true, thinking: { type: 'disabled' } });
    expect(calls[0].messages[0].content).toContain('Paste the YouTube video link.');
    expect((await get('/conversations')).body.items[0]).toMatchObject({ id, title: 'YouTube video?' });
  });

  it('answers a repeated request once', async () => {
    const id = randomUUID();
    const key = randomUUID();
    const [first, second] = await Promise.all([send(id, 'hello', key), send(id, 'hello', key)]);
    expect(first.events.at(-1)!.data.message.id).toBe(second.events.at(-1)!.data.message.id);
    expect((await get(`/conversations/${id}/messages`)).body.items).toHaveLength(2);
    expect(calls).toHaveLength(1);
  });

  it('falls back to the second model when the first is rate limited', async () => {
    handler = (body, res) => (body.model === 'first' ? fail(429, '1302') : answer('ok'))(body, res);
    expect((await send(randomUUID())).events.at(-1)!.data.message).toMatchObject({ status: 'done', content: 'ok' });
    expect(calls.map((c) => c.model)).toEqual(['first', 'second']);
  });

  it.each([
    [401, '1000', 'llm_auth', 1],
    [429, '1113', 'llm_quota', 1],
    [429, '1302', 'llm_rate_limited', 4],
    [500, '500', 'llm_unavailable', 4],
  ])('turns HTTP %i (%s) into %s after %i calls, then retry works', async (status, code, expected, count) => {
    handler = fail(status, code);
    const id = randomUUID();
    const failed = (await send(id)).events.at(-1)!.data.message;
    expect(failed).toMatchObject({ status: 'error', errorCode: expected });
    expect(calls).toHaveLength(count);

    handler = answer('fine now');
    const retried = events((await post(`/messages/${failed.id}/retry`)).text).at(-1)!.data.message;
    expect(retried).toMatchObject({ id: failed.id, status: 'done', errorCode: null, content: 'fine now' });
  });

  it('keeps writing when the reader leaves, lets them attach again, refuses a second question, and stops', async () => {
    let finish = () => {};
    handler = (_, res) => {
      res.write(chunk('Hello '));
      finish = () => res.end(`${chunk('world')}data: [DONE]\n\n`);
    };
    const id = randomUUID();
    const port = (app.getHttpServer().address() as AddressInfo).port;
    const leave = new AbortController();
    const live = await fetch(`http://127.0.0.1:${port}/api/conversations/${id}/messages`, {
      method: 'POST',
      headers: { 'X-Client-Id': client, 'Content-Type': 'application/json' },
      body: JSON.stringify({ content: 'q', clientMessageId: randomUUID() }),
      signal: leave.signal,
    });
    expect(live.status).toBe(200);
    await waitFor(() => calls.length === 1);
    leave.abort();

    expect(await send(id)).toMatchObject({ status: 409, body: { code: 'busy' } });
    const reply = (await get(`/conversations/${id}/messages`)).body.items.at(-1);
    expect(reply.status).toBe('streaming');

    const attached = get(`/messages/${reply.id}/stream`).then((r) => events(r.text));
    await new Promise((r) => setTimeout(r, 50));
    finish();
    const seen = await attached;
    expect(seen[0]).toEqual({ event: 'snapshot', data: { text: 'Hello ', phase: 'writing' } });
    expect(seen.at(-1)!.data.message).toMatchObject({ status: 'done', content: 'Hello world' });

    // Attaching after the end returns the stored reply.
    const late = events((await get(`/messages/${reply.id}/stream`)).text);
    expect(late.map((e) => e.event)).toEqual(['end']);

    // Stop keeps what was written.
    const retry = post(`/messages/${reply.id}/retry`).then((r) => events(r.text));
    await waitFor(() => calls.length === 2);
    await new Promise((r) => setTimeout(r, 50));
    await post(`/messages/${reply.id}/stop`).expect(204);
    expect((await retry).at(-1)!.data.message).toMatchObject({ status: 'stopped', content: 'Hello' });
    finish();
  });

  it("hides other people's conversations", async () => {
    const id = randomUUID();
    const { events: ev } = await send(id);
    const reply = ev.at(-1)!.data.message.id;
    const stranger = randomUUID();
    await get(`/conversations/${id}/messages`, stranger).expect(404);
    await get(`/messages/${reply}/stream`, stranger).expect(404);
    await post(`/messages/${reply}/stop`, {}, stranger).expect(404);
    await post(`/messages/${reply}/retry`, {}, stranger).expect(404);
    await post(`/conversations/${id}/messages`, { content: 'x', clientMessageId: randomUUID() }, stranger).expect(404);
    expect((await get('/conversations', stranger)).body.items).toEqual([]);
  });

  it('validates input', async () => {
    const id = randomUUID();
    await post(`/conversations/${id}/messages`, { content: '   ', clientMessageId: randomUUID() }).expect(400);
    await post(`/conversations/${id}/messages`, { content: 'x'.repeat(2001), clientMessageId: randomUUID() }).expect(400);
    await http().get('/api/conversations').expect(400);
  });
});

describe('cursor pagination', () => {
  const id = randomUUID();
  const page = async (query: string) => (await get(`/conversations/${id}/messages?limit=10${query}`).expect(200)).body;
  const texts = (p: any) => p.items.map((m: any) => Number(m.content.split(' ')[1]));
  const range = (from: number, to: number) => Array.from({ length: to - from + 1 }, (_, i) => from + i);

  beforeAll(async () => {
    await db.query(`INSERT INTO conversations (id, client_id, title) VALUES ($1, $2, 'long')`, [id, client]);
    // One statement: all 45 rows share created_at, which must not confuse the order.
    await db.query(
      `INSERT INTO messages (conversation_id, role, content)
       SELECT $1, 'user', 'tin ' || n || CASE n WHEN 23 THEN ' Màn hình 100%' ELSE '' END FROM generate_series(1, 45) n ORDER BY n`,
      [id],
    );
  });

  it('end: opens on the latest page and walks up to the first message', async () => {
    let p = await page('');
    expect(texts(p)).toEqual(range(36, 45));
    expect(p).toMatchObject({ hasOlder: true, hasNewer: false });
    const all = [...texts(p)];
    while (p.hasOlder) {
      p = await page(`&before=${p.items[0].cursor}`);
      expect(p.hasNewer).toBe(true);
      all.unshift(...texts(p));
    }
    expect(all).toEqual(range(1, 45));
  });

  it('start: opens on the first page and walks down to the last message', async () => {
    let p = await page('&from=start');
    expect(texts(p)).toEqual(range(1, 10));
    expect(p).toMatchObject({ hasOlder: false, hasNewer: true });
    const all = [...texts(p)];
    while (p.hasNewer) {
      p = await page(`&after=${p.items.at(-1).cursor}`);
      all.push(...texts(p));
    }
    expect(all).toEqual(range(1, 45));
  });

  it('middle: opens around a message with pages on both sides', async () => {
    const [hit] = (await get(`/conversations/${id}/messages/search?q=man hinh 100%25`).expect(200)).body.items;
    expect(hit.content).toBe('tin 23 Màn hình 100%');
    const p = await page(`&around=${hit.id}`);
    expect(texts(p)).toEqual(range(18, 28));
    expect(p).toMatchObject({ hasOlder: true, hasNewer: true });
    expect(texts(await page(`&before=${p.items[0].cursor}`))).toEqual(range(8, 17));
    expect(texts(await page(`&after=${p.items.at(-1).cursor}`))).toEqual(range(29, 38));
  });

  it('is not shifted by messages that arrive between two pages', async () => {
    const first = await page('');
    await db.query(`INSERT INTO messages (conversation_id, role, content) VALUES ($1, 'user', 'tin 46')`, [id]);
    expect(texts(await page(`&before=${first.items[0].cursor}`))).toEqual(range(26, 35));
    expect(texts(await page(`&after=${first.items.at(-1).cursor}`))).toEqual([46]);
  });

  it('pages conversations without gaps when timestamps are equal', async () => {
    const owner = randomUUID();
    await db.query(`INSERT INTO conversations (id, client_id, title) SELECT gen_random_uuid(), $1, 'c' FROM generate_series(1, 23)`, [owner]);
    const ids = new Set<string>();
    let cursor = '';
    do {
      const { body } = await get(`/conversations?limit=10${cursor && `&cursor=${cursor}`}`, owner).expect(200);
      body.items.forEach((c: any) => ids.add(c.id));
      cursor = body.nextCursor ?? '';
    } while (cursor);
    expect(ids.size).toBe(23);
  });

  it('rejects bad and contradictory queries', async () => {
    for (const q of ['before=x', 'before=a&after=b', 'limit=999', 'around=1', 'from=end']) {
      await get(`/conversations/${id}/messages?${q}`).expect(400);
    }
  });
});
