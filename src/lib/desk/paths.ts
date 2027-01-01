/** Where a desk without a database keeps its files. */

import { homedir } from 'os';
import { join } from 'path';

export function dataDir(): string {
  // `.mcp.json` passes "${CLIAAS_DATA_DIR}" through as it stands when the variable is not set.
  const set = process.env.CLIAAS_DATA_DIR;
  return set && !set.startsWith('${') ? set : join(homedir(), '.cliaas', 'data');
}

/** What the one workspace of such a desk is called where a workspace is asked for. */
export const FILES_WORKSPACE = 'demo-workspace';
