import { mkdtempSync, rmSync } from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';
import { afterEach, beforeEach, expect, it } from 'vitest';
import { Desk } from '../desk';
import { newSampleId, openSample } from '../sample';

let dir: string;
let desk: Desk;

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'desk-'));
  process.env.CLIAAS_DATA_DIR = dir;
  desk = new Desk(openSample(newSampleId()), { me: { kind: 'person', name: 'Maren' }, sample: true });
});

afterEach(() => {
  delete process.env.CLIAAS_DATA_DIR;
  rmSync(dir, { recursive: true, force: true });
});

// The approval queue before the desk marked an edited draft as done and never sent it.
it('sends the edited text when a person changes a draft and approves it', async () => {
  const [draft] = (await desk.thread('1023'))!.proposals;
  const done = await desk.act('1023', { type: 'approve', proposalId: draft.id, body: 'Shorter, by hand.' });
  expect(done.ok).toBe(true);

  const { messages, proposals } = (await desk.thread('1023'))!;
  expect(messages.at(-1)).toMatchObject({ kind: 'reply', body: 'Shorter, by hand.', from: { name: 'Claude' }, approvedBy: 'Maren' });
  expect(proposals[0]).toMatchObject({ state: 'sent', body: draft.body, sentBody: 'Shorter, by hand.' });
});
