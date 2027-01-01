/** From an address to its servers: known providers, then what the domain says about itself, then the usual names. */

import { Resolver } from 'dns/promises';
import { connect } from 'net';
import { domainOf } from './judge';
import type { Server } from './types';

export interface Provider {
  name: string;
  domains?: RegExp;
  /** End of the mail server's name of domains that are kept there. */
  mx?: RegExp;
  imap?: string;
  /** With a port where it is not 465. */
  smtp?: string;
  /** What to type as the password, in one line, and where to get it. */
  hint?: string;
  link?: string;
  /** It cannot be read with a password at all. */
  closed?: string;
  /** Own domains kept there have other servers. */
  own?: { imap: string; smtp: string };
}

/** From the providers' own help pages, read in January 2027. */
const PROVIDERS: Provider[] = [
  {
    name: 'Microsoft', domains: /^(?:outlook|hotmail|live|msn)\.[a-z.]{2,6}$/, mx: /\.outlook\.com$|\.mx\.microsoft$/,
    closed: 'Microsoft no longer lets programs read a mailbox with a password, and signing in through Microsoft is not built in here yet.',
  },
  { name: 'Gmail', domains: /^(?:gmail|googlemail)\.com$/, mx: /\.(?:google|googlemail)\.com$/, imap: 'imap.gmail.com', smtp: 'smtp.gmail.com', hint: 'Gmail wants an app password, not your own. It needs 2-Step Verification switched on.', link: 'https://myaccount.google.com/apppasswords' },
  { name: 'iCloud', domains: /^(?:icloud|me|mac)\.com$/, mx: /\.mail\.icloud\.com$/, imap: 'imap.mail.me.com', smtp: 'smtp.mail.me.com:587', hint: 'iCloud wants an app-specific password: Sign-In and Security in your Apple Account.', link: 'https://support.apple.com/en-us/102654' },
  { name: 'Fastmail', domains: /^fastmail\.(?:com|fm)$/, mx: /\.messagingengine\.com$/, imap: 'imap.fastmail.com', smtp: 'smtp.fastmail.com', hint: 'Fastmail wants an app password: Settings, Privacy & Security. Not in the Basic plan.', link: 'https://www.fastmail.help/hc/en-us/articles/360058752854' },
  { name: 'Zoho', domains: /^(?:zoho|zohomail)\.eu$/, mx: /\.zoho\.eu$/, imap: 'imap.zoho.eu', smtp: 'smtp.zoho.eu', own: { imap: 'imappro.zoho.eu', smtp: 'smtppro.zoho.eu' }, hint: 'First switch IMAP on in Zoho: Settings, Mail Accounts. With two-factor sign-in you need an app password.', link: 'https://www.zoho.com/mail/help/imap-access.html' },
  { name: 'Zoho', domains: /^(?:zoho|zohomail)\.com$/, mx: /\.zoho\.com$/, imap: 'imap.zoho.com', smtp: 'smtp.zoho.com', own: { imap: 'imappro.zoho.com', smtp: 'smtppro.zoho.com' }, hint: 'First switch IMAP on in Zoho: Settings, Mail Accounts. With two-factor sign-in you need an app password.', link: 'https://www.zoho.com/mail/help/imap-access.html' },
  { name: 'GMX', domains: /^gmx\.(?:de|net|at|ch)$/, mx: /\.gmx\.net$/, imap: 'imap.gmx.net', smtp: 'mail.gmx.net', hint: 'First switch IMAP on in GMX: E-Mail-Einstellungen, POP3/IMAP. With two-factor sign-in you need an app password.', link: 'https://hilfe.gmx.net/pop-imap/einschalten.html' },
  { name: 'GMX', domains: /^gmx\.com$/, imap: 'imap.gmx.com', smtp: 'mail.gmx.com', hint: 'First switch IMAP on in GMX: E-mail Settings, POP3 & IMAP.', link: 'https://support.gmx.com/pop-imap/toggle.html' },
  { name: 'WEB.DE', domains: /^web\.de$/, imap: 'imap.web.de', smtp: 'smtp.web.de:587', hint: 'First switch IMAP on in WEB.DE: E-Mail-Einstellungen, POP3/IMAP. With two-factor sign-in you need an app password.', link: 'https://hilfe.web.de/pop-imap/einschalten.html' },
  { name: 'Yahoo', domains: /^(?:yahoo\.[a-z.]{2,6}|ymail\.com|rocketmail\.com)$/, mx: /\.yahoodns\.net$/, imap: 'imap.mail.yahoo.com', smtp: 'smtp.mail.yahoo.com', hint: 'Yahoo wants an app password: Account security.', link: 'https://help.yahoo.com/kb/SLN15241.html' },
  { name: 'AOL', domains: /^aol\.com$/, imap: 'imap.aol.com', smtp: 'smtp.aol.com', hint: 'AOL wants an app password: Account security.', link: 'https://help.aol.com/articles/create-and-manage-app-password' },
  { name: 'T-Online', domains: /^(?:t-online|magenta)\.de$/, imap: 'secureimap.t-online.de', smtp: 'securesmtp.t-online.de', hint: 'Telekom wants its separate password for mail programs.', link: 'https://www.telekom.de/hilfe/apps-dienste/e-mail/posteingang-postausgang-server' },
  { name: 'Proton', domains: /^(?:proton\.me|protonmail\.com|pm\.me)$/, mx: /\.protonmail\.ch$/, closed: 'Proton encrypts its mailboxes so that only its own programs can read them.' },
  { name: 'mailbox.org', domains: /^mailbox\.org$/, mx: /\.mailbox\.org$/, imap: 'imap.mailbox.org', smtp: 'smtp.mailbox.org', hint: 'With two-factor sign-in you need an app password of mailbox.org.', link: 'https://kb.mailbox.org/en/private/security-and-privacy/e-mail-password/' },
  { name: 'Posteo', domains: /^posteo\.[a-z]{2,3}$/, mx: /\.posteo\.de$/, imap: 'posteo.de', smtp: 'posteo.de' },
  { name: 'IONOS', mx: /\.(?:kundenserver|ionos)\.de$/, imap: 'imap.ionos.de', smtp: 'smtp.ionos.de', hint: 'The password of the mailbox, not of your IONOS account.' },
  { name: 'IONOS', mx: /\.(?:ionos|1and1)\.com$/, imap: 'imap.ionos.com', smtp: 'smtp.ionos.com', hint: 'The password of the mailbox, not of your IONOS account.' },
  { name: 'Strato', mx: /\.rzone\.de$/, imap: 'imap.strato.de', smtp: 'smtp.strato.de', hint: 'The password of the mailbox, not of your Strato account.' },
  { name: 'Hetzner', mx: /\.your-server\.de$/, imap: 'mail.your-server.de', smtp: 'mail.your-server.de', hint: 'The password of the mailbox, not of your Hetzner account.' },
  { name: 'OVH', mx: /\.mail\.ovh\.net$/, imap: 'ssl0.ovh.net', smtp: 'ssl0.ovh.net', hint: 'The password of the mailbox, not of your OVH account.' },
  { name: 'Infomaniak', domains: /^ik\.me$/, mx: /\.infomaniak\.ch$/, imap: 'mail.infomaniak.com', smtp: 'mail.infomaniak.com', hint: 'A password for devices, made in the Infomaniak Manager, not that of your account.', link: 'https://www.infomaniak.com/en/support/faq/2427/sync-your-emails-across-all-your-devices' },
  { name: 'Gandi', mx: /\.mail\.gandi\.net$/, imap: 'mail.gandi.net', smtp: 'mail.gandi.net', hint: 'The password of the mailbox, not of your Gandi account.' },
  { name: 'Migadu', mx: /\.migadu\.com$/, imap: 'imap.migadu.com', smtp: 'smtp.migadu.com' },
  { name: 'Namecheap', mx: /\.privateemail\.com$/, imap: 'mail.privateemail.com', smtp: 'mail.privateemail.com', hint: 'Namecheap wants an application password: Connect third-party apps in the webmail.', link: 'https://www.namecheap.com/support/knowledgebase/article.aspx/1179/2175/general-private-email-configuration-for-mail-clients-and-mobile-devices/' },
  { name: 'Rackspace', mx: /\.emailsrvr\.com$/, imap: 'secure.emailsrvr.com', smtp: 'secure.emailsrvr.com' },
  { name: 'Hostinger', mx: /\.hostinger\.com$/, imap: 'imap.hostinger.com', smtp: 'smtp.hostinger.com' },
  { name: 'Titan', mx: /\.titan\.email$/, imap: 'imap.titan.email', smtp: 'smtp.titan.email', hint: 'First switch on “Enable Titan on other apps”. With two-factor sign-in you need an app password.' },
  { name: 'GoDaddy', mx: /\.secureserver\.net$/, imap: 'imap.secureserver.net', smtp: 'smtpout.secureserver.net' },
  { name: 'Yandex', domains: /^(?:yandex\.[a-z.]{2,6}|ya\.ru)$/, mx: /\.yandex\.(?:net|ru)$/, imap: 'imap.yandex.com', smtp: 'smtp.yandex.com', hint: 'Yandex wants an app password. First switch mail programs on: Settings, Email clients.', link: 'https://yandex.com/support/yandex-360/customers/mail/en/mail-clients/others' },
  { name: 'Orange', domains: /^(?:orange|wanadoo)\.fr$/, imap: 'imap.orange.fr', smtp: 'smtp.orange.fr' },
  { name: 'Free', domains: /^free\.fr$/, imap: 'imap.free.fr', smtp: 'smtp.free.fr' },
  { name: 'Seznam', domains: /^(?:seznam|email|post)\.cz$/, mx: /\.seznam\.cz$/, imap: 'imap.seznam.cz', smtp: 'smtp.seznam.cz', hint: 'With two-factor sign-in you need an app password of Seznam.', link: 'https://o-seznam.cz/napoveda/ucet/en/dvoufazove-overeni/postovni-programy/' },
];

export interface Found {
  /** Null: nobody we know, and nothing answered. */
  imap: Server | null;
  smtp: Server | null;
  /** Did a known provider or the domain itself say so? Otherwise it is only what answered under the usual names. */
  sure: boolean;
  provider?: string;
  hint?: string;
  link?: string;
  closed?: string;
}

const server = (text: string, usual: number): Server => {
  const [host, port = String(usual)] = text.split(':');
  return { host, port: Number(port), secure: port === '465' || port === '993' };
};

const answerOf = (p: Provider, own: boolean): Found => {
  const at = own && p.own ? p.own : p;
  return {
    imap: at.imap ? server(at.imap, 993) : null, smtp: at.smtp ? server(at.smtp, 465) : null, sure: true, provider: p.name,
    ...(p.hint ? { hint: p.hint } : {}), ...(p.link ? { link: p.link } : {}), ...(p.closed ? { closed: p.closed } : {}),
  };
};

const soon = async <T>(asked: Promise<T>, otherwise: T, ms = 4_000): Promise<T> => {
  let timer: NodeJS.Timeout | undefined;
  try {
    return await Promise.race([asked, new Promise<T>((done) => { timer = setTimeout(() => done(otherwise), ms); })]);
  } catch {
    return otherwise;
  } finally {
    clearTimeout(timer);
  }
};

const opens = (host: string, port: number): Promise<boolean> => new Promise((done) => {
  const socket = connect({ host, port, timeout: 3_000 });
  const end = (ok: boolean) => { socket.destroy(); done(ok); };
  socket.once('connect', () => end(true)).once('error', () => end(false)).once('timeout', () => end(false));
});

/** The first that answers, in the order given. */
async function firstOpen(candidates: Server[], reachable: (host: string) => Promise<string | null>): Promise<Server | null> {
  const tried = await Promise.all(candidates.map(async (c) => {
    const at = await reachable(c.host);
    return at !== null && await opens(at, c.port);
  }));
  return candidates[tried.indexOf(true)] ?? null;
}

/** `reachable` says where a name really leads, and null where this program must not go. */
export async function findServers(address: string, reachable: (host: string) => Promise<string | null>): Promise<Found> {
  const domain = domainOf(address);
  const known = PROVIDERS.find((p) => p.domains?.test(domain));
  if (known) return answerOf(known, false);

  const dns = new Resolver({ timeout: 2_000, tries: 2 });
  const srv = (name: string) => soon(dns.resolveSrv(`${name}.${domain}`), []);
  const [mx, imaps, submissions, submission] = await Promise.all([soon(dns.resolveMx(domain), []), srv('_imaps._tcp'), srv('_submissions._tcp'), srv('_submission._tcp')]);
  const hosts = mx.sort((a, b) => a.priority - b.priority).map((m) => m.exchange.toLowerCase().replace(/\.$/, '')).filter(Boolean);
  const keeper = PROVIDERS.find((p) => p.mx && hosts.some((h) => p.mx!.test(h)));
  if (keeper) return answerOf(keeper, true);

  const said = (records: typeof imaps, secure: boolean): Server | null => {
    const first = records.filter((r) => r.name && r.name !== '.').sort((a, b) => a.priority - b.priority)[0];
    return first ? { host: first.name.toLowerCase(), port: first.port, secure } : null;
  };
  const [saidImap, saidSmtp] = [said(imaps, true), said(submissions, true) ?? said(submission, false)];
  if (saidImap && saidSmtp) return { imap: saidImap, smtp: saidSmtp, sure: true };

  const names = (first: string) => [...new Set([`${first}.${domain}`, `mail.${domain}`, ...hosts.slice(0, 1), domain])];
  const [imap, smtp] = await Promise.all([
    saidImap ?? firstOpen([...names('imap').map((host) => ({ host, port: 993, secure: true })), ...names('imap').map((host) => ({ host, port: 143, secure: false }))], reachable),
    saidSmtp ?? firstOpen([...names('smtp').map((host) => ({ host, port: 465, secure: true })), ...names('smtp').map((host) => ({ host, port: 587, secure: false }))], reachable),
  ]);
  return { imap, smtp, sure: false };
}
