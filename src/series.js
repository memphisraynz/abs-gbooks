// Google Books has no series field, so infer it from title/subtitle text like:
//   "Book One of the Stormlight Archive"
//   "The Final Empire (Mistborn, Book 1)" / "(Mistborn #1)" / "(The Expanse 3)"
//   "Leviathan Wakes: The Expanse, Book 1"

const WORDS = {
  one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10,
  eleven: 11, twelve: 12, first: 1, second: 2, third: 3, fourth: 4, fifth: 5, sixth: 6,
  seventh: 7, eighth: 8, ninth: 9, tenth: 10,
};

const NUM = '(\\d+(?:\\.\\d+)?|[a-z]+)';

function toSequence(raw) {
  const s = raw.toLowerCase();
  if (/^\d+(\.\d+)?$/.test(s)) return s;
  return WORDS[s] !== undefined ? String(WORDS[s]) : undefined;
}

function clean(name) {
  return name.replace(/\s*\([^)]*\)?\s*$/, '').replace(/\s+/g, ' ').replace(/^[\s,:;-]+|[\s,:;.-]+$/g, '').replace(/\s+series$/i, '').trim();
}

const PATTERNS = [
  // "Book One of the Stormlight Archive", "Volume 2 in the Expanse series"
  new RegExp(`\\b(?:book|volume|vol\\.?|part)\\s+${NUM}\\s+(?:of|in)\\s+(?:the\\s+)?(.+?)(?:\\s+(?:series|saga|trilogy|sequence))?$`, 'i'),
  // "The First Book of the Stormlight Archive"
  new RegExp(`^(?:the\\s+)?${NUM}\\s+(?:book|volume|novel)\\s+(?:of|in)\\s+(?:the\\s+)?(.+?)(?:\\s+(?:series|saga|trilogy))?$`, 'i'),
  // "(Mistborn, Book 1)", "(Mistborn Book 1)", "(Mistborn #1)", "Mistborn, Vol. 1"
  new RegExp(`(.+?)[,:]?\\s*(?:book|volume|vol\\.?|#|no\\.?)\\s*${NUM}$`, 'i'),
];

/**
 * @param {string} title
 * @param {string} [subtitle]
 * @returns {{series: string, sequence?: string} | undefined}
 */
export function inferSeries(title, subtitle) {
  const candidates = [];
  const paren = /\(([^()]+)\)\s*$/.exec(title ?? '');
  if (paren) candidates.push(paren[1]);
  if (subtitle) candidates.push(subtitle);
  const colon = /:\s*([^:]+)$/.exec(title ?? '');
  if (colon) candidates.push(colon[1]);

  for (const text of candidates) {
    // Long marketing subtitles ("The first book of the breathtaking epic ... sensation")
    // produce junk series names, so only trust short phrases.
    if (text.length > 60) continue;
    for (const re of PATTERNS) {
      const m = re.exec(text.trim());
      if (!m) continue;
      // Pattern 3 captures (name, num); the others capture (num, name).
      const [a, b] = re === PATTERNS[2] ? [m[2], m[1]] : [m[1], m[2]];
      const sequence = toSequence(a);
      const series = clean(b ?? '');
      if (sequence && series && series.length <= 80 && !/^(the|a|an)$/i.test(series)) {
        return { series, sequence };
      }
    }
  }
  return undefined;
}

/** Strip a trailing "(Series, Book 1)" from a title when we've extracted it as series. */
export function stripSeriesSuffix(title) {
  return title.replace(/\s*\([^()]*(?:book|volume|vol\.?|#)\s*[\w.]+\)\s*$/i, '').trim();
}
