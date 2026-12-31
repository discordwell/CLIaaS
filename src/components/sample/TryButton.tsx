/** The one way into the sample desk: a form, because following a link must not create one. Works without scripts. */
export default function TryButton({ children = "Try it", className = "" }: { children?: React.ReactNode; className?: string }) {
  return (
    <form method="post" action="/try/open" className="contents">
      <button type="submit" className={`bg-zinc-950 px-6 py-3 text-lg font-medium text-white hover:bg-zinc-700 ${className}`}>{children}</button>
    </form>
  );
}
