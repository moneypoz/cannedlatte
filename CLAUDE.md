# cannedlatte.com — working rules

Project background, stack and the "adding a product" schema live in `README.md`.
This file is the editorial standard. Read it before building or changing a page.

## The 5 gates

Every new or changed page passes 5 gates.

**Gate 1 — data.** Every number traces to a label photo (`verified: true`) or to a
brand-published source (recorded, and flagged unverified). Unverified figures never
carry headline claims. Check servings-per-container.

**Gate 2 — writing.** Keyword-literal H1. The direct answer in the first sentence.
Table high on the page. 2–3 paragraphs computed from our own data. 2–3 FAQs phrased
as real search queries.

**Gate 3 — accuracy.** No sentence contradicts any table sitewide. Every leader and
every number in prose is recomputed from current data. The page must add something
the brand doesn't publish.

**Gate 4 — technical.** Unique title and meta description, written for the click.
Extensionless, self-referencing canonical matching `og:url`. Sitemap. Breadcrumb.
Internal links in both directions. Schema only where earned — no FAQ rich results
exist any more, and `Product` schema only with a real rating.

**Gate 5 — iterate.** After indexing, mine Search Console for near-miss queries
(position 8–20) and feed the exact phrasings back into the page.

## Standing rules

- **One SKU, one record.** Same nutrition panel and same UPC means the same product —
  alternate artwork belongs in `src/lib/editions.ts`, not in a second record. A
  different panel means a real product file. See `EDITION_IMAGES` in
  `scripts/check-data.mjs`.
- **News is dated to the day we confirmed it**, never to the day a brand acted. See
  the header comment in `src/lib/news.ts`.
- **Generalizations carry their denominator.** "Stronger than 70% of them" needs the
  count it was computed from; "every can we track" narrows to "every can with a
  published figure" the moment one lacks it.

- **Reporting a figure and crowning one are different claims.** *Reporting* is
  stating a product's own figure beside its own name — `Bones Cannoli: 200 mg
  Caffeine`, `A vs B: 230 vs 255 mg`. An unverified figure is allowed, but only on a
  page that discloses its sourcing: the disclosure is what earns the right, so a page
  that reports figures without marking the brand-sourced ones may not report them in
  its title either. *Crowning* is a superlative resting on one record's figure —
  "Strongest", `Up to 255 mg`, `From 0 g`. Gate 1 bars an unverified figure from
  carrying one, so the title falls back to a count of the list, which is a fact about
  our own database and can be neither unverified nor in conflict with the table.
  Never reach past an unverified leader to the best verified figure instead: a title
  reading `Up to 230 mg` above a table whose top row shows 255 mg breaks Gate 3.
  See `bestHeadline` in `src/lib/titles.ts`; the fallback reverses itself on its own
  the day that record is checked against a label.

- **A hand-written superlative carries a written basis, or it does not ship.**
  Computed prose cannot go stale — a brand hub's "the strongest is Triple Draft
  Latte at 230 mg" is rebuilt from the table beside it every build. A typed one
  goes stale in silence, and has twice: a product summary crowned itself "the
  sweetest in the line at 18 g of sugar" and stayed that way until a 20 g can
  landed next to it and somebody happened to read the file. So every definite
  superlative — "the strongest", "The sweetest", a sentence-initial "Most" — in a
  `summary`, `caffeineNote`, `tastingNotes`, in `src/lib/listContent.ts` or in
  `src/lib/news.ts` has to appear in `SUPERLATIVE_CLAIMS` in `check-claims.mjs`
  with what it was checked against and when. The checker cannot know whether a
  claim is true; it enforces that a person decided it was and said why. Editing
  the sentence breaks the match and sends the claim back for review, which is the
  point. Bare quantifiers are not superlatives — "only 5 g of it added" is a fact
  about one record — and an FAQ heading is a question, not a claim, so neither is
  flagged: an allowlist nobody reads protects nothing.

- **Every number in a title is computed, never typed.** Titles live in `<head>`,
  where no amount of looking at the page reveals a stale one. Templates live in
  `src/lib/titles.ts`, and the `titles` group in `check-claims.mjs` re-derives each
  number from the same table the page renders.

- **A figure is written in the shape its source published.** `caffeineBasis`
  declares which of three that is, and `caffeineMg` is the same thing in all three:
  the one number the machinery ranks, sorts and subtracts.

  | basis | source published | stored | printed |
  | --- | --- | --- | --- |
  | `exact` | a figure | `caffeineMg` | `230 mg` |
  | `range` | a span | midpoint + `caffeineMinMg`/`caffeineMaxMg` | `40–50 mg` |
  | `ceiling` | a bound | the bound | `up to 120 mg` |

  A basis other than `exact` is a **qualified** figure, and the rule is that a
  qualified figure is never printed bare — not in a table cell, not in a `<title>`,
  not in a meta description. A cell or a title is read without the note that
  qualifies it, so "120 mg" where the label says "up to 120 mg" is a claim the brand
  never made. Everything that prints a caffeine figure goes through `caffeineFigure`
  in `src/lib/titles.ts`, so there is one place the qualifier could be dropped, and
  `check-claims.mjs` sweeps every rendered Caffeine cell on the site against the
  records to make sure it wasn't.

- **Report a qualified figure freely; never crown one.** Reporting states a can's own
  figure beside its own name, and the qualifier travels with it. Crowning is a
  superlative, and a superlative has nowhere to put the qualifier — "Up to 255 mg" of
  a midpoint reads as a measurement. So if a range or ceiling record is ever the
  leader a `/best` title would crown, the build **stops** and a person decides what
  the title should claim; it is not silently downgraded to a count and not quietly
  crowned. Today `/best/most-caffeine` is led by a label-read, exact figure, so its
  title crowns and the stop is armed rather than firing.

- **A brand figure on a label-verified can is still a brand figure.** `verified`
  covers a record's panel. When the label prints no caffeine, the record carries the
  brand's number and says so with `caffeineSource: 'brand'` — `check-data.mjs` refuses
  a note saying the label is silent without it. Every caffeine figure renders through
  `<Caffeine>` (`src/components/Caffeine.astro`), which puts a * on any figure not
  read off a can, in tables, prose, cards and the can's own page. Every superlative —
  a brand hub's "The strongest is" or "Strongest first", the guide's stat cards, the
  homepage picks and tiles, a `/best` title — asks `caffeineCrownable` (or, for
  sugar, protein and price, `verified`) in `src/lib/titles.ts`, and without a
  crownable holder it reports instead: a range, "by caffeine per can", a count.

- **A rating is opinion; every other number is data.** `rating` and `tastingNotes`
  are both-or-neither — a score with no reasoning behind it, or notes with no score,
  is refused at content-load in `src/content.config.ts`. The scale is 1.0–5.0 to at
  most one decimal. An unrated can renders nothing: no empty stars, no "not yet
  rated". `Product` schema with a review renders only where both fields exist, the
  reviewer is the `Person` named by `REVIEWER`, and there is never an `offers`
  block. Ratings never touch a ranking — every `bestPages` sort runs on sugar,
  caffeine, protein or price — and the page says so on every rated can, because a
  reader cannot see a sort function. The `ratings` group in `check-claims.mjs` holds
  all of it, from both directions: schema without the fields fails, and the fields
  without schema fail too.

- **Never publish pages faster than they can pass Gate 1.**

## How the gates are enforced

Three checkers run around the build; all three must pass before a deploy.

- `npm run check:data` (prebuild) — images, sources on verified records, and the
  `brandCaffeineGuides` registry against the brands behind it. A label photo cited
  in a record's `sources` counts as referenced rather than orphaned, and has to be
  on disk: a citation that 404s backs nothing. Those live in `public/` only, since
  nothing lays them out.
- `npm run check:claims` (postbuild) — re-reads `dist/` and cross-checks numeric
  prose, and every `<title>`, against the table rendered on the same page. It also
  holds the compare pages to their sourcing disclosure, sweeps every Caffeine
  column on the site for a dropped qualifier, and reads sentences as well as
  tables: a figure stated after a link belongs to the can that link names, and a
  qualified can's own pages (and its brand hub) may not state its bare figure
  except where they name it as a midpoint or a ceiling. That last group exists
  because the brand hubs summarised a lineup as "range from 55 to 96 mg" directly
  above a list reading "at 91–101 mg" — bare midpoints in the first half of a
  sentence whose second half was right, and nothing was watching prose. It also
  reads the copy nothing recomputes — product summaries, the `/best` list text,
  news entries — and holds every hand-written superlative in it to a reviewed
  basis in `SUPERLATIVE_CLAIMS`. A count written as a word ("Fifteen cans
  qualify", "Slate's five lattes") is held higher still: it has to appear in
  `COUNT_CLAIMS` with a `count` that recomputes it from the records, and the
  build fails when the word and the records disagree. Only a number that is not a
  count of our records — a pack size, a brand's own statement, a dated news
  entry — takes a written `basis` instead. Every other group reads digits, which
  is how "Fourteen cans qualify" sat above a fifteen-row table and passed.
  Computed copy is held too: the crown group reads every superlative the
  templates write (hub sentences and "strongest first" orderings, guide stat
  cards, homepage picks and tiles) and fails one resting on a figure that is
  brand-published, unverified or qualified; the sourcing-mark checks fail any
  brand-published caffeine figure that renders without its * and any label-read
  one that wears it. Both exist because the superlative scanner reads only
  hand-written fields, so "Strongest first" over a brand's 125 mg passed for months.
  Every group declares a minimum it expects to inspect: **a checker that parses
  zero claims must fail.** Set that minimum near what the group actually inspects,
  not to 1 — a floor of 1 let the compare group fall from 45 claims to 6 and still
  report a pass.
- `npm run check:urls` (postbuild) — canonical, `og:url` and sitemap agreement, the
  sitemap's `<lastmod>` (a product page's `updated`, the newest `updated` among a
  hub's or `/best` list's cans, and nothing at all on any other page — never a build
  or git time; pages pass it to `Base` as `lastmod`), and
  the social card: every page must carry the full Open Graph and X set, and each
  `og:image` has to resolve to a real image file in `dist/` at the dimensions it
  declares. A card naming a path that 404s is indistinguishable from a working one
  until somebody pastes the link, and by then the network has cached the miss.
  The site-default card is generated by `npm run og:image` from
  `src/assets/social/og-default.svg`; both the source and the PNG are committed, and
  no figure goes on it — it is cached by every network that scrapes it, so a number
  there could never be corrected.

When you add a page shape that carries numbers, add a group to `check-claims.mjs`
for it, and verify the group bites by deliberately corrupting the built HTML before
trusting the pass.

## Page shapes

- `/latte/<id>` — product page, one per JSON file in `src/content/products/`. Owns
  the **flavor** query ("how much caffeine is in X") through its FAQ and its
  computed "Caffeine in context" section.
- `/brands/<brandSlug>` — brand hub, once we track two of the brand's cans
  (`hubBrandSlugs`; a one-can brand keeps a hub only when named in
  `KEEP_ONE_CAN_HUBS` with the reason). A folded one-can hub 301s to its can.
  Where a brand is registered in `brandCaffeineGuides`, its hub carries the
  brand-level caffeine guide as its `#caffeine` section (`src/lib/caffeineGuide.ts`)
  and owns the **brand** query. Its title leads with caffeine and the guide table's
  span (`brandGuideTitle`), stated only while every can at both ends is label-read
  and exact. That guide was its own page at
  `/caffeine/la-colombe` until December 2026; Google left it "Crawled – currently
  not indexed" beside a hub covering the same lineup, so it was folded in and 301s.
- **Noindex is a rule, not a list.** A product page with no caffeine figure and no
  photo of ours is `noindex` (`noindexCan`), and so is a hub whose every can is
  (`noindexHub`). They still build and stay in every table with their buy links;
  they are only kept out of the index and the sitemap. The rule lifts itself the
  day a can gains a caffeine figure or a photo. `check-urls.mjs` holds it both ways.
- There is nothing under `/caffeine/` any more.
  The 71 `/caffeine/<product-id>` pages repeated
  the product page's answer, and were folded into it after the September 2026 spam
  update dropped the site's rankings. Their URLs 301 to `/latte/<id>` from a fixed
  list in `public/_redirects`. Don't bring back a page shape that restates another
  page for every record: a templated page has to answer something its neighbour doesn't.
- `/best/<slug>`, `/compare/<a>-vs-<b>` — rankings and head-to-heads, defined in
  `src/lib/products.ts`.
