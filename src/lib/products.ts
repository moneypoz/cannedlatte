import { getCollection, type CollectionEntry } from 'astro:content';
import { caffeineFigure } from './titles';

// Re-exported so pages keep importing every helper from one place.
export { fullName, shortName, dedupeWords, fitName, clipName, brandInitials } from './names';
export {
  TITLE_BUDGET, productTitle,
  brandTitle, brandGuideTitle, compareTitle, tableTitle, bestHeadline, rangeOf,
  caffeineFigure, caffeineFigureCap, caffeineValue, isQualified, basisOf,
  caffeineFlag, caffeineChecked, caffeineCrownable, UNVERIFIED_MARK_TITLE, UNVERIFIED_NOTE,
} from './titles';

export type Product = CollectionEntry<'products'>;
export type P = Product['data'];

export async function allProducts(): Promise<Product[]> {
  const items = await getCollection('products');
  return items.sort((a, b) => a.data.brand.localeCompare(b.data.brand) || a.data.name.localeCompare(b.data.name));
}

/** The full table's default order: label-checked cans first, then the rest, each
 *  group keeping allProducts' brand-then-name order (Array.sort is stable). A
 *  default order and not a ranking: it sorts on whether we have read the label,
 *  never on a figure or a rating, and the pages using it say so above the table.
 *  Returns a copy, so allProducts' alphabetical order is untouched for the
 *  homepage picks' tie-break. */
export const labelCheckedFirst = (items: Product[]) =>
  [...items].sort((a, b) => Number(b.data.verified) - Number(a.data.verified));

/* ---- brand hubs ---------------------------------------------------------
 * A brand has a hub at /brands/<brandSlug> once we track two of its cans. A
 * one-can hub restated its can's own page (same table row, same buy link, the
 * same caffeine sentence): the templated near-duplicate the September 2026 spam
 * update punished. Those were folded in December 2026, and each one's URL 301s
 * to its can in public/_redirects. A one-can brand keeps a hub only when named
 * here with the reason. When a folded brand gains a second can its hub comes
 * back on its own, and check-urls.mjs fails until its redirect is removed.
 * check-urls.mjs reads this map from source: keep it a literal. */
export const KEEP_ONE_CAN_HUBS = new Map<string, string>([
  ['starbucks', 'Espresso & Cream and Espresso & Cream Light are being added once photographed (decided 2026-12-07).'],
]);
export const HUB_MIN_CANS = 2;
export const hubBrandSlugs = (items: Product[]) => {
  const n = new Map<string, number>();
  for (const p of items) n.set(p.data.brandSlug, (n.get(p.data.brandSlug) ?? 0) + 1);
  return new Set([...n].filter(([slug, c]) => c >= HUB_MIN_CANS || KEEP_ONE_CAN_HUBS.has(slug)).map(([slug]) => slug));
};

/* ---- noindex ----------------------------------------------------------
 * A product page with no caffeine figure and no photo of ours cannot answer the
 * question it exists for ("how much caffeine is in X") and shows nothing we saw
 * for ourselves, so it is kept out of Google's index (decided 2026-12-08). It still
 * builds and stays in every table with its buy links: readers can reach it, and
 * the robots tag is noindex only, so its links are still followed. A brand hub is
 * noindexed when every can on it is. Computed, never listed: the day a can gains a
 * caffeine figure or a photo, its page (and its hub) is indexable again.
 * check-urls.mjs re-derives this rule from the records, holds every page to it in
 * both directions and keeps noindexed pages out of the sitemap. */
export const noindexCan = (p: P) => p.caffeineMg == null && !p.image;
export const noindexHub = (items: Product[]) => items.length > 0 && items.every((x) => noindexCan(x.data));

export const lattesOnly = (items: Product[]) => items.filter((p) => p.data.type === 'latte');

/* ---- buy links ----------------------------------------------------------
 * `buyLinks` in a record is every place we can send a reader, in the order the
 * product page lists them. A compact "Check price" button has room for one, and
 * takes the affiliate link where there is one, otherwise the first. A can with no
 * link returns null and renders no button at all: never a greyed-out one.
 *
 * buyRel is the one place the rel attribute is decided. An affiliate link is paid
 * placement as far as a search engine is concerned, and must say so with
 * rel="sponsored"; check-urls.mjs fails any affiliate URL in dist/ that doesn't.
 */
export type BuyLink = P['buyLinks'][number];
export const primaryBuyLink = (p: P): BuyLink | null => p.buyLinks.find((l) => l.affiliate) ?? p.buyLinks[0] ?? null;
export const buyRel = (l: BuyLink) => (l.affiliate ? 'sponsored nofollow noopener' : 'noopener');
/** "Amazon (12-pack)" -> "Amazon": the pack size belongs on the product page. */
export const storeName = (l: BuyLink) => l.label.replace(/\s*\([^)]*\)\s*$/, '');

/** Who tasted the cans. One person buys them, drinks them and writes the notes, and
 *  /about says so in the first person — so the byline on a review and the author in
 *  its Review schema are the same human, named here once rather than typed into each.
 *  An Organization author would be a website claiming to have a palate. */
export const REVIEWER = { name: 'Sarah', url: 'https://cannedlatte.com/about' } as const;

export const fmt = {
  mg: (v: number | null) => (v == null ? '—' : `${v} mg`),
  g: (v: number | null) => (v == null ? '—' : `${v} g`),
  oz: (v: number | null) => (v == null ? '—' : `${v} oz`),
  cal: (v: number | null) => (v == null ? '—' : `${v}`),
  usd: (v: number | null) => (v == null ? '—' : `$${v.toFixed(2)}`),
  // "2026-08" -> "8/2026"
  ym: (v: string | null | undefined) => {
    if (!v) return '—';
    const [y, m] = v.split('-');
    return m ? `${Number(m)}/${y}` : v;
  },
  // "2026-09-04" -> "09-04-2026". Stored dates stay ISO so they still sort.
  mdy: (v: string | null | undefined) => {
    if (!v) return '—';
    const [y, m, d] = v.split('-');
    return m && d ? `${m}-${d}-${y}` : v;
  },
};

export const milkLabel: Record<P['milk'], string> = {
  dairy: 'Dairy',
  'lactose-free dairy': 'Lactose-free dairy',
  skim: 'Ultra-filtered skim',
  oat: 'Oat',
  almond: 'Almond',
  coconut: 'Coconut',
  plant: 'Plant-based (base not stated)',
  none: 'None',
};

export const typeLabel: Record<P['type'], string> = {
  latte: 'Latte',
  black: 'Black cold brew',
  nitro: 'Nitro',
  energy: 'Coffee energy drink',
  'milk-coffee': 'Milk coffee',
};

/** Which figure a ranking's <title> is allowed to crown, and the sentence it goes
 *  into. `countTitle` is the fallback the page drops to when Gate 1 will not let
 *  that figure be crowned — see bestHeadline in lib/titles.ts. A list with no
 *  single headline figure (dairy-free, oat milk) declares only `countTitle`. */
export type BestPage = {
  slug: string;
  short: string;
  title: string;
  countTitle: (n: number) => string;
  headline?: {
    field: 'caffeineMg' | 'sugarG' | 'proteinG' | 'pricePerCan';
    lowerWins: boolean;
    crown: (v: number) => string;
  };
  intro: string;
  filter: (p: P) => boolean;
  sort: (a: P, b: P) => number;
  /** How the leader's figure is written in the page's meta description and on the
   *  homepage tile. Not a table column: the table shows each figure once. */
  metric: (p: P) => string;
  /** The field the list sorts by. Its column sits next to Product, highlighted and
   *  marked aria-sort; check-claims.mjs holds the column to the sort. Last key in
   *  each entry, where check-claims.mjs's source parser looks for it. */
  sortField: Metric;
};

/** "Best for" pages. Each one sorts/filters the database; adding a product updates all of them. */
export const bestPages: BestPage[] = [
  {
    slug: 'least-sugar',
    short: 'Least sugar',
    title: 'Canned lattes with the least sugar',
    countTitle: (n: number) => `Lowest-Sugar Canned Lattes: ${n} Cans Ranked`,
    headline: { field: 'sugarG', lowerWins: true, crown: (v: number) => `Lowest-Sugar Canned Lattes: From ${v} g` },
    intro: 'Sorted by grams of sugar per can, lowest first. Products without a verified sugar figure are listed at the end.',
    filter: (p: P) => p.type === 'latte',
    sort: (a: P, b: P) => (a.sugarG ?? 999) - (b.sugarG ?? 999),
    metric: (p: P) => fmt.g(p.sugarG),
    sortField: 'sugarG',
  },
  {
    slug: 'most-caffeine',
    short: 'Most caffeine',
    title: 'Canned lattes with the most caffeine',
    countTitle: (n: number) => `Strongest Canned Lattes: ${n} Cans Ranked`,
    headline: { field: 'caffeineMg', lowerWins: false, crown: (v: number) => `Strongest Canned Lattes: Up to ${v} mg` },
    intro: 'Sorted by milligrams of caffeine per can, highest first. For reference, a 12 oz drip coffee is roughly 140–200 mg.',
    filter: (p: P) => p.type === 'latte',
    sort: (a: P, b: P) => (b.caffeineMg ?? -1) - (a.caffeineMg ?? -1),
    metric: (p: P) => caffeineFigure(p),
    sortField: 'caffeineMg',
  },
  {
    slug: 'oat-milk',
    short: 'Oat milk',
    title: 'Oat milk canned lattes',
    countTitle: (n: number) => `${n} Oat Milk Canned Lattes, Compared`,
    intro: 'Every dairy-free latte in a can made with oat milk, sorted by caffeine.',
    filter: (p: P) => p.milk === 'oat',
    sort: (a: P, b: P) => (b.caffeineMg ?? -1) - (a.caffeineMg ?? -1),
    metric: (p: P) => caffeineFigure(p),
    sortField: 'caffeineMg',
  },
  {
    slug: 'high-protein',
    short: 'Most protein',
    title: 'High-protein canned lattes',
    countTitle: (n: number) => `High-Protein Canned Lattes: ${n} Ranked`,
    headline: { field: 'proteinG', lowerWins: false, crown: (v: number) => `High-Protein Canned Lattes: Up to ${v} g` },
    intro: 'Sorted by grams of protein per can. Anything over 10 g is doing double duty as a snack.',
    filter: (p: P) => p.type === 'latte' && (p.proteinG ?? 0) > 0,
    sort: (a: P, b: P) => (b.proteinG ?? -1) - (a.proteinG ?? -1),
    metric: (p: P) => fmt.g(p.proteinG),
    sortField: 'proteinG',
  },
  {
    slug: 'cheapest-per-can',
    short: 'Cheapest',
    title: 'Cheapest canned lattes per can',
    countTitle: (n: number) => `Cheapest Canned Lattes: ${n} Ranked`,
    headline: { field: 'pricePerCan', lowerWins: true, crown: (v: number) => `Cheapest Canned Lattes: From $${v.toFixed(2)}` },
    intro: 'Price per can at the brand\'s own site or the most common retailer, lowest first. Grocery prices vary; treat these as a ranking, not a quote.',
    filter: (p: P) => p.type === 'latte' && p.pricePerCan != null,
    sort: (a: P, b: P) => (a.pricePerCan ?? 999) - (b.pricePerCan ?? 999),
    metric: (p: P) => fmt.usd(p.pricePerCan),
    sortField: 'pricePerCan',
  },
  {
    slug: 'no-added-sugar',
    short: 'No added sugar',
    title: 'Canned lattes with no added sugar',
    countTitle: (n: number) => `${n} Canned Lattes With No Added Sugar`,
    intro: 'Sweetened by the milk, dates, stevia or sucralose. Sorted by caffeine.',
    filter: (p: P) => p.addedSugar === false,
    sort: (a: P, b: P) => (b.caffeineMg ?? -1) - (a.caffeineMg ?? -1),
    metric: (p: P) => fmt.g(p.sugarG),
    sortField: 'caffeineMg',
  },
  {
    slug: 'dairy-free',
    short: 'Dairy-free',
    title: 'Dairy-free canned lattes',
    countTitle: (n: number) => `${n} Dairy-Free Canned Lattes, Compared`,
    intro: 'Oat and almond milk lattes, sorted by caffeine.',
    filter: (p: P) => p.dairyFree,
    sort: (a: P, b: P) => (b.caffeineMg ?? -1) - (a.caffeineMg ?? -1),
    metric: (p: P) => milkLabel[p.milk],
    sortField: 'caffeineMg',
  },
];

/* ---- brand-level caffeine guides ---------------------------------------
 * A full caffeine section on the brand hub, at /brands/<slug>#caffeine, for a
 * brand whose search demand is brand-level ("la colombe caffeine") rather than
 * flavor-level; each can's own /latte/<product> page answers the flavor query.
 * Until December 2026 the guide was its own page at /caffeine/<slug>; Google left
 * it "Crawled – currently not indexed" beside a hub covering the same ground, so
 * it was folded into the hub and its URL 301s there (public/_redirects).
 *
 * Keys are brandSlug, and every entry must be a brand with a hub (hubBrandSlugs):
 * check-claims.mjs fails the build when a registered guide does not render on
 * its hub. The section's FAQs name La Colombe flavors; see src/lib/caffeineGuide.ts
 * before registering a second brand.
 */
export const brandCaffeineGuides: Record<string, { slug: string; linkText: string }> = {
  'la-colombe': { slug: 'la-colombe', linkText: 'La Colombe caffeine content: every flavor compared' },
};

export const caffeineGuideFor = (brandSlug: string) => brandCaffeineGuides[brandSlug] ?? null;
/** Where a guide lives: a section of its brand's hub. */
export const caffeineGuideHref = (slug: string) => `/brands/${slug}#caffeine`;

/** Every comparison featuring a given product, with the id of the other can. */
export const comparisonsFor = (id: string) =>
  comparePairs
    .filter(([a, b]) => a === id || b === id)
    .map(([a, b]) => ({ slug: `${a}-vs-${b}`, otherId: a === id ? b : a }));

/** Head-to-head pages. Add pairs here; each becomes /compare/a-vs-b. */
export const comparePairs: [string, string][] = [
  ['la-colombe-everyday-draft-latte', 'death-wish-caramel-cold-brew-latte'],
  ['la-colombe-everyday-draft-latte', 'wandering-bear-double-latte'],
  ['la-colombe-triple-draft-latte', 'nobl-cold-brew-oat-milk-latte'],
  ['la-colombe-oatmilk-vanilla-draft-latte', 'pop-and-bottle-vanilla-oat-milk-latte'],
  ['wandering-bear-double-latte', 'nobl-cold-brew-oat-milk-latte'],
  ['la-colombe-everyday-draft-latte', 'starbucks-doubleshot-espresso-salted-caramel-cream'],
  ['death-wish-caramel-cold-brew-latte', 'wandering-bear-vanilla-latte'],
  // Category leaders, where the ranking pages send people looking for a decision.
  ['bones-holy-cannoli-latte', 'la-colombe-triple-draft-latte'],
  ['projo-power-coffee-vanilla-latte', 'slate-caramel-latte'],
  ['slate-caramel-latte', 'wandering-bear-double-latte'],
  // Same shelf, different answer.
  ['projo-power-coffee-vanilla-latte', 'throne-coffee-latte'],
  ['rise-brewing-oat-milk-latte', 'nobl-cold-brew-oat-milk-latte'],
  ['rise-brewing-oat-milk-latte', 'la-colombe-oatmilk-vanilla-draft-latte'],
  ['la-colombe-vanilla-draft-latte', 'rise-brewing-vanilla-oat-milk-latte'],
  // Brand-name searches, and the widest sugar gap in the database.
  ['starbucks-doubleshot-espresso-salted-caramel-cream', 'illy-cold-brew-latte-macchiato'],
  ['death-wish-original-latte', 'bones-holy-cannoli-latte'],
  ['slate-vanilla-latte', 'happy-vanilla-latte'],
  // Same shelf, same flavour name, two different cans: the 200 mg flavored latte
  // against the 255 mg cold brew latte. The pair exists to answer the mix-up.
  ['bones-cannoli-latte', 'bones-holy-cannoli-latte'],
];

/* ---- head-to-head differences -------------------------------------------
 * Shared by /compare (the matchup cards' "biggest gap" line) and
 * /compare/[pair] (the opener). Both must name the same winning metric for a
 * pair, so the ranking lives here rather than in either page.
 */
export type Metric = 'caffeineMg' | 'sugarG' | 'proteinG' | 'pricePerCan';

export const METRICS = [
  { key: 'caffeineMg', label: 'caffeine', lowerWins: false, delta: (v: number) => `${v} mg` },
  { key: 'sugarG', label: 'sugar', lowerWins: true, delta: (v: number) => `${v} g` },
  { key: 'proteinG', label: 'protein', lowerWins: false, delta: (v: number) => `${v} g` },
  { key: 'pricePerCan', label: 'price', lowerWins: true, delta: (v: number) => fmt.usd(v) },
] as const satisfies readonly { key: Metric; label: string; lowerWins: boolean; delta: (v: number) => string }[];

export type Spread = Record<Metric, number>;

/** How much each metric varies across the whole database. Scoring a pair's gaps
 *  against the pair alone would make sugar lead almost every page, since sugar
 *  has by far the largest raw range. */
export const metricSpread = (items: Product[]): Spread =>
  Object.fromEntries(
    METRICS.map(({ key }) => {
      const v = items.map((p) => p.data[key]).filter((x): x is number => x != null);
      return [key, (v.length ? Math.max(...v) - Math.min(...v) : 0) || 1];
    }),
  ) as Spread;

export type Diff = { key: Metric; label: string; delta: number; display: string; aWins: boolean; rel: number };

/** Every metric where both cans publish a figure and the figures differ, widest
 *  gap first. Metrics either side leaves null are absent, not ranked last — so
 *  the first entry is always safe to print, and an empty array means the pair
 *  has no comparable numbers at all. */
export const rankedDiffs = (A: P, B: P, spread: Spread): Diff[] =>
  METRICS.flatMap(({ key, label, lowerWins, delta: show }) => {
    const x = A[key], y = B[key];
    if (x == null || y == null || x === y) return [];
    const delta = Math.abs(x - y);
    return [{ key, label, delta, display: show(delta), aWins: lowerWins ? x < y : x > y, rel: delta / spread[key] }];
  }).sort((m, n) => n.rel - m.rel);
