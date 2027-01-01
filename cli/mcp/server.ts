#!/usr/bin/env node
/** The MCP server over stdio. `cliaas mcp` starts it, or this file by itself. */

import { VERSION } from '../env.js';
import { McpServer, ResourceTemplate } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { z } from 'zod';
import { byUrgency } from '@/lib/desk';
import { everythingIsBy, openHere, threadOf } from '../desk.js';
import { INSTRUCTIONS, agentName, registerDeskTools } from './desk-tools.js';
import { registerGroups } from './groups.js';
import { clearQueue } from './prompts.js';
import { ticketText } from './text.js';

export async function startMcpServer(tools = process.env.CLIAAS_TOOLS): Promise<void> {
  const server = new McpServer({ name: 'cliaas', version: VERSION }, { instructions: INSTRUCTIONS });
  everythingIsBy(() => ({ kind: 'agent', name: agentName(server) }));
  const session = registerDeskTools(server);
  await registerGroups(server, tools);

  server.registerPrompt('clear-queue', {
    description: 'Answer the waiting tickets one after another; a person approves the drafts',
    argsSchema: { only: z.string().optional().describe('A tag, or how many tickets') },
  }, ({ only }) => ({ messages: [{ role: 'user', content: { type: 'text', text: clearQueue(only) } }] }));

  // For @-mentions: "what do you think of @cliaas:ticket://1024".
  server.registerResource('ticket', new ResourceTemplate('ticket://{number}', {
    list: async () => ({
      resources: (await (await openHere()).rows()).filter((t) => t.status === 'open').sort(byUrgency).slice(0, 100)
        .map((t) => ({ uri: `ticket://${t.number}`, name: `#${t.number} ${t.subject}`, mimeType: 'text/plain' })),
    }),
  }), { description: 'A ticket with its conversation' }, async (uri, { number }) => {
    const desk = await openHere();
    return { contents: [{ uri: uri.href, mimeType: 'text/plain', text: ticketText(await threadOf(desk, String(number)), await desk.articles(), { me: desk.me }) }] };
  });

  // The client is gone when its end of the pipe closes; the SDK does not watch for that.
  let ending = false;
  const end = async () => {
    if (ending) return;
    ending = true;
    await session.close().catch(() => {});
    process.exit(0);
  };
  process.stdin.on('end', end);
  process.stdin.on('close', end);
  process.on('SIGTERM', end);
  process.on('SIGINT', end);

  await server.connect(new StdioServerTransport());
}

// Started by itself, not by `cliaas mcp`.
if (/mcp[\\/]server\.[cm]?[jt]s$|mcp-server\.js$/.test(process.argv[1] ?? '')) {
  startMcpServer().catch((err: unknown) => {
    process.stderr.write(`cliaas: ${err instanceof Error ? err.message : String(err)}\n`);
    process.exit(1);
  });
}
