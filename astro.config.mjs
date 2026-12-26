import { defineConfig } from 'astro/config';
import sitemap from '@astrojs/sitemap';
import fs from 'node:fs';
import path from 'node:path';

// Deterministic page-level lastmod lookup from real content timestamps only (no build-time bumping)
function getRealLastmodMap() {
  const map = new Map();
  const site = 'https://2027tizibang.top';
  try {
    const articlesPath = path.resolve('./src/data/articles.json');
    if (fs.existsSync(articlesPath)) {
      const articles = JSON.parse(fs.readFileSync(articlesPath, 'utf-8'));
      for (const a of articles) {
        if (a.slug && a.dateModified) {
          map.set(`${site}/articles/${a.slug}/`, new Date(a.dateModified).toISOString());
        }
      }
    }
    const brandsPath = path.resolve('./src/data/brands.json');
    if (fs.existsSync(brandsPath)) {
      const brands = JSON.parse(fs.readFileSync(brandsPath, 'utf-8'));
      for (const b of brands) {
        if (b.slug && b.dataUpdatedAt) {
          map.set(`${site}/brands/${b.slug}/`, new Date(b.dataUpdatedAt).toISOString());
        }
      }
    }
  } catch {
    // Keep silent fallback; verify-sitemap script validates strictly
  }
  return map;
}

const lastmodMap = getRealLastmodMap();
const excludedPrefixes = ['/search/', '/404'];

export default defineConfig({
  site: 'https://2027tizibang.top',
  trailingSlash: 'always',
  output: 'static',
  build: {
    format: 'directory',
  },
  integrations: [
    sitemap({
      filter: (page) => {
        const url = new URL(page);
        if (url.pathname === '/404.html' || url.pathname === '/404/') return false;
        if (excludedPrefixes.some((p) => url.pathname.startsWith(p))) return false;
        return true;
      },
      serialize: (item) => {
        const lm = lastmodMap.get(item.url);
        if (lm) {
          item.lastmod = lm;
        }
        return item;
      },
    }),
  ],
  vite: {
    build: {
      sourcemap: false,
    },
  },
});
