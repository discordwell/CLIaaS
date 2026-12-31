import { getProvider } from './provider';

const NAMES: Record<string, string> = { resend: 'Resend', sendgrid: 'SendGrid', smtp: 'SMTP' };

/** How answers leave the house. `out` is null when nothing is set up and they only stay here. */
export function mailStatus(): { out: string | null; from: string } {
  const { name } = getProvider();
  return { out: name === 'console' ? null : NAMES[name] ?? name, from: process.env.SMTP_FROM || process.env.EMAIL_FROM || 'noreply@cliaas.com' };
}
