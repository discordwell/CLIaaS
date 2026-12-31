/** BullMQ worker: a customer wrote, an agent drafts an answer. */

import { Worker } from 'bullmq';
import type { Job } from 'bullmq';
import { getRedisConnectionOpts } from '../connection';
import { QUEUE_NAMES, type AIResolutionJob } from '../types';
import { createLogger } from '../../logger';

const logger = createLogger('queue:ai-resolution-worker');

export function createAIResolutionWorker(): Worker | null {
  const opts = getRedisConnectionOpts();
  if (!opts) return null;

  const worker = new Worker<AIResolutionJob>(
    QUEUE_NAMES.AI_RESOLUTION,
    async (job: Job<AIResolutionJob>) => {
      const { ticketId, data } = job.data;
      const { draftForNews } = await import('../../desk/draft');
      const done = await draftForNews(ticketId, data?.workspaceId as string | undefined);
      return { ticketId, status: !done ? 'disabled' : done.ok ? done.did : done.error };
    },
    { ...opts, concurrency: 2 },
  );

  worker.on('completed', (job, result) => {
    logger.debug({ jobId: job.id, result }, 'Draft job done');
  });
  worker.on('failed', (job, err) => {
    logger.warn({ jobId: job?.id, ticketId: job?.data.ticketId, error: err.message }, 'Draft job failed');
  });
  return worker;
}
