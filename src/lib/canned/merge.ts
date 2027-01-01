/**
 * Merge variable resolution engine.
 * Resolves {{variable.path}} placeholders in template strings.
 */

export interface MergeContext {
  customer?: {
    name?: string;
    email?: string;
    phone?: string;
  };
  ticket?: {
    id?: string;
    subject?: string;
    status?: string;
    priority?: string;
    externalId?: string;
    createdAt?: string;
  };
  agent?: {
    name?: string;
    email?: string;
  };
  workspace?: {
    name?: string;
  };
}

const MERGE_PATTERN = /\{\{([a-zA-Z_][a-zA-Z0-9_.]*)\}\}/g;

/** What is not known stays as it is: "Hi {{customer.nickname}}," is noticed before it goes out, "Hi ," is not. */
export function resolveMergeVariables(template: string, context: MergeContext): string {
  const name = context.customer?.name;
  const known = name ? { ...context, customer: { ...context.customer, first_name: firstNameOf(name) } } : context;
  return template.replace(MERGE_PATTERN, (match, path: string) => resolvePathValue(known, path) || match);
}

/** The placeholders that are still in a text. Other double braces belong to whoever wrote them. */
export const unfilled = (text: string): string[] => [...new Set(text.match(/\{\{(?:customer|ticket|agent|workspace)\.[a-zA-Z0-9_.]+\}\}/g) ?? [])];

const TITLE = /^(?:mr|mrs|ms|miss|dr|prof|herr|frau|unknown|customer)\.?$/i;
/** "Sara" for Sara Ito. Nothing where the name does not begin with one: an address, a title, "You, as a customer". */
export function firstNameOf(name: string): string | undefined {
  const [, first] = /^(\p{L}[\p{L}\p{M}'’-]+)(?:\s+[^\s,].*)?$/u.exec(name.trim()) ?? [];
  return first && !TITLE.test(first) ? first : undefined;
}

const BLOCKED_KEYS = new Set(['constructor', 'prototype', '__proto__', '__defineGetter__', '__defineSetter__', '__lookupGetter__', '__lookupSetter__']);

function resolvePathValue(obj: object, path: string): string | undefined {
  const parts = path.split('.');
  let current: unknown = obj;
  for (const part of parts) {
    if (BLOCKED_KEYS.has(part)) return undefined;
    if (current == null || typeof current !== 'object') return undefined;
    if (!Object.prototype.hasOwnProperty.call(current, part)) return undefined;
    current = (current as Record<string, unknown>)[part];
  }
  if (current == null) return undefined;
  return String(current);
}

/** Catalog of all supported merge variables with descriptions. */
export const MERGE_VARIABLE_CATALOG = [
  { variable: '{{customer.first_name}}', description: 'Customer first name' },
  { variable: '{{customer.name}}', description: 'Customer full name' },
  { variable: '{{customer.email}}', description: 'Customer email address' },
  { variable: '{{customer.phone}}', description: 'Customer phone number' },
  { variable: '{{ticket.id}}', description: 'Ticket ID' },
  { variable: '{{ticket.subject}}', description: 'Ticket subject line' },
  { variable: '{{ticket.status}}', description: 'Current ticket status' },
  { variable: '{{ticket.priority}}', description: 'Current ticket priority' },
  { variable: '{{ticket.externalId}}', description: 'External platform ticket ID' },
  { variable: '{{ticket.createdAt}}', description: 'Ticket creation timestamp' },
  { variable: '{{agent.name}}', description: 'Agent name' },
  { variable: '{{agent.email}}', description: 'Agent email address' },
  { variable: '{{workspace.name}}', description: 'Workspace name' },
] as const;
