/** The sample company in the desk somebody is at: is it there, and out with it. */

import type { Importer } from '@/lib/import/merge';
import { importerFor } from '@/lib/import/open';
import { sampleIn } from '@/lib/onboarding/seed-sample-data';
import { workspaceInHand } from '@/lib/workspace-in-hand';
import { ask } from './ask.js';
import { Unknown } from './desk.js';
import { isJsonMode } from './output.js';
import { SELF } from './self.js';

/** For what asks for one: a desk in files has none. */
export const workspace = async () => (process.env.DATABASE_URL ? workspaceInHand() : undefined);

/** True: it was there. Work done on its tickets goes as well, that was only play. */
export async function removeSample(): Promise<boolean> {
  const importer = await importerFor(await workspace());
  const sample = await sampleIn(importer);
  if (!sample) return false;
  const gone = await importer.undo(sample.name);
  if (!gone.ok) throw new Unknown(gone.error);
  return true;
}

export const holdsSample = async (): Promise<boolean> => !!await sampleIn(await importerFor(await workspace()));

/** Invented articles and house rules must not answer real customers. */
export async function apartFromSample(importer: Importer): Promise<void> {
  const sample = await sampleIn(importer);
  if (!sample) return;
  const why = 'This desk still holds the sample company, and its articles and house rules would answer your customers.';
  if (isJsonMode() || !process.stdin.isTTY || !process.stdout.isTTY) throw new Error(`${why} Take it out first: ${SELF} demo --remove. To mix them all the same, add --with-sample. Nothing was changed.`);
  const said = await ask(`${why} Take it out first? [Y/n] `);
  if (said === null) throw new Error('Nothing was changed.');
  if (/^n/i.test(said)) return;
  const gone = await importer.undo(sample.name);
  if (!gone.ok) throw new Error(gone.error);
  console.log('The sample company is gone.');
}
