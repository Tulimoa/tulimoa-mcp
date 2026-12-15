// Kopie aus tulimoa-astro-party/src/lib/score/model.ts (Commit 27d0cae), Stand 2026-12-15.
// Hier nicht von Hand ändern: dort ändern und neu kopieren. scripts/check-vendor.mjs vergleicht beide Fassungen.
// Unverändert bis auf diesen Kopf.

// Das Wert-Modell von Tulimoa. Eine Datei für alles: Die Listing-Seiten rechnen damit,
// die Seite /method wird daraus erzeugt, später rechnet der Prüfer damit.
// Quelle: Spezifikation 19.12 und 19.13, festgelegt mit Florian am 2026-11-10.
// Zweiter Entwurf vom selben Tag (Florian), öffentlich V1: zwei von zehn Punkten gibt es für das Aktivsein. Der Gründer
// meldet sich einmal im Monat an und tut etwas, Weiterentwicklung mit Changelog gehört dazu.
// Das bringt Gründer regelmäßig auf die Plattform. Der Abzug für unbestätigte Listings entfällt dafür.
//
// Regeln:
//   0 bis 10 in Schritten von 0,1. Try-out 7,0, Active 2,0, User reviews 1,0.
//   Merksatz: First wow 4, je 1 für Getting in, Agent readiness und Trust, 2 für Active, 1 für Reviews.
//   Jede Zeile ist eine Ja-Nein-Frage oder ein Messwert mit Stufen.
//   Gespeichert werden Tatsachen, nie Punkte. Punkte rechnet compute.ts.
//   Das Full review durch Tulimoa zählt nicht zum Wert, es ist ein Badge („Full review by Tulimoa“, bis 2026-12-03
//   „Tested by Tulimoa“). Der Test des First wow zählt, er ist Teil des Try-out.
//   Wer das Modell ändert, erhöht VERSION und trägt die Änderung in CHANGES ein.

// Öffentlich heißt dieses Modell V1 (Florian 2026-11-13). Die Entwürfe vom 10.11. waren interne Stände
// und erscheinen nicht in der Liste der Änderungen. V2 kommt etwa Mitte 2027.
// Änderungen vor dem Start am 30.11.2026 gehören noch zu V1 und stehen nicht in CHANGES:
//   2026-11-18 Release Notes: ein Eintrag in 90 Tagen gibt den vollen Punkt (vorher 0,5, drei Einträge 1,0).
export const VERSION = 'V1';
export const CHANGES = [
  { version: 'V1', date: '2026-11-10', text: 'First version.' },
];

/**
 * Full review durch Tulimoa (Florian 2026-11-17, Name seit 2026-12-03): Jeder Gründer kann es jederzeit anfragen, beim Einreichen,
 * im Dashboard oder beim Kauf. Es ist immer kostenlos und hängt an keinem Kauf und an keinem Wert.
 * Vorher: Bewerbung erst ab 8,0 oder mit einer Analyse. Welche Anfragen Tulimoa annimmt, entscheidet Tulimoa.
 * Seit 2026-12-03 (Terms 7): beim Einreichen oder jederzeit im Dashboard, je Listing eine offene Anfrage und höchstens
 * eine in 30 Tagen (review_request_2026_12_02.sql). Beim Kauf gibt es keinen eigenen Weg.
 */
export const REVIEW_ASK = 'Every founder can ask for a full review by Tulimoa when submitting or in the dashboard, one request at a time and at most one in 30 days. It is always free, and we decide which ones we take on.';
/** Ab diesem Wert ist der Link zum Tool ein normaler Link, darunter nofollow. */
export const FOLLOW_FROM = 8.0;
/**
 * Aktiv sein: Tage seit der letzten Handlung des Gründers auf Tulimoa.
 * Bis fullDays gilt der volle Punkt, bis halfDays der halbe. remindDay: Mail vor dem Ablauf.
 * Danach gilt das Listing als verlassen: Mail an warnDay, offline an offlineDay, gelöscht an deleteDay.
 * Die Fristen ab warnDay sind ein Vorschlag (vorher: Bestätigung alle 3 Monate, offline nach 30, gelöscht nach 90 Tagen).
 */
export const ACTIVE = { fullDays: 30, halfDays: 60, remindDay: 25, warnDay: 90, offlineDay: 120, deleteDay: 180 } as const;
/**
 * Was als Handlung zählt, genau die Arten, die nach listing_activity schreiben (Mail-Prüfung B12, 2026-12-01). Daraus
 * lesen /method, die Doku, die Listing-Seite und die Aktiv-Mails. Nur anmelden oder kaufen zählt nicht.
 *   Still correct: public.listing_still_correct, Knopf im Reiter Score ('confirm', höchstens einmal am Tag)
 *   Listing ändern: listing_change_put und listing_wow_save ('edit'), neu einreichen über submission_record ('recreate')
 *   Antwort auf ein Review: review_reply ('review_reply'), Florian 2026-11-13: einmal je Review
 *   Review eines anderen Tools: private.review_activity, zählt mit der Annahme ('review', Terms 8.4)
 *   Neue Terms annehmen: private.consent_activity ('confirm'), Florian 2026-11-29
 * „Answer a row that someone reported“ gibt es für Gründer nicht, darum steht es nicht mehr hier.
 * Die Zeilen werden am ersten Komma oder Doppelpunkt geteilt (Titel und Erklärung in den Mails, Kurzform auf der
 * Listing-Seite), darum der Aufbau „Handlung, Erklärung“.
 */
export const ACTIVE_ACTIONS = [
  'Confirm that the listing is still correct: one click on the Score tab of your dashboard',
  'Edit the listing: short line, description, prices, promise or test task',
  'Reply to a review of the tool, once per review',
  'Write a review of another tool: it counts once we accept it',
  'Accept new Terms when they change: one click in the dashboard',
] as const;
/** Höchstlänge der Antwort des Gründers auf ein Review. */
export const REPLY_MAX = 500;
/** Höchstzeit, die ein Gründer für sein Versprechen nennen darf. */
export const PROMISE_MAX_MINUTES = 15;

export type GroupKey = 'tryout' | 'active' | 'reviews';
export type BlockKey = 'wow' | 'in' | 'agent' | 'trust' | 'active' | 'reviews';

/** Eine Ja-Nein-Zeile: ja gibt die vollen Punkte. */
export interface BoolLine { key: string; kind: 'bool'; label: string; points: number; help: string }
/** Ein Messwert mit Stufen: die erste Stufe, die passt, gibt ihre Punkte. */
export interface TierLine {
  key: string; kind: 'tier'; label: string; points: number; help: string;
  unit: 'seconds' | 'count' | 'days';
  /** better: 'lower' heißt kleiner ist besser (Zeit), 'higher' heißt größer ist besser (Anzahl). */
  better: 'lower' | 'higher';
  tiers: { limit: number; points: number; label: string }[];
}
export type Line = BoolLine | TierLine;

export interface Block { key: BlockKey; group: GroupKey; label: string; max: number; intro: string; lines: Line[] }

export const BLOCKS: Block[] = [
  {
    key: 'wow', group: 'tryout', label: 'First wow', max: 4.0,
    intro: 'The founder states what a new user has after a few minutes. Tulimoa runs that promise the way a new user would and keeps the result as proof.',
    lines: [
      // Florian 2026-11-17: Es zählt die gemessene Zeit, nicht die versprochene. Gehalten heißt: Ergebnis
      // erreicht, innerhalb der Grenze von PROMISE_MAX_MINUTES. Das Listing zeigt beide Zeiten nebeneinander.
      { key: 'wow.kept', kind: 'bool', label: 'Promise kept, result stored as proof', points: 3.0, help: `The stated result was reached within ${PROMISE_MAX_MINUTES} minutes and saved with timestamps.` },
      {
        key: 'wow.time', kind: 'tier', label: 'Time to the result', points: 1.0, unit: 'seconds', better: 'lower',
        help: 'The measured time counts, not the stated one. Timed in the second run, from the first page to the stored result.',
        tiers: [
          { limit: 180, points: 1.0, label: 'Up to 3 minutes' },
          { limit: 300, points: 0.7, label: 'Up to 5 minutes' },
          { limit: 600, points: 0.4, label: 'Up to 10 minutes' },
        ],
      },
    ],
  },
  {
    key: 'in', group: 'tryout', label: 'Getting in', max: 1.0,
    intro: 'What stands between a new user and the first result.',
    lines: [
      { key: 'in.no_card', kind: 'bool', label: 'No credit card before the result', points: 0.3, help: 'No card or payment details asked for before the first result.' },
      { key: 'in.no_account', kind: 'bool', label: 'Result without an account', points: 0.2, help: 'The first result comes before any sign-up.' },
      { key: 'in.no_phone', kind: 'bool', label: 'No phone number', points: 0.1, help: 'No phone number asked for before the first result.' },
      { key: 'in.no_email_confirm', kind: 'bool', label: 'No email confirmation before the result', points: 0.1, help: 'No wait for a confirmation mail before the first result.' },
      { key: 'in.no_captcha', kind: 'bool', label: 'No captcha to solve', points: 0.1, help: 'No puzzle to solve on the way.' },
      { key: 'in.few_fields', kind: 'bool', label: 'At most 3 required fields at sign-up', points: 0.1, help: 'Sign-up asks for three things or fewer.' },
      { key: 'in.free_plan', kind: 'bool', label: 'Free plan or trial without a sales call', points: 0.1, help: 'Anyone can start without talking to sales.' },
    ],
  },
  {
    key: 'agent', group: 'tryout', label: 'Agent readiness', max: 1.0,
    intro: 'Whether an AI agent can use the tool on its own. An API counts as much as an MCP server.',
    lines: [
      { key: 'agent.api_or_mcp', kind: 'bool', label: 'Public API or MCP server, reachable and documented', points: 0.7, help: 'Tulimoa reached it and found documentation.' },
      { key: 'agent.both', kind: 'bool', label: 'Both API and MCP', points: 0.1, help: 'Both exist and are reachable.' },
      { key: 'agent.no_human', kind: 'bool', label: 'Access without a human', points: 0.1, help: 'An agent can get access without a person approving it.' },
      { key: 'agent.llms_txt', kind: 'bool', label: 'llms.txt', points: 0.1, help: 'The site has an llms.txt file.' },
    ],
  },
  {
    key: 'trust', group: 'tryout', label: 'Trust', max: 1.0,
    intro: 'Who is behind the tool and what the rules are, found on the tool’s own site.',
    lines: [
      { key: 'trust.operator', kind: 'bool', label: 'Operator named, with country', points: 0.2, help: 'A company or person and the country they are in.' },
      { key: 'trust.privacy', kind: 'bool', label: 'Privacy policy', points: 0.2, help: 'A privacy policy on the site.' },
      { key: 'trust.terms', kind: 'bool', label: 'Terms', points: 0.1, help: 'Terms of use or service.' },
      { key: 'trust.prices', kind: 'bool', label: 'Prices public', points: 0.1, help: 'Prices can be read without asking.' },
      { key: 'trust.contact', kind: 'bool', label: 'Contact named', points: 0.1, help: 'An email address or a contact form.' },
      { key: 'trust.address', kind: 'bool', label: 'Postal address', points: 0.1, help: 'A postal address. Not required everywhere, so it is worth only 0.1.' },
      { key: 'trust.security', kind: 'bool', label: 'security.txt or security page', points: 0.1, help: 'A way to report a security problem.' },
      { key: 'trust.deletion', kind: 'bool', label: 'Account deletion described', points: 0.1, help: 'How to delete an account and its data.' },
    ],
  },
  {
    key: 'active', group: 'active', label: 'Active', max: 2.0,
    intro: 'Whether someone is home. The founder shows up on Tulimoa once a month, and the tool keeps moving: Tulimoa reads the changelog, feed or releases about once a month.',
    lines: [
      {
        key: 'active.checkin', kind: 'tier', label: 'Founder active on Tulimoa', points: 1.0, unit: 'days', better: 'lower',
        help: 'The founder signed in and did one thing: confirmed the listing is still correct, edited it, replied to a review, wrote a review of another tool that we accepted, or accepted new Terms. Signing in alone or buying something does not count.',
        tiers: [
          { limit: ACTIVE.fullDays, points: 1.0, label: `In the last ${ACTIVE.fullDays} days` },
          { limit: ACTIVE.halfDays, points: 0.5, label: `In the last ${ACTIVE.halfDays} days` },
        ],
      },
      {
        // Florian 2026-11-18, nach der Auswertung aller 153 Listings: Ein Eintrag in 90 Tagen reicht für den
        // vollen Punkt. Vorher: ein Eintrag 0,5, drei Einträge 1,0. Die Anzahl bleibt als Messwert für die Seite.
        key: 'active.releases', kind: 'tier', label: 'Dated release notes in the last 90 days', points: 1.0, unit: 'count', better: 'higher',
        help: 'One entry in the last 90 days is enough. It needs a date and at least 80 characters.',
        tiers: [
          { limit: 1, points: 1.0, label: 'One entry or more' },
        ],
      },
    ],
  },
  {
    key: 'reviews', group: 'reviews', label: 'User reviews', max: 1.0,
    intro: 'Accepted reviews from people who tried the tool. A critical review counts as much as a good one.',
    lines: [
      {
        key: 'reviews.accepted', kind: 'tier', label: 'Accepted reviews, 0.2 each', points: 1.0, unit: 'count', better: 'higher',
        help: 'Reviews by the founder or the team never count.',
        tiers: [
          { limit: 5, points: 1.0, label: 'Five reviews' },
          { limit: 4, points: 0.8, label: 'Four reviews' },
          { limit: 3, points: 0.6, label: 'Three reviews' },
          { limit: 2, points: 0.4, label: 'Two reviews' },
          { limit: 1, points: 0.2, label: 'One review' },
        ],
      },
    ],
  },
];

export const GROUPS: { key: GroupKey; label: string; max: number }[] = [
  { key: 'tryout', label: 'Try-out', max: 7.0 },
  { key: 'active', label: 'Active', max: 2.0 },
  { key: 'reviews', label: 'User reviews', max: 1.0 },
];

export const MAX = 10.0;

// Selbstprüfung beim Laden: Blöcke und Gruppen müssen aufgehen.
for (const b of BLOCKS) {
  const sum = Math.round(b.lines.reduce((s, l) => s + l.points, 0) * 10) / 10;
  if (sum !== b.max) throw new Error(`Score model ${VERSION}: block ${b.key} adds up to ${sum}, not ${b.max}`);
}
for (const g of GROUPS) {
  const sum = Math.round(BLOCKS.filter((b) => b.group === g.key).reduce((s, b) => s + b.max, 0) * 10) / 10;
  if (sum !== g.max) throw new Error(`Score model ${VERSION}: group ${g.key} adds up to ${sum}, not ${g.max}`);
}
