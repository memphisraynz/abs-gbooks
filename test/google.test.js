import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { GoogleBooks, buildQueries, parseFeedEntry, restoreParagraphs, toBookMetadata } from '../src/google.js';
import { splitEntries } from '../src/xml.js';

const fixture = (name) => readFileSync(new URL(`./fixtures/${name}`, import.meta.url), 'utf8');

test('parseFeedEntry reads a full volume entry', () => {
  const v = parseFeedEntry(fixture('volume.xml'));
  assert.equal(v.id, 'deRpPwAACAAJ');
  assert.equal(v.title, 'Dune');
  assert.deepEqual(v.authors, ['Frank Herbert']);
  assert.equal(v.publisher, 'Gollancz');
  assert.equal(v.isbn13, '9780575073340');
  assert.equal(v.isbn10, '0575073349');
  assert.equal(v.language, 'en');
  assert.match(v.description, /^The Duke of Atreides/);
  assert.match(v.thumbnail, /^http:\/\/books\.google\.com\/books\/content\?id=deRpPwAACAAJ&printsec/);
});

test('search entries expose subtitle from the second dc:title', () => {
  const entries = splitEntries(fixture('search.xml')).map(parseFeedEntry);
  assert.equal(entries.length, 3);
  const withSub = entries.find((e) => e.id === 'kIjwwAEACAAJ');
  assert.equal(withSub.subtitle, 'Book One of the Stormlight Archive');
});

test('toBookMetadata infers series and omits empty fields', () => {
  const v = parseFeedEntry(splitEntries(fixture('search.xml')).find((e) => e.includes('kIjwwAEACAAJ')));
  const book = toBookMetadata(v, 'https://cover');
  assert.equal(book.title, 'The Way of Kings');
  assert.deepEqual(book.series, [{ series: 'Stormlight Archive', sequence: '1' }]);
  assert.equal(book.cover, 'https://cover');
  assert.ok(!('narrator' in book));
});

test('buildQueries', () => {
  assert.deepEqual(buildQueries('978-0-593-13520-4', ''), ['isbn:9780593135204']);
  assert.deepEqual(buildQueries('Dune', 'Frank Herbert'), [
    'intitle:"Dune" inauthor:"Frank Herbert"',
    'intitle:"Dune"',
    'Dune Frank Herbert',
    'Dune',
  ]);
  assert.deepEqual(buildQueries('Dune', ''), ['intitle:"Dune"', 'Dune']);
});

test('restoreParagraphs splits glued sentences but not initialisms', () => {
  assert.equal(restoreParagraphs('epic proportion.Roshar is'), 'epic proportion.\n\nRoshar is');
  assert.equal(restoreParagraphs('in the U.S.A. today'), 'in the U.S.A. today');
});

/** Fake fetch routing to fixtures; records requested URLs. */
function fakeFetch({ jpegCoverIds = [], emptyFirstSearch = false } = {}) {
  const calls = [];
  let searches = 0;
  const fn = async (url, init = {}) => {
    calls.push(`${init.method ?? 'GET'} ${url}`);
    const u = new URL(url);
    if (u.pathname === '/books/feeds/volumes') {
      searches++;
      const empty = emptyFirstSearch && searches === 1;
      return new Response(empty ? '<feed></feed>' : fixture('search.xml'));
    }
    if (u.pathname.startsWith('/books/feeds/volumes/')) {
      const id = u.pathname.split('/').pop();
      const entry = splitEntries(fixture('search.xml')).find((e) => e.includes(`/volumes/${id}<`));
      return entry ? new Response(entry) : new Response('nope', { status: 404 });
    }
    if (u.pathname === '/books/content') {
      const isJpeg = jpegCoverIds.includes(u.searchParams.get('id'));
      return new Response(null, { headers: { 'content-type': isJpeg ? 'image/jpeg' : 'image/png' } });
    }
    throw new Error(`unexpected ${url}`);
  };
  fn.calls = calls;
  return fn;
}

test('search uses large cover when available, thumbnail otherwise', async () => {
  const fetch = fakeFetch({ jpegCoverIds: ['d-nv9nnEnVwC'] });
  const gb = new GoogleBooks({ fetch, coverWidth: 800 });
  const books = await gb.search('The Way of Kings', 'Brandon Sanderson');
  assert.equal(books.length, 3);

  const big = books.find((b) => b.isbn === '9780575097384');
  assert.equal(big.cover, 'https://books.google.com/books/content?id=d-nv9nnEnVwC&printsec=frontcover&img=1&fife=w800');

  const small = books.find((b) => b.cover?.includes('kIjwwAEACAAJ'));
  assert.match(small.cover, /^https:\/\/.*zoom=1/);
});

test('search falls back to looser queries when strict query is empty', async () => {
  const fetch = fakeFetch({ emptyFirstSearch: true });
  const gb = new GoogleBooks({ fetch, maxResults: 3 });
  const books = await gb.search('The Way of Kings', 'Brandon Sanderson');
  assert.equal(books.length, 3);
  const searches = fetch.calls.filter((c) => /feeds\/volumes\?/.test(c));
  assert.equal(searches.length, 2);
  assert.match(decodeURIComponent(searches[1]).replace(/\+/g, ' '), /q=intitle:"The Way of Kings"&/);
});

test('looser queries top up results without duplicates, strict matches first', async () => {
  const fetch = fakeFetch();
  const gb = new GoogleBooks({ fetch, maxResults: 10 });
  const books = await gb.search('The Way of Kings', 'Brandon Sanderson');
  // Every query returns the same 3 volumes; all 4 strategies run, results stay unique.
  assert.equal(books.length, 3);
  assert.equal(fetch.calls.filter((c) => /feeds\/volumes\?/.test(c)).length, 4);
});

test('volume details are cached between searches', async () => {
  const fetch = fakeFetch();
  const gb = new GoogleBooks({ fetch });
  await gb.search('The Way of Kings', '');
  await gb.search('The Way of Kings', '');
  const volumeCalls = fetch.calls.filter((c) => /feeds\/volumes\/\w/.test(c));
  assert.equal(volumeCalls.length, 3);
});
