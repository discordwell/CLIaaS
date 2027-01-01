/**
 * Rules: when something happens to a ticket, change it. They run inside the desk,
 * so what a rule did stands in the ticket's history like everybody else's work,
 * and it is the same for the web, the CLI, agents and incoming mail.
 */

import { evaluateRule, type ExecutionResult, type Rule, type TicketContext } from '../automation/engine';
import { unfinishedOn } from '../features/unfinished';
import type { RuleAction } from '../automation/actions';
import type { Desk } from './desk';
import type { Actor, DeskRow, Priority, Status } from './types';

export type RuleMoment = 'create' | 'reply' | 'update';

const ACTIONS = new Set(['set_status', 'set_priority', 'set_assignee', 'assign_to', 'unassign', 'add_tag', 'remove_tag', 'add_internal_note', 'close', 'reopen']);
const FIELDS = new Set(['event', 'text', 'subject', 'message_body', 'requester', 'company', 'plan', 'channel', 'source', 'status', 'priority', 'assignee', 'tags', 'previous_status', 'previous_priority', 'previous_assignee']);
const OPERATORS = new Set(['is', 'equals', 'is_not', 'not_equals', 'contains', 'not_contains', 'starts_with', 'ends_with', 'is_empty', 'is_not_empty', 'changed', 'changed_to', 'in', 'not_in', 'matches']);

/**
 * Can this rule run here? Imports bring rules of other helpdesks along whose fields and
 * actions mean nothing to us. A rule of which only a part is understood does not run at all.
 */
export function runsHere(rule: Rule): boolean {
  const conditions = [...(rule.conditions?.all ?? []), ...(rule.conditions?.any ?? [])];
  return rule.type === 'trigger' && Array.isArray(rule.actions) && rule.actions.length > 0 && conditions.length > 0
    && rule.actions.every((a) => ACTIONS.has(a.type)) && conditions.every((c) => FIELDS.has(c.field) && OPERATORS.has(c.operator));
}

export function contextOf(ticket: DeskRow, event: RuleMoment, text: string, was: { status?: string; priority?: string; assignee?: string | null } = {}): TicketContext {
  return {
    id: ticket.id, subject: ticket.subject, status: ticket.status, priority: ticket.priority, assignee: ticket.assignee?.name ?? null,
    requester: ticket.requester.email ?? ticket.requester.name, tags: ticket.tags, source: ticket.source ?? 'cliaas',
    createdAt: ticket.createdAt, updatedAt: ticket.updatedAt, event, messageBody: text,
    previousStatus: was.status, previousPriority: was.priority, previousAssignee: was.assignee,
    customFields: { text: `${ticket.subject}\n${text}`, company: ticket.requester.company, plan: ticket.requester.plan, channel: ticket.channel },
  };
}

/** Runs the switched-on rules in their order; each one sees what those before it did. Says whether anything changed. */
export async function runRules(desk: Desk, ref: string, event: RuleMoment, text: string, was?: Parameters<typeof contextOf>[3]): Promise<DeskRow | null> {
  const rules = [...await desk.store.rules(), ...await workflowRules(desk)].filter((r) => r.enabled && runsHere(r));
  if (!rules.length) return null;
  let ticket = (await desk.store.thread(ref))?.ticket;
  let changed: DeskRow | null = null;
  for (const rule of rules) {
    if (!ticket) break;
    const found = evaluateRule(rule, contextOf(ticket, event, text, was));
    if (!found.matched) continue;
    const { status, priority, tags, _internalNote: note } = found.changes as { status?: Status; priority?: Priority; tags?: string[]; _internalNote?: string };
    const actor: Actor = { kind: 'rule', name: rule.name, id: rule.id };
    const before: DeskRow = ticket;
    const done = await desk.act(before.id, {
      type: 'set', status, priority,
      ...(tags ? { addTags: tags.filter((t) => !before.tags.includes(t)), removeTags: before.tags.filter((t) => !tags.includes(t)) } : {}),
      ...('assignee' in found.changes ? { assignee: await personCalled(desk, found.changes.assignee) } : {}),
    }, actor);
    if (note?.trim()) await desk.act(before.id, { type: 'note', body: note }, actor);
    if (done.ok) changed = ticket = done.ticket;
    await remember(rule, before.id, event, found, desk.options.workspaceId);
  }
  return changed;
}

/** Workflows are not finished (lib/features/unfinished.ts); where they are switched on, their steps run as rules. */
async function workflowRules(desk: Desk): Promise<Rule[]> {
  if (!unfinishedOn() || desk.sample) return [];
  const [{ getActiveWorkflows }, { decomposeWorkflowToRules }] = await Promise.all([import('../workflow/store'), import('../workflow/decomposer')]);
  return (await getActiveWorkflows(desk.options.workspaceId)).flatMap((w) => decomposeWorkflowToRules(w));
}

/** For those who ask about a rule and not about a ticket: `rule_get`, the audit report. */
async function remember(rule: Rule, ticketId: string, event: string, found: ExecutionResult, workspaceId?: string): Promise<void> {
  try {
    const { persistAuditEntry } = await import('../automation/audit-store');
    await persistAuditEntry({
      id: crypto.randomUUID(), ruleId: rule.id, ruleName: rule.name, ruleType: rule.type, ticketId, event, actions: found.changes, changes: found.changes,
      matched: true, actionsExecuted: found.actionsExecuted, errors: found.errors, timestamp: new Date().toISOString(), dryRun: false, workspaceId,
    });
  } catch {
    // The rule has acted and the ticket's own history says so.
  }
}

async function personCalled(desk: Desk, name: unknown): Promise<Actor | null | undefined> {
  if (!name) return null;
  // Somebody who left: the ticket stays with whoever has it.
  return (await desk.people()).find((p) => p.name === name);
}

