import { mailStatus } from "@/lib/email/status";

/** Can a customer get a link? Outside production it is shown instead of mailed. */
export const linkWorks = (): boolean => !!mailStatus().out || process.env.NODE_ENV !== "production";
