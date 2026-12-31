import type { Metadata } from "next";
import Docs from "./Docs";

export const metadata: Metadata = { title: "Documentation" };

export default function DocsPage() {
  return <Docs />;
}
