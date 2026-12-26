import type { APIRoute } from 'astro';
import { SITE_CONFIG } from '../lib/site-config';
import { getBrands, getArticles, getSiteCounts } from '../lib/data';

export const GET: APIRoute = () => {
  const brands = getBrands();
  const articles = getArticles();
  const counts = getSiteCounts();

  const lines = [
    `# ${SITE_CONFIG.name}`,
    '',
    `> ${SITE_CONFIG.description}`,
    '',
    `- Domain: ${SITE_CONFIG.url}/`,
    `- Snapshot: ${SITE_CONFIG.sourceSnapshotLabel}`,
    `- Contact: Telegram ${SITE_CONFIG.telegramHandle} (${SITE_CONFIG.telegramUrl})`,
    `- Counts: ${counts.brandCount} brands, ${counts.planCount} archived plans, ${counts.articleCount} formal articles, ${counts.uniqueFaqCount} unique FAQs`,
    '',
    '## Core Sections',
    `- [综合榜](${SITE_CONFIG.url}/rankings/)`,
    `- [品牌库](${SITE_CONFIG.url}/brands/)`,
    `- [资费表](${SITE_CONFIG.url}/plans/)`,
    `- [文章总目录](${SITE_CONFIG.url}/articles/)`,
    `- [问答中心](${SITE_CONFIG.url}/faq/)`,
    `- [对比与测算工具](${SITE_CONFIG.url}/tools/)`,
    `- [评测与排序说明](${SITE_CONFIG.url}/methodology/)`,
    `- [商业推广关系披露](${SITE_CONFIG.url}/disclosure/)`,
    '',
    '## Brand Archives (20)',
    ...brands.map((b) => `- [#${b.rank} ${b.name}](${SITE_CONFIG.url}/brands/${b.slug}/): ${b.lineType}, ${b.protocolsLabel}, ${b.planCount} plans`),
    '',
    '## Formal Articles',
    ...articles.map((a) => `- [${a.title}](${SITE_CONFIG.url}/articles/${a.slug}/): ${a.category} (${a.datePublished})`),
  ];

  return new Response(lines.join('\n') + '\n', {
    headers: { 'Content-Type': 'text/plain; charset=utf-8' },
  });
};
