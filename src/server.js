import http from 'node:http';
import { timingSafeEqual } from 'node:crypto';
import { GoogleBooks } from './google.js';

function json(res, status, body) {
  const data = JSON.stringify(body);
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Content-Length': Buffer.byteLength(data) });
  res.end(data);
}

function tokenMatches(given, expected) {
  const a = Buffer.from(given ?? '');
  const b = Buffer.from(expected);
  return a.length === b.length && timingSafeEqual(a, b);
}

/**
 * Audiobookshelf custom metadata provider:
 *   GET /search?query=<title>&author=<author>  ->  { matches: BookMetadata[] }
 * See https://github.com/advplyr/audiobookshelf/blob/master/custom-metadata-provider-specification.yaml
 */
export function createServer({ client, authToken, log = console } = {}) {
  client ??= new GoogleBooks();

  return http.createServer(async (req, res) => {
    const started = Date.now();
    const url = new URL(req.url ?? '/', 'http://localhost');

    try {
      if (req.method !== 'GET') return json(res, 405, { error: 'Method not allowed' });

      if (url.pathname === '/health') return json(res, 200, { status: 'ok' });

      if (url.pathname !== '/search') return json(res, 404, { error: 'Not found' });

      if (authToken && !tokenMatches(req.headers.authorization, authToken)) {
        return json(res, 401, { error: 'Unauthorized' });
      }

      const query = url.searchParams.get('query');
      const author = url.searchParams.get('author') ?? '';
      if (!query) return json(res, 400, { error: 'Missing required "query" parameter' });

      const matches = await client.search(query, author);
      log.info?.(`search query=${JSON.stringify(query)} author=${JSON.stringify(author)} -> ${matches.length} matches (${Date.now() - started}ms)`);
      return json(res, 200, { matches });
    } catch (err) {
      log.error?.(`${req.method} ${url.pathname} failed: ${err.message}`);
      const status = err.status === 429 ? 429 : 500;
      return json(res, status, { error: err.message });
    }
  });
}
