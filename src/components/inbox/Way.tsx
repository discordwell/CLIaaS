"use client";

import Link from "next/link";
import type { DeskRow, DeskThread } from "@/lib/desk/types";
import type { InboxModel } from "./model";
import { MAIL_SETTINGS, sendsTo, staysHere } from "./words";

/** Where an answer goes, before somebody sends it. */
export function Way({ m, thread, row }: { m: InboxModel; thread?: DeskThread; row: DeskRow }) {
  const stays = staysHere(thread?.sends, m.desk.sample);
  return (
    <span className={`m way${stays ? " stays" : ""}`}>
      {sendsTo(thread?.sends, m.desk.sample, row.requester.name)}{stays && <>. <Link prefetch={false} href={MAIL_SETTINGS.to}>{MAIL_SETTINGS.name}</Link></>}
    </span>
  );
}
