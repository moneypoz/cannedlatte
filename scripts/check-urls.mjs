// Canonical / og:url / sitemap / social-card guard. Runs as `postbuild`, over dist/.
//
// Exists because build.format:'file' put a .html suffix on every canonical while the
// host 308-redirected those URLs to their clean form. A canonical naming a redirect
// instead of a 200 makes the page non-indexable, so the entire site was excluded from
// search while every page looked perfectly fine locally. Nothing in a normal build
// surfaces that, hence this check.
//
// The social-card group below is here for the same reason. Ahrefs flagged all ~217
// pages for an incomplete Open Graph set and a missing X card, and every one of
// those tags lives in <head>: no amount of looking at the rendered page reveals a
// broken one. The tag that fails silently is og:image — a card naming a path that
// 404s looks exactly like a card that works until somebody pastes the link, and by
// then the network that scraped it has cached the miss. So the check does not stop
// at "the tag is present": it resolves the URL back to a file in dist/.
import { readdirSync, readFileSync, existsSync } from 'node:fs';

const SITE = 'https://cannedlatte.com';
// Pages that legitimately never appear in the sitemap.
const NOT_IN_SITEMAP = new Set([`${SITE}/404`]);

const failures = [];
const warnings = [];
// Google truncates around 155-160 characters. Over-length is a quality problem, not
// a correctness one, so it warns rather than failing a deploy.
const DESC_WARN_AT = 160;
const decode = (s) =>
  s.replace(/&#(\d+);/g, (_, d) => String.fromCharCode(d))
   .replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&amp;/g, '&');

// ---- social-card vocabulary ----
// Every page must carry all of these. og:url is checked against the canonical
// separately above; it is listed here too so a page that lost the whole block is
// reported as one missing set rather than as eight unrelated problems.
const SOCIAL_TAGS = [
  ['property', 'og:title'], ['property', 'og:description'], ['property', 'og:type'],
  ['property', 'og:url'], ['property', 'og:image'], ['property', 'og:image:alt'],
  ['name', 'twitter:card'], ['name', 'twitter:title'],
  ['name', 'twitter:description'], ['name', 'twitter:image'],
];
const OG_TYPES = new Set(['website', 'article']);
const TWITTER_CARDS = new Set(['summary', 'summary_large_image']);
// X refuses an image below 144x144 for either card type and crops
// summary_large_image to 1.91:1, so a card image has to clear both.
const MIN_CARD_PX = 144;

const meta = (html, attr, key) =>
  (html.match(new RegExp(`<meta ${attr}="${key}" content="([^"]*)"`)) || [])[1];

/** dist/ path behind an absolute on-site URL, or null when it points off-site. */
const localFile = (url) => {
  if (!url || !url.startsWith(`${SITE}/`)) return null;
  const rel = decodeURIComponent(url.slice(SITE.length + 1)).split(/[?#]/)[0];
  return rel ? `dist/${rel}` : null;
};

/** Pixel size straight out of the file header. Deliberately not via sharp: this
 *  checker has run on nothing but node:fs since it was written, and a guard that
 *  can be disabled by an unrelated dependency going missing is not a guard. */
const imageSize = (file) => {
  const b = readFileSync(file);
  if (b.length > 24 && b.readUInt32BE(0) === 0x89504e47) {
    return { w: b.readUInt32BE(16), h: b.readUInt32BE(20) };           // PNG IHDR
  }
  if (b.length > 4 && b[0] === 0xff && b[1] === 0xd8) {                // JPEG: walk to an SOF
    let i = 2;
    while (i + 9 < b.length) {
      if (b[i] !== 0xff) { i++; continue; }
      const marker = b[i + 1];
      if (marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc) {
        return { h: b.readUInt16BE(i + 5), w: b.readUInt16BE(i + 7) };
      }
      i += 2 + b.readUInt16BE(i + 2);
    }
  }
  return null;
};

const walk = (dir, acc = []) => {
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    const p = `${dir}/${e.name}`;
    if (e.isDirectory()) walk(p, acc);
    else if (e.name.endsWith('.html')) acc.push(p);
  }
  return acc;
};

/** The public URL a built file is actually served at: dist/best/x.html -> /best/x */
const publicUrl = (file) => {
  const rel = file.replace(/^dist\//, '').replace(/\.html$/, '');
  return rel === 'index' ? `${SITE}/` : `${SITE}/${rel}`;
};

const pages = existsSync('dist') ? walk('dist') : [];
const canonicals = new Set();
let checked = 0;
let described = 0;
let socialSets = 0;        // pages carrying the full tag set
let ogImageChecks = 0;     // og:image URLs resolved to a file on disk
const cardFiles = new Set();
let titled = 0;            // indexable pages whose <title> entered the uniqueness check
const byTitle = new Map(); // title → pages carrying it
const byDesc = new Map();  // meta description → pages carrying it
const noindexed = new Set(); // public URLs whose page carries a robots noindex
const isNoindexHtml = (html) => /<meta name="robots" content="[^"]*noindex/i.test(html);

for (const file of pages) {
  const html = readFileSync(file, 'utf8');
  const canonical = (html.match(/<link rel="canonical" href="([^"]*)"/) || [])[1];
  const og = (html.match(/<meta property="og:url" content="([^"]*)"/) || [])[1];
  const want = publicUrl(file);

  if (!canonical) {
    failures.push(`${file}: no <link rel="canonical">`);
    continue;
  }
  checked++;
  canonicals.add(canonical);
  if (isNoindexHtml(html)) noindexed.add(want);

  // The three ways this has actually gone wrong, named separately so the message
  // says what to fix rather than just "mismatch".
  if (canonical.endsWith('.html')) {
    failures.push(`${file}: canonical points at a .html URL the host redirects — ${canonical}`);
  } else if (canonical !== `${SITE}/` && canonical.endsWith('/')) {
    failures.push(`${file}: canonical has a trailing slash but trailingSlash is 'never' — ${canonical}`);
  } else if (canonical !== want) {
    failures.push(`${file}: canonical is not self-referencing — says ${canonical}, page is served at ${want}`);
  }

  if (og && og !== canonical) {
    failures.push(`${file}: og:url (${og}) disagrees with canonical (${canonical})`);
  }

  const desc = (html.match(/<meta name="description" content="([^"]*)"/) || [])[1];
  if (desc) {
    described++;
    const n = decode(desc).length;
    if (n > DESC_WARN_AT) warnings.push(`${want} — meta description is ${n} chars`);
  }

  // Gate 4's "unique title and meta description", held across every indexable
  // page. A noindex page (the 404) is out of the index, so it cannot collide.
  if (!isNoindexHtml(html)) {
    const title = (html.match(/<title>([^<]*)<\/title>/) || [])[1];
    if (title) { titled++; (byTitle.get(decode(title)) ?? byTitle.set(decode(title), []).get(decode(title))).push(want); }
    else failures.push(`${file}: no <title>`);
    if (desc) (byDesc.get(decode(desc)) ?? byDesc.set(decode(desc), []).get(decode(desc))).push(want);
    else failures.push(`${file}: no meta description`);
  }

  // ---- the social card ----
  const missing = SOCIAL_TAGS.filter(([attr, key]) => !meta(html, attr, key)).map(([, key]) => key);
  if (missing.length) {
    failures.push(`${file}: social tags missing — ${missing.join(', ')}`);
  } else {
    socialSets++;
  }

  const ogType = meta(html, 'property', 'og:type');
  if (ogType && !OG_TYPES.has(ogType)) {
    failures.push(`${file}: og:type is "${ogType}" — expected one of ${[...OG_TYPES].join(', ')}`);
  }
  const card = meta(html, 'name', 'twitter:card');
  if (card && !TWITTER_CARDS.has(card)) {
    failures.push(`${file}: twitter:card is "${card}" — expected one of ${[...TWITTER_CARDS].join(', ')}`);
  }

  // The two image tags name one picture. They are emitted from one variable, so a
  // disagreement means somebody edited one of them by hand.
  const ogImage = meta(html, 'property', 'og:image');
  const twImage = meta(html, 'name', 'twitter:image');
  if (ogImage && twImage && ogImage !== twImage) {
    failures.push(`${file}: twitter:image (${twImage}) disagrees with og:image (${ogImage})`);
  }

  // og:image has to be absolute and has to be a real file. A crawler does not
  // resolve a relative src against the page, and it does not come back to re-check
  // a 404, so both of these are permanent once a link has been shared.
  if (ogImage) {
    if (!/^https?:\/\//.test(ogImage)) {
      failures.push(`${file}: og:image is not an absolute URL — ${ogImage}`);
    } else if (!ogImage.startsWith(`${SITE}/`)) {
      failures.push(`${file}: og:image is hosted off-site, so nothing here can prove it exists — ${ogImage}`);
    } else {
      const local = localFile(ogImage);
      if (!existsSync(local)) {
        failures.push(`${file}: og:image ${ogImage} is not in the build — no ${local}`);
      } else {
        ogImageChecks++;
        cardFiles.add(local);
        const size = imageSize(local);
        if (!size) {
          failures.push(`${file}: og:image ${local} is not a PNG or JPEG a card renderer will accept`);
        } else {
          if (size.w < MIN_CARD_PX || size.h < MIN_CARD_PX) {
            failures.push(`${file}: og:image ${local} is ${size.w}x${size.h} — under the ${MIN_CARD_PX}px floor X requires`);
          }
          // Declared dimensions are a promise about the file. A card renderer that
          // trusts them and finds something else reserves the wrong box.
          const dw = meta(html, 'property', 'og:image:width');
          const dh = meta(html, 'property', 'og:image:height');
          if (dw && dh && (Number(dw) !== size.w || Number(dh) !== size.h)) {
            failures.push(`${file}: og:image:width/height say ${dw}x${dh}, ${local} is ${size.w}x${size.h}`);
          }
        }
      }
    }
  }
}

// ---- sitemap must agree with the canonicals ----
const sitemapFile = existsSync('dist') && readdirSync('dist').find((f) => /^sitemap-\d+\.xml$/.test(f));
let locs = [];
if (sitemapFile) {
  const xml = readFileSync(`dist/${sitemapFile}`, 'utf8');
  locs = [...xml.matchAll(/<loc>([^<]*)<\/loc>/g)].map((m) => m[1]);
  for (const loc of locs) {
    if (loc.endsWith('.html')) failures.push(`sitemap lists a .html URL: ${loc}`);
  }
  // A sitemap URL that no page claims as its canonical is a URL we are asking Google
  // to index while telling it to prefer something else.
  const norm = (u) => (u === SITE ? `${SITE}/` : u);
  for (const loc of locs) {
    if (!canonicals.has(norm(loc))) failures.push(`sitemap lists ${loc}, but no page is canonical to it`);
    if (noindexed.has(norm(loc))) failures.push(`sitemap lists ${loc}, a page that tells Google not to index it`);
  }
  const inSitemap = new Set(locs.map(norm));
  for (const c of canonicals) {
    if (!inSitemap.has(c) && !NOT_IN_SITEMAP.has(c) && !noindexed.has(c)) failures.push(`${c} is a page canonical but is missing from the sitemap`);
  }
} else {
  failures.push('no dist/sitemap-N.xml — the sitemap integration did not run');
}

// ---- sitemap <lastmod>: the data's date, and only where a page is the data ----
// Product pages carry their record's `updated`; a brand hub, the newest `updated`
// in its lineup; a /best list, the newest among the cans it lists (which this
// script cannot re-filter, so it is held to the date the page itself prints and to
// being one of the records' stamps). Every other page must carry none: a build or
// git time on a page whose data did not change is the thing that teaches Google
// to ignore the field site-wide.
let lastmodChecks = 0;
let lastmodPages = 0;
if (sitemapFile) {
  const xml = readFileSync(`dist/${sitemapFile}`, 'utf8');
  const records = Object.fromEntries(
    readdirSync('src/content/products').filter((f) => f.endsWith('.json'))
      .map((f) => [f.replace(/\.json$/, ''), JSON.parse(readFileSync(`src/content/products/${f}`, 'utf8'))]),
  );
  const stamps = new Set(Object.values(records).map((r) => r.updated));
  const newest = (rs) => rs.map((r) => r.updated).sort().at(-1);
  const today = new Date().toISOString().slice(0, 10);
  for (const [, body] of xml.matchAll(/<url>([\s\S]*?)<\/url>/g)) {
    const loc = (body.match(/<loc>([^<]*)<\/loc>/) || [])[1];
    // @astrojs/sitemap writes the stamp as an ISO datetime at UTC midnight. Any
    // other time of day means something other than a record stamp got in.
    const rawLastmod = (body.match(/<lastmod>([^<]*)<\/lastmod>/) || [])[1] ?? null;
    const lastmod = rawLastmod?.replace(/T00:00:00\.000Z$/, '') ?? null;
    const path = loc.slice(SITE.length);
    let want; // undefined = must carry none; a string = must equal it; true = /best rule
    let m;
    if ((m = /^\/latte\/([^/]+)$/.exec(path))) want = records[m[1]]?.updated ?? `(no record ${m[1]})`;
    else if ((m = /^\/brands\/([^/]+)$/.exec(path))) want = newest(Object.values(records).filter((r) => r.brandSlug === m[1])) ?? `(no records for ${m[1]})`;
    else if (/^\/best\/[^/]+$/.test(path)) want = true;
    if (want === undefined) {
      if (lastmod) failures.push(`sitemap: ${loc} carries <lastmod>${lastmod}</lastmod> but is not a page built from can records`);
      continue;
    }
    lastmodPages++;
    if (!lastmod) { failures.push(`sitemap: ${loc} has no <lastmod>`); continue; }
    if (!/^\d{4}-\d{2}-\d{2}$/.test(lastmod)) { failures.push(`sitemap: ${loc} <lastmod>${lastmod}</lastmod> is not a bare YYYY-MM-DD record stamp`); continue; }
    if (lastmod > today) failures.push(`sitemap: ${loc} <lastmod> ${lastmod} is in the future`);
    if (want === true) {
      const html = readFileSync(`dist${path}.html`, 'utf8');
      const [y, mo, d] = lastmod.split('-');
      if (!stamps.has(lastmod)) failures.push(`sitemap: ${loc} <lastmod> ${lastmod} is no record's \`updated\` stamp`);
      if (!html.includes(`updated ${mo}-${d}-${y}`)) failures.push(`sitemap: ${loc} <lastmod> ${lastmod} does not match the "updated" date the page prints`);
    } else if (lastmod !== want) {
      failures.push(`sitemap: ${loc} <lastmod> ${lastmod}, but the records say ${want}`);
    }
    lastmodChecks++;
  }
  // Floor: every product, hub and list page. Far short of that means the <url>
  // parse above broke, not that the pages vanished.
  if (lastmodPages < Object.keys(records).length) {
    failures.push(`sitemap lastmod: inspected only ${lastmodPages} record-built pages for ${Object.keys(records).length} records — the parse is broken`);
  }
}

// ---- redirects: every target is a real page, no source is one ----
// public/_redirects is where retired URLs go to keep what they earned — the 71
// per-flavor /caffeine/<product> pages, renamed products. A 301 into a page that no
// longer builds is a chain into a 404, and Google drops both ends of it. A source
// that still builds as a page is the opposite mistake: a live page sent somewhere
// else, which nobody notices because the host applies the rule before the file.
let redirectRules = 0;
const redirectFrom = new Map(); // source path -> [target, status]
const builtPath = (p) => {
  const clean = p.replace(/\/$/, '').replace(/\.html$/, '');
  return clean === '' ? 'dist/index.html' : `dist${clean}.html`;
};
if (existsSync('public/_redirects')) {
  for (const raw of readFileSync('public/_redirects', 'utf8').split(/\r?\n/)) {
    const line = raw.trim();
    if (!line || line.startsWith('#')) continue;
    const [from, to, status] = line.split(/\s+/);
    redirectRules++;
    redirectFrom.set(from, [to, status]);
    if (!to || !/^30[12178]$/.test(status ?? '')) { failures.push(`_redirects: malformed rule "${line}"`); continue; }
    if (to.startsWith('/') && !existsSync(builtPath(to))) failures.push(`_redirects: ${from} points at ${to}, which does not build`);
    if (!from.endsWith('.html') && existsSync(builtPath(from)) && builtPath(from) !== builtPath(to)) {
      failures.push(`_redirects: ${from} is redirected away, but it still builds as a page`);
    }
  }
}

// ---- brand hubs: one per brand with two cans, and a 301 for every other ----
// hubBrandSlugs in src/lib/products.ts builds /brands/<slug> only for a brand we
// track two cans of, or one named in KEEP_ONE_CAN_HUBS. Every other brand's hub
// URL was folded into its can's page and must 301 there in all three spellings;
// a brand that gains a second can gets its hub back, and the rule above already
// fails the stale redirect that would hide it. Read from source, so the decision
// and the check cannot disagree.
let hubChecks = 0;
{
  const src = readFileSync('src/lib/products.ts', 'utf8');
  const keepBlock = (src.match(/KEEP_ONE_CAN_HUBS = new Map<string, string>\(\[([\s\S]*?)\]\);/) || [])[1];
  const min = +((src.match(/HUB_MIN_CANS = (\d+);/) || [])[1] ?? NaN);
  if (keepBlock == null || !Number.isFinite(min)) failures.push('brand hubs: could not read KEEP_ONE_CAN_HUBS or HUB_MIN_CANS from src/lib/products.ts');
  const keep = new Set([...(keepBlock ?? '').matchAll(/\[\s*'([^']+)'/g)].map((m) => m[1]));
  const bySlug = new Map();
  for (const f of readdirSync('src/content/products').filter((f) => f.endsWith('.json'))) {
    const r = JSON.parse(readFileSync(`src/content/products/${f}`, 'utf8'));
    bySlug.set(r.brandSlug, [...(bySlug.get(r.brandSlug) ?? []), f.replace(/\.json$/, '')]);
  }
  for (const k of keep) if (!bySlug.has(k)) failures.push(`brand hubs: KEEP_ONE_CAN_HUBS names ${k}, which no record carries`);
  for (const [slug, ids] of bySlug) {
    hubChecks++;
    const built = existsSync(`dist/brands/${slug}.html`);
    if (ids.length >= min || keep.has(slug)) {
      if (!built) failures.push(`brand hubs: ${slug} has ${ids.length} can(s) and should have a hub, but dist/brands/${slug}.html did not build`);
      continue;
    }
    if (built) failures.push(`brand hubs: ${slug} has one can and is not in KEEP_ONE_CAN_HUBS, but its hub still builds`);
    for (const suf of ['', '/', '.html']) {
      const r = redirectFrom.get(`/brands/${slug}${suf}`);
      if (!r || r[0] !== `/latte/${ids[0]}` || r[1] !== '301') {
        failures.push(`brand hubs: /brands/${slug}${suf} should 301 to /latte/${ids[0]}, its one can — ${r ? `it goes to ${r[0]} (${r[1]})` : 'no rule'}`);
      }
    }
  }
}

// ---- no page links to a URL that redirects ----
// A link into a 301 costs a hop and tells Google the site still points at the
// old address. When a page is folded, every link to it has to move as well.
let internalLinks = 0;
for (const file of pages) {
  const html = readFileSync(file, 'utf8');
  for (const [, href] of html.matchAll(/href="(\/[^"#?]*)/g)) {
    internalLinks++;
    if (redirectFrom.has(href)) failures.push(`${file.replace(/^dist\//, '')}: links to ${href}, which redirects to ${redirectFrom.get(href)[0]} — link the target`);
  }
}

// ---- every affiliate link says it is one ----
// An affiliate link is paid placement as far as a search engine is concerned, and
// Google asks for rel="sponsored" on it. buyRel in src/lib/products.ts decides the
// attribute, but buy links render from four places (product pages, compare pages,
// brand hubs, the /best rows and top picks through CheckPrice), and one written by
// hand with a bare rel="noopener" would look exactly like the rest on the page.
//
// An affiliate URL is any URL a record marks `affiliate: true`, plus any Amazon
// short link or tagged Amazon URL wherever it turns up: a link typed straight into
// a page never passes through a record. The floor is the records' own affiliate
// links, since each renders at least once on its product page; a scan that finds
// fewer has stopped seeing links, not stopped finding problems.
let affiliateAnchors = 0;
{
  const recordAffiliate = new Set();
  for (const f of readdirSync('src/content/products').filter((f) => f.endsWith('.json'))) {
    for (const l of JSON.parse(readFileSync(`src/content/products/${f}`, 'utf8')).buyLinks ?? []) {
      if (l.affiliate) recordAffiliate.add(l.url);
    }
  }
  const isAffiliate = (url) =>
    recordAffiliate.has(url) ||
    /^https?:\/\/(amzn\.to|link\.amazon)\//.test(url) ||
    (/^https?:\/\/(www\.)?amazon\.[a-z.]+\//.test(url) && /[?&]tag=/.test(url));
  const attr = (tag, name) => decode((tag.match(new RegExp(`\\s${name}="([^"]*)"`)) || [])[1] ?? '');
  for (const file of pages) {
    for (const [tag] of readFileSync(file, 'utf8').matchAll(/<a\s[^>]*>/g)) {
      const href = attr(tag, 'href');
      if (!isAffiliate(href)) continue;
      affiliateAnchors++;
      if (!attr(tag, 'rel').split(/\s+/).includes('sponsored')) {
        failures.push(`${file}: affiliate link ${href} has rel="${attr(tag, 'rel')}" — an affiliate link must carry rel="sponsored" (use buyRel)`);
      }
    }
  }
  if (pages.length > 0 && affiliateAnchors < recordAffiliate.size) {
    failures.push(
      `found only ${affiliateAnchors} affiliate links in dist/ for ${recordAffiliate.size} affiliate URLs in the records — ` +
      `each renders at least once on its product page, so the link selector is broken`,
    );
  }
}

// ---- the affiliate link is the solid button ----
// BuyLinks renders a can's links as one solid button and grey ones after it, and
// sorts the affiliate link first whatever order the record lists them in (63 of
// the 74 cans with one listed it second). Each row carries data-buy-for="<id>",
// because nine buy URLs are shared between cans and the links alone cannot say
// whose row it is. Held per row: the id is a record, every link is one of that
// record's own, and when the record has an affiliate link the first button is
// it. The floor is the cans with an affiliate link, each of which renders a row
// on its own product page.
let buyRows = 0;
{
  const recs = Object.fromEntries(
    readdirSync('src/content/products').filter((f) => f.endsWith('.json'))
      .map((f) => [f.replace(/\.json$/, ''), JSON.parse(readFileSync(`src/content/products/${f}`, 'utf8'))]),
  );
  const withAffiliate = Object.values(recs).filter((r) => (r.buyLinks ?? []).some((l) => l.affiliate)).length;
  for (const file of pages) {
    for (const m of readFileSync(file, 'utf8').matchAll(/<div class="buy"[^>]*data-buy-for="([^"]+)"[^>]*>([\s\S]*?)<\/div>/g)) {
      const [, id, row] = m;
      const rec = recs[id];
      buyRows++;
      if (!rec) { failures.push(`${file}: buy row for "${id}", which is no record`); continue; }
      const hrefs = [...row.matchAll(/<a\s[^>]*href="([^"]*)"/g)].map((x) => decode(x[1]));
      const own = new Set((rec.buyLinks ?? []).map((l) => l.url));
      for (const href of hrefs) {
        if (!own.has(href)) failures.push(`${file}: buy row for ${id} links to ${href}, which is not one of its buy links`);
      }
      const aff = (rec.buyLinks ?? []).find((l) => l.affiliate);
      if (aff && hrefs[0] !== aff.url) {
        failures.push(`${file}: ${id}'s solid buy button is ${hrefs[0]}, but the can has an affiliate link (${aff.url}) — the affiliate link goes first`);
      }
    }
  }
  if (pages.length > 0 && buyRows < withAffiliate) {
    failures.push(`found only ${buyRows} buy-button rows for ${withAffiliate} cans with an affiliate link — the data-buy-for selector no longer matches BuyLinks`);
  }
}

// ---- no two indexable pages share a title or a description ----
// Google shows the title as the result's headline, so two pages carrying the same
// one are two results nobody can tell apart, and on a site this templated that
// is the near-duplicate signal to avoid. It happened by clipping: three Death
// Wish cans were all "Death Wish Coffee…: Up to 120 mg Caffeine, 16 g Sugar"
// until fitName in src/lib/names.ts learned to drop the brand's generic words
// before the flavor.
for (const [what, map] of [['title', byTitle], ['meta description', byDesc]]) {
  for (const [value, at] of map) {
    if (at.length > 1) failures.push(`${at.length} pages share one ${what} "${value}": ${at.join(', ')}`);
  }
}

// ---- noindex: exactly the pages the rule names ----
// The rule lives in src/lib/products.ts (noindexCan, noindexHub): a product page
// with no caffeine figure and no photo of ours is noindex, and so is a brand hub
// whose every can is. Re-derived here from the records, and held both ways: a page
// the rule names that is still indexable is a thin page left in front of Google; a
// noindex on any other page silently drops one we want found. The 404 is the one
// noindex page outside the rule. The sitemap half is held above.
let noindexChecks = 0;
const noindexWanted = new Set([`${SITE}/404`]);
{
  const recs = readdirSync('src/content/products').filter((f) => f.endsWith('.json'))
    .map((f) => [f.replace(/\.json$/, ''), JSON.parse(readFileSync(`src/content/products/${f}`, 'utf8'))]);
  const thin = (r) => r.caffeineMg == null && !r.image;
  const byBrand = new Map();
  for (const [id, r] of recs) {
    if (thin(r)) noindexWanted.add(`${SITE}/latte/${id}`);
    (byBrand.get(r.brandSlug) ?? byBrand.set(r.brandSlug, []).get(r.brandSlug)).push(r);
  }
  for (const [slug, rs] of byBrand) {
    if (rs.every(thin) && existsSync(`dist/brands/${slug}.html`)) noindexWanted.add(`${SITE}/brands/${slug}`);
  }
  for (const file of pages) {
    const url = publicUrl(file);
    noindexChecks++;
    const want = noindexWanted.has(url), has = noindexed.has(url);
    if (want && !has) failures.push(`${url} has no caffeine figure and no photo (or is a hub of only such cans) but is indexable — it should carry noindex`);
    if (!want && has) failures.push(`${url} carries noindex, but the rule (no caffeine figure and no photo) does not name it`);
  }
  for (const url of noindexWanted) {
    if (!pages.some((f) => publicUrl(f) === url)) failures.push(`noindex rule names ${url}, but it did not build — every can keeps its page`);
  }
}

// ---- the zero-coverage guard ----
// A checker that inspected nothing must never report success.
for (const [what, n] of [['pages in dist/', pages.length], ['canonical tags', checked], ['sitemap URLs', locs.length], ['redirect rules', redirectRules], ['brands checked for a hub or a 301', hubChecks], ['internal links', internalLinks], ['pages held to the noindex rule', noindexChecks]]) {
  if (n === 0) failures.push(`checked nothing: 0 ${what} — the check itself is broken, not the output`);
}
// Floors near what is inspected, not 1: 34 brands today, and every page carries a
// header and footer full of internal links.
if (pages.length > 0 && hubChecks < 30) failures.push(`brand hubs: checked ${hubChecks} brands, under the floor of 30 — the record scan broke`);
if (pages.length > 0 && internalLinks < pages.length * 10) failures.push(`internal links: parsed ${internalLinks} across ${pages.length} pages, under ten a page — the href scan broke`);
// The social group's floor is the page count, not 1. Every page emits its card from
// one layout, so anything short of "all of them" means the selectors above stopped
// matching what Base.astro renders — the same near-blindness that let a group in
// check-claims.mjs fall from 45 claims to 6 and still report a pass.
if (pages.length > 0) {
  if (socialSets < pages.length) {
    failures.push(
      `only ${socialSets} of ${pages.length} pages parsed a full social tag set — ` +
      `if the pages are fine, this checker's meta selectors are broken`,
    );
  }
  // Every page but the noindex 404 is held to a unique title. Anything well short
  // of that means the <title> selector stopped matching, not that titles vanished.
  if (titled < pages.length - noindexed.size) {
    failures.push(`only ${titled} of ${pages.length} pages entered the title uniqueness check — the selector is broken`);
  }
  if (ogImageChecks < pages.length) {
    failures.push(
      `resolved only ${ogImageChecks} og:image URLs to files across ${pages.length} pages — ` +
      `every page is supposed to name one`,
    );
  }
}

if (failures.length) {
  console.error(`\n  URL check FAILED — ${failures.length} problem(s):\n`);
  for (const f of failures.slice(0, 25)) console.error('   • ' + f);
  if (failures.length > 25) console.error(`   … and ${failures.length - 25} more`);
  console.error('');
  process.exit(1);
}

if (warnings.length) {
  console.warn(`
  ${warnings.length} of ${described} meta descriptions exceed ${DESC_WARN_AT} characters (warning only):
`);
  for (const w of warnings.slice(0, 15)) console.warn('   ! ' + w);
  if (warnings.length > 15) console.warn(`   … and ${warnings.length - 15} more`);
  console.warn('');
}

console.log(
  `  URLs OK — ${checked} canonicals are extensionless, self-referencing and match og:url; ` +
  `${locs.length} sitemap URLs agree with them. ` +
  `${socialSets} pages carry a complete Open Graph + X card set, and their ${ogImageChecks} og:image URLs ` +
  `all resolve to one of ${cardFiles.size} real image file(s) in dist/. ` +
  `${lastmodChecks} sitemap <lastmod> dates match their records; every other URL carries none. ` +
  `${redirectRules} redirect rules all land on a page that builds. ` +
  `${hubChecks} brands each have a hub or a 301 to their one can, and none of ${internalLinks} internal links points at a redirect. ` +
  `${affiliateAnchors} affiliate links all carry rel="sponsored". ` +
  `${buyRows} buy-button rows lead with the can's affiliate link where it has one. ` +
  `${noindexed.size} pages carry noindex, exactly the ${noindexWanted.size} the rule names (the 404 among them), and none is in the sitemap. ` +
  `${titled} indexable pages carry unique titles and descriptions.` +
  (warnings.length ? ` ${warnings.length} long meta description(s) — see above.` : ` All ${described} meta descriptions within ${DESC_WARN_AT} chars.`)
);
