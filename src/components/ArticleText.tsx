import { Fragment, type ReactNode } from "react";
import { toMarkdown } from "@/lib/article-text";

const safe = (href: string): boolean => /^(https?:|mailto:|tel:|\/(?!\/)|#)/i.test(href.trim());

/** Bold, italic, code and links; everything else stays the text it is. */
function inline(text: string): ReactNode[] {
  return text.split(/(\*\*[^*\n]+\*\*|\*[^\s*][^*\n]*\*|`[^`\n]+`|\[[^\]\n]+\]\([^)\s]+\)|https?:\/\/[^\s<>)\]]+[^\s<>)\].,;:!?'"])/g).map((part, i) => {
    if (part.startsWith("**") && part.length > 4) return <strong key={i}>{part.slice(2, -2)}</strong>;
    if (/^\*[^*]+\*$/.test(part)) return <em key={i}>{part.slice(1, -1)}</em>;
    if (part.startsWith("`") && part.length > 2) return <code key={i}>{part.slice(1, -1)}</code>;
    const link = /^\[([^\]]+)\]\(([^)]+)\)$/.exec(part);
    if (link) return safe(link[2]) ? <a key={i} href={link[2]} rel="noreferrer nofollow">{link[1]}</a> : link[1];
    if (/^https?:\/\//.test(part)) return <a key={i} href={part} rel="noreferrer nofollow">{part}</a>;
    return part;
  });
}

const lines = (rows: string[]): ReactNode => rows.map((row, i) => <Fragment key={i}>{i > 0 && <br />}{inline(row)}</Fragment>);

/** An article as people read it. Builds elements and never markup, so nothing in the text can run. */
export default function ArticleText({ children }: { children: string }) {
  const blocks: ReactNode[] = [];
  const rows = toMarkdown(children).replace(/\r\n?/g, "\n").split("\n");
  for (let i = 0; i < rows.length;) {
    const row = rows[i];
    if (!row.trim()) { i++; continue; }
    const take = (is: (r: string) => boolean): string[] => {
      const from = i;
      while (i < rows.length && is(rows[i])) i++;
      return rows.slice(from, i);
    };
    const heading = /^(#{1,6})\s+(.*)$/.exec(row);
    if (heading) {
      blocks.push(heading[1].length > 2 ? <h3 key={i}>{inline(heading[2])}</h3> : <h2 key={i}>{inline(heading[2])}</h2>);
      i++;
    } else if (/^```/.test(row)) {
      i++;
      const code = take((r) => !/^```/.test(r));
      i++;
      blocks.push(<pre key={i}><code>{code.join("\n")}</code></pre>);
    } else if (/^\s*([-*]|\d+[.)])\s+/.test(row)) {
      const ordered = /^\s*\d/.test(row);
      const start = ordered ? parseInt(row.trim(), 10) : undefined;
      const items: string[][] = [];
      while (i < rows.length && (ordered ? /^\s*\d+[.)]\s+/ : /^\s*[-*]\s+/).test(rows[i])) {
        const item = [rows[i++].replace(/^\s*([-*]|\d+[.)])\s+/, "")];
        while (i < rows.length && /^\s{2,}\S/.test(rows[i]) && !/^\s*([-*]|\d+[.)])\s+/.test(rows[i])) item.push(rows[i++].trim());
        items.push(item);
      }
      const inner = items.map((item, n) => <li key={n}>{lines(item)}</li>);
      blocks.push(ordered ? <ol key={i} start={start}>{inner}</ol> : <ul key={i}>{inner}</ul>);
    } else if (/^>\s?/.test(row)) {
      blocks.push(<blockquote key={i}>{lines(take((r) => /^>\s?/.test(r)).map((r) => r.replace(/^>\s?/, "")))}</blockquote>);
    } else {
      const text = take((r) => !!r.trim() && !/^(#{1,6}\s|```|>\s?|\s*([-*]|\d+[.)])\s+)/.test(r));
      if (text.length) blocks.push(<p key={i}>{lines(text)}</p>);
      else blocks.push(<p key={i}>{inline(rows[i++])}</p>);
    }
  }
  return <div className="prose-plain">{blocks}</div>;
}
