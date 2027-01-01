"use client";

import Link from "next/link";
import { useState } from "react";
import { call } from "./call";

export default function Helped({ desk, article }: { desk: string; article: string }) {
  const [voted, setVoted] = useState<"" | "yes" | "no">("");
  const vote = (helpful: boolean) => {
    setVoted(helpful ? "yes" : "no");
    void call(desk, `kb/${encodeURIComponent(article)}/feedback`, { helpful }).catch(() => undefined);
  };
  return (
    <div className="mt-10 flex flex-wrap items-center gap-2 border-t border-hair pt-4" role="status">
      {voted === "" ? <><span className="mr-2">Did this help?</span><button className="btn" onClick={() => vote(true)}>Yes</button><button className="btn" onClick={() => vote(false)}>No</button></>
        : voted === "yes" ? <span className="text-dim">Good to know. Thank you.</span> : <span>Then <Link className="link text-ink" href={`/portal/${desk}/write`}>write to us</Link>.</span>}
    </div>
  );
}
