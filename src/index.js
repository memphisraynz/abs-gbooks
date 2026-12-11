import { GoogleBooks } from './google.js';
import { createServer } from './server.js';

const env = process.env;
const port = Number(env.PORT ?? 5556);

const client = new GoogleBooks({
  apiKey: env.GOOGLE_BOOKS_API_KEY,
  maxResults: env.MAX_RESULTS ? Number(env.MAX_RESULTS) : undefined,
  language: env.LANGUAGE,
  coverWidth: env.COVER_WIDTH ? Number(env.COVER_WIDTH) : undefined,
});

const server = createServer({ client, authToken: env.AUTH_TOKEN || undefined });

server.listen(port, () => {
  console.log(
    `abs-gbooks listening on :${port} (mode: ${client.apiKey ? 'Google Books API (key)' : 'keyless feed'}` +
      `${env.AUTH_TOKEN ? ', auth required' : ''})`,
  );
});

for (const sig of ['SIGINT', 'SIGTERM']) process.on(sig, () => server.close(() => process.exit(0)));
