/**
 * Next.js instrumentation hook — runs once at server startup.
 * Loads Sentry server config, reads the mailboxes and starts BullMQ workers.
 */

export async function register() {
  if (process.env.NEXT_RUNTIME === 'nodejs') {
    try {
      await import('../sentry.server.config');
    } catch {
      // Sentry instrumentation may fail in cross-platform deploys
      // (macOS build → Linux runtime). Safe to skip when SENTRY_DSN is unset.
    }

    // Reads the connected mailboxes as long as the program runs.
    const { readers } = await import('./lib/mail/reader');
    const mail = readers();
    mail.start();
    const { catchUp } = await import('./lib/desk/open');
    const again = () => void catchUp().catch((err) => console.error('[desk] could not look for answers left behind', err)).finally(() => setTimeout(again, 5_000).unref());
    again();

    // Start BullMQ workers (no-op if Redis unavailable).
    // Wrapped in try-catch: Turbopack externalizes ioredis/bullmq with hashed names
    // that may not resolve on the VPS. Workers are optional — the app works without them.
    try {
      const { startAllWorkers, stopAllWorkers } = await import('./lib/queue/workers/index');
      startAllWorkers();

      // Graceful shutdown — drain workers before exit
      const shutdown = async () => {
        await Promise.allSettled([stopAllWorkers(), mail.stop()]);
        process.exit(0);
      };
      process.on('SIGTERM', shutdown);
      process.on('SIGINT', shutdown);
    } catch (e) {
      console.warn('[instrumentation] BullMQ workers unavailable (ioredis/bullmq not bundled):', (e as Error).message);
    }
  }

  if (process.env.NEXT_RUNTIME === 'edge') {
    try {
      await import('../sentry.edge.config');
    } catch {
      // Same cross-platform issue as above
    }
  }
}
