/** The mail with which a customer signs in to see all their tickets: from the desk's own mailbox, when it has one. */

import { createLogger } from '../logger';
import { sendLink } from '../mail/send';
import type { PortalDesk } from './desk';

const logger = createLogger('portal:magic-link');

export async function sendMagicLink(desk: PortalDesk, email: string, url: string): Promise<void> {
  const where = desk.name ?? 'our help page';
  const error = await sendLink(desk.workspaceId, email, `Your tickets at ${where}`,
    `Hello,\n\nopen this link to see your tickets at ${where}:\n\n${url}\n\nIt opens once, within 15 minutes. If you did not ask for it, do nothing.\n`);
  if (error) logger.warn({ error }, 'The link could not be mailed');
}
