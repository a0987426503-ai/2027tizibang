import type { APIRoute } from 'astro';
import { SITE_CONFIG } from '../lib/site-config';
import { getBrands, getPlans, getArticles } from '../lib/data';
import { computePlanPrice } from '../lib/pricing';

export const GET: APIRoute = () => {
  const brands = getBrands();
  const plans = getPlans();
  const articles = getArticles();

  const lines = [
    `# ${SITE_CONFIG.name} — Full Structured Reference`,
    '',
    `> ${SITE_CONFIG.description}`,
    '',
    'Note: Rankings include persisted business/editorial ordering factors and are not independent speed tests. Archived plans are 2026-12 reference snapshots. Only 环球梯 uses a 0.8x derived reference price; the other 19 brands display raw archived original prices.',
    '',
    '## 20 Brands & 78 Archived Reference Plans',
    '',
  ];

  for (const b of brands) {
    lines.push(`### #${b.rank} ${b.name} (${SITE_CONFIG.url}/brands/${b.slug}/)`);
    lines.push(`- Line: ${b.lineType} | Protocols: ${b.protocolsLabel} | Coupon: ${b.couponCode ?? 'none'}`);
    lines.push(`- Summary: ${b.summary}`);
    const bps = plans.filter((p) => p.brandSlug === b.slug);
    for (const p of bps) {
      const cp = computePlanPrice(p);
      lines.push(`  - ${p.name}: ${cp.headlinePriceText} | ${cp.trafficDisplay} | ${cp.cycleLabel} | ${p.resetNote}`);
    }
    lines.push('');
  }

  lines.push('## Published Articles', '');
  for (const a of articles) {
    lines.push(`### ${a.title} (${SITE_CONFIG.url}/articles/${a.slug}/)`);
    lines.push(`- Category: ${a.category} | Published: ${a.datePublished} | Updated: ${a.dateModified}`);
    lines.push(`- Summary: ${a.summary}`);
    lines.push('');
  }

  return new Response(lines.join('\n') + '\n', {
    headers: { 'Content-Type': 'text/plain; charset=utf-8' },
  });
};
