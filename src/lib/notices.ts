/**
 * Mails of the program itself: a link to sign in, a new password. Not answers on
 * tickets, those go through desk/deliver.ts. In one place, so that a desk with a
 * mailbox of its own can send them from there.
 */

import { sendEmail } from './email/sender';
import { mailStatus } from './email/status';

export const canMail = async (_workspaceId?: string): Promise<boolean> => !!mailStatus().out;

export async function mailNotice(_workspaceId: string | undefined, mail: { to: string; subject: string; text: string }): Promise<boolean> {
  return (await sendEmail(mail)).success;
}
