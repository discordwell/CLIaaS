/** `searchable` (searchable.ts) in Postgres, letter for letter, with nothing that has to be installed there first. */

import { sql, type SQL } from 'drizzle-orm';
import { APOSTROPHES, DASHES, LETTERS } from './searchable';

const quoted = (text: string): SQL => sql.raw(`'${text.replace(/'/g, "''")}'`);

/**
 * `text` is a column: it is named several times. Passes of `regexp_replace` and `replace` cost a tenth of `translate`,
 * which compares every letter with every entry of its list.
 */
export function searchableSql(text: SQL): SQL {
  const bare = sql`regexp_replace(regexp_replace(${text}, ${quoted(`[${APOSTROPHES}]`)}, '', 'g'), ${quoted(`[${DASHES}]`)}, '-', 'g')`;
  const lower = sql`regexp_replace(lower(normalize(${bare}, NFKD)), ${quoted('[\u0300-\u036f]')}, '', 'g')`;
  const full = Object.entries(LETTERS).reduce((t, [from, to]) => sql`replace(${t}, ${quoted(from)}, ${quoted(to)})`, lower);
  // Most mails are plain English letters, for which the long way would only cost time.
  return sql`case when octet_length(${text}) = char_length(${text}) then lower(replace(replace(${text}, '''', ''), '\`', '')) else ${full} end`;
}
