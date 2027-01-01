/** For whoever runs the server: a way back in for somebody who forgot the password and has nobody to ask. */

import type { Command } from 'commander';
import { output } from '../output.js';
import { bold, dim } from '../text.js';

export function registerSignInLinkCommand(program: Command): void {
  program.command('sign-in-link')
    .description('a link with which somebody chooses a new password (on the server)')
    .argument('<email>', 'the address they sign in with')
    .action(async (email: string) => {
      if (!process.env.DATABASE_URL) throw new Error('Accounts are in the database: run this where the server runs, with its DATABASE_URL.');
      const [{ accountsAt }, { makeLink }, { linkBase }, { getPool }] = await Promise.all([
        import('@/lib/auth/account'), import('@/lib/auth/link'), import('@/lib/auth/url'), import('@/db'),
      ]);
      try {
        const found = await accountsAt(email);
        if (!found.length) throw new Error(`Nobody here signs in with ${email}.`);
        const open = found.filter((a) => a.status === 'active' || a.status === 'invited');
        if (!open.length) throw new Error(`${email} was shut out. An admin lets them in again under Settings, Team.`);
        const links: Array<{ desk: string; role: string; url: string }> = [];
        for (const a of open) links.push({ desk: a.workspace, role: a.role, url: `${(await linkBase(a.workspaceId)) ?? 'http://localhost:3000'}/sign-in/new?link=${await makeLink(a)}` });
        output(links, () => {
          for (const l of links) console.log(`${bold(l.desk)} ${dim(l.role)}\n${l.url}\n`);
          console.log(dim('Opens once. An earlier link does not work any more.'));
        });
      } finally {
        await getPool()?.end();
      }
    });
}
