"use client";

import { useEffect, useRef } from "react";
import type { InboxModel } from "./model";

/** A window over the page. Escape and a click beside it close it. */
export function Sheet({ m, title, children }: { m: InboxModel; title: string; children: React.ReactNode }) {
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => { if (!box.current!.contains(document.activeElement)) box.current!.focus(); }, []);
  return (
    <>
      <div className="veil dim" onMouseDown={() => m.close()} />
      <div
        ref={box} className="sheet" role="dialog" aria-modal aria-label={title} tabIndex={-1}
        onKeyDown={(e) => {
          if (e.key === "Escape" || (e.key === "?" && m.menu === "help")) { e.preventDefault(); m.close(); }
          if (e.key !== "Tab") return;
          const inside = [...box.current!.querySelectorAll<HTMLElement>("button, input, textarea, select, a")];
          const edge = e.shiftKey ? inside[0] : inside.at(-1);
          if (document.activeElement === edge || document.activeElement === box.current) { e.preventDefault(); (e.shiftKey ? inside.at(-1) : inside[0])?.focus(); }
        }}
      >
        <header><h1>{title}</h1><button onClick={() => m.close()}>Close<kbd>Esc</kbd></button></header>
        {children}
      </div>
    </>
  );
}
