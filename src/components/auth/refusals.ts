/** What went wrong on the way back from Google or another provider. Codes, so that a link cannot put words on this page. */
const WORDS: Record<string, string> = {
  account_off: "This account is switched off. Ask an admin of your team.",
  google_denied: "You did not allow Google to tell us who you are.",
  google_no_email: "Google has not verified your e-mail address, so we cannot use it.",
  google_not_configured: "Signing in with Google is not set up here.",
  db_not_configured: "There are no accounts here yet.",
  sso_jit_disabled: "You have no account here. Ask an admin of your team for an invitation.",
};

export const refusal = (code: string | undefined): string =>
  !code ? "" : WORDS[code] ?? "Signing in did not work. Try again.";
