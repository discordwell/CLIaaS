/** Applying a macro on the desk: what it changes is stored, and what it cannot do is said. */

import { executeMacroActions } from '@/lib/canned/macro-executor';
import type { Macro } from '@/lib/canned/macro-store';
import type { Edits } from '@/lib/desk';
import { Unknown, changeText, personCalled, threadOf, type DeskClient } from './desk.js';

export async function applyMacro(desk: DeskClient, ref: string, macro: Macro): Promise<string[]> {
  const { ticket, messages } = await threadOf(desk, ref);
  const { changes, replies, notes, errors } = executeMacroActions(
    macro.actions,
    { id: ticket.id, status: ticket.status, priority: ticket.priority, assignee: ticket.assignee?.name ?? null, tags: [...ticket.tags] },
    { ticket: { id: ticket.number, subject: ticket.subject, status: ticket.status, priority: ticket.priority }, customer: { name: ticket.requester.name, email: ticket.requester.email }, agent: { name: desk.me.name } },
  );
  const cannot = ['groupId', 'customFields'].filter((k) => k in changes);
  // All or nothing: a half applied macro is hard to notice.
  if (errors.length || cannot.length) throw new Unknown(`Not applied. ${[...errors, ...cannot.map((k) => `The desk has no ${k === 'groupId' ? 'groups' : 'custom fields'}`)].join('. ')}.`);
  const edits: Edits = {
    ...(changes.status ? { status: changes.status as Edits['status'] } : {}),
    ...(changes.priority ? { priority: changes.priority as Edits['priority'] } : {}),
    ...('assignee' in changes ? { assignee: await personCalled(desk, String(changes.assignee ?? 'nobody')) } : {}),
    ...(changes.addTags ? { addTags: changes.addTags as string[] } : {}),
    ...(changes.removeTags ? { removeTags: changes.removeTags as string[] } : {}),
  };
  const done: string[] = [];
  const act = async (action: Parameters<DeskClient['act']>[1]) => {
    const result = await desk.act(ticket.id, action);
    if (!result.ok) throw new Unknown(`${done.length ? `Stopped after: ${done.join(', ')}. ` : 'Not applied. '}${result.error}`);
    return result;
  };
  for (const body of notes) {
    await act({ type: 'note', body });
    done.push('note stored');
  }
  if (replies.length) {
    const seen = messages[messages.length - 1]?.id;
    const result = await act({ type: 'reply', body: replies.join('\n\n'), edits, reasons: [`Macro "${macro.name}"`], confidence: 1, ...(seen ? { seen } : {}) });
    done.push(result.did === 'propose' ? 'reply stored as a draft, a person approves it and the changes with it'
      : result.delivery?.ok && result.delivery.via !== 'here' ? `reply sent to ${result.delivery.to}` : 'reply stored, not delivered');
    if (result.did !== 'propose') done.push(...result.events.filter((e) => e.type !== 'reply').map(changeText));
  } else if (Object.keys(edits).length) {
    const { events } = await act({ type: 'set', ...edits, why: `Macro "${macro.name}"` });
    done.push(...events.map(changeText));
  }
  return done;
}
