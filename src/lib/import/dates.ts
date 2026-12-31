/** Dates as exports write them. What cannot be read is `null`, never today. */

const DAY = 86_400_000;
const ZONES: Record<string, number> = {
  utc: 0, gmt: 0, z: 0, wet: 0, west: 60, bst: 60, cet: 60, cest: 120, eet: 120, eest: 180, msk: 180, ist: 330, jst: 540, aest: 600, aedt: 660,
  est: -300, edt: -240, cst: -360, cdt: -300, mst: -420, mdt: -360, pst: -480, pdt: -420,
};

const MONTHS = new Map<string, number>();
for (const locale of ['en', 'de', 'fr', 'es', 'it', 'pt', 'nl', 'sv', 'pl']) {
  for (const month of ['long', 'short'] as const) {
    // With a day beside it: some languages change the name then.
    const format = new Intl.DateTimeFormat(locale, { day: 'numeric', month, timeZone: 'UTC' });
    for (let m = 0; m < 12; m++) {
      const name = format.formatToParts(Date.UTC(2024, m, 5)).find((p) => p.type === 'month')?.value.toLowerCase().replace(/\.$/, '');
      if (name && !MONTHS.has(name)) MONTHS.set(name, m);
    }
  }
}

const formats = new Map<string, Intl.DateTimeFormat>();
let last = { zone: '', hour: NaN, offset: 0 };

/** Minutes the clock in `zone` is ahead of UTC at this moment. */
function offsetAt(zone: string, at: number): number {
  const hour = Math.floor(at / 3_600_000);
  if (last.zone === zone && last.hour === hour) return last.offset;
  let format = formats.get(zone);
  if (!format) {
    format = new Intl.DateTimeFormat('en-US', { timeZone: zone, hourCycle: 'h23', year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric', second: 'numeric' });
    formats.set(zone, format);
  }
  const p: Record<string, number> = {};
  for (const { type, value } of format.formatToParts(at)) if (type !== 'literal') p[type] = Number(value);
  const offset = Math.round((Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second) - Math.floor(at / 1000) * 1000) / 60_000);
  last = { zone, hour, offset };
  return offset;
}

/** A clock on the wall in `zone` as a moment in time. */
function inZone(wall: number, zone: string): number {
  const guess = wall - offsetAt(zone, wall) * 60_000;
  return wall - offsetAt(zone, guess) * 60_000;
}

export interface ReadDate {
  at: number;
  /** The text named no time zone. */
  naive: boolean;
}

const real = (y: number, m: number, d: number, h = 0, min = 0, s = 0, ms = 0): number | null => {
  if (y < 100) y += y < 70 ? 2000 : 1900;
  if (m < 0 || m > 11 || d < 1 || d > 31 || h > 24 || min > 59 || s > 60) return null;
  const at = Date.UTC(y, m, d, h, min, s, ms);
  return new Date(at).getUTCDate() === d || h === 24 ? at : null;
};

const NUMBERS = /^(\d{1,2})([./-])(\d{1,2})\2(\d{4}|\d{2})(?=$|[\sT,])/;

/** Does this text prove that the day comes first (true) or the month (false)? */
export function dayComesFirst(text: string): boolean | null {
  const m = NUMBERS.exec(text.trim());
  if (!m) return null;
  if (m[2] === '.') return true;
  if (Number(m[1]) > 12) return true;
  return Number(m[3]) > 12 ? false : null;
}
export const isNumbersOnly = (text: string): boolean => NUMBERS.test(text.trim());

export function readDate(raw: unknown, zone: string, dayFirst: boolean): ReadDate | null {
  if (raw === null || raw === undefined || raw === '') return null;
  if (typeof raw === 'number' || /^\d{9,13}(\.\d+)?$/.test(String(raw).trim())) {
    const n = Number(raw);
    // Seconds (Intercom, Front) or milliseconds since 1970; small numbers are days since 1900 (Excel).
    if (n > 1e11) return { at: Math.round(n), naive: false };
    if (n > 1e8) return { at: Math.round(n * 1000), naive: false };
    return n > 20_000 && n < 80_000 ? { at: inZone(Math.round((n - 25_569) * DAY / 1000) * 1000, zone), naive: true } : null;
  }
  const text = String(raw).trim();
  if (/^\d{5}(\.\d+)?$/.test(text)) return readDate(Number(text), zone, dayFirst);

  let day: [number, number, number] | null = null;
  let rest = '';
  let m = /^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})(?=$|[\sT,])/.exec(text);
  if (m) {
    day = [Number(m[1]), Number(m[2]) - 1, Number(m[3])];
  } else if ((m = NUMBERS.exec(text))) {
    const first = m[2] === '.' || Number(m[1]) > 12 || (dayFirst && Number(m[3]) <= 12);
    day = first ? [Number(m[4]), Number(m[3]) - 1, Number(m[1])] : [Number(m[4]), Number(m[1]) - 1, Number(m[3])];
  } else if ((m = /^(?:\p{L}{2,12}\.?,?\s+)?(\d{1,2})(?:st|nd|rd|th|\.|º)?(?:\s+de)?[\s-]+(\p{L}{3,12})\.?,?(?:\s+de)?[\s-]+(\d{4}|\d{2})(?=$|[\s,])/u.exec(text))) {
    const month = MONTHS.get(m[2].toLowerCase());
    if (month !== undefined) day = [Number(m[3]), month, Number(m[1])];
  } else if ((m = /^(?:\p{L}{3,12},?\s+)?(\p{L}{3,12})\.?\s+(\d{1,2})(?:st|nd|rd|th)?,?\s+(\d{4})(?=$|[\s,])/u.exec(text))) {
    const month = MONTHS.get(m[1].toLowerCase());
    if (month !== undefined) day = [Number(m[3]), month, Number(m[2])];
  }
  if (!day || !m) return null;
  rest = text.slice(m[0].length).replace(/^[\sT,]+(?:at\s+|um\s+|à\s+)?/, '');

  let clock = [0, 0, 0, 0];
  const time = /^(\d{1,2}):(\d{2})(?::(\d{2})(?:[.,](\d{1,9}))?)?(?:\s*([ap])\.?m\.?)?/i.exec(rest);
  if (time) {
    let hour = Number(time[1]);
    if (time[5]) hour = (hour % 12) + (time[5].toLowerCase() === 'p' ? 12 : 0);
    clock = [hour, Number(time[2]), Number(time[3] ?? 0), Math.floor(Number(`0.${time[4] ?? 0}`) * 1000)];
    rest = rest.slice(time[0].length).trim();
  }
  const wall = real(...day, clock[0], clock[1], clock[2], clock[3]);
  if (wall === null) return null;

  const offset = /^(?:\(?(?:UTC|GMT)\s*)?([+-])(\d{1,2}):?(\d{2})?\)?/i.exec(rest);
  if (offset) {
    const minutes = (Number(offset[2]) * 60 + Number(offset[3] ?? 0)) * (offset[1] === '-' ? -1 : 1);
    return { at: wall - minutes * 60_000, naive: false };
  }
  const named = /^\(?([A-Za-z]{1,5})\)?/.exec(rest);
  if (named && named[1].toLowerCase() in ZONES) return { at: wall - ZONES[named[1].toLowerCase()] * 60_000, naive: false };
  return { at: inZone(wall, zone), naive: true };
}
