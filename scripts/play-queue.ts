/**
 * Plays "Claude Code clears the queue" without a model: a scripted MCP client works
 * through the sample desk with the default tools, recorded answers stand in for the model.
 *
 *   pnpm tsx scripts/play-queue.ts [--print] [--slow MS] [-- COMMAND ARGS...]
 *
 * --print shows every answer as the model would read it, --slow leaves time to watch in the
 * web inbox. COMMAND is another way to start the server, such as `npx cliaas mcp`.
 * The desk is the one the environment names (CLIAAS_DATA_DIR, ...); without one, a fresh sample.
 */

import { execFileSync } from 'child_process';
import { mkdtempSync, readFileSync } from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';

interface Recorded {
  ticketId: string; kind: 'propose' | 'handoff'; why?: string; body?: string; reasons?: string[]; confidence?: number; doubt?: string;
  sources?: Array<{ id: string; quote?: string }>; edits?: { status?: string; priority?: string; addTags?: string[]; removeTags?: string[] };
}

const root = join(__dirname, '..');
const argv = process.argv.slice(2);
const own = argv.indexOf('--');
const flags = own < 0 ? argv : argv.slice(0, own);
const [command, ...args] = own < 0 ? [join(root, 'node_modules/.bin/tsx'), join(root, 'cli/index.ts'), 'mcp'] : argv.slice(own + 1);
const print = flags.includes('--print');
const slow = flags.includes('--slow') ? Number(flags[flags.indexOf('--slow') + 1]) : 0;

const recorded = new Map(readFileSync(join(root, 'fixtures/demo-desk/recorded.jsonl'), 'utf-8').trim().split('\n')
  .map((l) => JSON.parse(l) as Recorded).map((r) => [r.ticketId.replace(/^t/, ''), r]));

async function main(): Promise<void> {
  const env = Object.fromEntries(Object.entries(process.env).filter((e): e is [string, string] => e[1] !== undefined));
  if (!env.CLIAAS_DATA_DIR && !env.DATABASE_URL && !env.CLIAAS_API_URL) {
    env.CLIAAS_DATA_DIR = mkdtempSync(join(tmpdir(), 'cliaas-play-'));
    execFileSync(join(root, 'node_modules/.bin/tsx'), [join(root, 'cli/index.ts'), 'demo'], { env, stdio: 'ignore' });
  }
  const client = new Client({ name: 'claude-code', version: '2' });
  const begin = Date.now();
  await client.connect(new StdioClientTransport({ command, args, env, stderr: 'inherit' }));
  const tools = JSON.stringify((await client.listTools()).tools).length + (client.getInstructions()?.length ?? 0);
  const started = Date.now() - begin;

  const calls: Array<{ name: string; read: number; wrote: number; ms: number; failed: boolean }> = [];
  const call = async (name: string, input: Record<string, unknown> = {}): Promise<string> => {
    const from = performance.now();
    const answer = await client.callTool({ name, arguments: input });
    const text = (answer.content as Array<{ text: string }>).map((c) => c.text).join('\n');
    calls.push({ name, read: text.length, wrote: JSON.stringify(input).length, ms: performance.now() - from, failed: answer.isError === true });
    if (print) console.log(`\n${'='.repeat(100)}\n${name} ${JSON.stringify(input)}\n${'-'.repeat(100)}\n${text}`);
    if (answer.isError) console.error(`FAILED ${name}: ${text}`);
    if (slow) await new Promise((r) => setTimeout(r, slow));
    return text;
  };

  await call('desk_overview');
  let done = 0;
  for (;;) {
    const number = /^#(\d+) /m.exec(await call('next_ticket'))?.[1];
    if (!number) break;
    const r = recorded.get(number);
    if (r?.kind === 'propose') {
      const e = r.edits;
      await call('draft_reply', {
        ticket: number, body: r.body, reasons: r.reasons, confidence: r.confidence, ...(r.doubt ? { doubt: r.doubt } : {}),
        sources: r.sources?.map((s) => ({ article: s.id, ...(s.quote ? { quote: s.quote } : {}) })),
        ...(e ? { also: { status: e.status, priority: e.priority, add_tags: e.addTags, remove_tags: e.removeTags } } : {}),
      });
    } else {
      await call('hand_over', { ticket: number, why: r?.why ?? 'No recorded answer for this one.' });
    }
    done++;
  }
  await call('whats_new');
  await client.close();

  const sum = (pick: (c: (typeof calls)[number]) => number, name?: string) => calls.filter((c) => !name || c.name === name).reduce((n, c) => n + pick(c), 0);
  const next = calls.filter((c) => c.name === 'next_ticket').slice(0, done).map((c) => c.read).sort((a, b) => a - b);
  const tokens = (chars: number) => Math.round(chars / 4);
  console.log(`\n${done} tickets in ${calls.length} calls (${(calls.length / Math.max(done, 1)).toFixed(1)} per ticket), ${calls.filter((c) => c.failed).length} failed.
Started in ${started} ms. Slowest call ${Math.round(Math.max(...calls.map((c) => c.ms)))} ms, all together ${Math.round(sum((c) => c.ms))} ms.
In tokens (characters / 4): tools and instructions ${tokens(tools)}; next_ticket ${tokens(next[next.length >> 1] ?? 0)} in the middle, ${tokens(next[next.length - 1] ?? 0)} at most;
the whole queue ${tokens(sum((c) => c.read))} read and ${tokens(sum((c) => c.wrote))} written, ${tokens(sum((c) => c.read + c.wrote) / Math.max(done, 1))} per ticket.`);
  if (calls.some((c) => c.failed)) process.exitCode = 1;
}

void main();
