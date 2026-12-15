// Kopie aus tulimoa-astro-party/src/lib/catalog.ts (Commit 27d0cae), Stand 2026-12-15.
// Hier nicht von Hand ändern: dort ändern und neu kopieren. scripts/check-vendor.mjs vergleicht beide Fassungen.
// Unverändert bis auf diesen Kopf.

// Feste Listen: Kategorien, Länder, Preismodelle.
// Übernommen aus der Next-App (src/lib/categories.ts, countries.ts, pricing-models.ts,
// Stand origin/main 2026-11-10), nur Englisch. Die IDs müssen mit der Datenbank und
// dem MCP-Worker übereinstimmen. Neue Kategorien zuerst dort anlegen.

export interface Category { id: string; label: string; intro: string }

// intro: zwei Sätze für die Kategorieseite (Paket S2). Entwurf, von Florian zu lesen.
export const CATEGORIES: Category[] = [
  { id: 'developer-tools', label: 'Developer Tools', intro: 'Tools that help developers build, test and ship software. Each one is checked by Tulimoa before it is listed.' },
  { id: 'ai-infra', label: 'AI Infrastructure & LLM Tools', intro: 'Models, hosting, evaluation and the plumbing behind AI products. Each one is checked by Tulimoa before it is listed.' },
  { id: 'sales-crm', label: 'Sales & CRM', intro: 'Tools for finding leads, reaching out and keeping track of customers. Each one is checked by Tulimoa before it is listed.' },
  { id: 'marketing', label: 'Marketing & Growth', intro: 'Tools for content, ads, search and social reach. Each one is checked by Tulimoa before it is listed.' },
  { id: 'productivity', label: 'Productivity & Docs', intro: 'Tools for notes, tasks, documents and getting work done. Each one is checked by Tulimoa before it is listed.' },
  { id: 'data-analytics', label: 'Data & Analytics', intro: 'Tools that collect, clean and explain data. Each one is checked by Tulimoa before it is listed.' },
  { id: 'finance-accounting', label: 'Finance & Accounting', intro: 'Tools for payments, bookkeeping, invoices and tax. Each one is checked by Tulimoa before it is listed.' },
  { id: 'customer-support', label: 'Customer Support', intro: 'Tools that answer customers and help support teams. Each one is checked by Tulimoa before it is listed.' },
  { id: 'hr-recruiting', label: 'HR & Recruiting', intro: 'Tools for hiring, applications and people teams. Each one is checked by Tulimoa before it is listed.' },
  { id: 'design-creative', label: 'Design & Creative', intro: 'Tools for images, video, design and other creative work. Each one is checked by Tulimoa before it is listed.' },
  { id: 'security-privacy', label: 'Security & Privacy', intro: 'Tools that protect systems, data and AI agents. Each one is checked by Tulimoa before it is listed.' },
  { id: 'communication', label: 'Communication & Collaboration', intro: 'Tools for chat, meetings and working together. Each one is checked by Tulimoa before it is listed.' },
  { id: 'commerce-payments', label: 'Commerce & Payments', intro: 'Tools for shops, checkouts and getting paid. Each one is checked by Tulimoa before it is listed.' },
  { id: 'automation-nocode', label: 'Automation & No-Code', intro: 'Tools that connect apps and automate work without code. Each one is checked by Tulimoa before it is listed.' },
  { id: 'other', label: 'Other', intro: 'Tools that fit no other category. Each one is checked by Tulimoa before it is listed.' },
];

export const categoryById = (id: string | null | undefined): Category =>
  CATEGORIES.find((c) => c.id === id) ?? CATEGORIES[CATEGORIES.length - 1];

/** Kategorieseiten kommen erst ab so vielen Listings in den Index. */
export const CATEGORY_INDEX_FROM = 5;

const COUNTRY_LIST: [string, string, boolean][] = [
  ['AR', 'Argentina', false], ['AU', 'Australia', false], ['AT', 'Austria', true], ['BE', 'Belgium', true],
  ['BR', 'Brazil', false], ['BG', 'Bulgaria', true], ['CA', 'Canada', false], ['CL', 'Chile', false],
  ['CN', 'China', false], ['CO', 'Colombia', false], ['HR', 'Croatia', true], ['CY', 'Cyprus', true],
  ['CZ', 'Czech Republic', true], ['DK', 'Denmark', true], ['EG', 'Egypt', false], ['EE', 'Estonia', true],
  ['FI', 'Finland', true], ['FR', 'France', true], ['DE', 'Germany', true], ['GR', 'Greece', true],
  ['HK', 'Hong Kong', false], ['HU', 'Hungary', true], ['IS', 'Iceland', false], ['IN', 'India', false],
  ['ID', 'Indonesia', false], ['IE', 'Ireland', true], ['IL', 'Israel', false], ['IT', 'Italy', true],
  ['JP', 'Japan', false], ['LV', 'Latvia', true], ['LI', 'Liechtenstein', false], ['LT', 'Lithuania', true],
  ['LU', 'Luxembourg', true], ['MY', 'Malaysia', false], ['MT', 'Malta', true], ['MX', 'Mexico', false],
  ['MA', 'Morocco', false], ['NL', 'Netherlands', true], ['NZ', 'New Zealand', false], ['NG', 'Nigeria', false],
  ['NO', 'Norway', false], ['PE', 'Peru', false], ['PH', 'Philippines', false], ['PL', 'Poland', true],
  ['PT', 'Portugal', true], ['RO', 'Romania', true], ['SA', 'Saudi Arabia', false], ['RS', 'Serbia', false],
  ['SG', 'Singapore', false], ['SK', 'Slovakia', true], ['SI', 'Slovenia', true], ['ZA', 'South Africa', false],
  ['KR', 'South Korea', false], ['ES', 'Spain', true], ['SE', 'Sweden', true], ['CH', 'Switzerland', false],
  ['TW', 'Taiwan', false], ['TH', 'Thailand', false], ['TR', 'Turkey', false], ['UA', 'Ukraine', false],
  ['AE', 'United Arab Emirates', false], ['GB', 'United Kingdom', false], ['US', 'United States', false],
  ['VN', 'Vietnam', false],
];
export interface Country { code: string; label: string; inEu: boolean }
export const COUNTRIES: Country[] = COUNTRY_LIST.map(([code, label, inEu]) => ({ code, label, inEu }));
export const countryByCode = (code: string | null | undefined): Country | null =>
  (code && COUNTRIES.find((c) => c.code === code.toUpperCase())) || null;

export type PricingModel = 'free' | 'freemium' | 'paid' | 'lifetime';
export const PRICING: Record<PricingModel, { label: string; line: string; free: boolean }> = {
  free: { label: 'Free', line: 'Free', free: true },
  freemium: { label: 'Freemium', line: 'Free plan and paid plans', free: true },
  paid: { label: 'Paid', line: 'Paid', free: false },
  lifetime: { label: 'One-time price', line: 'One-time price', free: false },
};
