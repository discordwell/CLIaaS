/** Looks at everything somebody has to set up, and says what is missing. Nothing is changed. */

import type { Command } from 'commander';
import { existsSync, readFileSync } from 'fs';
import { resolve } from 'path';
import { loadConfig } from '../config.js';
import { ENV_FILE } from '../env.js';
import { openHere, placeOf, tilde } from '../desk.js';
import { output } from '../output.js';
import { SELF } from '../self.js';
import { go, late, pad, waiting } from '../text.js';

const CONNECTORS: Record<string, string[]> = {
  zendesk: ['ZENDESK_SUBDOMAIN', 'ZENDESK_EMAIL', 'ZENDESK_TOKEN'], freshdesk: ['FRESHDESK_SUBDOMAIN', 'FRESHDESK_API_KEY'], intercom: ['INTERCOM_ACCESS_TOKEN'],
  helpscout: ['HELPSCOUT_APP_ID', 'HELPSCOUT_APP_SECRET'], hubspot: ['HUBSPOT_ACCESS_TOKEN'], helpcrunch: ['HELPCRUNCH_API_KEY'], groove: ['GROOVE_API_TOKEN'],
  'zoho-desk': ['ZOHO_DESK_ORG_ID', 'ZOHO_DESK_ACCESS_TOKEN'], kayako: ['KAYAKO_DOMAIN', 'KAYAKO_EMAIL', 'KAYAKO_PASSWORD'],
};

interface Line { what: string; state: 'ok' | 'open' | 'bad'; says: string }

async function look(): Promise<Line[]> {
  const lines: Line[] = [];
  const say = (what: string, state: Line['state'], says: string) => void lines.push({ what, state, says });
  try {
    const desk = await openHere();
    const [rows, place] = await Promise.all([desk.rows(), placeOf(desk)]);
    say('Desk', 'ok', place);
    say('You', 'ok', desk.me.name === 'You' ? 'a person at this terminal; CLIAAS_USER gives you a name' : `${desk.me.name}${desk.me.kind === 'agent' ? ', an agent' : ''}`);
    say('Tickets', rows.length ? 'ok' : 'open', rows.length ? String(rows.length) : `none yet: ${SELF} import FILE, or ${SELF} demo`);
  } catch (err) {
    say('Desk', 'bad', err instanceof Error ? err.message : String(err));
  }
  const config = loadConfig();
  const key = process.env.ANTHROPIC_API_KEY || process.env.CLAUDE_API_KEY || config.claude?.apiKey ? 'Claude' : process.env.OPENAI_API_KEY || config.openai?.apiKey ? 'OpenAI' : config.openclaw?.baseUrl ?? process.env.OPENCLAW_BASE_URL;
  say('Model key', key ? 'ok' : 'open', key ? `${key}, for draft, triage, summarize and sentiment` : 'none; only draft, triage, summarize and sentiment use one, Claude Code needs none');
  let tools = false;
  try { tools = !!(JSON.parse(readFileSync(resolve('.mcp.json'), 'utf-8')) as { mcpServers?: { cliaas?: object } }).mcpServers?.cliaas; } catch { /* not set up */ }
  say('Claude Code', tools ? 'ok' : 'open', tools ? 'this folder is set up for it' : `not in this folder: ${SELF} init`);
  for (const [name, needs] of Object.entries(CONNECTORS)) {
    const missing = needs.filter((v) => !process.env[v]);
    if (missing.length < needs.length) say(name, missing.length ? 'bad' : 'ok', missing.length ? `${missing.join(', ')} ${missing.length === 1 ? 'is' : 'are'} missing` : `has what it needs: ${SELF} ${name} verify`);
  }
  say('Settings', existsSync(ENV_FILE) ? 'ok' : 'open', existsSync(ENV_FILE) ? tilde(ENV_FILE) : `would be read from ${tilde(ENV_FILE)}`);
  return lines;
}

export function registerSetupCommand(program: Command): void {
  program.command('setup').description('where the desk is, who you are, and what is not set up yet')
    .action(async () => {
      const lines = await look();
      const mark = { ok: go('ok'), open: waiting('--'), bad: late('!!') };
      output(lines, () => console.log(lines.map((l) => `  ${mark[l.state]}  ${pad(l.what, 13)}${l.says}`).join('\n')));
      if (lines.some((l) => l.state === 'bad')) process.exitCode = 1;
    });
}
