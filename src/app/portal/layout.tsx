import type { Metadata } from "next";

export const metadata: Metadata = { title: { default: "Help", template: "%s | Help" } };

export default function PortalLayout({ children }: { children: React.ReactNode }) {
  return <div className="min-h-dvh">{children}</div>;
}
