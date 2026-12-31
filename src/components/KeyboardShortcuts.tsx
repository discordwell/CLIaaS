"use client";

import { usePathname, useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { ENTRIES, isUnder } from "./shell/entries";

const CHORD_MS = 1_000;

const isTyping = (target: EventTarget | null): boolean =>
  target instanceof HTMLElement && (["INPUT", "TEXTAREA", "SELECT"].includes(target.tagName) || target.isContentEditable);

/** G and a letter goes to a page, / to the search field, ? shows the keys. The inbox has more of its own. */
export default function KeyboardShortcuts() {
  const router = useRouter();
  const pathname = usePathname();
  const [help, setHelp] = useState(false);
  const inbox = isUnder(pathname, "/tickets");

  useEffect(() => setHelp(false), [pathname]);
  useEffect(() => {
    let since = 0;
    const onKey = (e: KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey || e.altKey || isTyping(e.target)) return;
      const key = e.key.toLowerCase();
      if (Date.now() - since < CHORD_MS) {
        since = 0;
        const entry = ENTRIES.find((x) => x.key === key);
        if (entry) { e.preventDefault(); router.push(entry.href); }
        return;
      }
      if (key === "g") since = Date.now();
      else if (key === "escape") setHelp(false);
      else if (inbox) return;
      else if (e.key === "?") setHelp((on) => !on);
      else if (key === "/") {
        const field = document.querySelector<HTMLInputElement>('input[type="search"]');
        if (field) { e.preventDefault(); field.focus(); field.select(); }
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [router, inbox]);

  if (!help) return null;
  const keys: Array<[string, string]> = [...ENTRIES.map((e): [string, string] => [`G ${e.key.toUpperCase()}`, e.name]), ["Ctrl K", "Search everything"], ["/", "Search on this page"], ["?", "These keys"]];
  return (
    <div className="fixed inset-0 z-90 grid place-items-center bg-ink/20" onClick={() => setHelp(false)}>
      <dl role="dialog" aria-label="Keys" className="grid w-[300px] grid-cols-[72px_1fr] gap-y-1.5 border border-ink bg-paper p-5 text-[14px]">
        {keys.map(([key, does]) => (
          <div key={key} className="contents"><dt className="mono text-dim">{key}</dt><dd className="text-ink">{does}</dd></div>
        ))}
      </dl>
    </div>
  );
}
