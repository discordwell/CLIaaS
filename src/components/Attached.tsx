/** A file of a message. One that was imported is still where it was: the link says so, because it ends with the account there. */
export function Attached({ name, url, missing = 'not in the export' }: { name: string; url?: string; missing?: string }) {
  if (!url) return <p className="attached">{name} <small className="text-dim">{missing}</small></p>;
  let host = '';
  try { host = new URL(url).host; } catch { /* then without */ }
  return (
    <p className="attached">
      <a href={url} target="_blank" rel="noreferrer nofollow" className="link">{name}</a> {host && host !== globalThis.location?.host && <small className="text-dim">still at {host}</small>}
    </p>
  );
}
