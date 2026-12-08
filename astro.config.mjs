import { defineConfig } from 'astro/config';
import sitemap from '@astrojs/sitemap';
import { readFileSync, existsSync } from 'node:fs';

const SITE = 'https://cannedlatte.com';
const DIST = new URL('./dist/', import.meta.url);

// <lastmod> comes from the page, not from here. Product pages, brand hubs and /best
// lists pass Base a `lastmod` — the newest `updated` stamp among the cans they render
// — which lands in the built HTML as <meta name="cl-lastmod">. The sitemap is written
// after every page, so serialize reads that tag back. Doing it this way keeps one
// definition of which cans a page holds (the page's own), instead of re-deriving
// bestPages' filters here. Pages without the tag get no <lastmod>: never a build or
// git time, which change on every deploy and teach Google to ignore the field.
const lastmodOf = (url) => {
  const rel = url === SITE || url === `${SITE}/` ? 'index' : url.slice(SITE.length + 1);
  const file = new URL(`${rel}.html`, DIST);
  if (!existsSync(file)) return null;
  return (readFileSync(file, 'utf8').match(/<meta name="cl-lastmod" content="(\d{4}-\d{2}-\d{2})"/) || [])[1] ?? null;
};

// A page that tells Google not to index it has no business in the sitemap: listing
// it asks for the opposite. The robots tag is decided by the page (noindexCan and
// noindexHub in src/lib/products.ts), so the sitemap reads it back out of the built
// HTML the same way it reads <lastmod>, instead of re-deriving the rule here.
const isNoindex = (url) => {
  const rel = url === SITE || url === `${SITE}/` ? 'index' : url.replace(/\/$/, '').slice(SITE.length + 1);
  const file = new URL(`${rel}.html`, DIST);
  return existsSync(file) && /<meta name="robots" content="[^"]*noindex/i.test(readFileSync(file, 'utf8'));
};

export default defineConfig({
  site: SITE,
  integrations: [
    sitemap({
      filter: (page) => !isNoindex(page),
      serialize(item) {
        const lastmod = lastmodOf(item.url);
        if (lastmod) item.lastmod = lastmod;
        return item;
      },
    }),
  ],
  trailingSlash: 'never',
  // Inline every stylesheet: the homepage's two CSS files were render-blocking
  // requests on the critical path to first paint (PageSpeed, Dec 2026). About 17 KB
  // raw, a few KB compressed, carried in each page instead of fetched after it.
  build: { format: 'file', inlineStylesheets: 'always' },
});
