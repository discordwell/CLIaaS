/**
 * Freshdesk.
 * - Account export, JSON: Tickets0.json = [{"helpdesk_ticket": {… "notes": […]}}], Users0.json = [{"user": {…}}].
 *   Shape as read by https://github.com/derekantrican/freshdesk-to-libredesk
 * - Account export, XML: <helpdesk-ticket> with <helpdesk-note>.
 *   https://support.freshdesk.com/support/solutions/articles/226393
 * - Pages saved from the API, plain lists: https://developers.freshdesk.com/api/
 */

import type { Again, Intake, PersonRef } from '../builder';
import { files, has, isRec, names, rec, recs, ref, str, yes, type Product, type Rec } from './shape';

const STATUS: Record<string, string> = { 2: 'open', 3: 'pending', 4: 'resolved', 5: 'closed', 6: 'waiting on customer', 7: 'waiting on third party' };
const PRIORITY: Record<string, string> = { 1: 'low', 2: 'medium', 3: 'high', 4: 'urgent' };
const SOURCE: Record<string, string> = { 1: 'email', 2: 'portal', 3: 'phone', 5: 'twitter', 6: 'facebook', 7: 'chat', 9: 'feedback widget', 10: 'outbound email' };

const coded = (code: unknown, table: Record<string, string>): string | null => { const c = ref(code); return c ? table[c] ?? c : null; };

/** The export files wrap notes in ways nobody documents: take them wherever they are. */
function notesOf(r: Rec): Rec[] {
  if (Array.isArray(r.notes)) return recs(r.notes);
  const found = recs(r.helpdesk_note);
  for (const [k, v] of Object.entries(r)) if (k !== 'helpdesk_note' && isRec(v)) found.push(...notesOf(v));
  return found;
}

function note(n: Rec, ticket: string, into: Intake, where: string, again: Again): void {
  if (yes(n.deleted) || ref(n.source) === '4') return;
  into.message({
    id: ref(n.id) ?? undefined, ticket, where, author: ref(n.user_id), text: str(n.body_text) ?? str(n.body), html: str(n.body_html) || (n.body_text !== undefined ? str(n.body) : null),
    type: yes(n.private) ? 'note' : 'reply', createdAt: n.created_at, attachments: files(isRec(n.attachments) ? n.attachments.attachment : n.attachments),
  }, again);
}

export const freshdesk: Product = {
  name: 'Freshdesk', source: 'freshdesk', prefix: 'fd',
  take({ key, value: r, where }, into) {
    if (key === 'helpdesk_ticket' || has(r, 'display_id') || (has(r, 'responder_id', 'requester_id'))) {
      const id = ref(r.display_id) ?? ref(r.id);
      if (!id) return null;
      const asked = rec(r.requester);
      const requester: PersonRef = { id: ref(r.requester_id) ?? ref(asked.id), name: str(asked.name) ?? str(r.requester_name), email: str(asked.email), phone: str(asked.phone) };
      const again = into.ticket({
        id, where, subject: str(r.subject), status: str(r.status_name) || coded(r.status, STATUS), priority: str(r.priority_name) || coded(r.priority, PRIORITY),
        requester: requester.id || requester.email || requester.name ? requester : null,
        assignee: ref(r.responder_id) ? { id: ref(r.responder_id), name: str(r.responder_name) } : null,
        tags: r.tags !== undefined ? names(isRec(r.tags) ? r.tags.tag ?? r.tags.helpdesk_tag : r.tags) : undefined,
        channel: str(r.source_name) || coded(r.source, SOURCE), createdAt: r.created_at, updatedAt: r.updated_at, gone: yes(r.spam) || yes(r.deleted),
      });
      into.message({
        id: `${id}-description`, ticket: id, where, author: requester.id ? { id: requester.id } : requester, text: str(r.description_text) ?? str(r.description), html: str(r.description_html) || (r.description_text !== undefined ? str(r.description) : null),
        type: 'reply', opening: 'always', attachments: files(isRec(r.attachments) ? r.attachments.attachment : r.attachments),
      }, again || 'newer');
      for (const n of notesOf(r)) note(n, id, into, where, again);
      for (const n of recs(r.conversations)) note(n, id, into, where, again);
      return 'tickets';
    }
    if (has(r, 'incoming', 'private')) {
      note(r, ref(r.ticket_id) ?? '?', into, where, false);
      return 'conversations';
    }
    if (isRec(r.contact) && (has(r, 'ticket_scope') || has(r, 'occasional'))) {
      into.person({ id: ref(r.id), name: str(r.contact.name), email: str(r.contact.email), phone: str(r.contact.phone), team: true, known: true });
      return 'agents';
    }
    if (has(r, 'helpdesk_agent') || has(r, 'view_all_tickets') || (has(r, 'company_id', 'name') && has(r, 'email'))) {
      if (yes(r.deleted)) return 'contacts';
      into.person({
        id: ref(r.id), name: str(r.name), email: str(r.email), phone: str(r.phone) || str(r.mobile), org: ref(r.company_id ?? r.customer_id),
        team: has(r, 'helpdesk_agent') ? yes(r.helpdesk_agent) : undefined, known: true,
      });
      return 'contacts';
    }
    if (/^(companies|company|customer)$/.test(key) || (has(r, 'domains', 'name'))) {
      into.organization({ id: ref(r.id) ?? undefined, name: str(r.name), domains: names(r.domains) });
      return 'companies';
    }
    if ((has(r, 'folder_id') || key === 'solution_article') && has(r, 'title')) {
      if (ref(r.status) !== '1') into.article({ id: ref(r.id) ?? undefined, title: str(r.title), body: str(r.description) ?? str(r.description_text) });
      return 'articles';
    }
    return null;
  },
};
