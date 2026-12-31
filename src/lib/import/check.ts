/** What a browser sends is checked like anything else that comes from outside: right types, only known fields. */

import { z } from 'zod';
import { PRIORITIES, STATUSES, type Priority, type Status } from '../desk/types';
import { clean } from './text';
import type { ImportModel } from './types';

const text = (max: number) => z.string().max(max).transform((s) => clean(s).text);
const id = z.string().min(1).max(600);
const at = z.string().refine((s) => !Number.isNaN(Date.parse(s))).transform((s) => new Date(s).toISOString());
const source = z.string().max(40).nullable();
const name = text(2_000);

const person = z.object({ id, externalId: id, source, name, email: z.string().max(400).optional(), phone: text(200).optional(), orgId: id.optional(), plan: text(200).optional() });
const Model = z.object({
  organizations: z.array(z.object({ id, externalId: id, source, name, domains: z.array(z.string().max(300)).max(500).optional() })),
  customers: z.array(person),
  team: z.array(person),
  articles: z.array(z.object({ id, externalId: id, source, title: name, body: text(2_000_000), categoryPath: z.array(name).max(20).optional() })),
  tickets: z.array(z.object({
    id, externalId: id, number: z.string().max(100).optional(), source, channel: z.string().max(40).optional(), subject: name.optional(), status: z.enum(STATUSES as [Status, ...Status[]]).optional(),
    priority: z.enum(PRIORITIES as [Priority, ...Priority[]]).optional(), assignee: id.nullable().optional(), requester: id.optional(), tags: z.array(text(300)).max(500).optional(), createdAt: at, updatedAt: at,
  })),
  messages: z.array(z.object({
    id, ticketId: id, author: z.string().max(600), body: text(1_100_000), type: z.enum(['reply', 'note', 'system']), createdAt: at,
    attachments: z.array(z.object({ name, url: z.string().max(4_000).regex(/^https?:\/\//i).optional(), size: z.number().min(0).optional(), type: z.string().max(200).optional() })).max(200).optional(),
  })),
});

export function checked(model: ImportModel): ImportModel | null {
  const result = Model.safeParse(model);
  return result.success ? result.data : null;
}

export const Counted = z.object({
  from: z.string().max(60), files: z.array(z.string().max(500)).max(200),
  problems: z.array(z.object({
    kind: z.string().max(40), level: z.enum(['lost', 'changed', 'info']), count: z.number().int().min(0), title: z.string().max(300), done: z.string().max(300), example: z.string().max(400).optional(),
    values: z.array(z.tuple([z.string().max(300), z.number()])).max(50).optional(),
  })).max(60),
});
