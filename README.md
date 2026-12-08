# cannedlatte.com

Every latte in a can, compared. A data-first Astro site: one JSON file per product drives the home table, product pages, brand hubs, "best for" rankings, head-to-head comparisons, and caffeine one-question pages.

## Stack

- Astro 5 (static output), content collections with a zod schema
- Cloudflare Pages for hosting ($0)
- No CMS, no database server. Products live in `src/content/products/*.json`.

## Run locally

```bash
npm install
npm run dev        # http://localhost:4321
npm run build      # outputs to dist/
```

## Deploy to Cloudflare Pages (first time, ~10 minutes)

1. Push this repo to GitHub (`moneypoz/cannedlatte`).
2. Cloudflare dashboard → Workers & Pages → Create → Pages → Connect to Git → pick the repo.
3. Build settings: framework preset **Astro**, build command `npm run build`, output directory `dist`. Node version: add an environment variable `NODE_VERSION` = `22`.
4. Deploy. You'll get `cannedlatte.pages.dev`.
5. Custom domains → add `cannedlatte.com` and `www.cannedlatte.com`. Because the domain is on Cloudflare Registrar, DNS records are created for you automatically.
6. Redirect www → apex: Rules → Redirect Rules → create rule "www to apex": if hostname equals `www.cannedlatte.com`, dynamic redirect to `concat("https://cannedlatte.com", http.request.uri.path)`, status 301.
7. If you register `cannedlattes.com` (plural): add it to Cloudflare, then Bulk Redirects → source `https://cannedlattes.com/*` → target `https://cannedlatte.com/$1`, 301, preserve path.

Every push to `main` redeploys automatically.

## Analytics and Search Console

- Create a GA4 property, copy the `G-XXXXXXX` ID, and set it as the environment variable `PUBLIC_GA4_ID` in Cloudflare Pages (Settings → Environment variables). Journey by Mediavine requires GA4.
- Google Search Console: add `cannedlatte.com` as a Domain property (verify via the DNS TXT record Cloudflare lets you add in one click). Submit `https://cannedlatte.com/sitemap-index.xml`.

## Adding a product

Create `src/content/products/<brand>-<product>.json`. The filename becomes the URL: `/latte/<filename>`.

```json
{
  "brand": "RISE Brewing Co.",
  "brandSlug": "rise-brewing",
  "name": "Oat Milk Latte",
  "type": "latte",
  "flavor": "Original",
  "sizeOz": 7,
  "caffeineMg": 180,
  "caffeineBasis": "exact",
  "caffeineMinMg": null,
  "caffeineMaxMg": null,
  "sugarG": 7,
  "addedSugar": true,
  "proteinG": 2,
  "calories": 90,
  "milk": "oat",
  "dairyFree": true,
  "refrigerated": false,
  "pricePerCan": 2.99,
  "retailers": ["Target", "Amazon"],
  "buyLinks": [
    { "label": "RISE Brewing", "url": "https://www.risebrewingco.com/", "affiliate": true }
  ],
  "image": "/images/products/rise-brewing-oat-milk-latte.jpg",
  "summary": "One or two sentences. Written by you, not pasted from the brand.",
  "tastingNotes": "Optional. Your own words after you drink it.",
  "launched": "2024-03",
  "verified": true,
  "updated": "2026-09-05",
  "sources": ["https://www.risebrewingco.com/products/oat-milk-latte"]
}
```

Rules that keep the data honest:

- Use `null` for any number you haven't confirmed. Pages show "—" and rankings push nulls to the bottom. Never guess.
- **Set `caffeineBasis` to the shape the source actually published.** `exact` (the
  default) means it printed this number. `range` means it printed a span: put both ends
  in `caffeineMinMg`/`caffeineMaxMg` and leave `caffeineMg` as the midpoint. `ceiling`
  means it printed a bound, like Death Wish's "up to 120 mg": leave `caffeineMg` as that
  bound and the two range fields null. `caffeineMg` is always the number rankings,
  per-ounce maths and comparisons sort on; the basis decides how it is written —
  `230 mg`, `40–50 mg`, `up to 120 mg`. Anything but `exact` is never printed bare, and
  the build fails if it is. A `caffeineNote` that describes a range while the fields are
  empty also fails the build.
- Flip `verified` to `true` only after you've checked the specs against a physical label. Until then the product shows an "unverified" pill.
- Bump `updated` every time you touch a spec. It's shown on the page and matters for trust and for Google.
- `type` is `latte` (default), `black`, `nitro`, or `energy`. Black cold brews live in the same database and show up when a visitor switches the Type filter; they're excluded from latte-only rankings automatically.
- `affiliate: true` on a buy link adds `rel="sponsored nofollow"`. Set it once the program approves you and you've swapped in the tracking URL.

Photos go in `public/images/products/` as `<slug>.jpg`, ~1200px wide, same background and angle for every can.

Make them from a shelf photo with `scripts/make-cutout.py`, which writes the composite (to both
`public/images/products/` and `src/assets/products/`) and the transparent card in
`src/assets/products/cards/` in one run:

```bash
python -P scripts/make-cutout.py photo.jpg loco-coffee-churro-latte \
  --can 70 540 --fit 150 600 --seam right --base 1230 1311 --preview check.jpg
```

`--can` is the front can's horizontal span; `--seam` puts an edge on the dark line where it
touches a neighbouring can; `--base` clips the foot to an ellipse when a tray covers it. Look
at the `--preview` sheet before committing. Needs Pillow, numpy, scipy and rembg.

### Brand naming notes

There is no brand record: a brand is whatever the `brand` / `brandSlug` fields on its
product JSONs say it is, so a naming decision has to be written down somewhere or it
gets re-litigated by whoever types the next file. This is that place.

- **La Colombe.** Every can we have photographed — Caramel, Vanilla, Pumpkin Spice and
  the 2026-09-23 S'mores limited edition — prints the wordmark as "La Colombe Coffee
  Workshop" and carries a "©2026 LCT OPCO LLC" copyright line. We keep the brand as
  **La Colombe**, because that is what people search and what the brand calls itself
  online. Noted here so that if lacolombe.com ever switches its own identity to the
  Coffee Workshop / LCT OPCO naming, it reads as a change we were already watching
  rather than a surprise. Nothing on the site needs to move unless that happens.
  The 2026-10-08 Peppermint Mocha limited edition carries the same wordmark, but
  its can prints "©2025 LCT OPCO LLC" while its four-pack box prints ©2026. That is
  a print-run year, not a naming change.

## Adding rankings and comparisons

- **"Best for" pages** are defined in `src/lib/products.ts` → `bestPages`. Each has a filter, a sort, and the metric column to show. Add an entry and it becomes `/best/<slug>` on the next build.
- **Head-to-head pages** are pairs of product IDs in `comparePairs`. Add a pair and it becomes `/compare/<a>-vs-<b>`.
- **Caffeine.** Every product with a `caffeineMg` value gets a computed "Caffeine in context" section on its product page: mg per ounce, its rank, and everyday equivalents. Brand-level guides (see `brandCaffeineGuides`) are a `#caffeine` section of their brand hub, built in `src/lib/caffeineGuide.ts`. Nothing lives under `/caffeine/` any more: the per-product pages 301 to `/latte/<id>`, and `/caffeine/la-colombe` 301s to `/brands/la-colombe`.

## Before you turn on money

- Apply: Impact (Death Wish, Instacart, Thrive Market), Pop & Bottle form, Chamberlain program. Swap `buyLinks[].url` to tracking links and set `affiliate: true`.
- `/shop`: replace the Etsy link with your shop section URL.
- `/new`: replace the placeholder form with your newsletter provider's embed.
- Journey by Mediavine: apply once GA4 shows 1,000 sessions in 30 days.

## Structure

```
src/
  content.config.ts       product schema (zod)
  content/products/*.json one file per product
  lib/products.ts         helpers, "best for" definitions, compare pairs
  layouts/Base.astro      head, nav, footer, global CSS, GA4
  components/             ProductTable (sortable), BuyLinks, Disclosure
  pages/
    index.astro           home table with filters
    latte/[slug].astro    product page (Product + FAQ schema)
    brands/               brand index and hubs
    best/[slug].astro     rankings
    compare/[pair].astro  head-to-head
    new.astro             launch tracker + newsletter
    shop.astro, about.astro, disclosure.astro, 404.astro
```
