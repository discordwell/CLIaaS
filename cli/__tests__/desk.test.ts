/** The CLI and the MCP server as somebody starts them: real processes on a desk of their own. */

import { spawnSync } from 'child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';

const tsx = join(process.cwd(), 'node_modules/.bin/tsx');
const entry = join(process.cwd(), 'cli/index.ts');
const home = mkdtempSync(join(tmpdir(), 'cliaas-test-'));
// The desk of whoever runs this, in .env.local, is not to be touched.
const base: Record<string, string> = { PATH: process.env.PATH!, HOME: home, CLIAAS_DATA_DIR: join(home, 'desk'), NO_COLOR: '1', DOTENV_CONFIG_PATH: join(home, 'no.env') };

const cli = (args: string[], env: Record<string, string> = {}, input = '') => {
  const { status, stdout, stderr } = spawnSync(tsx, [entry, ...args], { env: { ...base, ...env } as unknown as NodeJS.ProcessEnv, encoding: 'utf-8', input, timeout: 20_000 });
  return { status, stdout, stderr };
};

const clients: Client[] = [];
async function agent(env: Record<string, string> = {}) {
  const client = new Client({ name: 'claude-code', version: '1' });
  await client.connect(new StdioClientTransport({ command: tsx, args: [entry, 'mcp'], env: { ...base, ...env } }));
  clients.push(client);
  return {
    client,
    call: async (name: string, args: Record<string, unknown> = {}) => {
      const r = await client.callTool({ name, arguments: args });
      return { text: (r.content as Array<{ text: string }>)[0].text, failed: r.isError === true };
    },
  };
}
const numberIn = (text: string) => /^#(\d+) /m.exec(text)?.[1];

beforeAll(() => {
  expect(cli(['demo']).status).toBe(0);
}, 30_000);
afterAll(async () => {
  await Promise.all(clients.map((c) => c.close()));
  rmSync(home, { recursive: true, force: true });
});

describe('the command line', () => {
  it('shows the tickets of the data folder and ends by itself', () => {
    const { status, stdout } = cli(['inbox']);
    expect(status).toBe(0);
    expect(stdout).toContain('#1024');
  }, 30_000);

  it('takes the two dashes pnpm hands through', () => {
    const { status, stdout } = cli(['--', '--help']);
    expect(status).toBe(0);
    expect(stdout).toContain('approve');
  }, 30_000);

  it('ignores variables that .mcp.json passed through unset', () => {
    const { status, stdout } = cli(['--json'], { DATABASE_URL: '${DATABASE_URL}', CLIAAS_API_URL: '${CLIAAS_API_URL}' });
    expect(status).toBe(0);
    expect(JSON.parse(stdout).all).toBe(46);
  }, 30_000);

  it('lets an agent with a shell write a draft, not send', () => {
    const { stdout } = cli(['reply', '1041', 'Welcome'], { CLAUDECODE: '1' });
    expect(stdout).toContain('Not sent');
    // A name in .env makes no person of it, and the refusal shows no way around itself.
    for (const env of [{ CLAUDECODE: '1' }, { CLAUDECODE: '1', CLIAAS_USER: 'Kim' }, { CLIAAS_AGENT: 'Bot' }] as Array<Record<string, string>>) {
      const refused = cli(['approve', '1041'], env);
      expect(refused.status).toBe(1);
      expect(refused.stderr).not.toContain('CLIAAS_');
      expect(cli(['ai', 'approve', '1041'], env).status).not.toBe(0);
    }
    expect(JSON.parse(cli(['show', '1041', '--json']).stdout).ticket.proposal.actor.name).toBe('Claude Code');
  }, 60_000);

  it('does not let customer text drive the terminal', () => {
    cli(['new', 'Hi', '--from', 'Kim'], {}, 'red \u001b[31mtext\u001b]0;title\u0007');
    expect(cli(['find', 'title']).stdout).toContain('Hi');
    // eslint-disable-next-line no-control-regex
    expect(cli(['show', '1047']).stdout).not.toMatch(/\u001b/);
  }, 60_000);

  it('is not kept alive by the stores it imports', () => {
    const files = ['routing/availability', 'wfm/volume-tracker', 'realtime/presence', 'presence/store'].map((f) => `import('./src/lib/${f}')`);
    const { status } = spawnSync(tsx, ['-e', `void Promise.all([${files.join(',')}])`], { env: base as unknown as NodeJS.ProcessEnv, timeout: 20_000 });
    expect(status).toBe(0);
  }, 30_000);
});

describe('the MCP server', () => {
  it('spends few tokens on its tools', async () => {
    const { client } = await agent();
    const { tools } = await client.listTools();
    expect(tools.length).toBeLessThanOrEqual(15);
    expect(JSON.stringify(tools).length / 4).toBeLessThan(3_000);
  }, 30_000);

  it('says so when a reply did not go out, and stores what it says it stored', async () => {
    const { call } = await agent();
    expect((await call('send_reply', { ticket: '1024', body: 'Hi', reasons: ['r'], confidence: 1 })).failed).toBe(true); // not read yet
    await call('read_ticket', { ticket: 1024 });
    const answer = await call('send_reply', { ticket: 1024, body: 'Under Company details.', reasons: ['r'], confidence: 1 });
    expect(answer.text).toMatch(/^NOT sent/);
    const { ticket, messages, proposals } = JSON.parse(cli(['show', '1024', '--json']).stdout);
    expect(ticket.proposal).not.toBeNull();
    expect(proposals[0].body).toBe('Under Company details.');
    expect(messages.some((m: { body: string }) => m.body === 'Under Company details.')).toBe(false);
  }, 60_000);

  it('refuses a draft that answers less than what is there', async () => {
    const { call } = await agent();
    await call('read_ticket', { ticket: 1031 });
    cli(['reply', '1031', 'I called him.']);
    const late = await call('draft_reply', { ticket: 1031, body: 'Hi', reasons: ['r'], confidence: 0.9 });
    expect(late.failed).toBe(true);
    expect(late.text).toContain('I called him.');
    // The refusal showed it, so the next answer knows it.
    expect((await call('draft_reply', { ticket: 1031, body: 'As said on the phone.', reasons: ['r'], confidence: 0.9 })).failed).toBe(false);
  }, 60_000);

  it('hands over to a person, several tickets at once, and takes that back', async () => {
    const { call } = await agent();
    const state = (n: number) => JSON.parse(cli(['show', String(n), '--json']).stdout).ticket;
    expect((await call('hand_over', { ticket: 1043, why: 'Outage', to: 'priya', same_cause: [1044, '1045'] })).text).toContain('#1043 and #1044, #1045 are with Priya');
    expect(state(1044)).toMatchObject({ assignee: { kind: 'person', name: expect.stringContaining('Priya') }, handoff: { why: 'Same cause as #1043: Outage' } });
    expect((await call('undo', { ticket: 1044 })).failed).toBe(false);
    expect(state(1044)).toMatchObject({ assignee: null, handoff: null });
  }, 60_000);

  it('does not guess what a confidence of 8 means', async () => {
    const { call } = await agent();
    await call('read_ticket', { ticket: 1039 });
    const draft = (confidence: number) => call('draft_reply', { ticket: 1039, body: 'Set a limit.', reasons: ['r'], confidence });
    expect((await draft(8)).failed).toBe(true);
    expect((await draft(92)).text).toContain('read as 92 %');
  }, 60_000);

  it('gives no ticket to two sessions of the same name, nor lets one release for the other', async () => {
    const agents = await Promise.all([agent(), agent(), agent()]);
    const taken = (await Promise.all(agents.map(async ({ call }) => {
      const mine: string[] = [];
      for (;;) {
        const number = numberIn((await call('next_ticket')).text);
        if (!number || mine.includes(number)) return mine;
        mine.push(number);
      }
    })));
    const all = taken.flat();
    expect(all.length).toBeGreaterThan(9);
    expect(new Set(all).size).toBe(all.length);
    const other = taken.findIndex((t) => t.length > 0);
    expect((await agents[(other + 1) % 3].call('release_ticket', { ticket: taken[other][0] })).failed).toBe(true);
  }, 60_000);
});

it('the checkout has the /clear-queue that init writes', async () => {
  const { clearQueueFile } = await import('../commands/init.js');
  expect(readFileSync('.claude/commands/clear-queue.md', 'utf-8')).toBe(clearQueueFile());
});

describe('the sample company', () => {
  it('goes before real tickets come in, with everything done to it', () => {
    const env = { CLIAAS_DATA_DIR: join(home, 'mixed') };
    const file = join(home, 'mine.csv');
    writeFileSync(file, 'Ticket ID,Subject,Status,Requester email,Created at,Description\n501,Where is my parcel,open,nora@shop.example,2026-12-30 10:00,Not here.\n');
    expect(cli(['demo'], env).status).toBe(0);
    expect(cli(['note', '1024', 'Seen.'], env).status).toBe(0);
    const refused = cli(['import', file], env);
    expect([refused.status, refused.stderr]).toEqual([1, expect.stringContaining('demo --remove')]);
    expect(cli(['import', file, '--with-sample'], env).status).toBe(0);
    expect(cli(['demo', '--remove'], env).status).toBe(0);
    expect(JSON.parse(cli(['inbox', '--all', '--json'], env).stdout).map((t: { number: string }) => t.number)).toEqual(['501']);
    expect(JSON.parse(cli(['articles', '--json'], env).stdout)).toEqual([]);
  }, 60_000);
});

describe('what is not finished', () => {
  const on = { CLIAAS_UNFINISHED: '1' };

  it('stays hidden, and one line says how to look at it', () => {
    const off = cli(['campaigns', 'list']);
    expect(off.status).toBe(1);
    expect(off.stderr.trim().split('\n')).toHaveLength(1);
    expect(off.stderr).toContain('CLIAAS_UNFINISHED=1 cliaas campaigns');
    expect(cli(['--help']).stdout).not.toContain('campaigns');
    expect(cli(['--help'], on).stdout).toContain('campaigns');
    expect(cli(['mcp', '--tools', 'wfm']).stderr).toContain('CLIAAS_UNFINISHED=1');
  }, 60_000);

  it('shows nobody invented entries as their own', () => {
    expect(cli(['campaigns', 'list', '--json'], on).stdout).not.toContain('demo');
    expect(cli(['qa', 'dashboard', '--json'], on).stdout).toContain('"totalReviews":0');
    expect(cli(['time', 'report', '--json'], on).stdout).toContain('"totalMinutes":0');
    expect(cli(['wfm', 'forecast'], on).status).toBe(1);
  }, 60_000);

  it('does not say it sent, ran or scanned anything', async () => {
    const { call } = await agent({ ...on, CLIAAS_TOOLS: 'outreach,compliance,bots' });
    const made = await call('campaign_create', { name: 'Spring', channel: 'email', confirm: true });
    const sent = await call('campaign_send', { campaignId: JSON.parse(made.text).campaign.id, confirm: true });
    expect(sent).toEqual({ failed: true, text: expect.stringContaining('Nothing was sent') });
    expect((await call('pii_scan', { entityType: 'message', entityId: 'm1' })).failed).toBe(true);
  }, 60_000);

  it('applies a macro to the ticket itself, and an agent\'s reply waits', async () => {
    const { call } = await agent({ CLIAAS_TOOLS: 'kb' });
    const macro = JSON.parse((await call('create_macro', {
      name: 'Close', confirm: true, actions: [{ type: 'set_priority', value: 'low' }, { type: 'add_note', value: 'By macro' }],
    })).text).id;
    expect((await call('apply_macro', { macroId: macro, ticket: 1036 })).text).toContain('priority low');
    const { ticket, messages } = JSON.parse(cli(['show', '1036', '--json']).stdout);
    expect(ticket.priority).toBe('low');
    expect(messages.at(-1).body).toBe('By macro');
  }, 60_000);
});
