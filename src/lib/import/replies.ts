/** What becomes of a reply that is written on an imported ticket later. Asked of the same function that sends it. */

import { route } from '../desk/deliver';
import type { Desk } from '../desk/desk';
import type { DeskRow } from '../desk/types';

export interface Replies {
  /** They go to the customer by e-mail. */
  mail: boolean;
  /** Connected helpdesks: replies on their tickets go out through them. */
  through: string[];
  /** Agents at this desk may send without asking. */
  agentsSend: boolean;
}

const HELPDESKS = ['zendesk', 'freshdesk', 'intercom', 'helpscout', 'hubspot', 'groove', 'kayako', 'kayako-classic', 'helpcrunch', 'zoho-desk'];

export async function repliesAt(desk: Desk): Promise<Replies> {
  const from = async (source: string | null) => (await route({ source, requester: { name: 'Somebody', email: 'somebody@cliaas.com' } } as DeskRow, desk.options)).via;
  const [plain, policy, ...vias] = await Promise.all([from(null), desk.policy(), ...HELPDESKS.map(from)]);
  return { mail: plain === 'email', through: HELPDESKS.filter((_, i) => vias[i] === 'helpdesk'), agentsSend: policy.mode === 'send' };
}
