import {
  getCircuitBreakerStatusAsync,
  getAuditTrailAsync,
} from '@/lib/ai/admin-controls';
import SafetyActions from './_actions';

export const dynamic = 'force-dynamic';

// ---------------------------------------------------------------------------
// Page
// ---------------------------------------------------------------------------

export default async function AISafetyPage() {
  const workspaceId = 'demo-workspace';
  const circuitBreaker = await getCircuitBreakerStatusAsync(workspaceId);
  const { entries: auditEntries } = await getAuditTrailAsync({ workspaceId, limit: 20 });

  // Circuit breaker visual config
  const cbColor: Record<string, string> = {
    closed: 'bg-emerald-500',
    open: 'bg-red-500',
    half_open: 'bg-amber-400',
  };
  const cbText: Record<string, string> = {
    closed: 'text-emerald-700',
    open: 'text-red-700',
    half_open: 'text-amber-700',
  };
  const cbBg: Record<string, string> = {
    closed: 'bg-emerald-50',
    open: 'bg-red-50',
    half_open: 'bg-amber-50',
  };

  return (
    <main className="mx-auto min-h-screen w-full max-w-6xl px-6 py-12 text-foreground">
      {/* ---- Header ---- */}
      <header className="border-2 border-line bg-panel p-8">
        <p className="font-mono text-xs font-bold uppercase tracking-[0.2em] text-muted">
          AI Administration
        </p>
        <h1 className="mt-2 text-3xl font-bold">AI Safety &amp; Controls</h1>
      </header>

      {/* ---- Circuit Breaker Panel ---- */}
      <section className="mt-8 border-2 border-line bg-panel p-8">
        <p className="font-mono text-xs font-bold uppercase tracking-[0.2em] text-muted">
          Circuit Breaker
        </p>

        <div className="mt-6 flex flex-wrap items-center gap-8">
          {/* Large status indicator */}
          <div
            className={`flex h-28 w-28 items-center justify-center border-2 border-line ${cbBg[circuitBreaker.state]}`}
          >
            <div className="text-center">
              <span
                className={`inline-block h-4 w-4 rounded-full ${cbColor[circuitBreaker.state]}`}
              />
              <p
                className={`mt-2 font-mono text-sm font-bold uppercase ${cbText[circuitBreaker.state]}`}
              >
                {circuitBreaker.state.replace('_', ' ')}
              </p>
            </div>
          </div>

          {/* Metrics */}
          <div className="space-y-2 font-mono text-sm">
            <div className="flex gap-4">
              <span className="w-32 text-xs font-bold uppercase tracking-wider text-muted">
                Failure Count
              </span>
              <span className="font-bold">{circuitBreaker.failureCount}</span>
            </div>
            <div className="flex gap-4">
              <span className="w-32 text-xs font-bold uppercase tracking-wider text-muted">
                Half-Open Tries
              </span>
              <span className="font-bold">{circuitBreaker.halfOpenAttempts}</span>
            </div>
            <div className="flex gap-4">
              <span className="w-32 text-xs font-bold uppercase tracking-wider text-muted">
                Last Failure
              </span>
              <span className="font-bold text-xs">
                {circuitBreaker.lastFailureAt
                  ? new Date(circuitBreaker.lastFailureAt).toLocaleString()
                  : '--'}
              </span>
            </div>
            <div className="flex gap-4">
              <span className="w-32 text-xs font-bold uppercase tracking-wider text-muted">
                Opened At
              </span>
              <span className="font-bold text-xs">
                {circuitBreaker.openedAt
                  ? new Date(circuitBreaker.openedAt).toLocaleString()
                  : '--'}
              </span>
            </div>
          </div>

          {/* Manual override buttons (client component) */}
          <SafetyActions currentState={circuitBreaker.state} />
        </div>
      </section>

      {/* ---- Audit Trail ---- */}
      <section className="mt-8 border-2 border-line bg-panel">
        <div className="p-8 pb-4">
          <p className="font-mono text-xs font-bold uppercase tracking-[0.2em] text-muted">
            Audit Trail
          </p>
          <p className="mt-1 font-mono text-[10px] uppercase tracking-wider text-muted">
            Last 20 events
          </p>
        </div>

        {auditEntries.length === 0 ? (
          <div className="px-8 pb-8">
            <p className="font-mono text-sm text-muted">No audit events recorded yet.</p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b-2 border-line bg-zinc-50 text-left">
                  <th className="px-4 py-3 font-mono text-[10px] font-bold uppercase tracking-wider text-muted">
                    Timestamp
                  </th>
                  <th className="px-4 py-3 font-mono text-[10px] font-bold uppercase tracking-wider text-muted">
                    Action
                  </th>
                  <th className="px-4 py-3 font-mono text-[10px] font-bold uppercase tracking-wider text-muted">
                    User
                  </th>
                  <th className="px-4 py-3 font-mono text-[10px] font-bold uppercase tracking-wider text-muted">
                    Details
                  </th>
                </tr>
              </thead>
              <tbody>
                {auditEntries.map((entry) => (
                  <tr
                    key={entry.id}
                    className="border-b border-zinc-100 transition-colors hover:bg-accent-soft"
                  >
                    <td className="whitespace-nowrap px-4 py-3 font-mono text-xs text-muted">
                      {new Date(entry.timestamp).toLocaleString()}
                    </td>
                    <td className="px-4 py-3">
                      <span className="inline-block border border-line px-2 py-0.5 font-mono text-[10px] font-bold uppercase">
                        {entry.action.replace(/_/g, ' ')}
                      </span>
                    </td>
                    <td className="px-4 py-3 font-mono text-xs">
                      {entry.userId ?? '--'}
                    </td>
                    <td className="max-w-[300px] truncate px-4 py-3 font-mono text-xs text-muted">
                      {entry.ticketId && (
                        <span className="mr-2">Ticket: {entry.ticketId}</span>
                      )}
                      {Object.keys(entry.details).length > 0
                        ? JSON.stringify(entry.details)
                        : '--'}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </main>
  );
}
