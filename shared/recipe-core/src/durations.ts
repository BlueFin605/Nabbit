/**
 * Duration finding for recipe step text (U2). Pure, no I/O, never throws.
 *
 * One left-to-right scan with small hand-written steps for numbers, units,
 * ranges and compounds. There is no regular expression that can backtrack, so
 * the work is proportional to the length of the text (NFR3.8).
 */

export interface FoundDuration {
  /** 0-based order of this duration in the text. */
  index: number;
  /** Timer length in whole seconds, 1 to 86 400. */
  seconds: number;
  /** Only for a range, for example `25–30 min`. The timer uses the lower bound. */
  rangeLabel?: string;
  matchedText: string;
  /** Character offsets of the match: `text.slice(start, end) === matchedText`. */
  start: number;
  end: number;
}

const MAX_SECONDS = 86_400;
const MAX_RESULTS = 20;
const MAX_WORD = 10;

interface UnitInfo {
  secs: number;
  abbr: 'sec' | 'min' | 'hr';
  /** Larger is a bigger unit: hours 3, minutes 2, seconds 1. */
  rank: number;
}

const SEC: UnitInfo = { secs: 1, abbr: 'sec', rank: 1 };
const MIN: UnitInfo = { secs: 60, abbr: 'min', rank: 2 };
const HOUR: UnitInfo = { secs: 3600, abbr: 'hr', rank: 3 };

const UNITS = new Map<string, UnitInfo>([
  ...['s', 'sec', 'secs', 'second', 'seconds'].map((w): [string, UnitInfo] => [w, SEC]),
  ...['m', 'min', 'mins', 'minute', 'minutes'].map((w): [string, UnitInfo] => [w, MIN]),
  ...['h', 'hr', 'hrs', 'hour', 'hours'].map((w): [string, UnitInfo] => [w, HOUR]),
]);

const FRACTIONS = new Map<string, number>([
  ['½', 1 / 2],
  ['¼', 1 / 4],
  ['¾', 3 / 4],
  ['⅓', 1 / 3],
  ['⅔', 2 / 3],
  ['⅕', 1 / 5],
  ['⅖', 2 / 5],
  ['⅗', 3 / 5],
  ['⅘', 4 / 5],
  ['⅙', 1 / 6],
  ['⅚', 5 / 6],
  ['⅐', 1 / 7],
  ['⅛', 1 / 8],
  ['⅜', 3 / 8],
  ['⅝', 5 / 8],
  ['⅞', 7 / 8],
  ['⅑', 1 / 9],
  ['⅒', 1 / 10],
]);

interface NumberHit {
  value: number;
  start: number;
  end: number;
}

interface UnitHit extends UnitInfo {
  end: number;
}

interface TermHit {
  seconds: number;
  rangeLabel?: string;
  end: number;
}

const isDigit = (code: number): boolean => code >= 48 && code <= 57;
const isAsciiLetter = (code: number): boolean => (code >= 65 && code <= 90) || (code >= 97 && code <= 122);
const isSpace = (code: number): boolean => code === 32 || code === 9 || code === 160 || code === 8239 || code === 8201;

function skipSpaces(t: string, p: number): number {
  while (p < t.length && isSpace(t.charCodeAt(p))) p++;
  return p;
}

/** Reads a run of ASCII letters (at most MAX_WORD). Returns null when the run is empty or too long. */
function readWord(t: string, p: number): { word: string; end: number } | null {
  let q = p;
  while (q < t.length && q - p <= MAX_WORD && isAsciiLetter(t.charCodeAt(q))) q++;
  if (q === p || q - p > MAX_WORD) return null;
  // A unicode letter straight after the run means this was part of a longer word.
  if (q < t.length && /\p{L}/u.test(t[q])) return null;
  return { word: t.slice(p, q).toLowerCase(), end: q };
}

function digitsEnd(t: string, p: number): number {
  while (p < t.length && isDigit(t.charCodeAt(p))) p++;
  return p;
}

/** `digits/digits` at p, with a non-zero denominator. */
function fractionAt(t: string, p: number): { value: number; end: number } | null {
  const a = digitsEnd(t, p);
  if (a === p || t[a] !== '/') return null;
  const b = digitsEnd(t, a + 1);
  if (b === a + 1) return null;
  const den = Number(t.slice(a + 1, b));
  if (den === 0) return null;
  return { value: Number(t.slice(p, a)) / den, end: b };
}

function parseNumber(t: string, i: number): NumberHit | null {
  if (i >= t.length) return null;
  const lone = FRACTIONS.get(t[i]);
  if (lone !== undefined) return { value: lone, start: i, end: i + 1 };
  if (!isDigit(t.charCodeAt(i))) return null;

  const j = digitsEnd(t, i);
  const whole = Number(t.slice(i, j));

  if (t[j] === '.' && j + 1 < t.length && isDigit(t.charCodeAt(j + 1))) {
    const k = digitsEnd(t, j + 1);
    return { value: Number(t.slice(i, k)), start: i, end: k };
  }
  if (t[j] === '/') {
    const f = fractionAt(t, i);
    if (f) return { value: f.value, start: i, end: f.end };
    return { value: whole, start: i, end: j };
  }
  // Mixed number: a unicode fraction (with or without one space) or `n/d` after one space.
  const k = j < t.length && isSpace(t.charCodeAt(j)) ? j + 1 : j;
  const uni = k < t.length ? FRACTIONS.get(t[k]) : undefined;
  if (uni !== undefined) return { value: whole + uni, start: i, end: k + 1 };
  if (k > j) {
    const f = fractionAt(t, k);
    if (f) return { value: whole + f.value, start: i, end: f.end };
  }
  return { value: whole, start: i, end: j };
}

/** A unit after optional spaces, or (when allowed) glued on after one hyphen: `20-minute`. */
function unitAfter(t: string, p: number, allowHyphen: boolean): UnitHit | null {
  let q = skipSpaces(t, p);
  if (q === p && allowHyphen && t[p] === '-') q = p + 1;
  const w = readWord(t, q);
  if (!w) return null;
  const u = UNITS.get(w.word);
  return u ? { ...u, end: w.end } : null;
}

function isRangeDash(ch: string | undefined): boolean {
  return ch === '-' || ch === '–';
}

function tryRange(t: string, num1: NumberHit, u1: UnitHit | null): TermHit | null {
  const afterFirst = u1 ? u1.end : num1.end;
  let p = skipSpaces(t, afterFirst);
  if (isRangeDash(t[p])) {
    p++;
  } else if (p > afterFirst) {
    const w = readWord(t, p);
    if (!w || w.word !== 'to' || !isSpace(t.charCodeAt(w.end))) return null;
    p = w.end;
  } else {
    return null;
  }
  p = skipSpaces(t, p);
  const num2 = parseNumber(t, p);
  if (!num2) return null;
  const u2 = unitAfter(t, num2.end, false);
  if (!u2) return null;

  const lowUnit = u1 ?? u2;
  const lowSecs = num1.value * lowUnit.secs;
  const highSecs = num2.value * u2.secs;
  const seconds = Math.round(lowSecs);
  if (!(highSecs > lowSecs)) return { seconds, end: u2.end };

  const n1 = t.slice(num1.start, num1.end);
  const n2 = t.slice(num2.start, num2.end);
  const rangeLabel = !u1 || u1.abbr === u2.abbr ? `${n1}–${n2} ${u2.abbr}` : `${n1} ${u1.abbr}–${n2} ${u2.abbr}`;
  return { seconds, rangeLabel, end: u2.end };
}

/** Skips the optional comma and "and" between the parts of a compound. */
function compoundGap(t: string, p: number): number {
  let q = skipSpaces(t, p);
  if (t[q] === ',') q = skipSpaces(t, q + 1);
  const w = readWord(t, q);
  if (w && w.word === 'and' && isSpace(t.charCodeAt(w.end))) q = skipSpaces(t, w.end);
  return q;
}

function parseTerm(t: string, num1: NumberHit): TermHit | null {
  const u1 = unitAfter(t, num1.end, true);
  const range = tryRange(t, num1, u1);
  if (range) return range;
  if (!u1) return null;

  let total = num1.value * u1.secs;
  let end = u1.end;
  let rank = u1.rank;
  for (;;) {
    const num = parseNumber(t, compoundGap(t, end));
    if (!num) break;
    const u = unitAfter(t, num.end, false);
    if (!u || u.rank >= rank) break;
    total += num.value * u.secs;
    end = u.end;
    rank = u.rank;
  }
  return { seconds: Math.round(total), end };
}

function scan(t: string): FoundDuration[] {
  const out: FoundDuration[] = [];
  const n = t.length;
  let i = 0;
  while (i < n && out.length < MAX_RESULTS) {
    const num = isDigit(t.charCodeAt(i)) || FRACTIONS.has(t[i]) ? parseNumber(t, i) : null;
    if (!num) {
      i++;
      continue;
    }
    const prev = i > 0 ? t.charCodeAt(i - 1) : 0;
    if (isDigit(prev) || isAsciiLetter(prev) || prev === 46) {
      i = num.end;
      continue;
    }
    const hit = parseTerm(t, num);
    if (!hit) {
      i = num.end;
      continue;
    }
    if (Number.isFinite(hit.seconds) && hit.seconds >= 1 && hit.seconds <= MAX_SECONDS) {
      const found: FoundDuration = {
        index: out.length,
        seconds: hit.seconds,
        matchedText: t.slice(num.start, hit.end),
        start: num.start,
        end: hit.end,
      };
      if (hit.rangeLabel !== undefined) found.rangeLabel = hit.rangeLabel;
      out.push(found);
    }
    i = hit.end;
  }
  return out;
}

/** Finds the timers a step's text offers. Never throws: any failure yields an empty list. */
export function findDurations(text: string): FoundDuration[] {
  if (typeof text !== 'string' || text.length === 0) return [];
  try {
    return scan(text);
  } catch {
    return [];
  }
}
