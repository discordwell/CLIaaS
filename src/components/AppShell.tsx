"use client";

import { useEffect, useState } from "react";
import { usePathname } from "next/navigation";
import { DensityProvider } from "./DensityProvider";
import KeyboardShortcuts from "./KeyboardShortcuts";
import PublicNav from "./PublicNav";
import SampleBar from "./sample/SampleBar";
import TicketDrawerProvider from "./TicketDrawerProvider";
import Menu, { type Me } from "./shell/Menu";
import Search from "./shell/Search";
import { isUnder } from "./shell/entries";
import "./shell/shell.css";

/** Pages without the menu: what customers and visitors see, and the way in. */
const NO_NAV_PREFIXES = ["/portal", "/try", "/sign-in", "/sign-up", "/onboarding", "/offline", "/demo", "/demo-recording"];
const NO_NAV_EXACT = ["/"];
/** For everybody: with the menu for those who are signed in, otherwise with the public one. */
const PUBLIC_NAV_PREFIXES = ["/docs"];

const ME = "cliaas-me";

export default function AppShell({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const [me, setMe] = useState<Me | null>(null);
  const [visitor, setVisitor] = useState(false);
  const bare = NO_NAV_EXACT.includes(pathname) || NO_NAV_PREFIXES.some((p) => isUnder(pathname, p));
  const open = PUBLIC_NAV_PREFIXES.some((p) => isUnder(pathname, p));

  useEffect(() => {
    if (bare || me) return;
    // The last answer first: the menu is whole at once, and put right a moment later if somebody else sits here now.
    try { setMe(JSON.parse(sessionStorage.getItem(ME) ?? "null") as Me | null); } catch { /* start without */ }
    void fetch("/api/desk/me").then(async (res) => {
      if (!res.ok) return setVisitor(true);
      const now = (await res.json()) as Me;
      setMe(now);
      try { sessionStorage.setItem(ME, JSON.stringify(now)); } catch { /* private window */ }
    }).catch(() => setVisitor(true));
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once per way into the program, not for each answer
  }, [bare]);

  if (bare) return <>{children}</>;
  if (open && (visitor || !me)) return <><PublicNav />{children}</>;

  const inbox = isUnder(pathname, "/tickets");
  return (
    <DensityProvider>
      <TicketDrawerProvider>
        <div className="shell">
          <a href="#content" className="sr-only focus:not-sr-only focus:absolute focus:z-90 focus:bg-paper focus:p-3">Skip the menu</a>
          <Menu me={me} />
          <div className="body">
            {/* The inbox shows it itself: there it knows which ticket is open. */}
            {me?.sample && !inbox && <SampleBar />}
            <main id="content" tabIndex={-1}>{children}</main>
          </div>
        </div>
        <Search sample={!!me?.sample} />
        <KeyboardShortcuts />
      </TicketDrawerProvider>
    </DensityProvider>
  );
}
