/** The mail with which a customer signs in to see all their tickets. */

import { mailNotice } from '../notices';
import type { PortalDesk } from './desk';

export function sendMagicLink(desk: PortalDesk, email: string, url: string): Promise<boolean> {
  const where = desk.name ?? 'our help page';
  return mailNotice(desk.workspaceId, {
    to: email,
    subject: `Your tickets at ${where}`,
    text: `Hello,\n\nopen this link to see your tickets at ${where}:\n\n${url}\n\nIt opens once, within 15 minutes. If you did not ask for it, do nothing.\n`,
  });
}
