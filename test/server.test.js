import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from '../src/server.js';

const silent = { info() {}, error() {} };
let server;
let base;
const seen = [];

before(async () => {
  const client = {
    async search(query, author) {
      seen.push([query, author]);
      if (query === 'boom') throw Object.assign(new Error('rate limited'), { status: 429 });
      return [{ title: query, author }];
    },
  };
  server = createServer({ client, authToken: 'secret', log: silent });
  await new Promise((r) => server.listen(0, r));
  base = `http://localhost:${server.address().port}`;
});

after(() => server.close());

const get = (path, token = 'secret') => fetch(base + path, { headers: token ? { Authorization: token } : {} });

test('returns matches in ABS format', async () => {
  const res = await get('/search?query=Dune&author=Frank%20Herbert');
  assert.equal(res.status, 200);
  assert.deepEqual(await res.json(), { matches: [{ title: 'Dune', author: 'Frank Herbert' }] });
});

test('requires auth token when configured', async () => {
  assert.equal((await get('/search?query=Dune', null)).status, 401);
  assert.equal((await get('/search?query=Dune', 'wrong')).status, 401);
});

test('health endpoint is unauthenticated', async () => {
  assert.equal((await get('/health', null)).status, 200);
});

test('400 without query, 404 elsewhere', async () => {
  assert.equal((await get('/search')).status, 400);
  assert.equal((await get('/nope')).status, 404);
});

test('upstream 429 is passed through', async () => {
  const res = await get('/search?query=boom');
  assert.equal(res.status, 429);
  assert.match((await res.json()).error, /rate limited/);
});
