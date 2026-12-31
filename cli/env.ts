/** First import of every program in this folder: the environment, put in order before anything reads it. */

import { config } from 'dotenv';
import { existsSync, readFileSync } from 'fs';
import { homedir } from 'os';
import { dirname, join } from 'path';
import { fileURLToPath } from 'url';
import { loadConfig } from './config.js';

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

// Where the desk is follows from the addresses alone: a server, else Postgres, else files.
// The installer writes CLIAAS_MODE=local next to DATABASE_URL and means "on this machine".
if (process.env.CLIAAS_MODE !== 'hybrid') delete process.env.CLIAAS_MODE;
const saved = loadConfig();
if (saved.mode === 'remote' && saved.hostedApiUrl && !process.env.DATABASE_URL) {
  process.env.CLIAAS_API_URL ??= saved.hostedApiUrl;
  if (saved.hostedApiKey) process.env.CLIAAS_API_KEY ??= saved.hostedApiKey;
}

const sample = join(HOME, 'fixtures', 'demo-desk');
if (existsSync(sample)) process.env.CLIAAS_SAMPLE_DIR ??= sample;
