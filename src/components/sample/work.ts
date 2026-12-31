/**
 * "Let Claude work the queue": one ticket after the other, until none is left
 * or somebody presses Stop. Lives outside the bar, so that it goes on while the
 * visitor moves between pages.
 */

export interface Work {
  state: 'idle' | 'running' | 'stopping';
  done: number;
  of: number;
  error: string | null;
}

let work: Work = { state: 'idle', done: 0, of: 0, error: null };
const listeners = new Set<() => void>();

function set(next: Partial<Work>): void {
  work = { ...work, ...next };
  listeners.forEach((tell) => tell());
}

export const currentWork = (): Work => work;

export function onWork(tell: () => void): () => void {
  listeners.add(tell);
  return () => listeners.delete(tell);
}

export function stopWork(): void {
  if (work.state === 'running') set({ state: 'stopping' });
}

export async function startWork(of: number): Promise<void> {
  if (work.state !== 'idle') return;
  set({ state: 'running', done: 0, of, error: null });
  while (currentWork().state === 'running') {
    const answer = await fetch('/api/desk/draft', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' })
      .then(async (r) => ({ status: r.status, body: (await r.json()) as { ok?: boolean; error?: string } }))
      .catch(() => ({ status: 0, body: { ok: false, error: 'No connection.' } }));
    if (answer.body.ok) set({ done: work.done + 1, of: Math.max(work.of, work.done + 1) });
    if (work.done >= work.of || answer.status === 404) break;
    if (!answer.body.ok) {
      set({ error: answer.body.error ?? 'That did not work.' });
      break;
    }
  }
  set({ state: 'idle' });
}
