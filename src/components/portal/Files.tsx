"use client";

import { useState } from "react";
import { FILES_LIMIT } from "@/lib/portal/limits";

const sizeOf = (bytes: number): string => (bytes < 1024 * 1024 ? `${Math.max(1, Math.round(bytes / 1024))} KB` : `${(bytes / 1024 / 1024).toFixed(1)} MB`);

/** Photos and files that go along with a message. */
export function ChooseFiles({ files, set }: { files: File[]; set: (files: File[]) => void }) {
  const [refused, setRefused] = useState(false);
  const add = (more: File[]) => {
    const all = [...files, ...more];
    const fits = all.length <= FILES_LIMIT.files && all.reduce((sum, f) => sum + f.size, 0) <= FILES_LIMIT.bytes;
    setRefused(!fits);
    if (fits) set(all);
  };
  return (
    <div>
      <label className="link inline-block cursor-pointer text-ink focus-within:outline focus-within:outline-2 focus-within:outline-offset-2">
        {files.length ? "Add another" : "Add a photo or file"}
        <input type="file" multiple className="sr-only" onChange={(e) => { add([...(e.target.files ?? [])]); e.target.value = ""; }} />
      </label>
      {refused && <p className="bad mt-1" role="alert">{FILES_LIMIT.said}</p>}
      {files.length > 0 && (
        <ul className="mt-2 grid gap-1">
          {files.map((f, i) => (
            <li key={`${f.name} ${i}`} className="flex items-baseline gap-3">
              <span className="min-w-0 truncate text-ink">{f.name}</span><span className="mono shrink-0 text-[12px] text-dim">{sizeOf(f.size)}</span>
              <button type="button" className="link shrink-0 text-dim" aria-label={`Remove ${f.name}`} onClick={() => { setRefused(false); set(files.filter((x) => x !== f)); }}>Remove</button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

/** Of a message that is on the page already. `at`: where this ticket's files are. */
export function SentFiles({ files, at }: { files: Array<{ name: string; size?: number; id?: string }>; at: (id: string) => string }) {
  if (!files.length) return null;
  return (
    <ul className="mt-1.5 grid gap-0.5">
      {files.map((f, i) => (
        <li key={i} className="flex items-baseline gap-3 text-[14px]">
          {f.id ? <a className="link min-w-0 truncate text-ink" href={at(f.id)} target="_blank" rel="noreferrer">{f.name}</a> : <span className="min-w-0 truncate">{f.name}</span>}
          {f.size && <span className="mono shrink-0 text-[12px] text-dim">{sizeOf(f.size)}</span>}
        </li>
      ))}
    </ul>
  );
}
