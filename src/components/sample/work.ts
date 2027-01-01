/**
 * "Let Claude work the queue": one ticket after the other, until none is left
 * or somebody presses Stop. Lives outside the bar, so that it goes on while the
 * visitor moves between pages.
 */

export interface Work {
  state: 'idle' | 'running' | 'stopping';
  done: number;
  of: number;
  /** What came of it. */
  drafts: number;
  handedOver: number;
  error: string | null;
}

let work: Work = { state: 'idle', done: 0, of: 0, drafts: 0, handedOver: 0, error: null };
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

/** The visitor has seen what came of it. */
export const forgetWork = (): void => { if (work.state === 'idle' && work.done) set({ done: 0, of: 0, drafts: 0, handedOver: 0 }); };

export async function startWork(of: number): Promise<void> {
  if (work.state !== 'idle') return;
  set({ state: 'running', done: 0, of, drafts: 0, handedOver: 0, error: null });
  while (currentWork().state === 'running') {
    const answer = await fetch('/api/desk/draft', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' })
      .then(async (r) => ({ status: r.status, body: (await r.json()) as { ok?: boolean; did?: string; error?: string } }))
      .catch(() => ({ status: 0, body: { ok: false, did: undefined, error: 'No connection.' } }));
    const { ok, did } = answer.body;
    if (ok) {
      set({
        done: work.done + 1, of: Math.max(work.of, work.done + 1),
        drafts: work.drafts + Number(did === 'propose'), handedOver: work.handedOver + Number(did === 'handoff'),
      });
    }
    if (work.done >= work.of || answer.status === 404) break;
    if (!answer.body.ok) {
      set({ error: answer.body.error ?? 'That did not work.' });
      break;
    }
  }
  set({ state: 'idle' });
}
