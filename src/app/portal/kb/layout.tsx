import type { ReactNode } from "react";
import { unfinishedOn } from "@/lib/features/unfinished";
import Branded from "./_branded";

/** Brands are not finished: colours and logo of a brand only where that part is switched on. */
export default function PortalArticlesLayout({ children }: { children: ReactNode }) {
  return unfinishedOn() ? <Branded>{children}</Branded> : <>{children}</>;
}
