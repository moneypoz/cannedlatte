// Display-name helpers. Deliberately free of astro:content imports so tests and
// build-time checks can import this module directly under plain node.

/** Anything with a brand and a product name — avoids depending on the collection type. */
export type Named = { brand: string; name: string };

/** Collapse an adjacent repeated word. The brand and the product name are stored
 *  separately and are each correct on their own, but concatenating "Throne Sport
 *  Coffee" with "Coffee Latte" reads as a typo. Case-insensitive, keeps the first
 *  spelling. Only one product in the database currently trips this. */
export const dedupeWords = (s: string) => s.replace(/\b(\w+)(\s+\1\b)+/gi, '$1');

export const fullName = (p: Named) => dedupeWords(`${p.brand} ${p.name}`);

// Compact display name for tight UI (homepage tiles, matchup cards). Drops
// corporate suffixes and a trailing product-type word, but only while something
// meaningful is left — the full name still belongs in titles and on /latte.
export const shortName = (p: Named) => {
  const full = fullName(p);
  const s = full.replace(/\s+Coffee\s+(Company|Co\.)/i, '');
  const trimmed = s.replace(/\s+(Cold Brew Latte|Latte)$/i, '');
  // Deduped again: dropping a suffix from the middle can bring two identical
  // words together that weren't adjacent in the full name.
  const deduped = dedupeWords(trimmed);
  return deduped.split(/\s+/).length >= 2 ? deduped : s;
};

/** Clip to `max` characters at a word boundary, ellipsis included in the budget.
 *  Falls back to a hard cut when the last space sits in the first half, so a name
 *  whose opening word is very long is still clipped rather than collapsed to "…". */
export const clipName = (s: string, max: number) => {
  if (s.length <= max) return s;
  const cut = s.slice(0, max - 1);
  const at = cut.lastIndexOf(' ');
  const base = at >= Math.floor((max - 1) / 2) ? cut.slice(0, at) : cut;
  return base.replace(/[\s,:;.\-–—]+$/, '') + '…';
};

/** Words a brand carries that say what it sells rather than who it is. Dropped,
 *  in a title only, before anything of the product name is. */
const GENERIC_BRAND_WORDS = /\s+(?:Sport|Coffee|Roasting|Brewing|Brew|Company|Co\.)(?=\s|$)/gi;

/** The brand cut down to the words that identify it: "Death Wish Coffee" →
 *  "Death Wish", "Great Lakes Coffee Roasting Company" → "Great Lakes". The first
 *  word always survives, so a brand is never reduced to nothing. */
export const coreBrand = (brand: string) => {
  const [first, ...rest] = brand.split(/\s+/);
  return (first + (' ' + rest.join(' ')).replace(GENERIC_BRAND_WORDS, '')).trim();
};

/** One or two letters for a brand tile, the stand-in for a can we have no photo
 *  of. Read from coreBrand(), so the generic words go first ("RISE Brewing Co."
 *  -> "RISE" -> "R"), and from words only: a connector such as "&" or "and" is
 *  not a word of the name ("Pop & Bottle" -> "PB"). Two or more words give the
 *  first letters of the first two; one word gives its first letter. Brands may
 *  share initials (RISE, Raposa and Rarebird are all "R"): the tile always sits
 *  beside the can's full name, so it never has to identify the brand alone, and
 *  invented letter pairs would read as abbreviations the brands don't use. */
export const brandInitials = (brand: string) => {
  const words = coreBrand(brand).split(/\s+/).filter((w) => /[a-z0-9]/i.test(w) && !/^(?:and|the|of)$/i.test(w));
  const letters = words.length >= 2 ? words[0][0] + words[1][0] : (words[0] ?? brand)[0];
  return letters.toUpperCase();
};

/** The longest form of a name that fits `max`: the full name, else the compact one
 *  the charts use, else that with the brand cut to its core, else that clipped.
 *  Titles have a character budget, and the name is what gives way inside it — the
 *  number never does, since the number is the reason the title was retemplated.
 *
 *  The brand gives way before the product name because clipping cuts from the end,
 *  and the end is the flavor: three Death Wish cans all titled "Death Wish
 *  Coffee…: Up to 120 mg Caffeine, 16 g Sugar", and three Throne cans sharing
 *  another, were six pages Google could not tell apart. "Death Wish Caramel" can
 *  be. */
export const fitName = (p: Named, max: number) => {
  const full = fullName(p);
  if (full.length <= max) return full;
  const short = shortName(p);
  if (short.length <= max) return short;
  const core = shortName({ brand: coreBrand(p.brand), name: p.name });
  return core.length <= max ? core : clipName(core, max);
};
