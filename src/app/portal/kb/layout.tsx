import type { ReactNode } from "react";
import { getBrandById } from "@/lib/brands";
import Branded from "./_branded";

/** With the colours and the logo of the main brand, where somebody has set one up. */
export default function PortalArticlesLayout({ children }: { children: ReactNode }) {
  return getBrandById("brand-main") ? <Branded>{children}</Branded> : <>{children}</>;
}
