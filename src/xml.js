// Minimal helpers for reading the Google Books GData Atom feed.
// The feed is flat and predictable, so a tiny regex-based reader avoids a dependency.

const NAMED = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' };

export function decodeEntities(str) {
  return str.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (m, code) => {
    if (code[0] === '#') {
      const n = code[1] === 'x' || code[1] === 'X' ? parseInt(code.slice(2), 16) : parseInt(code.slice(1), 10);
      return Number.isFinite(n) ? String.fromCodePoint(n) : m;
    }
    return NAMED[code.toLowerCase()] ?? m;
  });
}

// Google double-escapes some text (e.g. "&amp;#39;"), so decode until stable (max 3 passes).
export function decodeText(str) {
  let out = str;
  for (let i = 0; i < 3; i++) {
    const next = decodeEntities(out);
    if (next === out) break;
    out = next;
  }
  return out.trim();
}

export function splitEntries(xml) {
  return xml.match(/<entry[\s>][\s\S]*?<\/entry>/g) ?? [];
}

/** All text values of a simple element, e.g. tagValues(entry, 'dc:title'). */
export function tagValues(xml, tag) {
  const re = new RegExp(`<${tag}(?:\\s[^>]*)?>([\\s\\S]*?)</${tag}>`, 'g');
  return [...xml.matchAll(re)].map((m) => decodeText(m[1]));
}

/** href of a <link> with the given rel. */
export function linkHref(xml, rel) {
  for (const m of xml.matchAll(/<link\s[^>]*>/g)) {
    const tag = m[0];
    const r = /rel=['"]([^'"]+)['"]/.exec(tag);
    if (r && r[1] === rel) {
      const h = /href=['"]([^'"]+)['"]/.exec(tag);
      if (h) return decodeEntities(h[1]);
    }
  }
  return undefined;
}

export function totalResults(xml) {
  const m = /<openSearch:totalResults>(\d+)<\/openSearch:totalResults>/.exec(xml);
  return m ? Number(m[1]) : 0;
}
