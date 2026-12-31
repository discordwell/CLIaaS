import { preload } from "react-dom";
import Inbox from "@/components/inbox/Inbox";

export const metadata = { title: "Tickets" };

export default function TicketsPage() {
  // The list is on its way before the program that shows it has loaded.
  preload("/api/desk", { as: "fetch", crossOrigin: "anonymous" });
  return <Inbox />;
}
