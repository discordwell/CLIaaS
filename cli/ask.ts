import { createInterface } from 'readline/promises';

/** A line of text. Null: Esc or ctrl-c, they think better of it. */
export async function ask(question: string): Promise<string | null> {
  const lines = createInterface({ input: process.stdin, output: process.stdout, escapeCodeTimeout: 50 });
  const back = new AbortController();
  const onKey = (_: string, pressed: { name?: string }) => { if (pressed.name === 'escape') back.abort(); };
  process.stdin.on('keypress', onKey);
  lines.on('SIGINT', () => back.abort());
  try {
    return (await lines.question(question, { signal: back.signal })).trim();
  } catch (err) {
    if (!back.signal.aborted) throw err;
    return null;
  } finally {
    process.stdin.off('keypress', onKey);
    lines.close();
  }
}
