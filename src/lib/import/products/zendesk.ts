/**
 * Zendesk.
 * - Full export, JSON: one ticket per line, bare or as {"ticket": {…}}, comments and requester inside of it.
 *   https://support.zendesk.com/hc/en-us/articles/4408886165402
 * - Full export, XML: the old v1 names with dashes and numbers for status and priority.
 *   https://d16cvnquvjw7pr.cloudfront.net/resources/documentation/Zendesk_REST_api_v1.pdf
 * - Pages saved from the API: https://developer.zendesk.com/api-reference/ticketing/tickets/tickets/
 * Its CSV files are read by table.ts.
 */

import type { Again, Intake, PersonRef } from '../builder';
import { files, has, isRec, names, rec, recs, ref, str, yes, type Product, type Rec } from './shape';

const STATUS_ID = ['new', 'open', 'pending', 'solved', 'closed', 'deleted', 'hold'];
const PRIORITY_ID = [null, 'low', 'normal', 'high', 'urgent'];
const VIA_ID: Record<string, string> = { 0: 'web', 4: 'mail', 5: 'api', 29: 'chat', 30: 'twitter', 33: 'voice', 34: 'voice', 35: 'voice', 38: 'facebook' };

function person(r: Rec, key: string): PersonRef {
  const embedded = r[key];
  if (isRec(embedded)) {
    const role = str(embedded.role);
    return { id: ref(embedded.id), name: str(embedded.name), email: str(embedded.email), ...(role ? { team: role !== 'end-user' } : {}) };
  }
  const id = `${key}_id`;
  return id in r ? ref(r[id]) : undefined;
}

function comment(c: Rec, ticket: string, into: Intake, where: string, again: Again): void {
  const author = isRec(c.author) ? person(c, 'author') : ref(c.author_id);
  const isPublic = 'public' in c ? c.public : c.is_public;
  into.message({
    id: ref(c.id) ?? undefined, ticket, where, author: author === '-1' ? null : author,
    text: str(c.body) ?? str(c.value) ?? str(c.plain_body), html: str(c.html_body), attachments: files(c.attachments),
    type: isPublic === undefined || isPublic === '' || yes(isPublic) ? 'reply' : 'note', createdAt: c.created_at,
  }, again);
}

export const zendesk: Product = {
  name: 'Zendesk', source: 'zendesk', prefix: 'zd',
  take({ key, value: r, where }, into) {
    const old = has(r, 'nice_id') || (has(r, 'status_id') && has(r, 'requester_id'));
    if (old || ((has(r, 'requester_id') || has(r, 'requester')) && !has(r, 'responder_id') && !has(r, 'display_id')
      && (has(r, 'submitter_id') || has(r, 'raw_subject') || isRec(r.via) || Array.isArray(r.comments) || /\/api\/v2\/tickets\//.test(str(r.url) ?? '')))) {
      const id = ref(r.nice_id) ?? ref(r.id);
      if (!id) return null;
      const status = old && ref(r.status_id) ? STATUS_ID[Number(r.status_id)] : str(r.status);
      const assignee = person(r, 'assignee');
      const again = into.ticket({
        id, where, subject: str(r.subject) || str(r.raw_subject) || str(r.description)?.slice(0, 100), status,
        priority: old && ref(r.priority_id) ? PRIORITY_ID[Number(r.priority_id)] : str(r.priority),
        requester: person(r, 'requester') ?? null, assignee: typeof assignee === 'string' ? { id: assignee } : assignee,
        tags: r.current_tags !== undefined ? (str(r.current_tags) ?? '').split(/\s+/) : r.tags !== undefined ? names(r.tags) : undefined,
        channel: str(rec(r.via).channel) ?? VIA_ID[str(r.via_id) ?? ''] ?? null, createdAt: r.created_at, updatedAt: r.updated_at,
        gone: status === 'deleted',
      });
      const comments = recs(isRec(r.comments) ? r.comments.comment : r.comments);
      for (const c of comments) comment(c, id, into, where, again);
      if (!comments.length) {
        const author = person(r, 'submitter') ?? person(r, 'requester');
        into.message({ id: `${id}-description`, ticket: id, where, author, text: str(r.description), type: 'reply', opening: 'alone' }, again);
      }
      return 'tickets';
    }
    if (has(r, 'author_id') && !has(r, 'title') && (has(r, 'public') || has(r, 'html_body') || has(r, 'plain_body'))) {
      comment(r, ref(r.ticket_id) ?? '?', into, where, false);
      return 'comments';
    }
    const role = str(r.role) ?? (has(r, 'roles') ? { 0: 'end-user', 2: 'admin', 4: 'agent' }[str(r.roles) ?? ''] ?? null : null);
    if ((/^(end-user|agent|admin)$/.test(role ?? '') && has(r, 'name')) || (/^users?$/.test(key) && has(r, 'organization_id') && !has(r, 'helpdesk_agent'))) {
      into.person({ id: ref(r.id), name: str(r.name), email: str(r.email), phone: str(r.phone), org: ref(r.organization_id), team: role ? role !== 'end-user' : undefined, known: true });
      return 'users';
    }
    if (has(r, 'domain_names') || (/^organizations?$/.test(key) && has(r, 'name'))) {
      if (!ref(r.deleted_at)) into.organization({ id: ref(r.id) ?? undefined, name: str(r.name), domains: names(r.domain_names) });
      return 'organizations';
    }
    if (has(r, 'section_id', 'title')) {
      if (!yes(r.draft)) into.article({ id: ref(r.id) ?? undefined, title: str(r.title), body: str(r.body) });
      return 'articles';
    }
    return null;
  },
};
