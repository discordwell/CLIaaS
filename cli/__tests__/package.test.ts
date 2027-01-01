/**
 * The npm package in an empty folder, with what its package.json names and nothing else: no Next, no checkout.
 * Every everyday command and every default tool has to work there. With DATABASE_URL (pnpm test:db) on Postgres too.
 */

import { execFileSync, spawnSync } from 'child_process';
import { randomUUID } from 'crypto';
import { mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'fs';
import { tmpdir } from 'os';
import { dirname, join } from 'path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';

const source = join(process.cwd(), 'packages/cliaas');
const home = mkdtempSync(join(tmpdir(), 'cliaas-package-'));
const installed = join(home, 'node_modules/cliaas');
const program = join(installed, 'dist/index.js');

beforeAll(() => {
  execFileSync('pnpm', ['-C', source, 'build'], { stdio: 'ignore' });
  const packed = execFileSync('npm', ['pack', '--pack-destination', home], { cwd: source, encoding: 'utf-8', stdio: ['ignore', 'pipe', 'ignore'] }).trim().split('\n').pop()!;
  mkdirSync(installed, { recursive: true });
  execFileSync('tar', ['xzf', join(home, packed), '--strip-components=1', '-C', installed]);
  const { dependencies } = JSON.parse(readFileSync(join(installed, 'package.json'), 'utf-8')) as { dependencies: Record<string, string> };
  for (const name of Object.keys(dependencies)) {
    mkdirSync(dirname(join(home, 'node_modules', name)), { recursive: true });
    symlinkSync(realpathSync(join(source, 'node_modules', name)), join(home, 'node_modules', name));
  }
}, 120_000);
afterAll(() => rmSync(home, { recursive: true, force: true }));

const workspace = `package ${randomUUID().slice(0, 8)}`;
const desks: Array<[string, boolean, () => Promise<Record<string, string>>]> = [
  ['files', true, async () => ({ CLIAAS_DATA_DIR: join(home, 'desk') })],
  ['Postgres', !!process.env.DATABASE_URL, async () => {
    const { ensureZendeskContext } = await import('@/lib/zendesk/ingest');
    await ensureZendeskContext({ tenant: workspace, workspace });
    return { DATABASE_URL: process.env.DATABASE_URL!, CLIAAS_WORKSPACE: workspace, CLIAAS_USER: 'Priya Raman' };
  }],
];

describe.each(desks)('the package, its desk in %s', (_, there, prepare) => {
  let env: NodeJS.ProcessEnv;
  const run = (...args: string[]) => {
    const { status, stdout, stderr } = spawnSync(process.execPath, [program, ...args], { env, cwd: home, encoding: 'utf-8', input: '', timeout: 30_000 });
    return { args: args.join(' '), status, stderr, stdout };
  };
  const fine = (...args: string[]) => {
    const done = run(...args);
    expect(done).toMatchObject({ status: 0, stderr: expect.not.stringMatching(/cannot|error|\[desk\]/i) });
    return done.stdout;
  };
  beforeAll(async () => {
    if (there) env = { PATH: process.env.PATH, HOME: home, NO_COLOR: '1', ...await prepare() } as unknown as NodeJS.ProcessEnv;
  }, 60_000);

  it.runIf(there)('runs every everyday command', () => {
    writeFileSync(join(home, 'mine.csv'), 'Ticket ID,Subject,Status,Requester email,Created at,Description\n501,Where is my parcel,open,nora@shop.example,2026-12-30 10:00,Not here.\n');
    fine('demo');
    for (const line of ['', 'inbox', 'next', 'show 1024', 'note 1024 Seen', 'assign 1024 priya', 'tag 1024 billing', 'set 1024 --priority high', 'undo 1024', 'solve 1027', 'release 1010',
      'handover 1029 Security', 'find invoice', 'articles deposit', 'policy', 'draft 1036', 'stats', 'init', 'mcp test', 'setup', 'duplicates', 'tags',
      'import mine.csv --with-sample', 'import --list']) fine(...line.split(' ').filter(Boolean));
    fine('new', 'Parcel', 'Where is it?', '--from', 'nora@shop.example');
    // Said once, stored once.
    fine('reply', '1024', 'It is under Company details.');
    const { messages } = JSON.parse(fine('show', '1024', '--json')) as { messages: Array<{ body: string; from: { name: string } }> };
    expect(messages.filter((m) => m.body === 'It is under Company details.')).toHaveLength(1);
    const [first, second] = [...fine('approve').matchAll(/#(\d+)/g)].map((m) => m[1]);
    fine('approve', first);
    fine('reject', second, 'too long');
    fine('demo', '--again');
  }, 180_000);

  it.runIf(there)('answers every tool', async () => {
    const client = new Client({ name: 'claude-code', version: '1' });
    await client.connect(new StdioClientTransport({ command: process.execPath, args: [program, 'mcp'], env: env as Record<string, string>, cwd: home, stderr: 'inherit' }));
    const call = async (name: string, args: Record<string, unknown> = {}): Promise<string> => {
      const r = await client.callTool({ name, arguments: args });
      const text = (r.content as Array<{ text: string }>)[0].text;
      expect([name, r.isError ? text : 'fine']).toEqual([name, 'fine']);
      return text;
    };
    try {
      const answer = { reasons: ['r'], confidence: 0.9 };
      await call('desk_overview');
      const ticket = /^#(\d+) /m.exec(await call('next_ticket'))![1];
      await call('draft_reply', { ticket, body: 'A draft', ...answer });
      await call('read_ticket', { ticket: 1031 });
      await call('send_reply', { ticket: 1031, body: 'A reply', ...answer });
      await call('hand_over', { ticket: 1043, why: 'Outage', same_cause: [1044] });
      await call('undo', { ticket: 1043 });
      await call('add_note', { ticket: 1031, body: 'A note' });
      await call('update_ticket', { ticket: 1031, add_tags: ['x'], why: 'w' });
      await call('release_ticket', { ticket: 1039 });
      await call('find_tickets', { words: 'invoice' });
      await call('create_ticket', { subject: 'S', body: 'B', email: 'nora@shop.example' });
      await call('read_article', { article: /\[(\w+)\]/.exec(await call('search_articles', { words: 'deposit' }))![1] });
      await call('whats_new');
      expect((await client.listTools()).tools).toHaveLength(15);
    } finally {
      await client.close();
    }
  }, 120_000);
});
