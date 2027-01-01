import type { NextRequest } from 'next/server';
import { withDesk } from '@/lib/desk/http';
import { requirePerm } from '@/lib/rbac';

export const dynamic = 'force-dynamic';

const LOOK_EVERY_MS = 1_000;
/** A line stays open for hours; the right to listen can end in between. */
const ASK_EVERY = 5;

/**
 * Live changes, also those made by other processes (CLI, MCP server, sync).
 * Each event is a `Changes`; its cursor is the event id, so a browser that
 * reconnects goes on where it was.
 */
export async function GET(request: NextRequest) {
  return withDesk(request, 'tickets:view', async (desk) => {
    let cursor = request.headers.get('last-event-id') ?? request.nextUrl.searchParams.get('cursor');
    const encoder = new TextEncoder();
    let timer: ReturnType<typeof setTimeout> | undefined;
    let quiet = 0;
    let looks = 0;
    const stream = new ReadableStream<Uint8Array>({
      start(controller) {
        const stop = () => {
          clearTimeout(timer);
          try { controller.close(); } catch { /* closed already */ }
        };
        request.signal.addEventListener('abort', stop);
        const look = async () => {
          try {
            // The browser then connects again and is told why not.
            if (++looks % ASK_EVERY === 0 && 'error' in (await requirePerm(request, 'tickets:view'))) return stop();
            const next = await desk.changes(cursor);
            if (request.signal.aborted) return;
            if (next.rows.length || next.gone || next.reset || cursor === null) {
              controller.enqueue(encoder.encode(`id: ${next.cursor}\ndata: ${JSON.stringify(next)}\n\n`));
              quiet = 0;
            } else if (++quiet % 20 === 0) {
              // An event and not a comment: only so can the browser tell a dead line from a quiet one.
              controller.enqueue(encoder.encode('event: ping\ndata:\n\n'));
            }
            cursor = next.cursor;
            timer = setTimeout(look, LOOK_EVERY_MS);
          } catch {
            stop();
          }
        };
        controller.enqueue(encoder.encode('retry: 2000\n\n'));
        void look();
      },
      cancel() {
        clearTimeout(timer);
      },
    });
    return new Response(stream, { headers: { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache, no-transform', 'X-Accel-Buffering': 'no' } });
  });
}
