/** Somebody from a helpdesk with customers all over Europe searched for "sian o'hara" and "muller", and found nobody. */

import { mkdtempSync, rmSync, writeFileSync } from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';
import { afterAll, expect, it } from 'vitest';
import { matcher } from '../../../components/inbox/views';
import { Desk } from '../desk';
import { openLocalStore } from '../open';
import { searchable } from '../searchable';

export const SAME: Array<[written: string, typed: string]> = [
  ['Siân O’Hara', "sian o'hara"], ['Zoë Weiß', 'ZOE WEISS'], ['Jörg Müller', 'jorg muller'], ['Łukasz Sørensen', 'lukasz sorensen'], ['Ærøskøbing', 'aeroskobing'], ['E–Mail', 'e-mail'], ['Jo\u0308rg', 'Jörg'], ['ﬁne', 'fine'], ['ΟΔΟΣ', 'οδοσ'],
];

const dir = mkdtempSync(join(tmpdir(), 'desk-search-'));
afterAll(() => rmSync(dir, { recursive: true, force: true }));

it.each(SAME)('%s is found by %s', (written, typed) => expect(searchable(written)).toBe(searchable(typed)));

it('finds people and words however they are typed, in the inbox and in the store', async () => {
  const at = '2026-03-02T09:15:00.000Z';
  writeFileSync(join(dir, 'customers.jsonl'), '{"id":"c1","name":"Siân O’Hara","email":"sian@x.example"}\n');
  writeFileSync(join(dir, 'tickets.jsonl'), `{"id":"t1","externalId":"1","subject":"Rückfrage","requester":"c1","tags":["größe"],"createdAt":"${at}"}\n`);
  writeFileSync(join(dir, 'messages.jsonl'), `{"id":"m1","ticketId":"t1","author":"c1","body":"I can’t find the Straße","type":"reply","createdAt":"${at}"}\n`);
  const desk = new Desk(openLocalStore(dir), { me: { kind: 'person', name: 'You' }, sample: true });
  const [row] = await desk.rows();
  for (const query of ["sian o'hara", 'Siân O’Hara', 'ruckfrage', "can't strasse", 'tag:grosse', 'from:"sian o"']) {
    expect(matcher(query, desk.me, 0)!(row), query).toBe(true);
    if (!query.includes(':')) expect(await desk.search(query), query).toHaveLength(1);
  }
  expect(await desk.search('sean')).toEqual([]);
});
