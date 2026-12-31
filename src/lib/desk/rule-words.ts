/** Rules in words, for the page on which people read and write them. */

import type { Condition } from '../automation/conditions';
import type { RuleAction } from '../automation/actions';
import type { Rule } from '../automation/engine';

export const MOMENTS: Array<[string, string]> = [["create", "a new ticket arrives"], ["reply", "a customer writes again"], ["update", "a ticket is changed"]];

export interface FieldWords { name: string; ops: string[]; choices?: string[]; from?: "tags" | "people" | "plans" }

const TEXT = ["contains", "not_contains", "is", "starts_with"];

export const FIELDS: Record<string, FieldWords> = {
  text: { name: "subject or text", ops: ["contains", "not_contains"] },
  subject: { name: "subject", ops: TEXT },
  requester: { name: "customer’s address", ops: ["contains", "not_contains", "is", "ends_with"] },
  company: { name: "company", ops: ["is", "is_not", "contains"] },
  plan: { name: "plan", ops: ["is", "is_not"], from: "plans" },
  tags: { name: "tags", ops: ["contains", "not_contains"], from: "tags" },
  priority: { name: "priority", ops: ["is", "is_not"], choices: ["urgent", "high", "normal", "low"] },
  status: { name: "status", ops: ["is", "is_not", "changed_to"], choices: ["open", "pending", "on_hold", "solved", "closed"] },
  assignee: { name: "assignee", ops: ["is", "is_not", "is_empty"], from: "people" },
};

export const OPS: Record<string, string> = {
  contains: "contains", not_contains: "does not contain", is: "is", equals: "is", is_not: "is not", not_equals: "is not", starts_with: "starts with",
  ends_with: "ends with", is_empty: "is nobody", is_not_empty: "is set", changed: "changed", changed_to: "changed to", in: "is one of", not_in: "is none of", matches: "matches",
};

export interface ActionWords { name: string; choices?: string[]; from?: "tags" | "people"; long?: boolean; none?: boolean }

/** `for`: a rule runs by itself and so never writes to a customer. A macro is started by a person who sees the reply first. */
export const RULE_ACTIONS: Record<string, ActionWords> = {
  add_tag: { name: "add the tag", from: "tags" },
  remove_tag: { name: "remove the tag", from: "tags" },
  set_priority: { name: "set the priority to", choices: ["urgent", "high", "normal", "low"] },
  set_status: { name: "set the status to", choices: ["open", "pending", "on_hold", "solved", "closed"] },
  assign_to: { name: "give it to", from: "people" },
  unassign: { name: "take it from whoever has it", none: true },
  add_internal_note: { name: "write the note", long: true },
};

export const MACRO_ACTIONS: Record<string, ActionWords> = {
  add_reply: { name: "write the reply", long: true },
  add_note: { name: "write the note", long: true },
  set_status: RULE_ACTIONS.set_status,
  set_priority: RULE_ACTIONS.set_priority,
  add_tag: RULE_ACTIONS.add_tag,
  remove_tag: RULE_ACTIONS.remove_tag,
  assign: { name: "give it to", from: "people" },
};

export const nice = (value: unknown): string => String(value ?? "").replace(/_/g, " ");

export function conditionWords(c: Condition): string {
  const field = FIELDS[c.field]?.name ?? nice(c.field);
  const op = OPS[c.operator] ?? nice(c.operator);
  return c.operator === "is_empty" || c.operator === "is_not_empty" || c.operator === "changed" ? `${field} ${op}` : `${field} ${op} “${nice(c.value)}”`;
}

export function actionWords(a: RuleAction | { type: string; value?: unknown }, known: Record<string, ActionWords> = RULE_ACTIONS): string {
  const words = known[a.type] ?? { name: nice(a.type) };
  if (words.none) return words.name;
  const value = String(a.value ?? "");
  return `${words.name} ${words.choices ? nice(value) : `“${value.length > 60 ? `${value.slice(0, 60)}…` : value}”`}`;
}

export function ruleWords(rule: Pick<Rule, "conditions" | "actions">): string {
  const all = rule.conditions?.all ?? [];
  const any = rule.conditions?.any ?? [];
  const moment = all.find((c) => c.field === "event");
  const when = MOMENTS.find(([value]) => value === moment?.value)?.[1] ?? "anything happens to a ticket";
  const conditions = [
    ...(all.some((c) => c !== moment) ? [all.filter((c) => c !== moment).map(conditionWords).join(" and ")] : []),
    ...(any.length ? [any.map(conditionWords).join(" or ")] : []),
  ].join(" and ");
  return `When ${when}${conditions ? ` and ${conditions}` : ""}: ${(rule.actions ?? []).map((a) => actionWords(a)).join(", ")}.`;
}
