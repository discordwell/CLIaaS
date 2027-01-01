/** "Clear the queue" in one line: as an MCP prompt and as the slash command `cliaas init` writes. */

export const clearQueue = (only?: string): string => {
  const count = only && /^\d+$/.test(only.trim()) ? Number(only) : undefined;
  return `Clear the support queue with the cliaas tools.

1. desk_overview once, to see what waits.
2. next_ticket${only && !count ? ` with tag "${only.trim()}"` : ''}. Read all of it: the last customer message, notes, earlier drafts that were rejected, house rules.
3. Decide. If the articles or an earlier answer cover it: draft_reply, with short reasons, the article you used and an honest confidence. If not, or if a person has to decide: hand_over with what you found, to the person the house rules name. Several tickets with one cause, such as an outage: one hand_over with same_cause. Do not guess.
4. Go back to 2 until ${count ? `you have done ${count} tickets or ` : ''}no ticket is free. You can call draft_reply (or hand_over) and next_ticket in the same step.

At the end call whats_new, look again at drafts that were rejected, and tell me in a few lines: how many drafts wait for approval, what you handed over and why, and what several customers had in common. No table, no list of every ticket.`;
};
