/**
 * Articles are written in a little Markdown. Imported ones come as HTML and are
 * turned into the same, so that people edit and agents read one kind of text,
 * and no foreign markup ever reaches the page.
 */

const ENTITIES: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " ", ndash: "–", mdash: "—", hellip: "…", rsquo: "’", lsquo: "‘", rdquo: "”", ldquo: "“", euro: "€", auml: "ä", ouml: "ö", uuml: "ü", Auml: "Ä", Ouml: "Ö", Uuml: "Ü", szlig: "ß", eacute: "é", egrave: "è" };

const decode = (text: string): string => text.replace(/&(#x?[0-9a-f]+|[a-z]+);/gi, (whole, code: string) => {
  if (!code.startsWith("#")) return ENTITIES[code] ?? whole;
  const point = code[1].toLowerCase() === "x" ? parseInt(code.slice(2), 16) : Number(code.slice(1));
  return point > 0 && point <= 0x10ffff ? String.fromCodePoint(point) : "";
});

export const isHtml = (text: string): boolean => /<(p|div|br|ul|ol|li|h[1-6]|table|span|strong|b|a|img)\b[^>]*>/i.test(text);

export function toMarkdown(source: string): string {
  if (!isHtml(source)) return source;
  let inOrdered = 0;
  const text = source
    .replace(/<!--[\s\S]*?-->/g, "")
    .replace(/<(script|style|iframe|object|svg|head)\b[\s\S]*?<\/\1\s*>/gi, "")
    .replace(/\s+/g, " ")
    .replace(/<a\b[^>]*?href\s*=\s*("([^"]*)"|'([^']*)')[^>]*>([\s\S]*?)<\/a\s*>/gi, (_, __, a: string, b: string, inner: string) => {
      const label = inner.replace(/<[^>]+>/g, "").trim();
      return label ? `[${label}](${a ?? b})` : "";
    })
    .replace(/<(strong|b)\b[^>]*>\s*([\s\S]*?)\s*<\/\1\s*>/gi, (_, __, inner: string) => (inner.trim() ? `**${inner}**` : ""))
    .replace(/<code\b[^>]*>([\s\S]*?)<\/code\s*>/gi, "`$1`")
    .replace(/<h([1-6])\b[^>]*>/gi, (_, n: string) => `\n\n${"#".repeat(Math.min(3, Number(n)))} `)
    .replace(/<(ol|ul)\b[^>]*>/gi, (_, kind: string) => { inOrdered = kind.toLowerCase() === "ol" ? 1 : 0; return "\n\n"; })
    .replace(/<li\b[^>]*>\s*/gi, () => (inOrdered ? `\n${inOrdered++}. ` : "\n- "))
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<\/(p|div|h[1-6]|ul|ol|table|blockquote)\s*>/gi, "\n\n")
    .replace(/<\/tr\s*>/gi, "\n").replace(/<\/t[dh]\s*>/gi, "  ")
    .replace(/<[^>]*>/g, "");
  return decode(text).replace(/[ \t]+\n/g, "\n").replace(/\n[ \t]+/g, "\n").replace(/\n{3,}/g, "\n\n").trim();
}

/** The first words without any marks, for lists. */
export const plain = (source: string, length = 160): string => {
  const text = toMarkdown(source).replace(/^\s*(#{1,6}|[-*]|\d+\.|>)\s+/gm, "").replace(/\[([^\]]*)\]\([^)]*\)/g, "$1").replace(/[*`]/g, "").replace(/\s+/g, " ").trim();
  return text.length > length ? `${text.slice(0, length).trimEnd()}…` : text;
};
