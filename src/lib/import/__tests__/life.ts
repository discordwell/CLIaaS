/** The whole life of an import, the same for both stores. */

import { expect } from 'vitest';
import { makeExport } from '../../../../scripts/make-dirty-exports';
import type { Desk } from '../../desk/desk';
import type { Importer } from '../merge';
import { readExport } from '../read';

const read = async (later: boolean) => {
  const made = makeExport('freshdesk', 60, { later });
  const { model } = await readExport(made.files.map((f) => ({ name: f.name, blob: new Blob([f.bytes as BlobPart]) })), { zone: made.zone });
  return { model, expected: made.expected };
};

export async function importLife(importer: Importer, desk: Desk): Promise<void> {
  const about = { from: 'Freshdesk', by: 'Test', files: ['Export.zip'], problems: [] };
  const [today, tomorrow] = [await read(false), await read(true)];
  const picture = async () => (await desk.rows()).map((r) => [r.number, r.subject, r.status, r.priority, r.assignee?.name, r.requester.name, r.messages, r.updatedAt].join('|')).sort();
  const before = await picture();

  const first = await importer.write(today.model, about);
  expect(first).toMatchObject({ added: today.expected.tickets.length, updated: 0 });
  const after = await picture();
  expect(await importer.write((await read(false)).model, about)).toMatchObject({ added: 0, updated: 0, name: '' });
  expect(await picture()).toEqual(after);

  // One ticket gets work here before its helpdesk moves on, one after.
  const moving = tomorrow.model.tickets.filter((t) => today.model.tickets.some((o) => o.id === t.id && o.updatedAt !== t.updatedAt)).map((t) => t.externalId);
  expect(moving).toHaveLength(10);
  await desk.act(moving[0], { type: 'set', priority: (await desk.thread(moving[0]))!.ticket.priority === 'urgent' ? 'low' : 'urgent' });
  const mine = (await desk.thread(moving[0]))!.ticket.priority;
  const second = await importer.write(tomorrow.model, about);
  expect(second).toMatchObject({ added: 5, updated: 10 });
  const moved = (await desk.thread(moving[0]))!;
  expect(moved.ticket.priority).toBe(mine);
  expect(moved.messages.filter((m) => m.body === 'One more thing')).toHaveLength(1);

  expect(await importer.undo(first.name)).toMatchObject({ ok: false, code: 'built_on' });
  expect(await importer.undo(second.name)).toMatchObject({ ok: true });
  expect(await importer.undo(first.name)).toMatchObject({ ok: false, code: 'worked_on', tickets: [moving[0]] });
  expect(await importer.undo(first.name, true)).toMatchObject({ ok: true, kept: [moving[0]] });
  expect((await desk.rows()).map((r) => r.number)).toContain(moving[0]);
  expect(await desk.rows()).toHaveLength(before.length + 1);

  // The rest once more, in and out.
  const third = await importer.write(today.model, about);
  expect(third.added).toBe(today.expected.tickets.length - 1);
  expect(await importer.undo(third.name)).toMatchObject({ ok: true });
}
