/**
 * Gorgias and Front: what their API gives, saved by a script.
 * https://developers.gorgias.com/reference/the-ticket-object (times have no zone; they are UTC)
 * https://dev.frontapp.com/reference/get-conversation-by-id (messages and comments are asked for apart, times are seconds with a fraction)
 */

import type { PersonRef } from '../builder';
import { files, has, isRec, names, rec, recs, ref, str, yes, type Product, type Rec } from './shape';

/** Users and customers are counted apart: both have a number 5. */
const gorgiasPerson = (p: unknown, team?: boolean): PersonRef =>
  (isRec(p) && ref(p.id) ? { id: team ? `agent-${ref(p.id)}` : ref(p.id), name: str(p.name), email: str(p.email), ...(team ? { team } : {}) } : null);

export const gorgias: Product = {
  name: 'Gorgias', source: 'gorgias', prefix: 'go',
  take({ value: r, where }, into) {
    const message = (m: Rec, ticket: string, again: ReturnType<typeof into.ticket>) => into.message({
      id: ref(m.id) ?? undefined, ticket, where, author: gorgiasPerson(m.sender, yes(m.from_agent)), text: str(m.body_text) || str(m.stripped_text), html: str(m.body_html),
      type: m.public === false || m.channel === 'internal-note' ? 'note' : 'reply', createdAt: m.sent_datetime ?? m.created_datetime, attachments: files(m.attachments),
    }, again);
    if (has(r, 'from_agent', 'ticket_id')) { message(r, ref(r.ticket_id) ?? '?', false); return 'messages'; }
    if (!has(r, 'created_datetime') || !(has(r, 'status') || has(r, 'messages'))) return null;
    const id = ref(r.id);
    if (!id) return null;
    const again = into.ticket({
      id, where, subject: str(r.subject), status: ref(r.snooze_datetime) ? 'pending' : str(r.status), priority: str(r.priority), requester: gorgiasPerson(r.customer),
      assignee: gorgiasPerson(r.assignee_user, true), tags: names(r.tags), channel: str(r.channel), createdAt: r.created_datetime, updatedAt: r.updated_datetime,
      gone: yes(r.spam) || !!ref(r.trashed_datetime),
    });
    for (const m of recs(r.messages)) message(m, id, again);
    return 'tickets';
  },
};

const conversationOf = (r: Rec): string =>
  ref(r.conversation_id) ?? /cnv_\w+/.exec(str(rec(rec(r._links).related).conversation) ?? '')?.[0] ?? '?';
const frontPerson = (p: unknown): PersonRef =>
  (isRec(p) ? { id: ref(p.id), name: [p.first_name, p.last_name].map((x) => str(x) ?? '').join(' ').trim(), email: str(p.email), team: true } : null);
const handle = (p: unknown): PersonRef => {
  const [name, at] = [str(rec(p).name), str(rec(p).handle)];
  return at?.includes('@') ? { name, email: at } : at || name ? { id: at, name: name ?? at } : null;
};

export const front: Product = {
  name: 'Front', source: 'front', prefix: 'fr',
  take({ value: r, where }, into) {
    const message = (m: Rec, ticket: string, again: ReturnType<typeof into.ticket>) => {
      if (ref(m.draft_mode)) return;
      const inbound = yes(m.is_inbound);
      into.message({
        id: ref(m.id) ?? undefined, ticket, where, author: inbound ? handle(recs(m.recipients).find((x) => x.role === 'from')) : frontPerson(m.author),
        text: str(m.text), html: str(m.body), type: 'reply', createdAt: m.created_at, attachments: files(m.attachments),
      }, again);
    };
    const note = (c: Rec, ticket: string, again: ReturnType<typeof into.ticket>) =>
      into.message({ id: ref(c.id) ?? undefined, ticket, where, author: frontPerson(c.author), text: str(c.body), type: 'note', createdAt: c.posted_at, attachments: files(c.attachments) }, again);
    const id = ref(r.id) ?? '';
    if (id.startsWith('cnv_')) {
      const status = str(r.status_category) === 'resolved' || r.status === 'archived' ? 'closed' : str(r.status_category) === 'waiting' ? 'pending' : str(r.status);
      const again = into.ticket({
        id, number: names(r.ticket_ids)[0], where, subject: str(r.subject), status, requester: handle(r.recipient), assignee: frontPerson(r.assignee), tags: names(r.tags),
        createdAt: r.created_at, updatedAt: r.updated_at, gone: r.status === 'deleted',
      });
      for (const m of recs(isRec(r.messages) ? r.messages._results : r.messages)) message(m, id, again);
      for (const c of recs(isRec(r.comments) ? r.comments._results : r.comments)) note(c, id, again);
      return 'conversations';
    }
    if (id.startsWith('msg_')) { message(r, conversationOf(r), false); return 'messages'; }
    if (id.startsWith('com_')) { note(r, conversationOf(r), false); return 'comments'; }
    return null;
  },
};
