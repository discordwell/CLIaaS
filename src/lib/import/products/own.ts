/**
 * A folder of our own: what `cliaas export` and the connectors write, and what an import leaves in the data folder.
 * Its files may point at people by id, by the helpdesk's id or by mail address, so they are joined once all are read.
 */

import { type Builder, Intake, type PersonIn, type PersonRef } from '../builder';
import { files, has, names, ref, str, type Rec } from './shape';

export const OWN_FILES = {
  'tickets.jsonl': 'tickets', 'messages.jsonl': 'messages', 'customers.jsonl': 'customers', 'team.jsonl': 'team', 'organizations.jsonl': 'organizations', 'kb_articles.jsonl': 'articles',
} as const;
export type OwnKind = (typeof OWN_FILES)[keyof typeof OWN_FILES];
export type OwnRecords = Record<OwnKind, Rec[]>;

export const emptyOwn = (): OwnRecords => ({ tickets: [], messages: [], customers: [], team: [], organizations: [], articles: [] });

/** Which of our files a record is from, by its name and by what is in it. */
export function ownKind(file: string, r: Rec): OwnKind | null {
  const kind = OWN_FILES[file.split('/').pop() as keyof typeof OWN_FILES];
  if (!kind || r.id === undefined) return null;
  const fits = kind === 'tickets' ? has(r, 'createdAt') && !has(r, 'created_at') : kind === 'messages' ? has(r, 'ticketId') : kind === 'articles' ? has(r, 'title') : has(r, 'name') || has(r, 'email');
  return fits ? kind : null;
}

/** `zd-123` with externalId 123 was written with the prefix `zd`. */
const prefixOf = (r: Rec): string => {
  const [id, external] = [ref(r.id) ?? '', ref(r.externalId)];
  return external && id.endsWith(`-${external}`) ? id.slice(0, -external.length - 1).replace(/-(user|agent|admin|org|kb|msg)$/, '') : 'cliaas';
};

/** The id this ticket gets in the model. */
export const ownTicketId = (r: Rec): string => `${prefixOf(r)}-${ref(r.externalId) ?? ref(r.id)}`;

export function settleOwn(own: OwnRecords, build: Builder, provider?: string): void {
  const intakes = new Map<string, Intake>();
  const into = (r: Rec): Intake => {
    const prefix = prefixOf(r);
    let intake = intakes.get(prefix);
    if (!intake) {
      const source = ref(r.source) ?? (prefix === 'cliaas' ? null : provider ?? null);
      intakes.set(prefix, (intake = new Intake(build, prefix, source, 'CLIaaS', { name: 'UTC', known: true })));
    }
    return intake;
  };

  const orgs = new Map<string, string>();
  for (const o of own.organizations) {
    const external = ref(o.externalId) ?? ref(o.id)!;
    into(o).organization({ id: external, name: str(o.name), domains: names(o.domains) });
    for (const key of [ref(o.id), external]) if (key) orgs.set(key, external);
  }

  const people = new Map<string, PersonIn>();
  const learn = (r: Rec, team: boolean): void => {
    const external = ref(r.externalId) ?? ref(r.id)!;
    const org = ref(r.orgId);
    const staff = team || /^(agent|admin)-/.test(external);
    const p: PersonIn = {
      id: external, name: str(r.name), email: str(r.email), phone: str(r.phone), org: org ? orgs.get(org) ?? org : null, plan: str(r.plan), known: true, ...(staff ? { team: true } : {}),
    };
    into(r).person(p);
    const mine: PersonIn = { id: external };
    for (const key of [ref(r.id), external, external.replace(/^(agent|admin)-/, ''), ref(r.email)?.toLowerCase()]) if (key && !people.has(key)) people.set(key, mine);
  };
  for (const p of own.customers) learn(p, false);
  for (const p of own.team) learn(p, true);
  const who = (raw: unknown): PersonRef => {
    const key = ref(raw);
    if (!key || key === 'unknown' || key === 'undefined' || key === 'null') return null;
    return people.get(key) ?? people.get(key.toLowerCase()) ?? (key.includes('@') ? { email: key } : { id: key.replace(/^[a-z]{2,4}-(user|agent|admin)-/, '') });
  };

  const tickets = new Map<string, { into: Intake; id: string }>();
  for (const t of own.tickets) {
    if (ref(t.mergedIntoTicketId)) continue;
    const id = ref(t.externalId) ?? ref(t.id)!;
    const intake = into(t);
    intake.ticket({
      id, number: ref(t.number) ?? undefined, where: `ticket ${id}`, subject: str(t.subject), status: str(t.status), priority: str(t.priority), channel: str(t.channel),
      requester: who(t.requester), assignee: who(t.assignee), tags: names(t.tags), createdAt: t.createdAt, updatedAt: t.updatedAt,
      ...(str(t.said) ? { said: str(t.said)! } : {}), ...(t.quiet === true ? { quiet: true } : {}),
    });
    tickets.set(ref(t.id)!, { into: intake, id });
  }
  for (const m of own.messages) {
    const ticket = tickets.get(ref(m.ticketId) ?? '');
    const id = ref(m.id)!;
    const author = str(m.author) ?? '';
    (ticket?.into ?? into({ id: 'x' })).message({
      ...(ticket && id.startsWith(`${ticket.into.prefix}-`) ? { ownId: id } : { id }), ticket: ticket?.id ?? ref(m.ticketId) ?? '?', where: `message ${id}`,
      ...(author.startsWith('agent:') ? { bot: author.slice(6) } : { author: who(author) }),
      text: str(m.body), html: str(m.bodyHtml), type: m.type === 'note' || m.type === 'system' ? m.type : 'reply', createdAt: m.createdAt,
      attachments: files(m.attachments),
    });
  }
  for (const a of own.articles) {
    into(a).article({ id: ref(a.externalId) ?? ref(a.id)!, title: str(a.title), body: str(a.body), category: names(a.categoryPath) });
  }
}
