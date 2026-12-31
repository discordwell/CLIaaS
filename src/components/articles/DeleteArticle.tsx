"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";

export default function DeleteArticle({ id, title }: { id: string; title: string }) {
  const router = useRouter();
  const [state, setState] = useState<"" | "asked" | "busy" | "failed">("");
  const remove = async () => {
    setState("busy");
    const res = await fetch(`/api/desk/articles/${encodeURIComponent(id)}`, { method: "DELETE" }).catch(() => null);
    if (!res?.ok) return setState("failed");
    router.push("/kb");
    router.refresh();
  };
  if (state === "") return <button className="btn btn-bare btn-bad" onClick={() => setState("asked")}>Delete</button>;
  return (
    <span className="flex flex-wrap items-center gap-2" role="group" aria-label={`Delete ${title}?`}>
      {state === "failed" && <span className="bad">It could not be deleted.</span>}
      <button className="btn !border-late !text-late" disabled={state === "busy"} onClick={remove} autoFocus>Delete it for good</button>
      <button className="btn btn-bare" onClick={() => setState("")}>Keep</button>
    </span>
  );
}
