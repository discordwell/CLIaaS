/** Where a desk without a database keeps its files. */

import { homedir } from 'os';
import { join } from 'path';

export function dataDir(): string {
  // `.mcp.json` passes "${CLIAAS_DATA_DIR}" through as it stands when the variable is not set.
  const set = process.env.CLIAAS_DATA_DIR;
  return set && !set.startsWith('${') ? set : join(homedir(), '.cliaas', 'data');
}
