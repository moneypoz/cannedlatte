// Cross-checks the numeric claims in generated prose against the tables rendered
// on the same page. Runs as `postbuild`, over dist/.
//
// The cardinal rule here: a verifier that parses zero claims MUST fail. An earlier
// ad-hoc version of this check silently matched nothing (its selectors predated
// Astro's data-astro-cid attributes) and reported "0 mismatches", which read as a
// pass. Every group below therefore declares a minimum it expects to inspect.
import { readdirSync, readFileSync, existsSync } from 'node:fs';

const failures = [];
let totalClaims = 0;
let bestSortChecks = 0;   // /best tables whose marked column was held to the list's sort

const text = (s) => s.replace(/<[^>]+>/g, '').replace(/&#39;/g, "'").replace(/&amp;/g, '&').replace(/\s+/g, ' ').trim();
const num = (s) => parseFloat(String(s).replace('$', ''));

/** Read a two-column spec row, tolerating Astro's data-astro-cid attributes.
 *  The cells carry inline markup now — an unverified figure trails a <sup> marker —
 *  so each value is captured non-greedily and stripped, rather than matched as a run
 *  of non-'<' characters. That earlier [^<]* silently cut this group from 45 claims
 *  to 6 the moment the marker was added, which is why the minimum for this group is
 *  now the real expected count instead of 1. */
const rowVal = (html, label) => {
  for (const m of html.matchAll(/<tr[^>]*>([\s\S]*?)<\/tr>/g)) {
    const c = [...m[1].matchAll(/<t[hd][^>]*>([\s\S]*?)<\/t[hd]>/g)].map((x) => text(x[1]));
    if (c.length === 3 && c[0] === label) return [c[1], c[2]];
  }
  return null;
};

/* ======================================================================
 * Shared source of truth for the two groups below.
 *
 * Both re-derive what a page *should* say from the product JSONs and from
 * src/lib/products.ts, never from the rendered page alone. A check that read only
 * dist/ would pass the moment a template stopped emitting the thing being checked,
 * which is the failure mode this whole file exists to prevent.
 * ==================================================================== */
const SRC = existsSync('src/lib/products.ts') ? readFileSync('src/lib/products.ts', 'utf8') : '';

const PRODUCTS = existsSync('src/content/products')
  ? Object.fromEntries(
      readdirSync('src/content/products')
        .filter((f) => f.endsWith('.json'))
        .map((f) => [f.replace(/\.json$/, ''), JSON.parse(readFileSync(`src/content/products/${f}`, 'utf8'))]),
    )
  : {};

const COMPARE_PAIRS = [
  ...((SRC.match(/comparePairs[^=]*=\s*\[([\s\S]*?)\n\];/) || [])[1] ?? '').matchAll(/\['([^']+)',\s*'([^']+)'\]/g),
].map((m) => [m[1], m[2]]);

/** Each ranking's headline config, or null where the list crowns no single figure
 *  (dairy-free, oat milk). Read from source because whether a /best title is
 *  allowed to carry a superlative is a decision made there, and the rendered page
 *  does not reveal it. */
/** Each list's sortField, read from the same source entries (it is the last key). */
const BEST_SORT = {};
const BEST_CONFIG = (() => {
  const arr = (SRC.match(/export const bestPages: BestPage\[\] = \[([\s\S]*?)\n\];/) || [])[1] ?? '';
  const out = {};
  for (const m of arr.matchAll(/slug:\s*'([^']+)',([\s\S]*?)sortField:\s*'(\w+)'/g)) {
    const h = m[2].match(/headline:\s*\{\s*field:\s*'(\w+)',\s*lowerWins:\s*(true|false)/);
    out[m[1]] = h ? { field: h[1], lowerWins: h[2] === 'true' } : null;
    BEST_SORT[m[1]] = m[3];
  }
  return out;
})();

/* ---- how a caffeine figure must be written --------------------------------
 * A deliberate second implementation of caffeineFigure() from src/lib/titles.ts,
 * derived from the product JSONs rather than imported. If the site's own helper
 * were reused, a bug inside it would render wrong and verify wrong at once. The
 * rule it enforces: a qualified figure — a range midpoint or a published ceiling —
 * is never printed bare, anywhere on the site. "120 mg" where the label says
 * "up to 120 mg" is a claim the brand never made. */
const basisOf = (d) => d.caffeineBasis ?? 'exact';
const isQualified = (d) => basisOf(d) !== 'exact';

/* ---- where a caffeine figure came from, re-derived ----------------------------
 * A second implementation of caffeineChecked/caffeineCrownable from titles.ts, for
 * the same reason as valueFor below. `verified` covers a record's panel; a
 * label-verified record can still hold a brand's caffeine number when its label
 * prints none, and `caffeineSource: 'brand'` says so. */
const caffeineChecked = (d) => !!d && d.caffeineMg != null && d.verified === true && d.caffeineSource !== 'brand';
/** The only figure a superlative may rest on: read off a can, and exact. */
const caffeineCrownable = (d) => caffeineChecked(d) && !isQualified(d);
/** Why a figure may not be crowned, in the words a failure message needs. */
const whyNotCrownable = (d) =>
  !d ? 'no such record'
    : !d.verified ? 'the record is unverified'
      : d.caffeineSource === 'brand' ? 'its caffeine figure is brand-published (caffeineSource: brand)'
        : isQualified(d) ? `its figure is a ${basisOf(d)}, not an exact number`
          : 'it has no caffeine figure';

/** "230" | "40–50" | "up to 120" | null */
const valueFor = (id) => {
  const d = PRODUCTS[id];
  if (!d || d.caffeineMg == null) return null;
  const b = basisOf(d);
  if (b === 'range') {
    if (d.caffeineMinMg == null || d.caffeineMaxMg == null) return null;
    return `${d.caffeineMinMg}–${d.caffeineMaxMg}`;
  }
  if (b === 'ceiling') return `up to ${d.caffeineMg}`;
  return String(d.caffeineMg);
};
/** "230 mg" | "40–50 mg" | "up to 120 mg" | "—" */
const figureFor = (id) => {
  const v = valueFor(id);
  return v == null ? '—' : `${v} mg`;
};
const cap = (s) => s.charAt(0).toUpperCase() + s.slice(1);
/** Every id whose figure carries a qualifier, for the "never bare" sweep. */
const QUALIFIED = Object.keys(PRODUCTS).filter((id) => PRODUCTS[id].caffeineMg != null && isQualified(PRODUCTS[id]));

// ---- compare pages: every delta in the opener must match its own spec table ----
const COMPARE_TESTS = [
  [/(\d+) mg more/g, 'Caffeine'],
  [/(\d+) g less sugar|has (\d+) g less\b/g, 'Sugar'],
  [/(\d+) g more protein|has (\d+) g more\b/g, 'Protein'],
  [/\$([0-9.]+) less per can/g, 'Price per can'],
];
let compareClaims = 0, comparePages = 0;
if (existsSync('dist/compare')) {
  for (const f of readdirSync('dist/compare')) {
    const h = readFileSync('dist/compare/' + f, 'utf8');
    const lede = text((h.match(/<p class="lede"[^>]*>([\s\S]*?)<\/p>/) || [])[1] || '');
    if (!lede) continue;
    comparePages++;
    // The opener's deltas are arithmetic on caffeineMg, which for a qualified can is
    // its midpoint or ceiling — while the Caffeine cell beside it now prints the
    // published shape ("250–260 mg"). So the caffeine delta is checked against the
    // records, not the cell; every other row still reads straight off the table.
    const pair = COMPARE_PAIRS.find(([a, b]) => `${a}-vs-${b}.html` === f);
    for (const [re, label] of COMPARE_TESTS) {
      const r = rowVal(h, label);
      if (!r) continue;
      const qualified = label === 'Caffeine' && pair && pair.some((id) => PRODUCTS[id] && isQualified(PRODUCTS[id]));
      const x = qualified ? PRODUCTS[pair[0]].caffeineMg : num(r[0]);
      const y = qualified ? PRODUCTS[pair[1]].caffeineMg : num(r[1]);
      if (x == null || y == null || Number.isNaN(x) || Number.isNaN(y)) continue;
      for (const m of lede.matchAll(re)) {
        const claimed = parseFloat(m[1] || m[2]);
        compareClaims++;
        if (Math.abs(Math.abs(x - y) - claimed) > 0.011) {
          failures.push(`${f}: opener claims ${claimed} for ${label}, table shows ${x} / ${y}`);
        }
      }
    }
  }
}

// Brand-level caffeine guides are a section of their brand hub (#caffeine) since
// December 2026, when /caffeine/la-colombe was folded into /brands/la-colombe. The
// section is found by data-guide="<slug>" and its table by this marker.
const GUIDE_MARK = 'data-claims="brand-caffeine"';

// Which guides are supposed to exist, read out of src/lib/products.ts the same way
// check-data.mjs reads it. Discovering them from dist/ alone would mean a page that
// stopped emitting GUIDE_MARK — a renamed attribute, a table moved into a component
// — quietly dropped out of this check and reported a pass, which is the exact
// failure this file exists to prevent.
const EXPECTED_GUIDES = existsSync('src/lib/products.ts')
  ? [
      ...(
        (readFileSync('src/lib/products.ts', 'utf8').match(/brandCaffeineGuides[^=]*=\s*\{([\s\S]*?)\n\};/) || [])[1] ?? ''
      ).matchAll(/slug:\s*'([^']+)'/g),
    ].map((m) => m[1])
  : [];

// ---- dist/caffeine/ must be empty: every page that lived there was folded ----
// The per-flavor /caffeine/<product> pages went into /latte/<id> (October 2026) and
// the La Colombe guide into its hub (December 2026), all 301'd in public/_redirects.
if (existsSync('dist/caffeine')) {
  for (const f of readdirSync('dist/caffeine')) {
    failures.push(`caffeine/${f}: a page under /caffeine/ — every one was folded into /latte/<id> or a brand hub`);
  }
}
// Each registered guide's section, cut out of its hub. Its FAQs are the hub's
// "Questions" entries marked data-guide-faq, read from the whole page.
const guideSection = (h, slug) =>
  (h.match(new RegExp(`<section[^>]*data-guide="${slug}"[^>]*>([\\s\\S]*?)<\\/section>`)) || [])[1] ?? null;
const guideFiles = [];
for (const slug of EXPECTED_GUIDES) {
  const path = `dist/brands/${slug}.html`;
  if (!existsSync(path)) continue; // reported below
  const page = readFileSync(path, 'utf8');
  const sec = guideSection(page, slug);
  if (sec != null && sec.includes(GUIDE_MARK)) guideFiles.push({ path, slug, sec, page });
}

// ---- product pages: the "Caffeine in context" section --------------------------
// What the retired /caffeine/<product> pages carried, now on /latte/<id>. Every
// number in it is computed, so the way it goes wrong is a template bug: the stated
// figure losing its qualifier, a per-ounce rounding change, a rank sorted on the
// wrong field or counted over the wrong set. Each is re-derived here from the
// records rather than from the page, and the section must appear exactly where a
// figure exists: on every can with caffeineMg and on no can without one.
const SECTION_MARK = 'data-claims="product-caffeine"';
const withCaffeine = Object.entries(PRODUCTS).filter(([, d]) => d.caffeineMg != null);
let caffeineClaims = 0, caffeinePages = 0;
for (const [id, d] of Object.entries(PRODUCTS)) {
  const path = `dist/latte/${id}.html`;
  if (!existsSync(path)) continue;
  const h = readFileSync(path, 'utf8');
  const sec = h.match(new RegExp(`<section[^>]*${SECTION_MARK}[^>]*>([\\s\\S]*?)<\\/section>`));
  if (d.caffeineMg == null) {
    if (sec) failures.push(`latte/${id}: a caffeine section on a can with no published figure`);
    continue;
  }
  if (!sec) { failures.push(`latte/${id}: has a caffeine figure but no "Caffeine in context" section`); continue; }
  caffeinePages++;
  const body = text(sec[1]);
  const want = figureFor(id);

  // The stated figure, in whichever shape the source published: "about 230 mg",
  // "40–50 mg", "up to 120 mg".
  caffeineClaims++;
  // A brand-published figure trails its * (see <Caffeine>); the marker itself is
  // held by the sourcing-mark group below, so here it is only stepped over.
  const claim = body.match(/has (?:about )?((?:up to )?\d+(?:\.\d+)?(?:–\d+(?:\.\d+)?)? mg)\*? of caffeine per can/);
  if (!claim) failures.push(`latte/${id}: caffeine section states no figure in the "has N mg of caffeine per can" form`);
  else if (claim[1] !== want) failures.push(`latte/${id}: caffeine section says ${claim[1]}, the record publishes ${want}`);

  if (d.sizeOz) {
    caffeineClaims++;
    const oz = sec[1].match(/data-per-oz[^>]*>([^<]*)</);
    const wantOz = +(d.caffeineMg / d.sizeOz).toFixed(1);
    if (!oz) failures.push(`latte/${id}: caffeine section is missing its per-ounce figure`);
    else if (parseFloat(oz[1]) !== wantOz) failures.push(`latte/${id}: caffeine section says ${oz[1]} mg per ounce, the record works out to ${wantOz}`);
  }

  // Competition ranking: cans that share a figure share the place, and the page
  // names the tie. This used to accept any place inside the tied band, which is
  // how two 255 mg cans rendered as "#1" and "#2" and passed.
  caffeineClaims += 3;
  const rank = sec[1].match(/data-rank[^>]*>#(\d+)</);
  const of = sec[1].match(/data-of[^>]*>(\d+)</);
  const tiedEl = sec[1].match(/data-tied[^>]*>(\d+)</);
  const first = withCaffeine.filter(([, x]) => x.caffeineMg > d.caffeineMg).length + 1;
  const tied = withCaffeine.filter(([x, v]) => x !== id && v.caffeineMg === d.caffeineMg).length;
  if (!rank) failures.push(`latte/${id}: caffeine section is missing its rank`);
  else if (+rank[1] !== first) {
    failures.push(`latte/${id}: ranks itself #${rank[1]}, but at ${d.caffeineMg} mg it sits #${first}${tied ? `, tied with ${tied}` : ''}`);
  }
  if ((tiedEl ? +tiedEl[1] : 0) !== tied) {
    failures.push(`latte/${id}: says it is tied with ${tiedEl ? tiedEl[1] : 'no'} other can(s), but ${tied} other record(s) carry ${d.caffeineMg} mg`);
  }
  if (!of) failures.push(`latte/${id}: caffeine section is missing the count it ranks against`);
  else if (+of[1] !== withCaffeine.length) failures.push(`latte/${id}: ranks against ${of[1]} cans, but ${withCaffeine.length} records carry a figure`);

  // A qualified can's bare number may appear only where it is named as the
  // midpoint or ceiling it is. A figure stated after a link to another can is that
  // can's figure, not this one's — the "closest from other brands" line routinely
  // lands on a can whose exact figure equals this one's midpoint — so those are
  // cut out first, the same attribution rule the prose group uses.
  if (isQualified(d)) {
    const own = sec[1].replace(/<a href="\/latte\/[^"]*"[^>]*>[\s\S]*?<\/a>\s*at\s*[^,.<]*/g, '');
    const rest = text(own).replace(want, '');
    const bare = new RegExp(`(?<![–\\d])${d.caffeineMg} mg(?! (?:midpoint|ceiling))`);
    if (bare.test(rest)) {
      failures.push(`latte/${id}: caffeine section states the bare ${d.caffeineMg} mg without calling it a ${basisOf(d) === 'range' ? 'midpoint' : 'ceiling'}`);
    }
  }
}

// ---- brand caffeine guides: the opening range, the per-ounce column and every
// FAQ answer must agree with the table on the same page ----
//
// These pages contain no hand-typed numbers at all — everything is computed from
// the product JSONs — so the way they go wrong is a template bug rather than a
// typo: a sort that stops matching the prose around it, a rounding change in the
// per-ounce column, an FAQ pointed at the wrong product id. Each of those shows up
// as prose disagreeing with the table beside it, which is what this compares.
const cells = (row) => [...row.matchAll(/<t[hd][^>]*>([\s\S]*?)<\/t[hd]>/g)].map((m) => text(m[1]));
let guideClaims = 0, guidePages = 0;

for (const { path, sec: h, page } of guideFiles) {
  const f = `${path.replace(/^dist\//, '')}#caffeine`;
  guidePages++;

  const table = h.match(new RegExp(`<table[^>]*${GUIDE_MARK}[^>]*>([\\s\\S]*?)<\\/table>`));
  if (!table) { failures.push(`${f}: marked a brand caffeine guide but has no ${GUIDE_MARK} table`); continue; }
  const tbody = (table[1].match(/<tbody[^>]*>([\s\S]*?)<\/tbody>/) || [])[1] || '';
  const rows = [...tbody.matchAll(/<tr[^>]*>([\s\S]*?)<\/tr>/g)]
    .map((m) => cells(m[1]))
    .filter((c) => c.length >= 4)
    // The flavor cell carries an "unverified" pill for rows still sourced from the
    // brand rather than a label; the pill is not part of the product's name.
    .map(([name, mg, size, perOz]) => ({
      name: name.replace(/\s*unverified$/, '').trim(),
      mg: num(mg), size: num(size), perOz: num(perOz),
    }))
    .filter((r) => !Number.isNaN(r.mg));
  if (!rows.length) { failures.push(`${f}: parsed 0 rows out of the ${GUIDE_MARK} table`); continue; }

  // (a) the per-ounce column is arithmetic on the other two, so recompute it
  for (const r of rows) {
    if (Number.isNaN(r.size) || Number.isNaN(r.perOz)) continue;
    guideClaims++;
    const want = Math.round((r.mg / r.size) * 10) / 10;
    if (Math.abs(want - r.perOz) > 0.051) {
      failures.push(`${f}: ${r.name} shows ${r.perOz} mg/oz, but ${r.mg} mg over ${r.size} oz is ${want}`);
    }
  }

  // (b) the direct answer names the mildest and the strongest can, with figures
  const lede = text((h.match(/<p class="guide-answer"[^>]*>([\s\S]*?)<\/p>/) || [])[1] || '');
  const range = lede.match(/range from (\d+) mg \(([^)]+)\) to (\d+) mg \(([^)]+)\)/);
  if (!range) {
    failures.push(`${f}: the opening answer states no "from N mg (can) to N mg (can)" range`);
  } else {
    const lo = rows.reduce((a, b) => (b.mg < a.mg ? b : a));
    const hi = rows.reduce((a, b) => (b.mg > a.mg ? b : a));
    for (const [claimMg, claimName, row, which] of [
      [parseFloat(range[1]), range[2], lo, 'low'],
      [parseFloat(range[3]), range[4], hi, 'high'],
    ]) {
      guideClaims++;
      if (claimMg !== row.mg || claimName !== row.name) {
        failures.push(`${f}: opener's ${which} end says ${claimMg} mg (${claimName}), the table's is ${row.mg} mg (${row.name})`);
      }
    }
  }

  // (c) every FAQ answer's leading figure, its can size and its per-ounce value
  const faqs = [...page.matchAll(/<h3[^>]*data-guide-faq[^>]*>([\s\S]*?)<\/h3>\s*<p[^>]*>([\s\S]*?)<\/p>/g)]
    .map((m) => ({ q: text(m[1]), a: text(m[2]) }));
  if (!faqs.length) failures.push(`${f}: no FAQ question/answer pairs found`);
  // Longest name first, so "Oatmilk Vanilla Draft Latte" is never resolved to the
  // "Vanilla Draft Latte" whose name it contains.
  const longestFirst = [...rows].sort((a, b) => b.name.length - a.name.length);
  // Every can named in a string, matched longest-first and blanked out as it goes
  // so a longer name cannot be double-counted as the shorter one inside it.
  // Returned in the order they appear: the first is the one the answer must open on.
  const named = (s) => {
    let hay = s;
    const hits = [];
    for (const r of longestFirst) {
      const at = hay.indexOf(r.name);
      if (at === -1) continue;
      hits.push({ r, at });
      hay = hay.split(r.name).join(' '.repeat(r.name.length));
    }
    return hits.sort((x, y) => x.at - y.at).map((h) => h.r);
  };

  // The lookbehind stops "17.2 mg per ounce" reading as "2 mg"; the lookahead keeps
  // per-ounce figures out of the per-can set.
  const PER_CAN_MG = /(?<![\d.])(\d+(?:\.\d+)?) mg(?! per ounce)/g;
  const PER_OZ_MG = /(?<![\d.])(\d+(?:\.\d+)?) mg per ounce/g;
  const CAN_SIZE = /per (\d+(?:\.\d+)?) oz can/g;

  for (const { q, a } of faqs) {
    const inQ = named(q);
    const inA = named(a);
    const involved = [...new Set([...inQ, ...inA])];
    if (!involved.length) { failures.push(`${f}: FAQ "${q}" names no can that is in the table`); continue; }

    const perCan = [...a.matchAll(PER_CAN_MG)].map((m) => parseFloat(m[1]));
    if (!perCan.length) { failures.push(`${f}: FAQ "${q}" is answered without a milligram figure`); continue; }

    // (i) the answer opens on the figure for the can the question asked about.
    // This is the "first sentence is the number" rule, enforced rather than trusted.
    const primary = inQ[0] ?? inA[0];
    guideClaims++;
    if (perCan[0] !== primary.mg) {
      failures.push(`${f}: FAQ "${q}" opens on ${perCan[0]} mg, table says ${primary.mg} mg for ${primary.name}`);
    }

    // (ii) every can the answer names has its own figure stated somewhere in it.
    // An answer covering two SKUs has to carry both numbers, not just the first.
    for (const r of involved) {
      guideClaims++;
      if (!perCan.includes(r.mg)) {
        failures.push(`${f}: FAQ "${q}" names ${r.name} but never states its ${r.mg} mg`);
      }
    }

    // (iii) each can size and per-ounce figure belongs to one of the cans named.
    const sizes = involved.map((r) => r.size).filter((v) => !Number.isNaN(v));
    for (const m of a.matchAll(CAN_SIZE)) {
      guideClaims++;
      if (!sizes.includes(parseFloat(m[1]))) {
        failures.push(`${f}: FAQ "${q}" says a ${m[1]} oz can, matching none of ${involved.map((r) => `${r.name} at ${r.size} oz`).join('; ')}`);
      }
    }
    const ozs = involved.map((r) => r.perOz).filter((v) => !Number.isNaN(v));
    for (const m of a.matchAll(PER_OZ_MG)) {
      guideClaims++;
      const v = parseFloat(m[1]);
      if (!ozs.some((x) => Math.abs(x - v) <= 0.051)) {
        failures.push(`${f}: FAQ "${q}" says ${m[1]} mg per ounce, matching none of ${involved.map((r) => `${r.name} at ${r.perOz}`).join('; ')}`);
      }
    }
  }
}

// Every declared guide must have built, and must still be carrying the marker that
// puts it through the block above.
for (const slug of EXPECTED_GUIDES) {
  const path = `dist/brands/${slug}.html`;
  if (!existsSync(path)) {
    failures.push(`brand caffeine guide "${slug}": its hub ${path} did not build`);
  } else if (!guideFiles.some((g) => g.path === path)) {
    failures.push(`${path} built without its data-guide="${slug}" section and ${GUIDE_MARK} table, so none of the guide's numbers were checked`);
  }
}

const rawCells = (row) => [...row.matchAll(/<t[hd][^>]*>([\s\S]*?)<\/t[hd]>/g)].map((m) => m[1]);
const bodyRows = (h) => {
  const tb = h.match(/<tbody[^>]*>([\s\S]*?)<\/tbody>/);
  return tb ? [...tb[1].matchAll(/<tr[^>]*>([\s\S]*?)<\/tr>/g)].map((m) => m[1]) : [];
};

/* ---- compare pages: sourcing disclosure -------------------------------------
 * A /compare title is allowed to restate a can's figure ("230 vs 255 mg") only
 * because the table below discloses where each figure came from. That makes the
 * marker load-bearing rather than decorative: if it stops rendering, the titles
 * above it silently become undisclosed claims. So every figure belonging to a
 * verified:false record must carry the marker — and, the other direction, no
 * figure from a label-checked record may wear it. */
const MARK = 'class="unv"';
let discloseClaims = 0, disclosePages = 0;
for (const [a, b] of COMPARE_PAIRS) {
  const A = PRODUCTS[a], B = PRODUCTS[b];
  if (!A || !B) continue;
  const path = `dist/compare/${a}-vs-${b}.html`;
  if (!existsSync(path)) { failures.push(`compare page ${a}-vs-${b} did not build — ${path} is missing`); continue; }
  const h = readFileSync(path, 'utf8');
  disclosePages++;
  const rows = bodyRows(h);
  if (!rows.length) { failures.push(`${a}-vs-${b}: parsed 0 spec rows, so no figure was checked for disclosure`); continue; }

  let expected = 0;
  for (const row of rows) {
    const c = rawCells(row);
    if (c.length < 3) continue;
    const label = text(c[0]);
    for (const [i, rec, who] of [[1, A, a], [2, B, b]]) {
      const val = text(c[i]);
      const marked = c[i].includes(MARK);
      // "Oat", "Yes" and "Shelf-stable" are specs but not figures; "—" is unpublished.
      if (!/\d/.test(val)) {
        if (marked) failures.push(`${a}-vs-${b}: "${label}" marks ${who}'s non-figure cell "${val}"`);
        continue;
      }
      discloseClaims++;
      // The caffeine rows (the figure and the per-ounce one derived from it) take
      // their sourcing from the caffeine figure; every other row from the record.
      const fromBrand = label.startsWith('Caffeine') ? !caffeineChecked(rec) : !rec.verified;
      if (fromBrand) {
        expected++;
        if (!marked) failures.push(`${a}-vs-${b}: "${label}" shows ${who}'s brand-published ${val} with no sourcing marker`);
      } else if (marked) {
        failures.push(`${a}-vs-${b}: "${label}" marks ${who}'s ${val} as brand-published, but it was read off the label`);
      }
    }
  }

  const note = /class="tablenote"/.test(h);
  discloseClaims++;
  if (expected > 0 && !note) failures.push(`${a}-vs-${b}: ${expected} marked figure(s) but no footnote saying what the marker means`);
  if (expected === 0 && note) failures.push(`${a}-vs-${b}: carries the marker footnote but marks nothing`);
}

/* ---- titles: every number in a <title> must match that page's own data -------
 * Titles are the one piece of copy nobody re-reads after shipping, and they render
 * into <head> where looking at the page will never reveal a stale one. Every figure
 * in them is computed at build time from the same records the table renders, so
 * this re-derives each and fails when the two drift apart. */
const SUFFIX = ' · Canned Latte';
const titleOf = (h) => {
  const raw = (h.match(/<title>([\s\S]*?)<\/title>/) || [])[1];
  if (raw == null) return null;
  const t = text(raw);
  return t.endsWith(SUFFIX) ? t.slice(0, -SUFFIX.length) : t;
};
/** The stat cards on a product page, as displayed value + label. */
const statCards = (h) =>
  [...h.matchAll(/<div class="stat-card"[^>]*>\s*<div class="n"[^>]*>([\s\S]*?)<\/div>\s*<div class="l"[^>]*>([\s\S]*?)<\/div>/g)]
    .map((m) => ({ v: text(m[1]), l: text(m[2]) }));

let titleClaims = 0;
const titlePages = { latte: 0, brands: 0, best: 0, compare: 0, table: 0 };

// (a) /latte/<product> — "<name>: N mg Caffeine, N g Sugar", each part present
// only where the record publishes it. Checked in both directions, so a title can
// neither state a figure the page lacks nor drop one the page shows.
for (const f of existsSync('dist/latte') ? readdirSync('dist/latte') : []) {
  const h = readFileSync('dist/latte/' + f, 'utf8');
  const t = titleOf(h);
  if (t == null) { failures.push(`latte/${f}: no <title>`); continue; }
  titlePages.latte++;
  const cards = statCards(h);
  const card = (name) => cards.find((c) => c.l === name || c.l.startsWith(name + ' '));

  // The caffeine half of a product title is checked against the figure the record
  // publishes, in whatever shape that is — so a qualified can cannot be titled with
  // its bare midpoint or ceiling here any more than on its caffeine page.
  const id = f.replace(/\.html$/, '');
  const rec = PRODUCTS[id] ?? {};
  if (rec.caffeineMg != null) {
    titleClaims++;
    const want = figureFor(id);
    const stated = t.match(/((?:[Uu]p to )?\d+(?:\.\d+)?(?:–\d+(?:\.\d+)?)?) mg Caffeine/);
    if (!stated) {
      failures.push(`latte/${f}: the record publishes ${want} but the title states no caffeine figure`);
    } else if (`${stated[1]} mg`.toLowerCase() !== want.toLowerCase()) {
      failures.push(
        `latte/${f}: the record publishes "${want}", but the title states "${stated[1]} mg Caffeine"` +
        (isQualified(rec) && stated[1] === String(rec.caffeineMg)
          ? ` — the bare ${basisOf(rec) === 'range' ? 'midpoint' : 'ceiling value'}`
          : ''),
      );
    }
  }

  for (const [re, label, unit] of [
    [/(\d+(?:\.\d+)?) g Sugar/, 'sugar', 'g'],
  ]) {
    const inTitle = t.match(re);
    const c = card(label);
    const shown = c ? parseFloat(c.v) : NaN;
    const published = c != null && !Number.isNaN(shown);
    if (inTitle) {
      titleClaims++;
      if (!published) failures.push(`latte/${f}: title states ${inTitle[1]} ${unit} of ${label}, but that stat card shows "${c ? c.v : 'nothing'}"`);
      else if (parseFloat(inTitle[1]) !== shown) failures.push(`latte/${f}: title says ${inTitle[1]} ${unit} ${label}, stat card shows ${c.v}`);
    } else if (published) {
      titleClaims++;
      failures.push(`latte/${f}: page publishes ${c.v} of ${label} but the title omits it`);
    }
  }
}

// (b) /brands/<brand> — "All N Compared", or "Full Specs" for a one-can lineup
for (const f of existsSync('dist/brands') ? readdirSync('dist/brands') : []) {
  if (f === 'index.html') continue;
  const h = readFileSync('dist/brands/' + f, 'utf8');
  const t = titleOf(h);
  if (t == null) { failures.push(`brands/${f}: no <title>`); continue; }
  titlePages.brands++;
  const n = bodyRows(h).length;
  titleClaims++;
  // A hub carrying a caffeine guide leads with caffeine and, when both ends are
  // crownable, the guide table's span: "La Colombe Caffeine: All 12 Canned Lattes
  // (65–230 mg)". Recomputed here from the guide's own rendered table, and held
  // both ways: a span resting on a brand-published or qualified end fails, and so
  // does a span dropped while both ends are label-read and exact.
  const slug = f.replace(/\.html$/, '');
  const gsec = guideSection(h, slug);
  const gm = t.match(/ Caffeine: All (\d+) Canned Lattes(?: \((\d+)–(\d+) mg\))?$/);
  if (gsec != null) {
    if (!gm) { failures.push(`brands/${f}: carries a caffeine guide but its title "${t}" is not the caffeine form`); continue; }
    if (parseInt(gm[1], 10) !== n) failures.push(`brands/${f}: title counts ${gm[1]} cans, the table lists ${n}`);
    const gt = gsec.match(new RegExp(`<table[^>]*${GUIDE_MARK}[^>]*>([\\s\\S]*?)<\\/table>`));
    const gbody = (gt?.[1].match(/<tbody[^>]*>([\s\S]*?)<\/tbody>/) || [])[1] || '';
    const grows = [...gbody.matchAll(/<tr[^>]*>([\s\S]*?)<\/tr>/g)].map((r) => cells(r[1]))
      .filter((c) => c.length >= 2)
      .map(([nm, mg]) => ({ name: nm.replace(/\s*unverified$/, '').replace(/\s*\*$/, '').trim(), mg: num(mg) }))
      .filter((r) => !Number.isNaN(r.mg));
    if (!grows.length) { failures.push(`brands/${f}: could not read the guide table to check the title's span`); continue; }
    const lo = Math.min(...grows.map((r) => r.mg)), hi = Math.max(...grows.map((r) => r.mg));
    const rec = (nm) => Object.values(PRODUCTS).find((d) => d.brandSlug === slug && d.name === nm) ?? null;
    const ends = grows.filter((r) => r.mg === lo || r.mg === hi);
    const badEnds = ends.filter((r) => { const d = rec(r.name); return !d || !caffeineCrownable(d); });
    const endsOk = badEnds.length === 0;
    titleClaims++;
    if (gm[2] != null) {
      if (+gm[2] !== lo || +gm[3] !== hi) failures.push(`brands/${f}: title spans ${gm[2]}–${gm[3]} mg, the guide table runs ${lo}–${hi} mg`);
      if (!endsOk) failures.push(`brands/${f}: title states a ${gm[2]}–${gm[3]} mg span, but ${badEnds.map((r) => r.name).join(' and ')} at one end is not label-read and exact — the span is a crown at both ends`);
    } else if (endsOk) {
      failures.push(`brands/${f}: title drops the ${lo}–${hi} mg span although both ends are label-read and exact`);
    }
    continue;
  }
  if (gm) failures.push(`brands/${f}: title is the caffeine-guide form but the page carries no guide`);
  const m = t.match(/Canned Lattes: All (\d+) Compared$/);
  if (m) {
    if (parseInt(m[1], 10) !== n) failures.push(`brands/${f}: title counts ${m[1]} cans, the table lists ${n}`);
  } else if (/Canned Latte: Full Specs$/.test(t)) {
    if (n !== 1) failures.push(`brands/${f}: title is the single-can form but the table lists ${n} cans`);
  } else {
    failures.push(`brands/${f}: title "${t}" matches neither brand form`);
  }
}

/* ---- (b2) crowns: every computed superlative, on every page that prints one --
 * Reporting a figure and crowning one are different claims (CLAUDE.md). A crown is
 * any superlative resting on one record's figure, and it may rest only on a figure
 * read off a can we photographed AND published as an exact number. Templates write
 * crowns in five places, and this group reads all of them back out of dist/:
 *
 *   brand hubs   "The strongest is X at N mg", "A and B tie as the strongest", and
 *                "Strongest first, that's …" — an ordering announced as a
 *                superlative crowns its first cans as surely as a sentence does
 *   guides       the "strongest — X" / "mildest — X" / "mg per oz, X" stat cards,
 *                and "X is the most concentrated … and Y the least"
 *   home picks   "Strongest", "Least sugar", "Most protein", "Best value"
 *   home tiles   each /best list's leader beside its figure
 *
 * Each must (1) name the right cans — on a tie, every can at the figure and only
 * those, which the hub sentence once got wrong by sort order — and (2) rest on a
 * crownable figure. A caffeine crown needs caffeineCrownable; a sugar, protein or
 * price crown needs a label-verified record.
 *
 * Why this exists: the superlative scanner reads only hand-written fields, the
 * qualifier checks key on a figure's shape and not its source, and the old hub
 * group checked only that a crown named the right cans. So "Strongest first" over
 * Bee Keeper's brand-published 125 mg, "The strongest is" over Thunder's unverified
 * 150 mg, and an unverified $2.00 crowned on the homepage all passed every check. */
let strongestClaims = 0;
const crownCheck = (where, said, holders, field = 'caffeineMg') => {
  strongestClaims++;
  for (const d of holders) {
    const ok = field === 'caffeineMg' ? caffeineCrownable(d) : !!d && d.verified === true;
    if (!ok) {
      failures.push(
        `${where}: "${said.trim()}" crowns ${d?.name ?? 'an unknown can'}, but ${field === 'caffeineMg' ? whyNotCrownable(d) : 'the record is unverified'} — ` +
        `a superlative may rest only on a figure read off a can`,
      );
    }
  }
};

// brand hubs
for (const f of existsSync('dist/brands') ? readdirSync('dist/brands') : []) {
  if (f === 'index.html') continue;
  const slug = f.replace(/\.html$/, '');
  const lineup = Object.values(PRODUCTS).filter((d) => d.brandSlug === slug && d.caffeineMg != null);
  if (!lineup.length) continue;
  const top = Math.max(...lineup.map((d) => d.caffeineMg));
  const topRecs = lineup.filter((d) => d.caffeineMg === top);
  const want = topRecs.map((d) => d.name).sort();
  const body = text(readFileSync('dist/brands/' + f, 'utf8'));
  const named = [
    // Either case: a hub with a caffeine guide folds the crown into its range
    // sentence ("…per can; the strongest is X at N mg."), mid-sentence.
    ...[...body.matchAll(/[Tt]he strongest is (.{1,120}?) at (?:up to )?\d+(?:\.\d+)?(?:–\d+(?:\.\d+)?)? mg\./g)].map((m) => [m[0], [m[1]]]),
    ...[...body.matchAll(/(?:^|\. |")([^."]{1,200}?) tie as the strongest, each at/g)].map((m) => [m[0], m[1].split(/, | and /)]),
  ];
  for (const [said, names] of named) {
    if (names.slice().sort().join('|') !== want.join('|')) {
      failures.push(`brands/${f}: "${said.trim()}" — the top figure, ${top} mg, belongs to ${want.join(' and ')}`);
    }
    crownCheck(`brands/${f}`, said, topRecs);
  }
  // The ordering crown. Its holders are whatever sits at the top figure.
  for (const m of body.matchAll(/[Ss]trongest first[^.]{0,80}/g)) crownCheck(`brands/${f}`, m[0], topRecs);
}

// brand caffeine guides: the crown stat cards and the per-ounce extremes
for (const { slug, sec: h } of guideFiles) {
  const f = `${slug}#caffeine`;
  const byName = (n) => Object.values(PRODUCTS).find((d) => d.brandSlug === slug && d.name === n.trim()) ?? null;
  for (const c of statCards(h)) {
    const m = c.l.match(/^(strongest|mildest) — (.+?)(?: \(tea, not coffee\))?$/) || c.l.match(/^(mg per oz), (.+)$/);
    if (m) crownCheck(`brands/${f}`, `${c.v} ${c.l}`, [byName(m[2])]);
  }
  const body = text(h);
  const conc = body.match(/([^.]+?) is the most concentrated at [\d.]+ mg\/oz and ([^.]+?) the least at/);
  if (conc) crownCheck(`brands/${f}`, conc[0], [byName(conc[1].replace(/^.*per-can order\. /, '')), byName(conc[2])]);
}

// homepage: top picks and the "Find your can" tiles
//
// A pick card is an <article data-pick="<id>"> holding several links — the can's
// page, "Read the label", a shop — so the card, not any one link, says which can
// the crown rests on. Three things are held per card: the crown is crownable; the
// stat it prints is that record's own figure; and every link in it goes to that
// can's page or to one of that can's own buy links, so a card can never crown one
// can while sending the reader to another.
//
// Its own floors, because the site-wide crown floor cannot see this page go blind.
// When the cards stopped being <a class="pick">, the old selector matched nothing
// and the four pick crowns vanished from a count of 24 against a floor of 20: a
// pass. HOME_PICK_FLOOR is the four labels in PICK_FIELD, each of which the
// homepage renders whenever any label-verified latte has that figure.
// HOME_CROWN_FLOOR sits just under today's seven (four picks, three tiles naming a
// leader); a tile may legitimately stop crowning when an unverified can takes its
// list, and that is a change to make deliberately, here.
const HOME_PICK_FLOOR = 4, HOME_CROWN_FLOOR = 6;
let homePicks = 0, homeCrowns = 0, homeCounts = 0, homeTieChecks = 0;
if (existsSync('dist/index.html')) {
  const h = readFileSync('dist/index.html', 'utf8');
  const PICK_FIELD = { Strongest: 'caffeineMg', 'Least sugar': 'sugarG', 'Most protein': 'proteinG', 'Best value': 'pricePerCan' };
  // The pick is the best figure among label-verified, photographed lattes that an
  // earlier card hasn't taken (and, for caffeine, a crownable figure). Among exact
  // ties it is the most buyable: an affiliate link, then any link, then none. So
  // no candidate may beat its figure, and none tied with it may rank better on
  // buy links: the tie-break can never reach past a better figure to a can that
  // sells, and never skip a buyable can in a tie.
  const LOWER_WINS = { caffeineMg: false, sugarG: true, proteinG: false, pricePerCan: true };
  const buyRank = (d) => ((d.buyLinks ?? []).some((l) => l.affiliate) ? 0 : (d.buyLinks ?? []).length ? 1 : 2);
  const pickPool = (field, taken) => Object.entries(PRODUCTS).filter(([pid, x]) =>
    (x.type ?? 'latte') === 'latte' && x.verified === true && x.image && x[field] != null && !taken.has(pid) &&
    (field !== 'caffeineMg' || caffeineCrownable(x)));
  const takenByCards = new Set();
  for (const m of h.matchAll(/<article class="pick"[^>]*data-pick="([^"]+)"[^>]*>([\s\S]*?)<\/article>/g)) {
    const [, id, card] = m;
    const d = PRODUCTS[id];
    homePicks++; homeCrowns++;
    const label = text((card.match(/class="pick-label"[^>]*>([\s\S]*?)<\/span>/) || [])[1] ?? '');
    if (!(label in PICK_FIELD)) { failures.push(`index.html: unknown top pick "${label}" — add it to PICK_FIELD so its crown is checked`); continue; }
    const field = PICK_FIELD[label];
    crownCheck('index.html', `${label}: ${text(card)}`, [d], field);
    if (!d) continue;
    const stat = text((card.match(/class="pick-stat"[^>]*>([\s\S]*?)<\/span>/) || [])[1] ?? '');
    const shown = Number((stat.match(/\d+(?:\.\d+)?/) || [])[0]);
    if (d[field] == null || Math.abs(shown - d[field]) > 1e-9) {
      failures.push(`index.html: top pick "${label}" prints "${stat}", but ${d.name} records ${field} ${d[field]}`);
    }
    const pool = pickPool(field, takenByCards);
    takenByCards.add(id);
    for (const [pid, x] of pool) {
      if (pid === id) continue;
      const better = LOWER_WINS[field] ? x[field] < d[field] : x[field] > d[field];
      if (better) {
        failures.push(`index.html: top pick "${label}" shows ${id} at ${d[field]}, but ${pid} has ${x[field]} and is eligible`);
      } else if (x[field] === d[field] && buyRank(x) < buyRank(d)) {
        failures.push(`index.html: top pick "${label}" shows ${id}, tied at ${d[field]} with ${pid}, which has ${buyRank(x) === 0 ? 'an affiliate' : 'a'} buy link and ${id} ${buyRank(d) === 2 ? 'has none' : 'has only a plain one'} — a tie goes to the can a reader can buy`);
      }
      if (x[field] === d[field]) homeTieChecks++;
    }
    const own = new Set([`/latte/${id}`, ...(d.buyLinks ?? []).map((l) => l.url)]);
    const hrefs = [...card.matchAll(/<a\s[^>]*href="([^"]*)"/g)].map((x) => x[1].replace(/&amp;/g, '&'));
    if (!hrefs.includes(`/latte/${id}`)) failures.push(`index.html: top pick "${label}" (${id}) does not link to its own page`);
    for (const href of hrefs) {
      if (!own.has(href)) failures.push(`index.html: top pick "${label}" crowns ${id} but links to ${href}, which is neither its page nor one of its buy links`);
    }
  }
  for (const m of h.matchAll(/<a class="tile" href="\/best\/([^"]+)"[^>]*data-leader="([^"]+)"[^>]*>([\s\S]*?)<\/a>/g)) {
    const metric = text((m[3].match(/class="tile-metric"[^>]*>([\s\S]*?)<\/span>/) || [])[1] ?? '');
    const field = /mg$/.test(metric) ? 'caffeineMg' : (BEST_CONFIG[m[1]]?.field ?? 'caffeineMg');
    homeCrowns++;
    crownCheck(`index.html tile /best/${m[1]}`, `${text(m[3])}`, [PRODUCTS[m[2]]], field);
  }
  // The sourcing counts: "56 of 102 cans label-checked in hand" (the badge, and
  // again above "How we get the numbers") and "46 cans from brand figures,
  // flagged". Both are counts of our own records, so both are recomputed here
  // over every record, the denominator the homepage table uses. Two badges and one
  // sourcing line render today; fewer means the wording changed under the check.
  const records = Object.values(PRODUCTS);
  const checked = records.filter((d) => d.verified === true).length;
  const body = text(h);
  const badges = [...body.matchAll(/(\d+) of (\d+) cans label-checked in hand/g)];
  const sourced = [...body.matchAll(/(\d+) cans from brand figures, flagged/g)];
  for (const b of badges) {
    homeCounts++;
    if (+b[1] !== checked || +b[2] !== records.length) {
      failures.push(`index.html: "${b[0]}", but the records hold ${checked} label-verified cans of ${records.length}`);
    }
  }
  for (const s of sourced) {
    homeCounts++;
    if (+s[1] !== records.length - checked) {
      failures.push(`index.html: "${s[0]}", but ${records.length - checked} records are unverified`);
    }
  }
  // The hero's link to the table names the table's size: "Compare all 102 cans".
  // Same denominator as the badge, recomputed the same way.
  const compareAll = [...body.matchAll(/Compare all (\d+) cans/g)];
  for (const c of compareAll) {
    homeCounts++;
    if (+c[1] !== records.length) failures.push(`index.html: "${c[0]}", but the table holds ${records.length} records`);
  }
  if (compareAll.length !== 1) failures.push(`index.html: found ${compareAll.length} "Compare all N cans" links — expected 1; the hero's wording changed under the check`);
  // Hero photos: each caption names a real can by its record name, links only to
  // that can's page, and carries real alt text. A caption naming one can over
  // another's photo is the failure this exists for.
  // Copies of fullName and coreBrand in src/lib/names.ts (plain node cannot import
  // TypeScript). The self-test below pins the copy to known outputs, so the two
  // cannot drift apart unnoticed.
  const dedupe = (s) => s.replace(/\b(\w+)(\s+\1\b)+/gi, '$1');
  const full = (r) => dedupe(`${r.brand} ${r.name}`);
  const coreBrand = (brand) => {
    const [first, ...rest] = brand.split(/\s+/);
    return (first + (' ' + rest.join(' ')).replace(/\s+(?:Sport|Coffee|Roasting|Brewing|Brew|Company|Co\.)(?=\s|$)/gi, '')).trim();
  };
  for (const [b, want] of [['Jolene Coffee', 'Jolene'], ['Great Lakes Coffee Roasting Company', 'Great Lakes'], ['Death Wish Coffee', 'Death Wish'], ['La Colombe', 'La Colombe'], ['Throne Sport Coffee', 'Throne']]) {
    if (coreBrand(b) !== want) failures.push(`check-claims coreBrand copy: "${b}" gives "${coreBrand(b)}", expected "${want}" — resync with src/lib/names.ts`);
  }
  const nameForms = (r) => [...new Set([full(r), dedupe(`${coreBrand(r.brand)} ${r.name}`)])];
  const startsName = (c, n) => n === c || n.startsWith(c + ' ');
  let heroShots = 0;
  for (const m of h.matchAll(/<figure class="[^"]*hh-shot[^"]*" data-hero="([^"]+)"[^>]*>([\s\S]*?)<\/figure>/g)) {
    heroShots++;
    const [, id, inner] = m;
    const d = PRODUCTS[id];
    if (!d) { failures.push(`index.html: hero photo names ${id}, which is no record`); continue; }
    const alt = (inner.match(/<img[^>]*\balt="([^"]*)"/) || [])[1] ?? '';
    if (alt.trim().length < 20) failures.push(`index.html: hero photo for ${id} has alt "${alt}" — describe the photo`);
    if (!/<img[^>]*\bwidth="\d+"[^>]*\bheight="\d+"|<img[^>]*\bheight="\d+"[^>]*\bwidth="\d+"/.test(inner)) failures.push(`index.html: hero photo for ${id} has no fixed width and height, so the page jumps as it loads`);
    const cap = (inner.match(/<figcaption[^>]*>([\s\S]*?)<\/figcaption>/) || [])[1] ?? '';
    // The caption is a record's name, or a shortening of it that starts it word for
    // word and starts no other record's name: "Slate Mocha" is Slate Mocha Latte and
    // nothing else; "La Colombe" starts dozens, and fails. A name has two accepted
    // forms: the full name, and the same name with the brand cut to coreBrand()
    // ("Jolene Coffee" -> "Jolene"). The short form is computed, never typed, so a
    // caption cannot invent its own abbreviation; uniqueness is tested against both
    // forms of every other record.
    const capText = text(cap);
    const mine = nameForms(d);
    if (!mine.some((n) => startsName(capText, n))) {
      failures.push(`index.html: hero photo for ${id} is captioned "${capText}", which starts neither of its record's names "${mine.join('" or "')}"`);
    } else {
      const others = Object.entries(PRODUCTS).filter(([oid, r]) => oid !== id && nameForms(r).some((n) => startsName(capText, n))).map(([oid]) => oid);
      if (others.length) failures.push(`index.html: hero caption "${capText}" for ${id} also names ${others.join(', ')} — lengthen it until it names one can`);
    }
    for (const href of [...cap.matchAll(/href="([^"]+)"/g)].map((x) => x[1])) {
      if (href !== `/latte/${id}`) failures.push(`index.html: hero caption for ${id} links to ${href}, not its own page`);
    }
  }
  if (heroShots < 3) failures.push(`index.html: parsed ${heroShots} hero photos, under the floor of 3 — the figure.hh-shot[data-hero] selector no longer matches`);
  if (badges.length < 2 || sourced.length < 1) {
    failures.push(`index.html: found ${badges.length} "N of M cans label-checked in hand" and ${sourced.length} "N cans from brand figures, flagged" — expected 2 and 1; the wording changed under the check`);
  }
  if (homePicks < HOME_PICK_FLOOR) {
    failures.push(`index.html: parsed ${homePicks} top-pick cards, under the floor of ${HOME_PICK_FLOOR} — the <article class="pick" data-pick> selector no longer matches the homepage, or a pick has gone`);
  }
  if (homeCrowns < HOME_CROWN_FLOOR) {
    failures.push(`index.html: parsed ${homeCrowns} homepage crowns (picks and tiles), under the floor of ${HOME_CROWN_FLOOR} — a selector is broken, or the floor needs a deliberate change`);
  }
} else {
  failures.push('no dist/index.html — the homepage crowns were not checked');
}

// (c) /best/<slug> — the headline stat, and Gate 1 over it.
// Exactly one number per title, so its value is the whole claim: either the
// crowned extreme, or the count the title falls back to when that extreme belongs
// to an unverified record. Checking the fallback too means the Gate 1 rule cannot
// quietly stop applying in either direction.
for (const f of existsSync('dist/best') ? readdirSync('dist/best') : []) {
  const slug = f.replace(/\.html$/, '');
  const h = readFileSync('dist/best/' + f, 'utf8');
  const t = titleOf(h);
  if (t == null) { failures.push(`best/${f}: no <title>`); continue; }
  titlePages.best++;
  if (!(slug in BEST_CONFIG)) { failures.push(`best/${slug} built but is not in bestPages, so its title went unchecked`); continue; }

  // The ranking column is the one marked data-sort-field, not "column 2": the
  // table shows each figure once, with the sorted one moved next to Product. Held
  // here: exactly one marked column, it is the list's own sortField, it sits next
  // to Product, no column label repeats, and the rows really are in that order —
  // by the records' own figures, so a range's midpoint ranks as the page sorts it,
  // with cans that have no figure last. The headline check below reads that column.
  const head = (h.match(/<thead[^>]*>([\s\S]*?)<\/thead>/) || [])[1] ?? '';
  const ths = [...head.matchAll(/<th([^>]*)>([\s\S]*?)<\/th>/g)].map((m) => ({ attrs: m[1], label: text(m[2]) }));
  const marked = ths.map((t, i) => [i, (t.attrs.match(/data-sort-field="(\w+)"/) || [])[1]]).filter(([, fld]) => fld);
  const sortField = BEST_SORT[slug];
  bestSortChecks++;
  if (marked.length !== 1) { failures.push(`best/${slug}: ${marked.length} columns marked data-sort-field, expected exactly one`); continue; }
  const [idx, markedField] = marked[0];
  if (markedField !== sortField) failures.push(`best/${slug}: the marked column is ${markedField}, but the list sorts by ${sortField}`);
  if (idx !== 1) failures.push(`best/${slug}: the sorted column is column ${idx + 1}, not next to Product`);
  const labels = ths.map((t) => t.label);
  const dupes = labels.filter((l, i) => labels.indexOf(l) !== i);
  if (dupes.length) failures.push(`best/${slug}: column "${dupes[0]}" appears twice`);

  const rows = bodyRows(h).map((r) => {
    const c = rawCells(r);
    return {
      unverified: /tag warn/.test(c[0] ?? ''),
      metric: num(text(c[idx] ?? '')),
      id: (/href="\/latte\/([^"]+)"/.exec(c[0] ?? '') || [])[1] ?? null,
    };
  });
  if (!rows.length) { failures.push(`best/${slug}: parsed 0 rows`); continue; }
  {
    const dir = (ths[idx].attrs.match(/aria-sort="(\w+)"/) || [])[1];
    if (dir !== 'ascending' && dir !== 'descending') failures.push(`best/${slug}: the sorted column carries no aria-sort direction`);
    const v = rows.map((r) => PRODUCTS[r.id]?.[markedField] ?? null);
    const firstNull = v.indexOf(null);
    if (firstNull >= 0 && v.slice(firstNull).some((x) => x != null)) {
      failures.push(`best/${slug}: a can with no ${markedField} sits above one with a figure`);
    }
    const known = v.filter((x) => x != null);
    for (let i = 1; i < known.length; i++) {
      if (dir === 'descending' ? known[i] > known[i - 1] : known[i] < known[i - 1]) {
        failures.push(`best/${slug}: rows are not in ${dir} ${markedField} order (${known[i - 1]} then ${known[i]})`);
        break;
      }
    }
  }

  const cfg = BEST_CONFIG[slug];
  const vals = rows.filter((r) => !Number.isNaN(r.metric));
  let expect, why;
  if (cfg && vals.length) {
    // The same leader the page's own sort puts first: the first row at the extreme.
    const extreme = vals.reduce((x, y) => ((cfg.lowerWins ? y.metric < x.metric : y.metric > x.metric) ? y : x)).metric;
    const holder = vals.find((r) => r.metric === extreme);
    // A caffeine crown also needs the caffeine figure itself read off the can: a
    // label-verified record with a brand-published caffeine number shows no
    // "unverified" tag, so the rendered row cannot say this on its own.
    if (cfg.field === 'caffeineMg' && holder.id && PRODUCTS[holder.id] && !caffeineChecked(PRODUCTS[holder.id])) {
      holder.unverified = true;
    }
    if (holder.unverified) {
      expect = rows.length;
      why = `the row count, because the ${extreme} leader is unverified and Gate 1 bars crowning it`;
    } else if (cfg.field === 'caffeineMg' && holder.id && PRODUCTS[holder.id] && isQualified(PRODUCTS[holder.id])) {
      // A qualified leader that is otherwise crownable. There is no honest automatic
      // title here: a superlative drops the qualifier, and reaching past the leader
      // to the next can would crown something that is not the leader. Stop, and let
      // a person decide which number the list should claim.
      failures.push(
        `best/${slug}: "${holder.id}" leads on ${cfg.field} with a ${basisOf(PRODUCTS[holder.id])} figure ` +
        `(${figureFor(holder.id)}) and is label-verified, so it would be crowned — but a superlative cannot carry ` +
        `a qualifier. Decide by hand what this title should claim.`,
      );
      expect = rows.length;
      why = 'the row count, pending a hand decision about the qualified leader';
    } else {
      expect = extreme;
      why = `the crowned leader, which is label-verified`;
    }
  } else {
    expect = rows.length; why = 'the row count, since this list crowns no single figure';
  }

  const nums = [...t.matchAll(/\d+(?:\.\d+)?/g)].map((m) => parseFloat(m[0]));
  titleClaims++;
  if (nums.length !== 1) {
    failures.push(`best/${slug}: title "${t}" carries ${nums.length} numbers, expected exactly one — ${expect}, ${why}`);
  } else if (nums[0] !== expect) {
    failures.push(`best/${slug}: title says ${nums[0]}, expected ${expect} — ${why}`);
  }
}

// (d) /compare/<a>-vs-<b> — "A vs B: N vs N mg", against the Caffeine row
for (const f of existsSync('dist/compare') ? readdirSync('dist/compare') : []) {
  const h = readFileSync('dist/compare/' + f, 'utf8');
  const t = titleOf(h);
  if (t == null) { failures.push(`compare/${f}: no <title>`); continue; }
  titlePages.compare++;
  const pair = COMPARE_PAIRS.find(([a, b]) => `${a}-vs-${b}.html` === f);
  if (!pair) { failures.push(`compare/${f}: built from no pair in comparePairs, so its title went unchecked`); continue; }
  const [va, vb] = pair.map(valueFor);
  titleClaims++;
  const m = t.match(/: (.+) vs (.+) mg$/);
  if (m) {
    if (m[1] !== va || m[2] !== vb) {
      failures.push(`compare/${f}: title says "${m[1]} vs ${m[2]} mg", the records publish "${va} vs ${vb} mg"`);
    }
  } else if (/ Compared$/.test(t)) {
    // The numberless form is only right when one of the cans publishes no figure.
    if (va != null && vb != null) {
      failures.push(`compare/${f}: title omits the figures though both cans publish one (${va} / ${vb})`);
    }
  } else {
    failures.push(`compare/${f}: title "${t}" matches neither compare form`);
  }
}

/* ---- the qualifier never comes off, anywhere -------------------------------
 * The rules above cover the slots that were designed to carry a figure. This is
 * the sweep that covers the rest: every table on the site that has a Caffeine
 * column, every row in it resolved back to a product, and the cell compared to the
 * figure that product publishes. A bare "120 mg" for a can whose label says "up to
 * 120 mg" fails here no matter which page grew it — the home table, a brand hub,
 * /table, /new, a ranking, a sibling table on a caffeine page.
 *
 * It runs over every product, not only the qualified ones, so the sweep also
 * catches a cell that has drifted from its record for any other reason. */
let sweepCells = 0, sweepTables = 0, markClaims = 0;
const headerIndex = (tableHtml, label) => {
  const head = tableHtml.match(/<thead[^>]*>([\s\S]*?)<\/thead>/);
  if (!head) return -1;
  const ths = [...head[1].matchAll(/<th[^>]*>([\s\S]*?)<\/th>/g)].map((m) => text(m[1]));
  return ths.findIndex((x) => x === label);
};
const walkHtml = (dir, acc = []) => {
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    const full = `${dir}/${e.name}`;
    if (e.isDirectory()) walkHtml(full, acc);
    else if (e.name.endsWith('.html')) acc.push(full);
  }
  return acc;
};
for (const file of existsSync('dist') ? walkHtml('dist') : []) {
  const h = readFileSync(file, 'utf8');
  for (const tm of h.matchAll(/<table[^>]*>([\s\S]*?)<\/table>/g)) {
    const idx = headerIndex(tm[1], 'Caffeine');
    if (idx < 0) continue;
    const tb = tm[1].match(/<tbody[^>]*>([\s\S]*?)<\/tbody>/);
    if (!tb) continue;
    sweepTables++;
    for (const rm of tb[1].matchAll(/<tr[^>]*>([\s\S]*?)<\/tr>/g)) {
      const c = rawCells(rm[1]);
      if (c.length <= idx) continue;
      // Which product this row is about: product tables link to /latte/<id>.
      const id = (/href="\/latte\/([^"#]+)"/.exec(rm[1]) || [])[1];
      if (!id || !PRODUCTS[id] || PRODUCTS[id].caffeineMg == null) continue;
      sweepCells++;
      // The sourcing mark, held here because this loop already visits every
      // Caffeine cell on the site. A figure not read off a can must say so: on the
      // cell when only the caffeine came from the brand (the row's record is
      // label-verified, so nothing else on the row would), or anywhere on the row
      // when the whole record is brand-sourced (the name's * or "unverified" tag).
      // A label-read figure must carry no mark at all.
      {
        const d = PRODUCTS[id];
        const cellMarked = c[idx].includes(MARK);
        const tagged = c.some((x) => /tag warn/.test(x)); // "unverified", in words
        const rowMarked = cellMarked || tagged || c.some((x, j) => j !== idx && x.includes(MARK));
        const where = file.replace(/^dist\//, '');
        markClaims++;
        // A caffeine-only table (a brand guide) may say "unverified" in words on a
        // row whose only figure is the caffeine one; that is the cell's mark too.
        if (d.verified && d.caffeineSource === 'brand' && !cellMarked && !tagged) {
          failures.push(`${where}: ${id}'s brand-published ${text(c[idx])} renders with no * — the record is label-verified, so only the cell can carry the mark`);
        } else if (!d.verified && !rowMarked) {
          failures.push(`${where}: ${id} is unverified, but its row shows ${text(c[idx])} with no mark anywhere`);
        } else if (caffeineChecked(d) && cellMarked) {
          failures.push(`${where}: ${id}'s ${text(c[idx])} carries a * but was read off the label`);
        }
      }
      const shown = text(c[idx]).replace(/\*$/, '').trim();
      const want = figureFor(id);
      if (shown !== want) {
        const d = PRODUCTS[id];
        failures.push(
          `${file.replace(/^dist\//, '')}: the Caffeine cell for ${id} reads "${shown}", the record publishes "${want}"` +
          (isQualified(d) && shown === `${d.caffeineMg} mg`
            ? ` — the bare ${basisOf(d) === 'range' ? 'midpoint' : 'ceiling value'}, with the qualifier dropped`
            : ''),
        );
      }
    }
  }
}

/* ---- a product page's own figure carries its mark ----------------------------
 * The sweep above sees tables and the prose group sees figures after a link; a
 * can's own page states its figure in neither shape — in the stat card and in the
 * "Caffeine in context" sentence. A wholly unverified record is marked by the page's
 * "specs unverified" tag; a label-verified one with a brand-published caffeine
 * figure has nothing else to lean on, so both of those spots carry the *. */
for (const [id, d] of Object.entries(PRODUCTS)) {
  if (d.caffeineMg == null) continue;
  const path = `dist/latte/${id}.html`;
  if (!existsSync(path)) continue;
  const h = readFileSync(path, 'utf8');
  if (!d.verified) {
    markClaims++;
    if (!/specs unverified/.test(h)) failures.push(`latte/${id}: unverified record, but the page carries no "specs unverified" tag`);
    continue;
  }
  const card = (h.match(/<div class="stat-card"[^>]*>\s*<div class="n"[^>]*>([\s\S]*?)<\/div>\s*<div class="l"[^>]*>caffeine<\/div>/) || [])[1] ?? '';
  const sec = (h.match(/data-claims="product-caffeine"[^>]*>[\s\S]*?<p[^>]*>([\s\S]*?)<\/p>/) || [])[1] ?? '';
  for (const [what, html] of [['caffeine stat card', card], ['"Caffeine in context" sentence', sec]]) {
    markClaims++;
    if (!html) { failures.push(`latte/${id}: could not find its ${what} to check for a sourcing mark`); continue; }
    const marked = html.includes(MARK);
    if (d.caffeineSource === 'brand' && !marked) failures.push(`latte/${id}: the ${what} shows the brand-published figure with no *`);
    if (d.caffeineSource !== 'brand' && marked) failures.push(`latte/${id}: the ${what} marks a figure read off the label`);
  }
}

/* ---- and in the compare spec table, whose rows carry no product link --------- */
for (const [a, b] of COMPARE_PAIRS) {
  const path = `dist/compare/${a}-vs-${b}.html`;
  if (!existsSync(path)) continue;
  const r = rowVal(readFileSync(path, 'utf8'), 'Caffeine');
  if (!r) { failures.push(`compare/${a}-vs-${b}: no Caffeine row to sweep`); continue; }
  for (const [cell, id] of [[r[0], a], [r[1], b]]) {
    if (PRODUCTS[id]?.caffeineMg == null) continue;
    sweepCells++;
    const shown = cell.replace(/\*$/, '').trim();
    const want = figureFor(id);
    if (shown !== want) {
      failures.push(`compare/${a}-vs-${b}: the Caffeine cell for ${id} reads "${shown}", the record publishes "${want}"`);
    }
  }
}

/* ---- prose: a figure stated beside the can it belongs to --------------------
 * The sweep above walks tables. This walks sentences, and exists because a real
 * bug lived here undetected: the brand hubs summarised a lineup as "range from 55
 * to 96 mg" directly above a list reading "at 91–101 mg" — bare midpoints in the
 * first half of a sentence whose second half was correct. Nothing checked prose,
 * so only reading it found that.
 *
 * Two rules, both anchored on unambiguous attribution rather than on guessing
 * which can a loose number belongs to:
 *
 *   A. Wherever prose links to a product and then states a caffeine figure before
 *      the next link, that figure must be the one the record publishes. This is
 *      the shape every generated list uses — "<a>Organic Mocha</a> at 91–101 mg" —
 *      and it covers hand-written copy in listContent.ts on the same terms.
 *
 *   B. On a qualified can's own pages, its bare caffeineMg must not appear at all,
 *      except in the few phrasings that deliberately name the derived number —
 *      "we rank it on the 255 mg midpoint". Those are listed per product rather
 *      than pattern-matched, so a new bare mention cannot hide behind a loose rule.
 */
/* ======================================================================
 * Ratings and the Product schema gate.
 *
 * A rating is the one number on this site that is not data. Everything else is
 * measured off a label; this is one person's opinion of a drink, and it buys
 * review stars in a search result. That asymmetry is the whole reason for this
 * group: Google renders Product/review markup as a star rating next to the
 * result, so markup claiming a review the page cannot show is a rich-result
 * fabrication, not a template bug.
 *
 * The gate has always been "Product schema only with a real rating" (CLAUDE.md).
 * Until now nothing read the built JSON-LD to check it held. This group does,
 * from both directions:
 *
 *   a. A page rendering Product schema with a review or an aggregateRating must
 *      have BOTH rating and tastingNotes in its record.
 *   b. A record with both must actually render it — otherwise the gate has
 *      silently stopped emitting and nobody would notice, because a missing
 *      <script> looks exactly like a page that was never rated.
 *   c. The rating itself: 1.0-5.0, at most one decimal, and the same number in
 *      the record, in the JSON-LD and in the visible "My rating: N/5".
 *   d. The reviewer is the Person named in src/lib/products.ts, never an
 *      Organization and never an invented name. A website does not have a palate.
 *   e. No offers block, ever. We compare, we do not sell.
 *   f. The disclosure renders wherever a rating does.
 * ==================================================================== */
let ratingClaims = 0, ratingPages = 0, ratedPages = 0;

// The reviewer the page is allowed to name, read from source rather than typed
// here — the byline and the schema author are supposed to be the same human, and
// this check is worthless if it carries its own copy of the answer.
const REVIEWER_NAME = (SRC.match(/REVIEWER\s*=\s*\{\s*name:\s*'([^']+)'/) || [])[1] ?? null;
if (SRC && !REVIEWER_NAME) {
  failures.push('could not read REVIEWER out of src/lib/products.ts — this check is broken, not the data');
}

const jsonLdBlocks = (h) =>
  [...h.matchAll(/<script type="application\/ld\+json"[^>]*>([\s\S]*?)<\/script>/g)]
    .flatMap((m) => {
      try {
        const v = JSON.parse(m[1]);
        return Array.isArray(v) ? v : [v];
      } catch {
        failures.push('unparseable JSON-LD block in a built page');
        return [];
      }
    });

/** One decimal at most, and inside the scale. Kept as its own function because the
 *  record and the rendered ratingValue are both put through it. */
const badRating = (v) => {
  if (typeof v !== 'number' || Number.isNaN(v)) return 'is not a number';
  if (v < 1 || v > 5) return `is ${v}, outside the 1.0-5.0 scale`;
  if (Math.abs(v * 10 - Math.round(v * 10)) >= 1e-9) return `is ${v}, which has more than one decimal place`;
  return null;
};

for (const f of existsSync('dist/latte') ? readdirSync('dist/latte') : []) {
  const h = readFileSync('dist/latte/' + f, 'utf8');
  const id = f.replace(/\.html$/, '');
  const rec = PRODUCTS[id];
  if (!rec) continue;
  ratingPages++;

  const recRated = rec.rating != null;
  const recNoted = typeof rec.tastingNotes === 'string' && rec.tastingNotes.trim() !== '';
  const product = jsonLdBlocks(h).find((b) => b && b['@type'] === 'Product');
  const carriesReview = !!(product && (product.review || product.aggregateRating));

  // (a) + (b): the gate, both directions.
  ratingClaims++;
  if (carriesReview && !(recRated && recNoted)) {
    failures.push(
      `latte/${f}: renders Product schema with a review, but the record has ` +
      `${recRated ? 'a rating and no tastingNotes' : recNoted ? 'tastingNotes and no rating' : 'neither a rating nor tastingNotes'} ` +
      `— that is a star rating in search results with nothing behind it`,
    );
  }
  if (!carriesReview && recRated && recNoted) {
    failures.push(`latte/${f}: record has rating ${rec.rating} and tastingNotes, but the page renders no Product review schema — the gate has stopped emitting`);
  }

  if (!(recRated && recNoted)) {
    // (unrated) nothing may show: no stars, no empty state.
    ratingClaims++;
    if (/My rating:/.test(h)) failures.push(`latte/${f}: unrated record, but the page prints a rating`);
    continue;
  }

  ratedPages++;

  // (c) the number, in all three places it appears.
  const bad = badRating(rec.rating);
  if (bad) failures.push(`latte/${f}: record rating ${bad}`);
  ratingClaims++;

  if (product) {
    const rv = product.review?.reviewRating?.ratingValue ?? product.aggregateRating?.ratingValue;
    ratingClaims++;
    const badRendered = badRating(rv);
    if (badRendered) failures.push(`latte/${f}: JSON-LD ratingValue ${badRendered}`);
    else if (rv !== rec.rating) failures.push(`latte/${f}: JSON-LD ratingValue is ${rv}, the record says ${rec.rating}`);

    // (d) the reviewer.
    ratingClaims++;
    const author = product.review?.author;
    if (!author) failures.push(`latte/${f}: Product review has no author`);
    else if (author['@type'] !== 'Person') failures.push(`latte/${f}: review author is a ${author['@type']}, not a Person — a website does not have a palate`);
    else if (REVIEWER_NAME && author.name !== REVIEWER_NAME) failures.push(`latte/${f}: review author is "${author.name}", but src/lib/products.ts names the reviewer "${REVIEWER_NAME}"`);

    // (e) no offers.
    ratingClaims++;
    if (product.offers) failures.push(`latte/${f}: Product schema carries an offers block — we compare, we do not sell`);

    // The review body has to be the notes, not the summary or some other field.
    ratingClaims++;
    const body = product.review?.reviewBody;
    if (body && body.trim() !== rec.tastingNotes.trim()) {
      failures.push(`latte/${f}: reviewBody is not the record's tastingNotes`);
    }
  }

  // (c continued) the visible number must agree with the record.
  ratingClaims++;
  const shown = h.match(/My rating:\s*([\d.]+)\s*\/\s*5/);
  if (!shown) failures.push(`latte/${f}: record is rated ${rec.rating} but the page shows no "My rating: N/5"`);
  else if (parseFloat(shown[1]) !== rec.rating) failures.push(`latte/${f}: page shows "My rating: ${shown[1]}/5", the record says ${rec.rating}`);

  // (f) the disclosure.
  ratingClaims++;
  if (!h.includes('data-claims="rating-disclosure"')) {
    failures.push(`latte/${f}: shows a rating with no line saying ratings do not affect the rankings`);
  }
}

let proseClaims = 0, proseBlocks = 0;

// <p>, <li>, <h2>, <h3>. Table cells are the sweep's job, not this one.
const PROSE_BLOCK = /<(p|li|h2|h3)\b[^>]*>([\s\S]*?)<\/\1>/g;
const PRODUCT_LINK = /<a[^>]*href="\/(?:latte|caffeine)\/([^"#]+)"[^>]*>[\s\S]*?<\/a>/g;
// A figure, not a fragment of a wider range: the lookbehind keeps "34–255 mg" from
// reading as "255 mg", and "23.2 mg" from reading as "2 mg".
const PROSE_FIGURE = /(?<![\d.–-])((?:up to )?\d+(?:\.\d+)?(?:–\d+(?:\.\d+)?)?) mg/i;

for (const file of existsSync('dist') ? walkHtml('dist') : []) {
  const h = readFileSync(file, 'utf8');
  const where = file.replace(/^dist\//, '');

  // ---- A. a figure stated after a link to the can it belongs to ----
  for (const bm of h.matchAll(PROSE_BLOCK)) {
    const inner = bm[2];
    const links = [...inner.matchAll(PRODUCT_LINK)];
    if (!links.length) continue;
    proseBlocks++;
    for (let i = 0; i < links.length; i++) {
      const id = links[i][1];
      if (!PRODUCTS[id]) continue;
      // Everything said about this can before the next can is named.
      const from = links[i].index + links[i][0].length;
      const to = i + 1 < links.length ? links[i + 1].index : inner.length;
      const said = text(inner.slice(from, to));
      const m = said.match(PROSE_FIGURE);
      if (!m) continue;
      proseClaims++;
      // The sourcing mark travels with the figure in prose as in tables: a figure
      // not read off a can carries its * right after it, or says so in words in
      // the same span (hand-written copy names it "unverified" or the brand's own).
      if (!caffeineChecked(PRODUCTS[id]) && PRODUCTS[id].caffeineMg != null) {
        markClaims++;
        const span = inner.slice(from, to);
        const flagged = span.includes(MARK) || /unverified|not yet checked|brand-published|(?:brand|company)(?:'s)? (?:own|publishes|states|lists)/i.test(said);
        if (!flagged) failures.push(`${where}: prose gives ${id}'s brand-published "${m[1]} mg" with no * and no word saying where it came from`);
      }
      const want = figureFor(id);
      if (m[1].toLowerCase() !== want.replace(/ mg$/, '').toLowerCase()) {
        const d = PRODUCTS[id];
        failures.push(
          `${where}: prose says "${m[1]} mg" straight after linking ${id}, which publishes "${want}"` +
          (isQualified(d) && m[1] === String(d.caffeineMg)
            ? ` — the bare ${basisOf(d) === 'range' ? 'midpoint' : 'ceiling value'}`
            : ''),
        );
      }
    }
  }

  // ---- B. the page's own voice, where it is not quoting a linked can ----
  // Rule A only sees what follows a link. The bug that prompted this group sat in
  // front of one — "Groundwork Coffee's cans range from 55 to 96 mg" opening a
  // sentence whose linked second half was correct — so this rule reads whatever
  // the page says unattributed, and holds it to the cans the page is *about*:
  // its own can on a product or caffeine page, the whole lineup on a brand hub.
  const subjects =
    /^(?:latte|caffeine)\/(.+)\.html$/.test(where)
      ? [/^(?:latte|caffeine)\/(.+)\.html$/.exec(where)[1]]
      : /^brands\/(.+)\.html$/.test(where)
        ? Object.keys(PRODUCTS).filter((k) => PRODUCTS[k].brandSlug === /^brands\/(.+)\.html$/.exec(where)[1])
        : [];
  const qualifiedSubjects = subjects.filter((k) => PRODUCTS[k]?.caffeineMg != null && isQualified(PRODUCTS[k]));
  if (!qualifiedSubjects.length) continue;

  for (const bm of h.matchAll(PROSE_BLOCK)) {
    // Whatever follows a link belongs to the can that link names — rule A's job.
    // On a ceiling page the "closest on caffeine" list is the case that matters: a
    // rival publishing a genuine 120 mg sits in the prose of a can whose ceiling is
    // also 120. Blank those spans and read only the page's unattributed voice.
    let inner = bm[2];
    const spans = [...inner.matchAll(PRODUCT_LINK)];
    for (let i = spans.length - 1; i >= 0; i--) {
      const from = spans[i].index;
      const to = i + 1 < spans.length ? spans[i + 1].index : inner.length;
      inner = inner.slice(0, from) + ' '.repeat(to - from) + inner.slice(to);
    }
    const base = text(inner);
    if (!base) continue;

    for (const id of qualifiedSubjects) {
      const d = PRODUCTS[id];
      // The deliberate mentions of the derived number, spelled out rather than
      // matched loosely. Adding a new phrasing is an edit here, which is the point.
      const deliberate = [
        figureFor(id),
        `${d.caffeineMg} mg midpoint`,
        `${d.caffeineMg} mg ceiling`,
        `we rank it at ${d.caffeineMg} mg`,
        `we rank it on the ${d.caffeineMg} mg`,
      ];
      let said = base;
      for (const ok of deliberate) said = said.split(ok).join(' ');
      proseClaims++;
      // The lookbehind keeps "34–255 mg" and "23.2 mg" from reading as a bare figure.
      // Character class written without backslash escapes on purpose: inside a
      // template literal `\d` collapses to a literal "d", which quietly turned this
      // lookbehind into a no-op and made "34–255 mg" read as a bare "55 mg".
      if (new RegExp(`(?<![0-9.–-])${d.caffeineMg} mg`).test(said)) {
        failures.push(
          `${where}: states a bare "${d.caffeineMg} mg" in its own voice — ${id} publishes "${figureFor(id)}", ` +
          `and the only bare mentions allowed are the ones naming it as a ${basisOf(d) === 'range' ? 'midpoint' : 'ceiling'}`,
        );
      }
    }
  }
}

/* ---- hand-written superlatives must carry a reviewed basis ------------------
 * Everything else in this file re-derives a claim from the records. This group
 * covers the text nothing re-derives: the sentences a person typed into a
 * product's `summary`, `caffeineNote` or `tastingNotes`, into the /best list copy
 * in src/lib/listContent.ts, or into a news entry in src/lib/news.ts.
 *
 * A computed sentence cannot go stale — the brand hub's "the strongest is Triple
 * Draft Latte at 230 mg" is rebuilt from the table beside it on every build, and
 * the groups above cross-check it against that table. A typed one goes stale
 * silently, and has now done so twice: the Pumpkin Spice summary crowned itself
 * "the sweetest in the line at 18 g of sugar" and stayed that way until a 20 g
 * can landed beside it and somebody happened to read the file. Nothing was
 * watching, because nothing can recompute a sentence a person wrote.
 *
 * So the rule is not "this claim is true" — no checker can know that. It is "a
 * person reviewed this claim and wrote down what it rests on". Each definite
 * superlative in hand-written copy must appear in SUPERLATIVE_CLAIMS below with
 * the basis it was checked against. Adding one is a deliberate act, the same way
 * adding an EDITION_IMAGES entry in check-data.mjs is, and the basis is what the
 * next person reads when the database moves underneath the sentence.
 *
 * What counts as a superlative here is deliberately narrow: a *definite* one —
 * "the strongest", "The sweetest", a sentence-initial "Most". The bare words do
 * not, because "16 g of sugar, only 5 g of it added" and "most are shelf-stable"
 * are a quantifier about one record and a hedge, not a crown over the database.
 * A rule that flagged those would bury the twenty claims that matter under forty
 * that do not, which is how an allowlist stops being read. FAQ question headings
 * are skipped for the same reason: "What is the strongest canned latte?" asks
 * the question the answer beneath it has to get right, and that answer is
 * scanned.
 */
const SUPERLATIVE_TERMS =
  'sweetest|strongest|highest|lowest|biggest|richest|cheapest|widest|largest|smallest|fewest|best|worst|most|least|only|first';
const DEFINITE_SUPERLATIVE = new RegExp(`\\bthe\\s+(?:${SUPERLATIVE_TERMS})\\b`, 'gi');
// Capitalised and sentence-initial: "Most of La Colombe's Draft Lattes print …".
const LEADING_SUPERLATIVE = new RegExp(`(?:^|[.!?]\\s+)(?:${SUPERLATIVE_TERMS})\\b`, 'g');

/** Reviewed hand-written superlatives.
 *
 *  `where`  the field it lives in. Checked, not decorative: an entry naming a
 *           place its claim is not in fails, so a sentence that moves file
 *           cannot leave a basis behind pointing at the old one.
 *  `claim`  the phrase as authored, verbatim. Editing the sentence breaks the
 *           match and sends the claim back for review, which is the point.
 *  `basis`  what it was checked against, and when. Written for the person who
 *           reads it after the database has moved.
 */
const SUPERLATIVE_CLAIMS = [
  // ---- product records -----------------------------------------------------
  {
    where: 'products/beekeeper-hot-honey-latte.json',
    claim: 'the only deliberately spicy can we track',
    basis: 'Checked 2026-09-23: no other record names chili, capsaicin or pepper. Recheck when a spicy can is added.',
  },
  {
    where: 'products/french-truck-lightly-sweetened-latte.json',
    claim: 'the least sweet of the three',
    basis: 'Checked 2026-09-23: French Truck has three records, at 15, 21 and 27 g of sugar. "Of the three" carries its own denominator, so a fourth flavour makes the sentence visibly wrong rather than quietly wrong.',
  },
  {
    where: 'products/french-truck-mocha-latte.json',
    claim: 'the richest of the three',
    basis: 'Checked 2026-09-23: 27 g is the highest sugar and 210 the highest calories of the three French Truck records.',
  },
  {
    where: 'products/groundwork-organic-coconut-cold-brew-latte.json',
    claim: 'the only coconut-milk can we track',
    basis: "Checked 2026-09-23: the only record with milk === 'coconut'.",
  },
  {
    where: 'products/groundwork-organic-mocha-cold-brew-latte.json',
    claim: 'the strongest can in their line',
    basis: 'Checked 2026-09-23: 91-101 mg against 75-83, 70-78 and 70-78 across the four Groundwork records.',
  },
  {
    where: 'products/groundwork-organic-mocha-cold-brew-latte.json',
    claim: 'the only one of the four that adds sugar',
    basis: 'Checked 2026-09-23: the other three Groundwork records carry addedSugar false; this one lists 7 g of date sugar.',
  },
  {
    where: 'products/groundwork-organic-mocha-cold-brew-latte.json',
    claim: 'the strongest of the four Groundwork variants',
    basis: 'The same claim as the summary above, restated in caffeineNote. Both rest on the same four figures and move together.',
  },
  {
    where: 'products/joe-coffee-honey-oat-latte.json',
    claim: 'the smallest can we track',
    basis: 'Checked 2026-09-23: 7.5 oz is the lowest sizeOz in the database.',
  },
  {
    where: 'products/la-colombe-pumpkin-spice-draft-latte.json',
    claim: 'the only one on the label',
    basis: "About this can's own ingredient list rather than the database: cane sugar is the only sweetener printed on it. A record-local claim, so no other product can make it stale.",
  },
  {
    where: 'products/projo-power-coffee-vanilla-latte.json',
    claim: 'The most protein of any can in our database',
    basis: 'Checked 2026-09-23: 25 g is the top proteinG, and /best/high-protein crowns the same figure from the same field.',
  },
  // ---- /best list copy -----------------------------------------------------
  {
    where: 'listContent.ts -> least-sugar',
    claim: 'The sweetest flavored dairy cans we have checked against a label carry 38 to 39 g',
    basis: 'Checked 2026-09-23: the two Bones cold brew cans at 38 and 39 g are the highest sugarG on any verified record. "We have checked against a label" is the denominator, and it is doing real work — unverified records are excluded.',
  },
  {
    where: 'listContent.ts -> least-sugar',
    claim: 'the best of the rest get down to a single gram',
    basis: 'Checked 2026-09-23: Slate Vanilla at 1 g is the lowest non-zero sugarG, above the sucralose-sweetened zeros named earlier in the same sentence.',
  },
  {
    where: 'listContent.ts -> least-sugar',
    claim: 'less than half of what the sweetest dairy cans carry',
    basis: 'Arithmetic on the 38-39 g figure earlier in the same paragraph: 15 g is under half of 38. Moves with that claim, not independently.',
  },
  {
    where: 'listContent.ts -> least-sugar',
    claim: 'the only cans we list at 0 g',
    basis: 'Checked 2026-10-25: the three Loco Coffee records (Vanilla, Mocha Libre, Churro) are the only ones with sugarG 0, and all three are label-verified.',
  },
  {
    where: 'listContent.ts -> no-added-sugar',
    claim: 'the least-sugar list',
    basis: 'The name of the page at /best/least-sugar, not a claim about a can.',
  },
  {
    where: 'listContent.ts -> most-caffeine',
    claim: 'the strongest cans on this list genuinely replace a large coffee-shop order',
    basis: 'Rests on the 140-200 mg drip figure quoted in the same sentence against the 230-255 mg top of the list (rechecked 2026-11-09, when Holy Cannoli moved from a 250-260 mg brand range to a label-printed 255). Directional, and true across a wide margin.',
  },
  {
    where: 'listContent.ts -> most-caffeine',
    claim: 'tie as the strongest we track, each at a label-printed 255 mg of caffeine',
    basis: 'Checked 2026-11-09: Holy Cannoli and French Toast Cold Brew are the only records at 255 mg, the top caffeineMg in the database, both exact and both label-verified from the photos cited in their sources. Next is Triple Draft at 230 mg. A third can at 255 mg, or anything above it, makes this wrong.',
  },
  {
    where: 'listContent.ts -> most-caffeine',
    claim: 'roughly two of the strongest cans on this list',
    basis: 'Arithmetic against the 400 mg daily figure in the same sentence: two cans at 255 mg (rechecked 2026-11-09). Moves only if the top of the list moves a long way.',
  },
  {
    where: 'listContent.ts -> cheapest-per-can',
    claim: 'The cheapest per-can path for most people',
    basis: 'Advice about how to buy, not a ranking of cans. Nothing in the database confirms or contradicts it.',
  },
  {
    where: 'listContent.ts -> cheapest-per-can',
    claim: 'The lowest price we track is Torke',
    basis: "Checked 2026-11-12: Torke Highlander Grogg at $2.00 per can ($23.95 / 12, from Torke's product page) is the lowest pricePerCan in the database; next is $2.83 (La Colombe's 12-pack Draft Lattes). The record is unverified, which the same sentence says, so it reports the price rather than crowning the can's label figures. The /best/cheapest-per-can title runs on a count for the same reason.",
  },
  {
    where: 'listContent.ts -> cheapest-per-can',
    claim: 'the best real-world deal',
    basis: 'Advice about where to buy, hedged with "often". Not a figure.',
  },
  {
    where: 'listContent.ts -> dairy-free',
    claim: "Most of La Colombe's reformulated Draft Lattes print",
    basis: "Checked 2026-09-23 against the label photos we hold: Caramel, Mocha, Triple, Vanilla and Pumpkin Spice print \"lactose free\" on the front band, the S'mores limited edition does not, and the same sentence names it as the exception. Rechecked 2026-10-09 when the Peppermint Mocha limited edition landed: its can and four-pack box print no lactose-free claim either, so the sentence now names both exceptions, and the five lactose-free cans still outnumber them. Rechecked 2026-12-13 when the Strawberry Mocha limited edition landed: its panel and side-badge photos print lactase in the ingredients and no lactose-free claim, and it is recorded as dairy like the Peppermint Mocha, so the sentence names three exceptions against five lactose-free cans.",
  },
];

// Where each scanned field lives, stably. A listContent string is named by the
// /best slug whose block contains it and a news string by its date, rather than
// by an index that shifts the moment a paragraph is inserted above it.
const sectionAt = (sections, at) => {
  let name = null;
  for (const s of sections) { if (s.at <= at) name = s.name; else break; }
  return name;
};
const stripComments = (s) => s.replace(/\/\*[\s\S]*?\*\//g, ' ').replace(/^\s*\/\/.*$/gm, ' ');
// key: 'value' where the value is long enough to be prose, or a bare string in an
// array (a paragraph). Short literals — slugs, hrefs, labels — are skipped.
const TS_STRING = /(\w+)\s*:\s*'((?:[^'\\\n]|\\.)*)'|'((?:[^'\\\n]|\\.)*)'/g;

const handWritten = [];
for (const [id, d] of Object.entries(PRODUCTS)) {
  for (const key of ['summary', 'caffeineNote', 'tastingNotes', 'tastingCaption']) {
    if (typeof d[key] === 'string' && d[key].trim()) {
      handWritten.push({ where: `products/${id}.json`, key, text: d[key], question: false });
    }
  }
}
for (const [path, label, sectionRe] of [
  ['src/lib/listContent.ts', 'listContent.ts', /^ {2}'([a-z0-9-]+)':\s*\{/gm],
  ['src/lib/news.ts', 'news.ts', /date:\s*'(\d{4}-\d{2}-\d{2})'/g],
]) {
  if (!existsSync(path)) { failures.push(`${path} is missing, so its copy went unscanned for superlatives`); continue; }
  const body = stripComments(readFileSync(path, 'utf8'));
  const sections = [...body.matchAll(sectionRe)].map((m) => ({ at: m.index, name: m[1] }));
  if (!sections.length) {
    failures.push(`${label}: found no sections to key its strings by — this scanner is broken, not the copy`);
  }
  for (const m of body.matchAll(TS_STRING)) {
    const key = m[1] ?? null;
    const text = (m[2] ?? m[3] ?? '').replace(/\\'/g, "'");
    if (text.length < 30) continue;
    handWritten.push({
      where: `${label} -> ${sectionAt(sections, m.index) ?? '(top)'}`,
      key: key ?? 'paragraph',
      text,
      question: key === 'q',
    });
  }
}

let superlativeFields = 0, superlativeClaims = 0;
for (const entry of SUPERLATIVE_CLAIMS) {
  if (!entry.basis || entry.basis.trim().length < 20) {
    failures.push(`SUPERLATIVE_CLAIMS entry "${entry.claim}" has no basis written down — an allowlist without reasons is a mute button`);
  }
}
const usedClaims = new Set();
for (const field of handWritten) {
  superlativeFields++;
  // Blank out every reviewed claim that is actually in this field, then read what
  // is left. Same idiom as the qualified-figure sweep above: an exemption is a
  // listed phrase, never a loosened pattern.
  let said = field.text;
  for (const entry of SUPERLATIVE_CLAIMS) {
    if (!said.includes(entry.claim)) continue;
    if (!field.where.startsWith(entry.where)) {
      failures.push(
        `SUPERLATIVE_CLAIMS says "${entry.claim}" lives in ${entry.where}, but it was found in ${field.where} — ` +
        `move the entry or the copy, so the basis stays attached to the sentence it describes`,
      );
    }
    usedClaims.add(entry.claim);
    said = said.split(entry.claim).join(' '.repeat(entry.claim.length));
  }
  if (field.question) continue;   // a heading asks; the answer below it claims
  superlativeClaims++;
  const hits = [
    ...said.matchAll(DEFINITE_SUPERLATIVE),
    ...[...said.matchAll(LEADING_SUPERLATIVE)].filter((m) => /[A-Z]/.test(m[0])),
  ];
  for (const h of hits) {
    const a = Math.max(0, h.index - 60), b = Math.min(said.length, h.index + h[0].length + 80);
    failures.push(
      `${field.where} (${field.key}): unreviewed superlative "${h[0].trim()}" in ` +
      `"…${field.text.slice(a, b).replace(/\s+/g, ' ')}…" — nothing recomputes this sentence, so add it to ` +
      `SUPERLATIVE_CLAIMS with the basis you checked it against, or rewrite it without the crown`,
    );
  }
}
// An entry whose claim is nowhere in the copy has outlived its sentence, and the
// next person to read the allowlist would be reading a basis for writing that is
// gone. Same rule as the stale-EDITION_IMAGES check in check-data.mjs.
for (const entry of SUPERLATIVE_CLAIMS) {
  if (!usedClaims.has(entry.claim)) {
    failures.push(`stale SUPERLATIVE_CLAIMS entry: "${entry.claim}" is in no hand-written field any more (was ${entry.where})`);
  }
}

/* ---- spelled-out counts are recomputed from the records ---------------------
 * The same hand-written copy, read for the other claim that goes stale in
 * silence: a count written as a word. Every group above parses digits, so
 * "Fourteen cans qualify" sat above a fifteen-row table on 2026-10-25 and passed,
 * and the same scan then found "ten cans publish 5 g of added sugar or less"
 * where the records said thirteen, two batches after the sentence was written.
 *
 * A count, unlike a superlative, can usually be recomputed, so the bar is higher
 * than a written basis: each entry in COUNT_CLAIMS carries a `count` that
 * re-derives the number from the product JSONs, and the build fails the day the
 * word and the records disagree. Only a count that is not about our database —
 * a brand's own statement, a pack size, arithmetic, a dated news entry, which
 * records what was true on its date — takes a `basis` instead.
 *
 * What is scanned: a number word from two to twenty, followed within five words
 * by what we count — cans, lattes, flavors, SKUs, records, brands. "One" is left
 * out: "one table", "one of", "one coconut alongside it" would bury the counts
 * that matter, the same trade the superlative group makes over bare "most".
 */
const NUMBER_WORDS = ['two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten', 'eleven',
  'twelve', 'thirteen', 'fourteen', 'fifteen', 'sixteen', 'seventeen', 'eighteen', 'nineteen', 'twenty'];
const NUMBER_WORD = new RegExp(String.raw`\b(${NUMBER_WORDS.join('|')})\b`, 'i');
const SPELLED_COUNT = new RegExp(
  String.raw`\b(?:${NUMBER_WORDS.join('|')})\b(?:\s+[\w&'’-]+){0,5}?\s+(?:cans?|lattes?|flavou?rs?|SKUs?|records?|brands?)\b`, 'gi');
const wordValue = (w) => NUMBER_WORDS.indexOf(w.toLowerCase()) + 2;

const RECORDS = Object.entries(PRODUCTS).map(([id, d]) => ({ id, ...d }));
const countOf = (f) => RECORDS.filter(f).length;

/** Spelled-out counts in hand-written copy.
 *
 *  `where`  as in SUPERLATIVE_CLAIMS: the field it lives in, checked.
 *  `claim`  the phrase verbatim, holding exactly one number word.
 *  `count`  re-derives that number from the records. Write the filter the
 *           sentence actually means, so a new can that belongs in it moves it.
 *  `basis`  instead of `count`, only for a number that is not a count of our
 *           records; say why it cannot be recomputed.
 */
const COUNT_CLAIMS = [
  // ---- /best list copy -----------------------------------------------------
  {
    where: 'listContent.ts -> least-sugar',
    claim: 'Loco Coffee\'s three zero-sugar lattes',
    count: () => countOf((d) => d.brandSlug === 'loco-coffee' && d.sugarG === 0),
  },
  {
    where: 'listContent.ts -> least-sugar',
    claim: 'Bee Keeper\'s five lattes',
    count: () => countOf((d) => d.brandSlug === 'beekeeper-coffee'),
  },
  {
    where: 'listContent.ts -> most-caffeine',
    claim: 'roughly two of the strongest cans',
    basis: 'Arithmetic against the FDA\'s 400 mg a day, not a count of records; its SUPERLATIVE_CLAIMS entry holds the reasoning.',
  },
  {
    where: 'listContent.ts -> high-protein',
    claim: 'the six cans ranked above it',
    // Above Beforeyouspeak on /best/high-protein, which sorts lattes by protein.
    count: () => {
      const byos = PRODUCTS['beforeyouspeak-protein-coffee-iced-vanilla-latte'];
      return byos ? countOf((d) => d.type === 'latte' && (d.proteinG ?? 0) > byos.proteinG) : NaN;
    },
  },
  {
    where: 'listContent.ts -> no-added-sugar',
    claim: 'Sixteen cans qualify',
    // The filter on /best/no-added-sugar in src/lib/products.ts.
    count: () => countOf((d) => d.addedSugar === false),
  },
  {
    where: 'listContent.ts -> no-added-sugar',
    claim: 'Slate\'s five lattes',
    count: () => countOf((d) => d.brandSlug === 'slate' && d.addedSugar === false),
  },
  {
    where: 'listContent.ts -> no-added-sugar',
    claim: 'three of its oat milk lattes',
    // Pop & Bottle's date-sweetened cans: the ones with nothing added. The fourth,
    // the Matcha, is the coconut-nectar can the next paragraph names.
    count: () => countOf((d) => d.brandSlug === 'pop-and-bottle' && d.milk === 'oat' && d.addedSugar === false),
  },
  {
    where: 'listContent.ts -> no-added-sugar',
    claim: 'sixteen cans publish 5 g of added sugar or less',
    count: () => countOf((d) => d.addedSugarG > 0 && d.addedSugarG <= 5),
  },
  {
    where: 'listContent.ts -> no-added-sugar',
    claim: 'Bee Keeper\'s five honey-sweetened lattes',
    count: () => countOf((d) => d.brandSlug === 'beekeeper-coffee' && d.addedSugarG > 0 && d.addedSugarG <= 5),
  },
  {
    where: 'listContent.ts -> no-added-sugar',
    claim: 'Bones Coffee\'s five flavored lattes',
    count: () => countOf((d) => d.brandSlug === 'bones-coffee' && d.addedSugarG === 5),
  },
  {
    where: 'listContent.ts -> dairy-free',
    claim: 'two almond cans',
    count: () => countOf((d) => d.dairyFree && d.milk === 'almond'),
  },
  // ---- product copy ---------------------------------------------------------
  {
    where: 'products/la-colombe-triple-draft-latte.json',
    claim: 'Three shots in the same frothy can',
    basis: 'Espresso shots in one can, not a count of cans.',
  },
  {
    where: 'products/throne-coffee-latte.json',
    claim: 'Throne says its three flavored lattes',
    basis: 'Attributed to Throne: the size of its flavored line as the brand describes it, which our records need not match.',
  },
  // ---- news: each entry records what was true on its date ------------------
  {
    where: 'news.ts -> 2026-11-12',
    claim: 'two oat milk lattes',
    basis: 'A dated news entry: the two Raposa lattes added on 2026-11-12 (a Flat White added the same day was removed as not a latte).',
  },
  {
    where: 'news.ts -> 2026-11-12',
    claim: 'all four Death Wish lattes',
    basis: 'A dated news entry: the four Death Wish records on 2026-11-12, each with a cited label photo matching its panel.',
  },
  {
    where: 'news.ts -> 2026-10-03',
    claim: 'Three of the four Throne Sport Coffee cans we track',
    basis: 'A dated news entry: what we tracked on 2026-10-03. Recomputing it would rewrite history the day a fifth Throne can lands.',
  },
  {
    where: 'news.ts -> 2026-09-14',
    claim: 'Two La Colombe cans we were not tracking',
    basis: 'A dated news entry: the two SKUs added on 2026-09-14.',
  },
  {
    where: 'news.ts -> 2026-09-10',
    claim: 'six 8 oz cans',
    basis: 'A pack size in a price, not a count of records.',
  },
];

let countFields = 0, countChecks = 0;
for (const entry of COUNT_CLAIMS) {
  const words = entry.claim.match(new RegExp(NUMBER_WORD.source, 'gi')) ?? [];
  // Only a recomputed claim has to say which word is the count.
  if (entry.count && words.length !== 1) {
    failures.push(`COUNT_CLAIMS entry "${entry.claim}" holds ${words.length} number words, expected exactly one to recompute`);
  }
  if (!entry.count && (!entry.basis || entry.basis.trim().length < 20)) {
    failures.push(`COUNT_CLAIMS entry "${entry.claim}" has neither a count to recompute nor a basis written down`);
  }
}
const usedCounts = new Set();
for (const field of handWritten) {
  if (field.question) continue;
  countFields++;
  let said = field.text;
  for (const entry of COUNT_CLAIMS) {
    if (!said.includes(entry.claim)) continue;
    if (!field.where.startsWith(entry.where)) {
      failures.push(
        `COUNT_CLAIMS says "${entry.claim}" lives in ${entry.where}, but it was found in ${field.where} — ` +
        `move the entry or the copy, so the count stays attached to the sentence it describes`,
      );
    }
    usedCounts.add(entry.claim);
    said = said.split(entry.claim).join(' '.repeat(entry.claim.length));
    if (!entry.count) continue;
    countChecks++;
    const word = entry.claim.match(NUMBER_WORD)[1];
    const stated = wordValue(word), actual = entry.count();
    if (stated !== actual) {
      failures.push(
        `${field.where}: "${entry.claim}" says ${word} (${stated}), the records count ${actual} — ` +
        `rewrite the sentence, then update the claim in COUNT_CLAIMS to match`,
      );
    }
  }
  for (const m of said.matchAll(SPELLED_COUNT)) {
    const a = Math.max(0, m.index - 60), b = Math.min(said.length, m.index + m[0].length + 60);
    failures.push(
      `${field.where} (${field.key}): unchecked count "${m[0]}" in "…${field.text.slice(a, b).replace(/\s+/g, ' ')}…" — ` +
      `add it to COUNT_CLAIMS with a count that recomputes it, or a basis if it is not a count of our records`,
    );
  }
}
for (const entry of COUNT_CLAIMS) {
  if (!usedCounts.has(entry.claim)) {
    failures.push(`stale COUNT_CLAIMS entry: "${entry.claim}" is in no hand-written field any more (was ${entry.where})`);
  }
}

// (e) /table — "N Cans, One Table"
if (existsSync('dist/table.html')) {
  const h = readFileSync('dist/table.html', 'utf8');
  const t = titleOf(h);
  titlePages.table++;
  const n = bodyRows(h).length;
  const m = (t ?? '').match(/(\d+) Cans, One Table$/);
  titleClaims++;
  if (!m) failures.push(`table.html: title "${t}" is not in the "N Cans, One Table" form`);
  else if (parseInt(m[1], 10) !== n) failures.push(`table.html: title counts ${m[1]} cans, the table lists ${n}`);
}

// (f) the full table's default order, and the brand tile that stands in for a
// photo. The homepage and /table list label-checked cans first, then the rest,
// each group in brand-then-name order — a default order, not a ranking, and the
// note above the table says so. A can with no photo shows its brand's initials
// (brandInitials in src/lib/names.ts), hidden from screen readers; a can with a
// photo shows the photo. Copied here because plain node cannot import TypeScript,
// and pinned to known outputs so the copy cannot drift.
const brandInitials = (brand) => {
  const [first, ...rest] = brand.split(/\s+/);
  const core = (first + (' ' + rest.join(' ')).replace(/\s+(?:Sport|Coffee|Roasting|Brewing|Brew|Company|Co\.)(?=\s|$)/gi, '')).trim();
  const words = core.split(/\s+/).filter((w) => /[a-z0-9]/i.test(w) && !/^(?:and|the|of)$/i.test(w));
  return (words.length >= 2 ? words[0][0] + words[1][0] : (words[0] ?? brand)[0]).toUpperCase();
};
for (const [b, want] of [['Pop & Bottle', 'PB'], ['RISE Brewing Co.', 'R'], ['La Colombe', 'LC'], ['Great Lakes Coffee Roasting Company', 'GL'], ['illy', 'I'], ['Mr. Brown', 'MB']]) {
  if (brandInitials(b) !== want) failures.push(`check-claims brandInitials copy: "${b}" gives "${brandInitials(b)}", expected "${want}" — resync with src/lib/names.ts`);
}
const TILE_TIP = "No photo yet. We haven't had this can in hand.";
const byBrandThenName = Object.entries(PRODUCTS)
  .sort(([, a], [, b]) => a.brand.localeCompare(b.brand) || a.name.localeCompare(b.name));
const DEFAULT_ORDER = [...byBrandThenName.filter(([, r]) => r.verified), ...byBrandThenName.filter(([, r]) => !r.verified)].map(([id]) => id);
let orderChecks = 0, tileChecks = 0, tilePages = 0;
const tablePagesToRead = [
  ['index.html', true], ['table.html', true],
  ...(existsSync('dist/brands') ? readdirSync('dist/brands').filter((f) => f.endsWith('.html')).map((f) => [`brands/${f}`, false]) : []),
];
for (const [f, ordered] of tablePagesToRead) {
  if (!existsSync(`dist/${f}`)) continue;
  const h = readFileSync(`dist/${f}`, 'utf8');
  const tb = h.match(/<table id="products"[\s\S]*?<tbody[^>]*>([\s\S]*?)<\/tbody>/);
  if (!tb) { if (ordered) failures.push(`${f}: no #products table found`); continue; }
  tilePages++;
  const ids = [];
  for (const [, row] of tb[1].matchAll(/<tr[^>]*>([\s\S]*?)<\/tr>/g)) {
    const id = (row.match(/href="\/latte\/([^"]+)"/) || [])[1];
    const r = PRODUCTS[id];
    if (!r) { failures.push(`${f}: table row links to ${id}, which is no record`); continue; }
    ids.push(id);
    tileChecks++;
    const tile = row.match(/<span class="thumb thumb-ph"([^>]*)>([\s\S]*?)<\/span>/);
    const photo = /<img[^>]*class="thumb"/.test(row);
    if (r.image) {
      if (!photo || tile) failures.push(`${f}: ${id} has a photo but its row shows ${tile ? 'a brand tile' : 'no image'}`);
      continue;
    }
    if (!tile) { failures.push(`${f}: ${id} has no photo and its row shows no brand tile`); continue; }
    const [, attrs, inner] = tile;
    if (text(inner) !== brandInitials(r.brand)) failures.push(`${f}: brand tile for ${id} reads "${text(inner)}", expected "${brandInitials(r.brand)}" from "${r.brand}"`);
    if (!/aria-hidden="true"/.test(attrs)) failures.push(`${f}: brand tile for ${id} is not aria-hidden, so a screen reader reads the initials`);
    if (text((attrs.match(/data-tip="([^"]*)"/) || [])[1] ?? '') !== TILE_TIP) failures.push(`${f}: brand tile for ${id} lacks the note "${TILE_TIP}"`);
  }
  if (!ordered) continue;
  orderChecks++;
  const first = ids.findIndex((id, i) => id !== DEFAULT_ORDER[i]);
  if (ids.length !== DEFAULT_ORDER.length || first !== -1) {
    failures.push(`${f}: table is not in the default order (label-checked first, then brand and name) — row ${first + 1} is ${ids[first] ?? '(none)'}, expected ${DEFAULT_ORDER[first] ?? '(none)'}`);
  }
  if (!/id="order-note"[^>]*>[^<]*label-checked cans first[^<]*Not a ranking/i.test(h)) failures.push(`${f}: the note saying the table opens label-checked first, and is not a ranking, is missing`);
}

totalClaims = strongestClaims + markClaims + compareClaims + caffeineClaims + guideClaims + discloseClaims + titleClaims + sweepCells + proseClaims + ratingClaims + superlativeClaims + countChecks;

// ---- the zero-coverage guard ----
// The guide row counts declared guides, not discovered ones, so "no guide pages
// were found" fails here instead of skipping the row.
//
// The minimums are the real expected counts, not 1. A minimum of 1 let the compare
// group fall from 45 claims to 6 — when a <sup> marker was added inside the table
// cells its selector read — and still report a pass. A floor that only catches
// total blindness does not catch a group going nearly blind, so each is set just
// under what the group inspects today and has to be raised, deliberately, when the
// content it covers shrinks.
// 24 crowns are read today: the hub sentences and their schema copies, the
// "strongest first" orderings, the guide's three crown cards and per-ounce line, four
// homepage picks and the tiles that may crown. 1095 sourcing-mark checks: every
// Caffeine cell, every brand figure in prose, each product page's own figure.
const CROWN_FLOOR = 20, MARK_FLOOR = 1000;
const groups = [
  ['compare pages', comparePages, 'compare claims', compareClaims, 40],
  // The figure, rank and count on every product page that carries a figure, at
  // least — so the floor follows the records rather than a constant that drifts
  // out of date as the database grows.
  ['product caffeine sections', caffeinePages, 'caffeine-section claims', caffeineClaims, withCaffeine.length * 3],
  ['brand caffeine guides', Math.max(guidePages, EXPECTED_GUIDES.length), 'brand guide claims', guideClaims, 6],
  ['compare pages', disclosePages, 'sourcing-disclosure checks', discloseClaims, 150],
  ['titled pages', Object.values(titlePages).reduce((a, b) => a + b, 0), 'title claims', titleClaims, 190],
  // Six hubs print the sentence today, each twice (the FAQ and its schema copy).
  // Crowns across hubs, the guide and the homepage; floor set just under today's
  // count (see the summary line), so losing a whole page shape trips it.
  ['pages that can crown a can', titlePages.brands, 'crowns', strongestClaims, CROWN_FLOOR],
  // Every Caffeine cell, every brand figure in prose, and each product page's own
  // stat card and sentence.
  ['pages with a caffeine figure', sweepTables, 'sourcing-mark checks', markClaims, MARK_FLOOR],
  ['tables with a Caffeine column', sweepTables, 'swept caffeine cells', sweepCells, 200],
  ['prose blocks naming a can', proseBlocks, 'prose figure checks', proseClaims, 150],
  // Two checks land on every product page whether or not it is rated (the gate, in
  // both directions, and "an unrated page prints nothing"), so the floor is the
  // page count and does not move when the number of ratings does. A site with no
  // ratings at all still has to prove no page is claiming one.
  ['product pages', ratingPages, 'rating and schema-gate checks', ratingClaims, ratingPages],
  // An absolute floor, not one derived from the scan. Deriving it from
  // superlativeFields would make the row self-referential: a string-literal regex
  // that stopped matching listContent.ts would drop the count and the floor
  // together and still report a pass, which is the exact near-blindness the note
  // above is about. 218 fields are scanned today: 169 product records and 49
  // strings out of the two TypeScript modules. The floor sits above the products
  // alone, so losing either source trips it. The stale-entry rule below catches
  // the same failure from the other side, loudly.
  ['hand-written fields', superlativeFields, 'superlative reviews', superlativeClaims, 200],
  // Ten counts are recomputed today. The floor sits just under, so a scan that
  // stops finding listContent.ts loses most of them and trips it.
  ['hand-written fields', countFields, 'recomputed spelled-out counts', countChecks, 9],
  // One per /best list: seven today, one per entry in bestPages.
  ['/best lists', titlePages.best, 'sorted-column checks', bestSortChecks, 7],
  // The homepage and /table, each held to the default order.
  ['full tables', tilePages, 'default-order checks', orderChecks, 2],
  // Every row of the homepage, /table and the brand hubs: 102 cans, three times.
  ['tables', tilePages, 'photo-or-brand-tile rows', tileChecks, 290],
];
for (const [pageWhat, pageN, claimWhat, claimN, min] of groups) {
  if (pageN > 0 && claimN < min) {
    failures.push(`parsed ${claimN} ${claimWhat} across ${pageN} ${pageWhat}, under the floor of ${min} — the checker's selectors are broken, or the floor needs a deliberate change`);
  }
}
if (totalClaims === 0) {
  failures.push('parsed 0 claims in total — refusing to report a pass');
}

if (failures.length) {
  console.error(`\n  Claim cross-check FAILED — ${failures.length} problem(s):\n`);
  for (const f of failures) console.error('   • ' + f);
  console.error('');
  process.exit(1);
}

const titled = Object.entries(titlePages).filter(([, n]) => n > 0);
console.log(
  `  Claims OK — ${totalClaims} numeric claims cross-checked against their own tables ` +
  `(${compareClaims} across ${comparePages} compare pages, ${caffeineClaims} across ${caffeinePages} product caffeine sections, ` +
  `${guideClaims} across ${guidePages} brand caffeine guide${guidePages === 1 ? '' : 's'}, ` +
  `${discloseClaims} sourcing-disclosure checks across ${disclosePages} compare pages, ` +
  `${titleClaims} title claims across ${titled.reduce((a, [, n]) => a + n, 0)} pages ` +
  `[${titled.map(([k, n]) => `${k} ${n}`).join(', ')}], ` +
  `${strongestClaims} crowns (brand hubs, caffeine guides, homepage picks and tiles) each resting on a label-read figure, ` +
  `${homePicks} homepage pick cards held to their own can's figure, page and buy links (${homeTieChecks} exact ties held to the buy-link tie-break), ${homeCounts} homepage sourcing counts recomputed, ` +
  `${bestSortChecks} /best tables with one sorted column, next to Product and in the list's order, ` +
  `${orderChecks} full tables in the default order (label-checked first), ${tileChecks} rows across ${tilePages} tables showing a photo or a brand tile, ` +
  `${markClaims} sourcing-mark checks (every brand-published caffeine figure marked, no label-read one), ` +
  `${sweepCells} caffeine cells swept across ${sweepTables} tables for a dropped qualifier, ` +
  `${proseClaims} prose figure checks across ${proseBlocks} blocks naming a can, ` +
  `${ratingClaims} rating and schema-gate checks across ${ratingPages} product pages, ` +
  `${ratedPages} of them rated; ` +
  `${superlativeClaims} hand-written field(s) read for an unreviewed superlative, against ` +
  `${SUPERLATIVE_CLAIMS.length} reviewed claim(s); ${countChecks} spelled-out count(s) recomputed from the records, ` +
  `${COUNT_CLAIMS.filter((e) => !e.count).length} more carrying a written basis).`
);
