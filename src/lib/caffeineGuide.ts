import type { Product } from './products';
import { caffeineChecked, caffeineCrownable } from './titles';

/* ---- a brand's caffeine guide, as a section of its hub -------------------
 * This was its own page at /caffeine/<brandSlug> until December 2026. Google
 * crawled /caffeine/la-colombe and left it "Crawled – currently not indexed" from
 * September on, beside a hub that answered half the same question, so the guide
 * was folded into /brands/<brandSlug>#caffeine and its URL 301s there
 * (public/_redirects). What it carried is kept whole: the range, the per-ounce
 * column, the can-size and tea notes, and the flavor FAQs.
 *
 * Nothing numeric here is typed by hand. The answer sentence, the table, the
 * per-ounce column and the FAQ answers all recompute from the brand's records,
 * and check-claims.mjs re-reads the built section and cross-checks its prose
 * against its own table.
 *
 * The FAQ list names La Colombe flavors by id: it is the questions Search Console
 * showed arriving. A second brand registered in brandCaffeineGuides gets the
 * oat-milk question and whichever of these ids it has, which is none — give it
 * its own before registering it. */

const WORDS = ['zero', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten', 'eleven', 'twelve'];
const count = (n: number) => WORDS[n] ?? String(n);
const prose = (arr: string[]) => (arr.length > 1 ? `${arr.slice(0, -1).join(', ')} and ${arr.at(-1)}` : (arr[0] ?? ''));

export function caffeineGuide(items: Product[]) {
  type Row = Product;
  const brand = items[0]!.data.brand;

  const mgOf = (p: Row) => p.data.caffeineMg!;
  const ozOf = (p: Row) => (p.data.sizeOz ? +(mgOf(p) / p.data.sizeOz).toFixed(1) : null);
  // Kept as a number for sorting and comparison, but printed to a fixed decimal so a
  // whole-number result (135 over 9) doesn't render as "15" in a column of "17.3"s.
  const ozText = (p: Row) => ozOf(p)?.toFixed(1) ?? '—';

  // Strongest first, alphabetical inside a tie so the flavors that share a figure
  // hold a stable order between builds.
  const ranked = items
    .filter((p) => p.data.caffeineMg != null)
    .sort((a, b) => mgOf(b) - mgOf(a) || a.data.name.localeCompare(b.data.name));
  const unknown = items.filter((p) => p.data.caffeineMg == null);

  const strongest = ranked[0]!;
  const weakest = ranked[ranked.length - 1]!;
  const maxMg = mgOf(strongest);
  const minMg = mgOf(weakest);

  // This section is only about caffeine, so "unverified" here means the caffeine
  // figure was not read off a can — which a label-verified record can still be, when
  // its label prints none (caffeineChecked).
  const checked = (p: Row) => caffeineChecked(p.data);
  // The stat cards and the per-ounce sentence crown a can ("strongest — X", "the most
  // concentrated"). A crown needs a single holder whose figure is label-read and exact;
  // otherwise the card or clause is left out and the table still reports every figure.
  const soleCrownable = (p: Row | null, peers: Row[]) =>
    !!p && caffeineCrownable(p.data) && peers.filter((x) => x !== p).length === 0;
  const crownStrongest = soleCrownable(strongest, ranked.filter((x) => mgOf(x) === maxMg));
  const crownWeakest = soleCrownable(weakest, ranked.filter((x) => mgOf(x) === minMg));

  // A tea-based can (La Colombe's matcha) is a canned latte with a printed figure,
  // so it belongs in a table of every canned latte. But its caffeine comes from tea,
  // and without a word it would read as the line's mildest coffee. So it stays in,
  // and wherever it would set the low end the section names it as tea and gives the
  // coffee-only floor too.
  const tea = ranked.filter((p) => p.data.base === 'tea');
  const coffee = ranked.filter((p) => p.data.base !== 'tea');
  const coffeeWeakest = coffee[coffee.length - 1] ?? null;
  const teaNote = tea.length
    ? `${prose(tea.map((p) => p.data.name))} ${tea.length === 1 ? 'is' : 'are'} tea-based, with no coffee in the can${
        coffeeWeakest && tea.includes(weakest)
          ? `; the coffee lattes start at ${mgOf(coffeeWeakest)} mg (${coffeeWeakest.data.name})`
          : ''
      }.`
    : null;

  // --- can sizes: the line is not one format, and the odd can out changes how the
  // per-can column should be read. Worked out rather than asserted, so a future
  // size change rewrites the sentence instead of leaving it wrong.
  const sizeTally = new Map<number, number>();
  for (const p of ranked) if (p.data.sizeOz != null) sizeTally.set(p.data.sizeOz, (sizeTally.get(p.data.sizeOz) ?? 0) + 1);
  const sizeGroups = [...sizeTally.entries()].sort((a, b) => b[1] - a[1]);
  const commonSize = sizeGroups[0]?.[0] ?? null;
  const oddSized = ranked.filter((p) => p.data.sizeOz != null && p.data.sizeOz !== commonSize);
  const oddSizes = [...new Set(oddSized.map((p) => p.data.sizeOz))];
  const sizeNote =
    commonSize != null && oddSized.length > 0
      ? `The line is not one format: ${prose(sizeGroups.map(([oz, n]) => `${count(n)} ${n === 1 ? 'can is' : 'cans are'} ${oz} oz`))}. Per-can and per-ounce therefore do not rank these flavors the same way.${
          oddSizes.length === 1 ? ` The ${oddSizes[0]} oz cans are ${prose(oddSized.map((p) => p.data.name))}.` : ''
        }`
      : null;

  // --- per ounce: the two orders disagree, and which can moves furthest between
  // them is the one thing here the brand never publishes.
  const ozRanked = ranked.filter((p) => ozOf(p) != null).sort((a, b) => ozOf(b)! - ozOf(a)!);
  const ozLeader = ozRanked[0] ?? null;
  const ozTrailer = ozRanked[ozRanked.length - 1] ?? null;
  const canRank = new Map(ranked.map((p, i) => [p.id, i + 1]));
  const ozRank = new Map(ozRanked.map((p, i) => [p.id, i + 1]));
  const mover =
    ozRanked
      .map((p) => ({ p, from: canRank.get(p.id)!, to: ozRank.get(p.id)! }))
      .sort((a, b) => Math.abs(b.from - b.to) - Math.abs(a.from - a.to))[0] ?? null;
  const moved = mover && mover.from !== mover.to ? mover : null;
  const crownOzLeader = soleCrownable(ozLeader, ozRanked.filter((x) => ozLeader && ozOf(x) === ozOf(ozLeader)));
  const crownOzTrailer = soleCrownable(ozTrailer, ozRanked.filter((x) => ozTrailer && ozOf(x) === ozOf(ozTrailer)));

  // --- how each figure is sourced. A number is only ours once it has been read off
  // a can, so an unverified row says so here too.
  const sourcePhrase = (p: Row) =>
    p.data.caffeineNote
      ? `${p.data.caffeineNote}${checked(p) ? '' : ' — a brand figure we have not yet checked against a label'}.`
      : checked(p)
        ? 'Read off the can.'
        : 'From the brand, not yet checked against a label.';
  const unverified = ranked.filter((p) => !checked(p));

  // --- FAQs, phrased as the queries that actually arrive, answered number first ---
  const byId = (id: string) => ranked.find((p) => p.id === id) ?? null;
  const peersAt = (p: Row) => ranked.filter((x) => x.id !== p.id && mgOf(x) === mgOf(p));

  const perCan = (p: Row) =>
    `${brand} ${p.data.name} has ${mgOf(p)} mg of caffeine per ${p.data.sizeOz} oz can${ozOf(p) != null ? `, or ${ozOf(p)} mg per ounce` : ''}.`;

  const everyday = byId('la-colombe-everyday-draft-latte');
  const pumpkin = byId('la-colombe-pumpkin-spice-draft-latte');
  const vanilla = byId('la-colombe-vanilla-draft-latte');
  const oats = ranked.filter((p) => p.data.milk === 'oat');

  const peerSentence = (p: Row) => {
    const peers = peersAt(p);
    return peers.length
      ? ` That is the same figure as ${prose(peers.map((x) => x.data.name))}, which all share the ${mgOf(p)} mg espresso base.`
      : '';
  };

  // How this can's format compares with the rest of the line. Counted, not stated:
  // "the one 9 oz can" stopped being true the moment a second 9 oz flavor landed.
  const sizeClause = (p: Row) => {
    if (commonSize == null || p.data.sizeOz == null || p.data.sizeOz === commonSize) return '';
    const peers = ranked.filter((x) => x.id !== p.id && x.data.sizeOz === p.data.sizeOz);
    return peers.length
      ? ` That is one of ${count(peers.length + 1)} ${p.data.sizeOz} oz cans in a line that is otherwise ${commonSize} oz.`
      : ` That is the only ${p.data.sizeOz} oz can in a line that is otherwise ${commonSize} oz.`;
  };

  const oatVerified = oats.filter((p) => checked(p));
  const oatUnverified = oats.filter((p) => !checked(p));
  const oatSourcing = [
    oatVerified.length
      ? `${prose(oatVerified.map((p) => p.data.name))} ${oatVerified.length === 1 ? 'is' : 'are'} read off the can.`
      : '',
    oatUnverified.length
      ? `${prose(oatUnverified.map((p) => p.data.name))} ${oatUnverified.length === 1 ? 'carries' : 'carry'} ${brand}'s own published figure, which we have not yet checked against a label.`
      : '',
  ]
    .filter(Boolean)
    .join(' ');

  const faqs = [
    everyday && {
      q: `How much caffeine is in ${brand} ${everyday.data.name}?`,
      a: `${perCan(everyday)}${sizeClause(everyday)} ${sourcePhrase(everyday)}`,
    },
    pumpkin && {
      q: `How much caffeine is in ${brand} ${pumpkin.data.name}?`,
      a: `${perCan(pumpkin)}${peerSentence(pumpkin)} ${sourcePhrase(pumpkin)}`,
    },
    vanilla && {
      q: `How much caffeine is in ${brand} ${vanilla.data.name}?`,
      a: `${perCan(vanilla)}${peerSentence(vanilla)} ${sourcePhrase(vanilla)}`,
    },
    oats.length > 0 && {
      q: `Does ${brand} make an oat milk latte and how much caffeine does it have?`,
      a:
        oats.length === 1
          ? `Yes — ${brand}'s ${oats[0]!.data.name} has ${mgOf(oats[0]!)} mg of caffeine per ${oats[0]!.data.sizeOz} oz can${ozOf(oats[0]!) != null ? `, or ${ozOf(oats[0]!)} mg per ounce` : ''}. ${sourcePhrase(oats[0]!)}`
          : `Yes — ${brand} makes ${count(oats.length)} oat milk Draft Lattes: ${prose(
              oats.map((p) => `${p.data.name} at ${mgOf(p)} mg of caffeine per ${p.data.sizeOz} oz can`),
            )}. That works out to ${prose(
              oats.filter((p) => ozOf(p) != null).map((p) => `${ozOf(p)} mg per ounce for the ${p.data.name}`),
            )}. ${oatSourcing}`,
    },
  ].filter(Boolean) as { q: string; a: string }[];

  return {
    brand, ranked, unknown, strongest, weakest, maxMg, minMg, checked, mgOf, ozOf, ozText,
    crownStrongest, crownWeakest, tea, coffeeWeakest, teaNote, sizeNote,
    ozLeader, ozTrailer, moved, crownOzLeader, crownOzTrailer, unverified, faqs, prose,
  };
}

export type CaffeineGuide = ReturnType<typeof caffeineGuide>;
