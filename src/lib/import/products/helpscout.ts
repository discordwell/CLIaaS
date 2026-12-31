/**
 * Help Scout exports only lists from its pages (CSV, see table.ts); whole conversations come from its API, saved by a script:
 * https://developer.helpscout.com/mailbox-api/endpoints/conversations/get/ with `_embedded.threads`.
 * Dumps of the retired v1 have the same threads as a plain `threads` list. `number` is what people see, `id` what the API wants.
 */

import type { PersonRef } from '../builder';
import { files, has, isRec, names, rec, recs, ref, str, type Product, type Rec } from './shape';

const nameOf = (p: Rec): string => [p.first ?? p.firstName, p.last ?? p.lastName].map((x) => str(x) ?? '').join(' ').trim();

function person(p: unknown): PersonRef {
  if (!isRec(p) || !(ref(p.id) || ref(p.email))) return null;
  // Users and customers are counted apart: both have a number 99.
  const staff = p.type === 'user';
  return { id: staff && ref(p.id) ? `agent-${ref(p.id)}` : ref(p.id), name: nameOf(p), email: str(p.email), ...(staff ? { team: true } : p.type === 'customer' ? { team: false } : {}) };
}

export const helpscout: Product = {
  name: 'Help Scout', source: 'helpscout', prefix: 'hs',
  take({ value: r, where }, into) {
    if (has(r, 'mailboxId') || isRec(r.primaryCustomer) || (has(r, 'threads', 'number') && has(r, 'status'))) {
      const id = ref(r.id);
      if (!id) return null;
      const customer = person(isRec(r.primaryCustomer) ? { type: 'customer', ...r.primaryCustomer } : isRec(r.customer) ? { type: 'customer', ...r.customer } : null);
      const again = into.ticket({
        id, number: ref(r.number) ?? undefined, where, subject: str(r.subject), status: str(r.status), requester: customer, assignee: person(isRec(r.assignee) ? { type: 'user', ...r.assignee } : isRec(r.owner) ? { type: 'user', ...r.owner } : null),
        tags: r.tags !== undefined ? names(r.tags, 'tag') : undefined, channel: str(r.type) ?? 'email', createdAt: r.createdAt, updatedAt: r.userUpdatedAt ?? r.modifiedAt ?? r.closedAt,
        gone: r.status === 'spam' || r.state === 'deleted',
      });
      const threads = recs(Array.isArray(r.threads) ? r.threads : rec(r._embedded).threads);
      for (const t of threads) {
        if (t.type === 'lineitem' || t.state === 'draft' || t.state === 'hidden') continue;
        into.message({
          id: ref(t.id) ?? undefined, ticket: id, where, author: person(t.createdBy) ?? person(t.customer), text: str(t.body), type: t.type === 'note' ? 'note' : 'reply', createdAt: t.createdAt,
          attachments: files(rec(t._embedded).attachments ?? t.attachments),
        }, again);
      }
      if (!threads.length) into.message({ id: `${id}-preview`, ticket: id, where, author: customer, text: str(r.preview), type: 'reply', opening: 'alone' }, again);
      return 'conversations';
    }
    if (has(r, 'firstName', 'lastName')) {
      const inside = rec(r._embedded);
      const staff = has(r, 'role') && has(r, 'email');
      into.person({
        id: staff ? `agent-${ref(r.id)}` : ref(r.id), name: nameOf(r), email: str(r.email) ?? str(recs(inside.emails ?? r.emails)[0]?.value), phone: str(recs(inside.phones ?? r.phones)[0]?.value),
        company: str(r.organization), team: staff ? true : undefined, known: true,
      });
      return 'customers';
    }
    if (has(r, 'collectionId') && has(r, 'name')) {
      if (r.status !== 'notpublished' && str(r.text)) into.article({ id: ref(r.id) ?? undefined, title: str(r.name), body: str(r.text) });
      return 'articles';
    }
    return null;
  },
};
