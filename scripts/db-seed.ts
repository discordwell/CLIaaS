/**
 * Puts the sample company into the workspace "demo".
 *
 * Usage: DATABASE_URL=... pnpm db:seed
 */

import 'dotenv/config';
import { getPool } from '../src/db';
import { seedWorkspaceWithSampleData } from '../src/lib/onboarding/seed-sample-data';
import { ensureZendeskContext } from '../src/lib/zendesk/ingest';

async function main() {
  if (!process.env.DATABASE_URL) throw new Error('DATABASE_URL is required. Set it in .env.local or pass it directly.');
  const { workspaceId } = await ensureZendeskContext({ tenant: 'demo', workspace: 'demo' });
  const { tickets } = await seedWorkspaceWithSampleData({ workspaceId });
  console.log(tickets ? `The sample company is in the workspace demo: ${tickets} tickets.` : 'The sample company is in the workspace demo already.');
}

main().catch((err) => {
  console.error('Seed failed:', err instanceof Error ? err.message : err);
  process.exitCode = 1;
}).finally(() => getPool()?.end());
