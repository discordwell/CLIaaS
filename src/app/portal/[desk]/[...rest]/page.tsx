import { notFound } from "next/navigation";

/** Whatever else is typed behind the short name: the customer stays on this company's pages. */
export default function Nothing() {
  notFound();
}
