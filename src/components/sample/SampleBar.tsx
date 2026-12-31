"use client";

/** Shown above the inbox while a visitor works at the sample desk. */
export default function SampleBar({ openTicket }: { openTicket?: { id: string; number: string } | null }) {
  void openTicket;
  return null;
}
