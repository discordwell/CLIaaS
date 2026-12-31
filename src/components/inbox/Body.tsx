"use client";

import { memo, useState } from "react";

const LONG = 4_000;
const LINK = /\bhttps?:\/\/[^\s<>"')\]]+[^\s<>"')\].,;:!?]/g;

function withLinks(text: string) {
  const parts: React.ReactNode[] = [];
  let end = 0;
  for (const found of text.matchAll(LINK)) {
    parts.push(text.slice(end, found.index), <a key={found.index} href={found[0]} target="_blank" rel="noreferrer nofollow">{found[0]}</a>);
    end = found.index + found[0].length;
  }
  parts.push(text.slice(end));
  return parts;
}

/** Text of a message: paragraphs as written, links to follow, very long ones cut. */
export const Body = memo(function Body({ text }: { text: string }) {
  const [whole, setWhole] = useState(false);
  const shown = whole || text.length <= LONG ? text : text.slice(0, LONG);
  return (
    <>
      {shown.trim().split(/\n{2,}/).map((p, i) => <p key={i}>{withLinks(p)}</p>)}
      {shown !== text && <button className="more" onClick={() => setWhole(true)}>Show the other {(text.length - LONG).toLocaleString("en-GB")} characters</button>}
    </>
  );
});
