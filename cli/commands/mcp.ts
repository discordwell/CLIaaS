import type { Command } from 'commander';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import { output } from '../output.js';
import { GROUPS, openGroups } from '../mcp/groups.js';

export function registerMcpCommands(program: Command): void {
  const mcp = program.command('mcp').description('The server for Claude Code and other MCP clients (stdio)')
    .option('--tools <groups>', `Load more tools: ${openGroups().join(', ')}, or all`)
    .action(async (o: { tools?: string }) => {
      const { startMcpServer } = await import('../mcp/server.js');
      await startMcpServer(o.tools ?? process.env.CLIAAS_TOOLS);
    })
    .addHelpText('after', `\nGroups:\n${openGroups().map((name) => `  ${name.padEnd(12)}${GROUPS[name].about}`).join('\n')}`);

  mcp.command('test').description('Start the server as a client does and list its tools')
    .action(async () => {
      const { tools } = mcp.opts<{ tools?: string }>();
      const client = new Client({ name: 'cliaas-test', version: '1' });
      const env = Object.fromEntries(Object.entries(process.env).filter((e): e is [string, string] => e[1] !== undefined));
      await client.connect(new StdioClientTransport({
        command: process.execPath, args: [...process.execArgv, process.argv[1], 'mcp', ...(tools ? ['--tools', tools] : [])], env, stderr: 'inherit',
      }));
      const list = (await client.listTools()).tools;
      const desk = await client.callTool({ name: 'desk_overview', arguments: {} });
      await client.close();
      const size = Math.round(JSON.stringify(list).length / 4);
      output({ tools: list.map((t) => t.name), tokens: size, ok: !desk.isError }, () => console.log([
        `${list.length} tools, about ${size} tokens in the context of the model:`,
        ...list.map((t) => `  ${t.name.padEnd(18)}${(t.description ?? '').split('. ')[0]}`),
        '',
        ...(desk.content as Array<{ text?: string }>).map((c) => c.text ?? ''),
      ].join('\n')));
      if (desk.isError) process.exitCode = 1;
    });
}
