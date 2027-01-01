/**
 * Text as every search compares it: "sian o'hara" finds "Siân O’Hara", "muller" finds "Müller". Small letters,
 * no accents, no apostrophes, one kind of dash. Postgres does the same: searchable-sql.ts.
 */

/** Letters that Unicode does not take apart. */
export const LETTERS: Record<string, string> = { ß: 'ss', æ: 'ae', œ: 'oe', þ: 'th', ø: 'o', ł: 'l', đ: 'd', ð: 'd', ħ: 'h', ŧ: 't', ŋ: 'n', ı: 'i', ς: 'σ' };
export const APOSTROPHES = '\'’‘‛`´ʼʹ′＇';
export const DASHES = '‐‑‒–—―−－';

const LETTER = new RegExp(`[${Object.keys(LETTERS).join('')}]`, 'g');
const APOSTROPHE = new RegExp(`[${APOSTROPHES}]`, 'g');
const DASH = new RegExp(`[${DASHES}]`, 'g');
const ACCENT = /[\u0300-\u036f]/g;
const FOREIGN = /[^\x00-\x7f]+/g;

/** The same few come again and again: é, ü, –. */
const known = new Map<string, string>();

function folded(run: string): string {
  let done = known.get(run);
  if (done === undefined) {
    done = run.replace(DASH, '-').normalize('NFKD').toLowerCase().replace(ACCENT, '').replace(LETTER, (l) => LETTERS[l]);
    if (known.size < 5_000) known.set(run, done);
  }
  return done;
}

/** Only what is not a plain English letter takes the long way: ten thousand tickets are searched between two keystrokes. */
export const searchable = (text: string): string => text.replace(APOSTROPHE, '').toLowerCase().replace(FOREIGN, folded);

/** What somebody typed, as words that all have to occur. */
export const searchWords = (query: string): string[] => searchable(query).split(/\s+/).filter(Boolean);
