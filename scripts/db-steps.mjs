#!/usr/bin/env node
/**
 * Brings a database up to this version: runs the files of src/db/migrations that it has not seen, in order, and stops at the first error.
 *
 *   node scripts/db-steps.mjs               with DATABASE_URL
 *   node scripts/db-steps.mjs --have 0027   only the first time: this database has all steps up to 0027 already
 *
 * `drizzle-kit push` is for an empty database. On one with data it asks whether a new table is an old one renamed, and where
 * nobody can answer it ends without an error and without having changed anything.
 */

import { readdirSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import pg from 'pg';

const folder = join(dirname(fileURLToPath(import.meta.url)), '..', 'src', 'db', 'migrations');
const steps = readdirSync(folder).filter((name) => /^\d{4}_.*\.sql$/.test(name)).sort();
const at = process.argv.indexOf('--have');
const have = at > 0 ? process.argv[at + 1] : null;

const db = new pg.Client({ connectionString: process.env.DATABASE_URL });
await db.connect();
try {
  const known = (await db.query(`SELECT to_regclass('public.schema_steps') AS it`)).rows[0].it;
  if (!known) {
    if (!/^\d{4}$/.test(have ?? '')) throw new Error('This database does not say which steps it has. Say it once: node scripts/db-steps.mjs --have 0027');
    await db.query('CREATE TABLE schema_steps (name TEXT PRIMARY KEY, at TIMESTAMPTZ NOT NULL DEFAULT now())');
    for (const name of steps.filter((s) => s.slice(0, 4) <= have)) await db.query('INSERT INTO schema_steps (name) VALUES ($1)', [name]);
  }
  const done = new Set((await db.query('SELECT name FROM schema_steps')).rows.map((row) => row.name));
  const open = steps.filter((name) => !done.has(name));
  for (const name of open) {
    try {
      await db.query(readFileSync(join(folder, name), 'utf-8'));
    } catch (err) {
      throw new Error(`${name}: ${err.message}`);
    }
    await db.query('INSERT INTO schema_steps (name) VALUES ($1)', [name]);
    console.log(`done ${name}`);
  }
  console.log(open.length ? 'The database is up to date.' : 'The database was up to date already.');
} catch (err) {
  console.error(`ERROR: ${err.message}`);
  process.exitCode = 1;
} finally {
  await db.end();
}
