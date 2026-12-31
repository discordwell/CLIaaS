/** First import of every program in this folder: the environment, put in order before anything reads it. */

import { config } from 'dotenv';
import { existsSync, readFileSync } from 'fs';
import { homedir } from 'os';
import { dirname, join } from 'path';
import { fileURLToPath } from 'url';

// `.mcp.json` hands "${NAME}" through as it stands when NAME is not set.
for (const [name, value] of Object.entries(process.env)) {
  if (value?.startsWith('${')) delete process.env[name];
}

/** The folder this program came in: a checkout of CLIaaS, or the npm package. */
export const HOME = join(dirname(fileURLToPath(import.meta.url)), '..');

const isCheckout = (dir: string): boolean => {
  try {
    return (JSON.parse(readFileSync(join(dir, 'package.json'), 'utf-8')) as { name?: string }).name === 'cliaas';
  } catch {
    return false;
  }
};

// The .env of somebody else's project is not ours: its DATABASE_URL would be taken for the desk.
process.env.DOTENV_CONFIG_PATH ??= isCheckout(process.cwd()) ? '.env' : join(homedir(), '.cliaas', '.env');
process.env.DOTENV_CONFIG_QUIET ??= 'true';
config({ path: process.env.DOTENV_CONFIG_PATH, quiet: true });

process.env.CLIAAS_CLI = '1';

const sample = join(HOME, 'fixtures', 'demo-desk');
if (existsSync(sample)) process.env.CLIAAS_SAMPLE_DIR ??= sample;
