"use client";

import { useState } from "react";
import { HOUSE_RULES, type Article } from "@/lib/desk/types";

/** An article of its own category: agents read it before they answer, customers never see it. */
export default function HouseRules({ article }: { article?: Article }) {
  const [known, setKnown] = useState(article);
  const [text, setText] = useState(article?.body ?? "");
  const [state, setState] = useState<"" | "busy" | "saved" | "failed">("");
  const changed = text.trim() !== (known?.body ?? "");

  const save = async () => {
    setState("busy");
    const gone = !text.trim();
    const res = await fetch(known ? `/api/desk/articles/${encodeURIComponent(known.id)}` : "/api/desk/articles", {
      method: known ? (gone ? "DELETE" : "PUT") : "POST", headers: { "Content-Type": "application/json" },
      ...(gone ? {} : { body: JSON.stringify({ title: known?.title ?? HOUSE_RULES, category: HOUSE_RULES, visibility: "internal", body: text }) }),
    }).catch(() => null);
    if (res?.ok) setKnown(gone ? undefined : ((await res.json()) as { article: Article }).article);
    setState(res?.ok ? "saved" : "failed");
  };

  return (
    <form className="grid max-w-[640px] gap-2.5" onSubmit={(e) => { e.preventDefault(); void save(); }}>
      <p className="text-dim">How you answer: tone, what may be promised, when a person has to decide. Agents read it, customers do not.</p>
      <textarea className="input" rows={6} value={text} onChange={(e) => { setText(e.target.value); setState(""); }} aria-label="House rules"
        placeholder={"We say “you”, never “the user”.\nRefunds up to 50 EUR are fine. Above that, hand over."} />
      <div className="flex items-center gap-3">
        <button className="btn btn-main" disabled={!changed || state === "busy"}>Save</button>
        <span role="status" className={state === "failed" ? "bad" : "text-dim"}>{state === "saved" ? "Saved." : state === "failed" ? "It could not be saved. Your text is still here." : ""}</span>
      </div>
    </form>
  );
}
