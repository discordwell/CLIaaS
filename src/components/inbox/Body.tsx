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

/** Articles are written in Markdown; of that only headings and bold matter here. */
const marked = (text: string) => text.split(/\*\*(.+?)\*\*|^#+ (.+)$/m).map((part, i) => (part === undefined ? null : i % 3 ? <strong key={i}>{part}</strong> : <span key={i}>{withLinks(part)}</span>));

/** Text of a message: paragraphs as written, links to follow, very long ones cut. */
export const Body = memo(function Body({ text, markdown }: { text: string; markdown?: boolean }) {
  const [whole, setWhole] = useState(false);
  const shown = whole || text.length <= LONG ? text : text.slice(0, LONG);
  return (
    <>
      {shown.trim().split(/\n{2,}/).map((p, i) => <p key={i}>{markdown ? marked(p) : withLinks(p)}</p>)}
      {shown !== text && <button className="more" onClick={() => setWhole(true)}>Show the other {(text.length - LONG).toLocaleString("en-GB")} characters</button>}
    </>
  );
});
