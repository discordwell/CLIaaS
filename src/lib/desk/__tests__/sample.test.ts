import { readFileSync } from 'fs';
import { join } from 'path';
import { expect, it } from 'vitest';

// The dates of the sample tickets move with the clock. "Waiting since yesterday" was read on the day the customer wrote.
it('lets the agent in the sample company say nothing that is only true on some days', () => {
  const lines = ['recorded', 'desk'].flatMap((name) => readFileSync(join('fixtures/demo-desk', `${name}.jsonl`), 'utf-8').split('\n').filter(Boolean));
  const said: string[] = [];
  const collect = (value: unknown, key = ''): void => {
    if (typeof value === 'string') { if (key === 'why' || key === 'reasons' || key === 'doubt') said.push(value); }
    else if (Array.isArray(value)) value.forEach((v) => collect(v, key));
    else if (value && typeof value === 'object') Object.entries(value).forEach(([k, v]) => collect(v, k));
  };
  for (const line of lines) collect(JSON.parse(line));
  expect(said.length).toBeGreaterThan(50);
  expect(said.filter((text) => /\b(yesterday|today|tonight|tomorrow|this (morning|afternoon|evening)|(two|three) days ago|next (week|month))\b/i.test(text))).toEqual([]);
});
