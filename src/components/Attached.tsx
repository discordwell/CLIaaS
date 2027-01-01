/** A file of an imported message. It is still where it was: the link says so, because it ends with the account there. */
export function Attached({ name, url }: { name: string; url?: string }) {
  if (!url) return <p className="attached">{name} <small className="text-dim">not in the export</small></p>;
  let host = '';
  try { host = new URL(url).host; } catch { /* then without */ }
  return (
    <p className="attached">
      <a href={url} target="_blank" rel="noreferrer nofollow" className="link">{name}</a> {host && host !== globalThis.location?.host && <small className="text-dim">still at {host}</small>}
    </p>
  );
}
