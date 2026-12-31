import type { Command } from 'commander';
import chalk from 'chalk';
import { createSignature, deleteSignature, getSignatures, updateSignature } from '../../src/lib/canned/signature-store';

export function registerSignatureCommands(program: Command): void {
  const sig = program.command('signature').description('Agent email signatures');

  sig
    .command('list')
    .description('List signatures')
    .option('--user <userId>', 'Filter by user')
    .option('--json', 'Output as JSON')
    .action(async (opts: { user?: string; json?: boolean }) => {
      const sigs = await getSignatures({ userId: opts.user });
      if (opts.json) {
        console.log(JSON.stringify({ signatures: sigs }, null, 2));
        return;
      }
      console.log(chalk.bold.cyan(`\n${sigs.length} signature(s)\n`));
      for (const s of sigs) {
        const def = s.isDefault ? chalk.green('[DEFAULT]') : '';
        console.log(`  ${def} ${chalk.bold(s.name)} ${chalk.dim(`(${s.id})`)}`);
      }
      console.log('');
    });

  sig
    .command('create')
    .description('Create a signature')
    .requiredOption('--name <name>', 'Signature name')
    .requiredOption('--body <body>', 'Plain text body')
    .option('--html <html>', 'HTML body')
    .option('--default', 'Set as default')
    .option('--json', 'Output as JSON')
    .action(async (opts: { name: string; body: string; html?: string; default?: boolean; json?: boolean }) => {
      const s = createSignature({
        name: opts.name,
        bodyText: opts.body,
        bodyHtml: opts.html ?? opts.body,
        isDefault: opts.default,
      });
      if (opts.json) {
        console.log(JSON.stringify({ signature: s }, null, 2));
        return;
      }
      console.log(chalk.bold.green(`\nCreated: ${s.name}`));
      console.log(`  ID: ${s.id}\n`);
    });

  sig
    .command('update <id>')
    .description('Update a signature')
    .option('--name <name>')
    .option('--body <body>', 'Plain text body')
    .option('--html <html>', 'HTML body')
    .action(async (id: string, opts: { name?: string; body?: string; html?: string }) => {
      const updated = updateSignature(id, {
        name: opts.name,
        bodyText: opts.body,
        bodyHtml: opts.html,
      });
      if (!updated) {
        console.error(chalk.red(`Not found: ${id}`));
        process.exitCode = 1;
        return;
      }
      console.log(chalk.green(`Updated: ${updated.name}`));
    });

  sig
    .command('delete <id>')
    .description('Delete a signature')
    .action(async (id: string) => {
      const ok = deleteSignature(id);
      if (!ok) {
        console.error(chalk.red(`Not found: ${id}`));
        process.exitCode = 1;
        return;
      }
      console.log(chalk.green('Deleted.'));
    });
}
