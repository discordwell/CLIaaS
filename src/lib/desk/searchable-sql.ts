/** `searchable` (searchable.ts) in Postgres, letter for letter, with nothing that has to be installed there first. */

import { sql, type SQL } from 'drizzle-orm';
import { APOSTROPHES, DASHES, LETTERS } from './searchable';

const quoted = (text: string): SQL => sql.raw(`'${text.replace(/'/g, "''")}'`);
const short = Object.entries(LETTERS).filter(([, to]) => to.length === 1);
const long = Object.entries(LETTERS).filter(([, to]) => to.length > 1);

export function searchableSql(text: SQL): SQL {
  const bare = sql`translate(${text}, ${quoted(DASHES + APOSTROPHES)}, ${quoted('-'.repeat(DASHES.length))})`;
  const lower = sql`regexp_replace(lower(normalize(${bare}, NFKD)), ${quoted('[\u0300-\u036f]')}, '', 'g')`;
  const letters = sql`translate(${lower}, ${quoted(short.map(([from]) => from).join(''))}, ${quoted(short.map(([, to]) => to).join(''))})`;
  const full = long.reduce((t, [from, to]) => sql`replace(${t}, ${quoted(from)}, ${quoted(to)})`, letters);
  // Most mails are plain English letters, for which the long way would only cost time.
  return sql`case when octet_length(${text}) = char_length(${text}) then lower(translate(${text}, ${quoted("'`")}, '')) else ${full} end`;
}
