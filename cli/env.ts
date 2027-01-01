/** First import of every program in this folder: the environment, put in order before anything reads it. */

import { config } from 'dotenv';
import { existsSync, readFileSync } from 'fs';
import { homedir } from 'os';
import { dirname, join, resolve } from 'path';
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

const own = (file: string) => resolve(process.cwd(), file);
// The .env of somebody else's project is not ours: its DATABASE_URL would be taken for the desk.
// In a checkout the web app reads .env.local before .env, and both have to be at the same desk.
const files = process.env.DOTENV_CONFIG_PATH ? [own(process.env.DOTENV_CONFIG_PATH)]
  : isCheckout(process.cwd()) ? [own('.env.local'), own('.env')] : [join(homedir(), '.cliaas', '.env')];
const typed = process.env.DATABASE_URL;
config({ path: files, quiet: true });

/** Where settings that stay are written. */
export const ENV_FILE = files.find((f) => existsSync(f)) ?? files[0];
/** DATABASE_URL comes from ENV_FILE and not from the shell. */
export const DATABASE_IN_FILE = !typed && !!process.env.DATABASE_URL;
// src/db reads it again, and the web framework is not here to do it.
process.env.DOTENV_CONFIG_PATH = ENV_FILE;
process.env.DOTENV_CONFIG_QUIET ??= 'true';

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
