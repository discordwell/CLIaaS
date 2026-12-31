import { BarChart3, BookOpen, Inbox, Settings, Users, Zap, type LucideIcon } from "lucide-react";

export interface Entry {
  href: string;
  name: string;
  icon: LucideIcon;
  /** G and this letter goes there. */
  key: string;
  /** Other addresses that belong to it. */
  also?: string[];
  /** Also there for a visitor of the sample desk (middleware.ts lets these pages through). */
  sample?: boolean;
}

export const ENTRIES: Entry[] = [
  { href: "/tickets", name: "Inbox", icon: Inbox, key: "i", sample: true },
  { href: "/customers", name: "Customers", icon: Users, key: "c", sample: true },
  { href: "/kb", name: "Articles", icon: BookOpen, key: "a", sample: true },
  { href: "/automation", name: "Automation", icon: Zap, key: "u" },
  { href: "/reports", name: "Reports", icon: BarChart3, key: "r", sample: true },
  { href: "/settings", name: "Settings", icon: Settings, key: "s", also: ["/billing", "/import", "/onboarding"] },
];

export const isUnder = (pathname: string, href: string): boolean => pathname === href || pathname.startsWith(`${href}/`);

export const entryOf = (pathname: string): Entry | undefined =>
  ENTRIES.find((e) => [e.href, ...(e.also ?? [])].some((href) => isUnder(pathname, href)));
