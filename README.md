# abs-gbooks

A Google Books [custom metadata provider](https://github.com/advplyr/audiobookshelf/blob/master/custom-metadata-provider-specification.yaml) for Audiobookshelf. **It needs no API key.**

## Why

Audiobookshelf's built-in Google Books provider calls `googleapis.com/books/v1` without a key. That shared, unauthenticated quota is now permanently exhausted, so every request fails with `429 Quota exceeded`.

abs-gbooks uses Google's older **GData Atom feed** (`www.google.com/books/feeds/volumes`) instead. It still works without a key and returns the same catalogue data.

## Metadata provided

| Field         | Notes |
|---------------|-------|
| Title / Subtitle | |
| Author        | All authors, comma separated |
| Publisher     | |
| Published year | Of that edition |
| Description   | Full text. The feed strips HTML, so paragraph breaks are reconstructed |
| Cover         | High resolution (`COVER_WIDTH`, default 1200px) when Google has one, otherwise the small thumbnail |
| ISBN          | ISBN-13 preferred |
| Genres        | From Google subjects, e.g. `Fiction / Fantasy / Epic` → `Fiction`, `Fantasy`, `Epic` |
| Series        | Best-effort: inferred from titles and subtitles like `Book One of the Stormlight Archive` or `(Mistborn, Book 1)` |
| Language      | |

Narrator and duration aren't available from Google Books.

## Search behaviour

Queries run from most to least specific. Results are merged in that order, without duplicates, until `MAX_RESULTS` is reached. The best matches come first, and looser queries pick up editions with different metadata, e.g. an author listed as "Robert Alex Johnson" instead of "Robert A. Johnson".

1. If the title is an ISBN: `isbn:<isbn>`
2. `intitle:"<title>" inauthor:"<author>"`
3. `intitle:"<title>"`
4. `<title> <author>`
5. `<title>`

## Running

### Docker

```bash
docker compose up -d --build
```

or

```bash
docker build -t abs-gbooks .
docker run -d --name abs-gbooks -p 5556:5556 --restart unless-stopped abs-gbooks
```

### Komodo

1. Go to **Stacks → New Stack**, pick your server, and choose **Git Repo** as the source.
2. Set the repo to `memphisraynz/abs-gbooks`, the branch to `main`, and the compose file to `compose.yaml`.
3. Optionally, add variables such as `AUTH_TOKEN=...` under **Environment**. Komodo writes them to the `.env` file the compose file reads.
4. Click **Deploy**. The compose file sets `pull_policy: build`, so the image is built from the repo on every deploy and nothing is pulled from a registry.

### Node (20+)

There are no dependencies.

```bash
npm start
```

### Configuration

Set these as environment variables. All are optional.

| Variable | Default | |
|---|---|---|
| `HOST_PORT` | `5556` | Host port published by `compose.yaml` |
| `PORT` | `5556` | Port inside the container. Only change this when running with plain Node |
| `AUTH_TOKEN` | – | If set, requests must send this exact value in the `Authorization` header |
| `GOOGLE_BOOKS_API_KEY` | – | Use the official v1 API with your key instead of the keyless feed |
| `LANGUAGE` | – | ISO 639-1 code to restrict results, e.g. `en` |
| `MAX_RESULTS` | `10` | Matches returned per search |
| `COVER_WIDTH` | `1200` | Width of requested cover images |

## Add it to Audiobookshelf

1. Go to **Settings → Item Metadata Utils → Custom Metadata Providers → Add**.
2. Name it `Google Books (keyless)`.
3. Set the URL to `http://<host>:5556`. Leave off `/search`, because Audiobookshelf appends it.
4. If you set `AUTH_TOKEN`, put the same value in **Authorization Header Value**.
5. Pick it as the provider in **Match** or **Quick Match**.

## Test

```bash
curl "http://localhost:5556/search?query=The+Way+of+Kings&author=Brandon+Sanderson"
```

`GET /health` returns `{"status":"ok"}` and needs no auth.

## Development

```bash
npm test
```

Tests use saved feed fixtures and a fake `fetch`, so they don't hit the network.

## Caveats

- The GData feed is a legacy API that Google could retire without warning. If it disappears, set `GOOGLE_BOOKS_API_KEY`. A free key from Google Cloud Console gives 1,000 requests a day.
- Each search makes one feed request, plus one detail request and one cover check for each result, all in parallel. Volume details and cover checks are cached in memory for 24 hours. A cold search takes about 2–4 s.
