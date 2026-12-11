import { decodeText, linkHref, splitEntries, tagValues } from './xml.js';
import { inferSeries, stripSeriesSuffix } from './series.js';
import { TtlCache } from './cache.js';

const FEED_BASE = 'https://www.google.com/books/feeds/volumes';
const API_BASE = 'https://www.googleapis.com/books/v1/volumes';
const COVER_BASE = 'https://books.google.com/books/content';
const USER_AGENT = 'Mozilla/5.0 (compatible; abs-gbooks/1.0)';

export class GoogleBooks {
  /**
   * @param {object} opts
   * @param {string} [opts.apiKey]      Optional Google Books API key. When set, the official v1 API is used.
   * @param {number} [opts.maxResults]  Max matches returned to Audiobookshelf.
   * @param {string} [opts.language]    Optional ISO 639-1 code to restrict results (e.g. "en").
   * @param {number} [opts.coverWidth]  Requested cover width in px.
   * @param {typeof fetch} [opts.fetch]
   */
  constructor(opts = {}) {
    this.apiKey = opts.apiKey || undefined;
    this.maxResults = opts.maxResults ?? 10;
    this.language = opts.language || undefined;
    this.coverWidth = opts.coverWidth ?? 1200;
    this.fetch = opts.fetch ?? globalThis.fetch;
    this.timeoutMs = opts.timeoutMs ?? 10_000;
    this.volumeCache = new TtlCache(24 * 3600_000, 2000);
    this.coverCache = new TtlCache(24 * 3600_000, 2000);
  }

  /** Search and return Audiobookshelf BookMetadata objects. */
  async search(title, author) {
    title = (title ?? '').trim();
    author = (author ?? '').trim();
    if (!title) return [];

    const results = await this.#collect(title, author, (q) => (this.apiKey ? this.#queryApi(q) : this.#queryFeed(q)));

    // Fetch full volume details (keyless mode only) and probe covers concurrently.
    return Promise.all(
      results.map(async (r) => {
        const [full, cover] = await Promise.all([
          this.apiKey ? r : this.#getVolume(r.id).catch(() => r),
          this.#resolveCover(r),
        ]);
        return toBookMetadata(full, cover);
      }),
    );
  }

  // ---------------------------------------------------------------- keyless GData feed

  /**
   * Run queries from most to least specific, keeping results in that order, until
   * maxResults unique volumes are found. Looser queries catch editions whose metadata
   * differs (e.g. author "Robert Alex Johnson" vs "Robert A. Johnson").
   */
  async #collect(title, author, runQuery) {
    const results = [];
    const seen = new Set();
    for (const q of buildQueries(title, author)) {
      if (results.length >= this.maxResults) break;
      for (const r of await runQuery(q)) {
        if (seen.has(r.id)) continue;
        seen.add(r.id);
        results.push(r);
      }
    }
    return results.slice(0, this.maxResults);
  }

  async #queryFeed(q) {
    const params = new URLSearchParams({ q, 'max-results': String(this.maxResults) });
    if (this.language) params.set('lr', `lang_${this.language}`);
    const xml = await this.#get(`${FEED_BASE}?${params}`, 'text');
    // Search entries only carry truncated descriptions and no publisher;
    // search() fetches each full volume entry afterwards.
    return splitEntries(xml).map(parseFeedEntry).filter((v) => v.id);
  }

  async #getVolume(id) {
    const cached = this.volumeCache.get(id);
    if (cached) return cached;
    const xml = await this.#get(`${FEED_BASE}/${encodeURIComponent(id)}`, 'text');
    const entry = /<entry[\s>][\s\S]*<\/entry>/.exec(xml)?.[0];
    if (!entry) throw new Error(`No entry for volume ${id}`);
    const volume = parseFeedEntry(entry);
    this.volumeCache.set(id, volume);
    return volume;
  }

  // ---------------------------------------------------------------- official API (needs key)

  async #queryApi(q) {
    const params = new URLSearchParams({
      q,
      maxResults: String(Math.min(this.maxResults, 40)),
      printType: 'books',
      key: this.apiKey,
    });
    if (this.language) params.set('langRestrict', this.language);
    const json = await this.#get(`${API_BASE}?${params}`, 'json');
    return (json.items ?? []).map(parseApiItem);
  }

  // ---------------------------------------------------------------- shared

  /**
   * Google serves a PNG "image not available" placeholder for missing covers, while real
   * covers are JPEG. Probe a large size and fall back to the small thumbnail if needed.
   */
  async #resolveCover(v) {
    const cached = this.coverCache.get(v.id);
    if (cached !== undefined) return cached || undefined;

    let cover = '';
    const large = `${COVER_BASE}?id=${encodeURIComponent(v.id)}&printsec=frontcover&img=1&fife=w${this.coverWidth}`;
    try {
      const res = await this.#request(large, { method: 'HEAD' });
      if (res.ok && (res.headers.get('content-type') ?? '').includes('jpeg')) cover = large;
    } catch {
      /* fall through to thumbnail */
    }
    if (!cover && v.thumbnail) {
      cover = v.thumbnail.replace(/^http:/, 'https:').replace(/&zoom=\d+/, '&zoom=1').replace(/&edge=curl/, '');
    }
    this.coverCache.set(v.id, cover);
    return cover || undefined;
  }

  async #request(url, init = {}) {
    return this.fetch(url, {
      ...init,
      headers: { 'User-Agent': USER_AGENT, ...(init.headers ?? {}) },
      signal: AbortSignal.timeout(this.timeoutMs),
    });
  }

  async #get(url, as) {
    const res = await this.#request(url);
    if (!res.ok) {
      const body = await res.text().catch(() => '');
      const err = new Error(`Google Books returned ${res.status}: ${body.slice(0, 200)}`);
      err.status = res.status;
      throw err;
    }
    return as === 'json' ? res.json() : res.text();
  }
}

// ---------------------------------------------------------------- mapping

// The feed strips HTML, gluing paragraphs together ("...proportion.Roshar is").
// Re-insert a break where sentence punctuation directly abuts a capital letter.
export function restoreParagraphs(text) {
  return text?.replace(/([a-z][.!?]['"\u2019\u201d]?)(?=[A-Z])/g, '$1\n\n');
}

export function toBookMetadata(v, cover) {
  const series = inferSeries(v.title, v.subtitle);
  const title = series ? stripSeriesSuffix(v.title) : v.title;
  const book = {
    title,
    subtitle: v.subtitle,
    author: v.authors.length ? v.authors.join(', ') : undefined,
    publisher: v.publisher,
    publishedYear: /^\d{4}/.exec(v.date ?? '')?.[0],
    description: v.isHtml ? v.description : restoreParagraphs(v.description),
    cover,
    isbn: v.isbn13 ?? v.isbn10,
    genres: v.genres.length ? v.genres : undefined,
    series: series ? [series] : undefined,
    language: v.language,
  };
  return Object.fromEntries(Object.entries(book).filter(([, val]) => val !== undefined && val !== ''));
}

// ---------------------------------------------------------------- query building

const ISBN_RE = /^(?:97[89])?\d{9}[\dX]$/i;

export function normaliseIsbn(s) {
  const digits = s.replace(/^isbn[:\s]*/i, '').replace(/[\s-]/g, '');
  return ISBN_RE.test(digits) ? digits.toUpperCase() : undefined;
}

/** Strategies from most to least specific; the first that returns results wins. */
export function buildQueries(title, author) {
  const isbn = normaliseIsbn(title);
  if (isbn) return [`isbn:${isbn}`];

  const cleanTitle = title.replace(/["]/g, '').replace(/\s+/g, ' ').trim();
  const cleanAuthor = author.replace(/["]/g, '').replace(/\s+/g, ' ').trim();
  const queries = [];
  if (cleanAuthor) queries.push(`intitle:"${cleanTitle}" inauthor:"${cleanAuthor}"`);
  queries.push(`intitle:"${cleanTitle}"`);
  if (cleanAuthor) queries.push(`${cleanTitle} ${cleanAuthor}`);
  queries.push(cleanTitle);
  return [...new Set(queries)];
}

// ---------------------------------------------------------------- parsers

function splitGenres(subjects) {
  // API categories look like "Fiction / Science Fiction / Space Opera".
  const out = new Set();
  for (const s of subjects) for (const part of s.split(/\s*\/\s*/)) if (part && part !== 'General') out.add(part);
  return [...out];
}

function pickIsbns(identifiers) {
  let isbn10, isbn13;
  for (const id of identifiers) {
    const m = /^ISBN:?\s*([\dX]+)$/i.exec(id);
    if (!m) continue;
    if (m[1].length === 13) isbn13 ??= m[1];
    else if (m[1].length === 10) isbn10 ??= m[1];
  }
  return { isbn10, isbn13 };
}

export function parseFeedEntry(entry) {
  const id = /<id>[^<]*\/volumes\/([^<\s]+)<\/id>/.exec(entry)?.[1];
  const titles = tagValues(entry, 'dc:title');
  const subjects = tagValues(entry, 'dc:subject');
  const description = tagValues(entry, 'dc:description').join('\n\n') || undefined;
  return {
    id,
    title: titles[0] ?? decodeText(/<title[^>]*>([\s\S]*?)<\/title>/.exec(entry)?.[1] ?? ''),
    subtitle: titles.slice(1).join(': ') || undefined,
    authors: tagValues(entry, 'dc:creator'),
    publisher: tagValues(entry, 'dc:publisher')[0],
    date: tagValues(entry, 'dc:date')[0],
    description,
    language: tagValues(entry, 'dc:language')[0],
    genres: splitGenres(subjects),
    thumbnail: linkHref(entry, 'http://schemas.google.com/books/2008/thumbnail'),
    ...pickIsbns(tagValues(entry, 'dc:identifier')),
  };
}

export function parseApiItem(item) {
  const info = item.volumeInfo ?? {};
  const ids = (info.industryIdentifiers ?? []).map((i) => `ISBN:${i.identifier}`);
  return {
    id: item.id,
    title: info.title ?? '',
    subtitle: info.subtitle,
    authors: info.authors ?? [],
    publisher: info.publisher,
    date: info.publishedDate,
    description: info.description,
    isHtml: true,
    language: info.language,
    genres: splitGenres(info.categories ?? []),
    thumbnail: info.imageLinks?.thumbnail ?? info.imageLinks?.smallThumbnail,
    ...pickIsbns(ids),
  };
}
