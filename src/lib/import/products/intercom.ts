/**
 * Intercom: the export to S3 or Google Cloud Storage, and pages saved from the API. Both have the conversation of
 * https://developers.intercom.com/docs/references/2.11/rest-api/api.intercom.io/conversations/retrieveconversation
 * https://www.intercom.com/help/en/articles/7029721-export-conversations-data-to-cloud-storage
 * The first message is only in `source`, times are seconds since 1970, `priority` changed its values in 2.19.
 */

import type { Intake, PersonRef } from '../builder';
import { files, has, isRec, names, rec, recs, ref, str, type Product, type Rec } from './shape';

const isStaff = (type: unknown): boolean => type === 'admin' || type === 'team';

function author(a: Rec, into: Intake): { author?: PersonRef; bot?: string } {
  if (a.type === 'bot') return { bot: str(a.name) || 'Bot' };
  const id = ref(a.id);
  return { author: into.person({ id, name: str(a.name), email: str(a.email), ...(isStaff(a.type) ? { team: true } : {}) }) ? { id, email: str(a.email) } : null };
}

export const intercom: Product = {
  name: 'Intercom', source: 'intercom', prefix: 'ic',
  take({ value: r, where }, into) {
    if (r.type === 'conversation' || isRec(r.conversation_parts) || (isRec(r.source) && has(r, 'state') && isRec(r.source.author))) {
      const id = ref(r.id);
      if (!id) return null;
      const source = rec(r.source);
      const first = recs(isRec(r.contacts) ? r.contacts.contacts : r.contacts)[0];
      const starter = rec(source.author);
      const requester = first ?? (starter.type && !isStaff(starter.type) && starter.type !== 'bot' ? starter : null);
      const assignee = ref(r.admin_assignee_id) ?? (rec(r.assignee).type === 'admin' ? ref(rec(r.assignee).id) : null);
      const opening = str(source.body);
      const again = into.ticket({
        id, where, subject: str(r.title) || (str(source.subject) || opening || '').replace(/<[^>]*>/g, ' ').trim().slice(0, 100) || `Conversation ${id}`,
        status: r.state === 'snoozed' ? 'pending' : str(r.state) ?? (r.open === false ? 'closed' : r.open === true ? 'open' : null), priority: str(r.priority),
        requester: requester ? { id: ref(requester.id), name: str(requester.name), email: str(requester.email) } : null,
        assignee: assignee && assignee !== '0' ? { id: assignee, team: true } : null, tags: names(isRec(r.tags) ? r.tags.tags : r.tags),
        channel: source.type === 'email' ? 'email' : str(source.type), createdAt: r.created_at, updatedAt: r.updated_at,
      });
      into.message({ id: `${id}-source`, ticket: id, where, ...author(starter, into), text: opening, type: 'reply', opening: 'always', attachments: files(source.attachments) }, again);
      for (const p of recs(isRec(r.conversation_parts) ? r.conversation_parts.conversation_parts : r.conversation_parts)) {
        // Assignments, closings and the like are parts as well, without a text.
        if (!str(p.body) && !recs(p.attachments).length && p.part_type !== 'comment') continue;
        into.message({
          id: ref(p.id) ?? undefined, ticket: id, where, ...author(rec(p.author), into), text: str(p.body), attachments: files(p.attachments),
          type: /note/.test(str(p.part_type) ?? '') ? 'note' : 'reply', createdAt: p.created_at,
        }, again);
      }
      return 'conversations';
    }
    if (r.type === 'admin' && has(r, 'name')) {
      into.person({ id: ref(r.id), name: str(r.name), email: str(r.email), team: true, known: true });
      return 'admins';
    }
    if (r.type === 'contact' || ((r.type === 'user' || r.type === 'lead') && has(r, 'email'))) {
      into.person({ id: ref(r.id), name: str(r.name), email: str(r.email), phone: str(r.phone), org: ref(recs(rec(r.companies).data ?? rec(r.companies).companies)[0]?.id), team: false, known: true });
      return 'contacts';
    }
    if (r.type === 'company') {
      into.organization({ id: ref(r.id) ?? undefined, name: str(r.name) });
      return 'companies';
    }
    if (r.type === 'article') {
      if (r.state !== 'draft') into.article({ id: ref(r.id) ?? undefined, title: str(r.title), body: str(r.body) });
      return 'articles';
    }
    return null;
  },
};
