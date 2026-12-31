import { mkdtempSync, rmSync } from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { Rule } from '../../automation/engine';
import { Desk } from '../desk';
import { FileStore, localDesk } from '../file-store';

const rule = (id: string, over: Partial<Rule>): Rule => ({ id, type: 'trigger', name: id, enabled: true, conditions: {}, actions: [], ...over });
const when = (event: string, text: string) => ({ all: [{ field: 'event', operator: 'is', value: event }, { field: 'text', operator: 'contains', value: text }] });

describe('rules', () => {
  let dir: string;
  let desk: Desk;
  const write = (subject: string, body: string) => desk.create({ subject, body, requester: { name: 'Bo', email: 'bo@shop.example' } });

  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'desk-rules-'));
    desk = new Desk(new FileStore(() => localDesk(dir)), { me: { kind: 'person', name: 'Ada' }, sample: false });
  });
  afterEach(() => rmSync(dir, { recursive: true, force: true }));

  // They were evaluated and logged for a year, and the result was thrown away.
  it('change the ticket, and say so in its history', async () => {
    await desk.store.saveRule(rule('refunds', { conditions: when('create', 'refund'), actions: [{ type: 'add_tag', value: 'refund' }, { type: 'set_priority', value: 'high' }] }));
    const { ticket, events } = await write('Money back', 'I want a Refund.');
    expect(ticket).toMatchObject({ tags: ['refund'], priority: 'high' });
    expect(events.filter((e) => e.actor.kind === 'rule').map((e) => [e.actor.name, e.type])).toEqual([['refunds', 'priority'], ['refunds', 'tags']]);
    expect((await write('Login', 'I forgot my password.')).ticket.tags).toEqual([]);
  });

  it('do nothing when switched off, when they belong to another moment, or when a part of them means nothing here', async () => {
    const actions = [{ type: 'add_tag', value: 'x' }];
    await desk.store.saveRule(rule('off', { enabled: false, conditions: when('create', 'hello'), actions }));
    await desk.store.saveRule(rule('later', { conditions: when('reply', 'hello'), actions }));
    await desk.store.saveRule(rule('imported', { conditions: when('create', 'hello'), actions: [...actions, { type: 'notification_user', value: 'all' }] }));
    const { ticket } = await write('Hello', 'hello');
    expect(ticket.tags).toEqual([]);
    expect((await desk.receive(ticket.id, 'hello again'))!.ticket.tags).toEqual(['x']);
  });

  it('do not set each other off for ever', async () => {
    const changed = (from: string, to: string) => rule(`${from} to ${to}`, {
      conditions: { all: [{ field: 'event', operator: 'is', value: 'update' }, { field: 'priority', operator: 'is', value: from }] }, actions: [{ type: 'set_priority', value: to }],
    });
    await desk.store.saveRule(changed('high', 'low'));
    await desk.store.saveRule(changed('low', 'high'));
    const { ticket } = await write('Hello', 'hello');
    const done = await desk.act(ticket.id, { type: 'set', priority: 'high' });
    expect(done.ok && done.ticket.priority).toBe('high');
    expect((await desk.thread(ticket.id))!.events.filter((e) => e.type === 'priority')).toHaveLength(3);
  });
});
