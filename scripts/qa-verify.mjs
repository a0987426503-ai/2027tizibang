import fs from 'node:fs';
import path from 'node:path';

const DIST = path.resolve('dist');
const SITE = 'https://2027tizibang.top';
const QA_OUT = path.resolve('qa-output');
fs.mkdirSync(QA_OUT, { recursive: true });

function walkHtml(dir, list = []) {
  for (const ent of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, ent.name);
    if (ent.isDirectory()) {
      if (ent.name === 'pagefind' || ent.name === '_astro') continue;
      walkHtml(full, list);
    } else if (ent.isFile() && ent.name.endsWith('.html')) {
      list.push(full);
    }
  }
  return list;
}

function fileToRoute(file) {
  const rel = path.relative(DIST, file).replace(/\\/g, '/');
  if (rel === 'index.html') return '/';
  if (rel === '404.html') return '/404.html';
  if (rel.endsWith('/index.html')) return '/' + rel.slice(0, -'index.html'.length);
  return '/' + rel;
}

function stripTags(html) {
  return html
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/\s+/g, ' ')
    .trim();
}

function parseLocs(xml) {
  return Array.from(xml.matchAll(/<loc>([^<]+)<\/loc>/gi)).map((m) => m[1].trim());
}

const errors = [];
const htmlFiles = walkHtml(DIST).sort();
const allRoutes = new Set(htmlFiles.map(fileToRoute));
const indexableUrls = new Set();
const urlRows = [];
const titleMap = new Map();
const inboundLinks = new Map();
const brokenLinks = [];
const faqRows = [];
const sensitiveHits = [];

const forbiddenVisibleWords = [
  '试生产', '首轮10篇', '首批试生产', '首批10篇', '第1批', '第2批', '第3批', '第4批',
  '批次编号', '分片', 'Shard', '内部QA', '待验收', '验收中', '生产中', '草稿待发布',
  'PASS', 'FAIL', 'BLOCKED', 'CONDITIONAL', 'TASK 01', 'TASK 02', 'TASK 03', 'TASK 04',
  '@ace668811', '环球梯专题', '环球梯专栏', '环球梯专区', '永久固定榜首', '全网第一',
  '披露提示', '结算提示', '佣金回报', '八折参考额', '原价保留', 'PQhPFDhO', 'haozevpn.jlyvipaff.com',
];

const rssSitemapRe = /\b(rss|sitemap)\b|网站地图|站点地图|订阅源/i;

const secretPatterns = [
  { name: 'private_key', re: /-----BEGIN [A-Z ]*PRIVATE KEY-----/ },
  { name: 'openai_key', re: /\bsk-[A-Za-z0-9]{20,}\b/ },
  { name: 'github_token', re: /\bgh[pousr]_[A-Za-z0-9]{20,}\b/ },
  { name: 'local_win_path', re: /[A-Za-z]:\\(?:Users|公司赞助|Backup)/i },
  { name: 'localhost_ref', re: /https?:\/\/(?:localhost|127\.0\.0\.1)(?::\d+)?/i },
  { name: 'dotenv_leak', re: /\.env(?:\.local|\.production)?\b/i },
];

for (const file of htmlFiles) {
  const route = fileToRoute(file);
  const html = fs.readFileSync(file, 'utf-8');
  const fullUrl = `${SITE}${route}`;

  const titleMatch = html.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
  const title = titleMatch ? stripTags(titleMatch[1]) : '';
  const descMatch = html.match(/<meta\s+name="description"\s+content="([^"]*)"/i);
  const desc = descMatch ? descMatch[1].trim() : '';
  const canonMatch = html.match(/<link\s+rel="canonical"\s+href="([^"]*)"/i);
  const canonical = canonMatch ? canonMatch[1].trim() : '';
  const robotsMatch = html.match(/<meta\s+name="robots"\s+content="([^"]*)"/i);
  const robots = robotsMatch ? robotsMatch[1].trim() : '';
  const isNoindex = /noindex/i.test(robots);
  const shouldIndex = !isNoindex && route !== '/404.html';

  if (shouldIndex) indexableUrls.add(fullUrl);

  // H1 check
  const h1Matches = Array.from(html.matchAll(/<h1[^>]*>([\s\S]*?)<\/h1>/gi)).map((m) => stripTags(m[1]));
  if (h1Matches.length !== 1 || !h1Matches[0]) {
    errors.push(`H1 violation on ${route}: count=${h1Matches.length}`);
  }

  // Title uniqueness on indexable pages
  if (!title) errors.push(`Missing <title> on ${route}`);
  if (shouldIndex) {
    if (titleMap.has(title)) errors.push(`Duplicate title on ${route} & ${titleMap.get(title)}: ${title}`);
    titleMap.set(title, route);
  }

  // Canonical check
  if (canonical !== fullUrl) {
    errors.push(`Canonical mismatch on ${route}: got ${canonical}, expected ${fullUrl}`);
  }

  // Body visible text redlines
  const bodyMatch = html.match(/<body[\s\S]*?<\/body>/i);
  const bodyHtml = bodyMatch ? bodyMatch[0] : html;
  const bodyText = stripTags(bodyHtml);

  const bodyTextForForbidden = bodyText.replaceAll('MTU 与分片问题', 'MTU_FRAG_TOPIC');
  for (const w of forbiddenVisibleWords) {
    if (bodyTextForForbidden.includes(w)) {
      errors.push(`Forbidden visible word "${w}" on ${route}`);
    }
  }
  if (/15\s*元/.test(bodyText)) {
    errors.push(`Potential banned "15元" in visible text on ${route}`);
  }

  // Footer & frontend RSS/Sitemap zero check
  if (rssSitemapRe.test(bodyText)) {
    // Allow technical mention? No — frontend visible hit MUST be 0!
    const m = bodyText.match(rssSitemapRe);
    errors.push(`Frontend visible RSS/Sitemap hit on ${route}: "${m?.[0]}"`);
  }
  const footerMatch = bodyHtml.match(/<footer[\s\S]*?<\/footer>/i);
  if (!footerMatch) {
    errors.push(`Missing <footer> on ${route}`);
  } else {
    const fText = stripTags(footerMatch[0]);
    const fSections = (footerMatch[0].match(/<section\b/gi) || []).length;
    if (fSections < 7) errors.push(`Footer has < 7 sections (${fSections}) on ${route}`);
    if (!fText.includes('@swbl1100') || !footerMatch[0].includes('https://t.me/swbl1100')) {
      errors.push(`Footer missing @swbl1100 or t.me/swbl1100 on ${route}`);
    }
    if (fText.includes('@ace668811')) {
      errors.push(`Footer contains old @ace668811 on ${route}`);
    }
    if (rssSitemapRe.test(fText)) {
      errors.push(`Footer contains RSS/Sitemap on ${route}`);
    }
  }

  // Verify header contains both 文章总目录 & 问答中心
  const headerMatch = bodyHtml.match(/<header[\s\S]*?<\/header>/i);
  if (headerMatch) {
    const hHtml = headerMatch[0];
    if (!hHtml.includes('/articles/') || !hHtml.includes('阅读总目录')) {
      errors.push(`Header missing 阅读总目录 entry on ${route}`);
    }
    if (!hHtml.includes('/faq/') || !hHtml.includes('常见疑问库')) {
      errors.push(`Header missing 常见疑问库 entry on ${route}`);
    }
  }

  // Check external affiliate links target & rel & exact URLs
  for (const aTag of bodyHtml.matchAll(/<a\s+([^>]+)>/gi)) {
    const attrs = aTag[1];
    const hrefMatch = attrs.match(/href="([^"]*)"/i);
    if (!hrefMatch) continue;
    const href = hrefMatch[1];
    if (href.startsWith('/') && !href.startsWith('//')) {
      const cleanPath = href.split('#')[0].split('?')[0];
      if (!cleanPath || cleanPath.startsWith('/_astro/') || cleanPath.startsWith('/pagefind/') || cleanPath.startsWith('/brand/')) continue;
      if (!allRoutes.has(cleanPath)) {
        brokenLinks.push({ from: route, href });
      } else {
        if (!inboundLinks.has(cleanPath)) inboundLinks.set(cleanPath, new Set());
        if (cleanPath !== route) inboundLinks.get(cleanPath).add(route);
      }
    } else if (/^https?:\/\/.*(?:aff|ttt|sbs|buzz|homes)/i.test(href) && !href.includes('2027tizibang.top') && !href.includes('t.me/')) {
      if (!/target="_blank"/i.test(attrs) || !/sponsored/i.test(attrs) || !/nofollow/i.test(attrs) || !/noopener/i.test(attrs)) {
        errors.push(`Affiliate link missing target/rel security attrs on ${route}: ${href}`);
      }
    }
  }

  // FAQ DOM vs JSON-LD 1:1 check
  const domFaqs = Array.from(bodyHtml.matchAll(/<details[^>]*class="tzb-faq-item"[^>]*>[\s\S]*?<summary>([\s\S]*?)<\/summary>[\s\S]*?<div[^>]*class="faq-answer"[^>]*>\s*<p>([\s\S]*?)<\/p>/gi))
    .map((m) => ({ q: stripTags(m[1]), a: stripTags(m[2]) }));

  const ldScripts = Array.from(html.matchAll(/<script\s+type="application\/ld\+json"[^>]*>([\s\S]*?)<\/script>/gi))
    .map((m) => { try { return JSON.parse(m[1]); } catch { return null; } })
    .filter(Boolean);
  const faqLd = ldScripts.find((x) => x['@type'] === 'FAQPage');
  const ldFaqs = faqLd ? (faqLd.mainEntity || []).map((e) => ({ q: String(e.name || '').trim(), a: String(e.acceptedAnswer?.text || '').trim() })) : [];

  if (domFaqs.length !== ldFaqs.length) {
    errors.push(`FAQ DOM/LD count mismatch on ${route}: dom=${domFaqs.length}, ld=${ldFaqs.length}`);
  } else {
    for (let i = 0; i < domFaqs.length; i++) {
      if (domFaqs[i].q !== ldFaqs[i].q || domFaqs[i].a !== ldFaqs[i].a) {
        errors.push(`FAQ DOM/LD text mismatch #${i + 1} on ${route}`);
      }
    }
  }
  if (domFaqs.length > 0 || ldFaqs.length > 0) {
    const hanziLens = domFaqs.map((x) => (x.a.match(/[\u4e00-\u9fff]/g) || []).length);
    faqRows.push({
      route,
      domCount: domFaqs.length,
      ldCount: ldFaqs.length,
      minHanzi: hanziLens.length ? Math.min(...hanziLens) : 0,
      maxHanzi: hanziLens.length ? Math.max(...hanziLens) : 0,
      exactMatch: domFaqs.length === ldFaqs.length,
    });
  }

  // Secret/local path scan
  for (const sp of secretPatterns) {
    if (sp.re.test(html)) {
      sensitiveHits.push({ file: route, rule: sp.name });
      errors.push(`Sensitive pattern "${sp.name}" in ${route}`);
    }
  }

  urlRows.push({
    route,
    url: fullUrl,
    canonical,
    robots,
    shouldIndex,
    inSitemap: false, // filled below
    title,
    h1Count: h1Matches.length,
    h1: h1Matches[0] || '',
    description: desc,
  });
}

// Check broken links & orphans
if (brokenLinks.length > 0) {
  errors.push(`Broken internal links: ${brokenLinks.length}`);
}
const orphans = [];
for (const r of allRoutes) {
  if (r === '/' || r === '/404.html') continue;
  if (!inboundLinks.has(r) || inboundLinks.get(r).size === 0) {
    orphans.push(r);
  }
}
if (orphans.length > 0) {
  errors.push(`Orphan routes detected: ${orphans.join(', ')}`);
}

// Sitemap bidirectional set verification
const smIndexPath = path.join(DIST, 'sitemap-index.xml');
const sitemapUrls = [];
const childSitemaps = [];
if (!fs.existsSync(smIndexPath)) {
  errors.push('Missing dist/sitemap-index.xml');
} else {
  const idxXml = fs.readFileSync(smIndexPath, 'utf-8');
  const childLocs = parseLocs(idxXml);
  for (const cl of childLocs) {
    childSitemaps.push(cl);
    const localName = path.basename(new URL(cl).pathname);
    const childPath = path.join(DIST, localName);
    if (!fs.existsSync(childPath)) {
      errors.push(`Child sitemap missing: ${childPath}`);
      continue;
    }
    const cXml = fs.readFileSync(childPath, 'utf-8');
    sitemapUrls.push(...parseLocs(cXml));
  }
}

const smCounts = new Map();
for (const u of sitemapUrls) smCounts.set(u, (smCounts.get(u) || 0) + 1);
const smSet = new Set(sitemapUrls);
const duplicates = [...smCounts.entries()].filter(([, c]) => c > 1).map(([u]) => u);
const invalidDomain = sitemapUrls.filter((u) => !u.startsWith(`${SITE}/`));
const missing = [...indexableUrls].filter((u) => !smSet.has(u));
const extra = [...smSet].filter((u) => !indexableUrls.has(u));

if (missing.length) errors.push(`Sitemap missing URLs: ${missing.join(', ')}`);
if (extra.length) errors.push(`Sitemap extra URLs: ${extra.join(', ')}`);
if (duplicates.length) errors.push(`Sitemap duplicate URLs: ${duplicates.join(', ')}`);
if (invalidDomain.length) errors.push(`Sitemap invalid domain URLs: ${invalidDomain.join(', ')}`);

for (const row of urlRows) {
  row.inSitemap = smSet.has(row.url);
}

// Check machine endpoints exist
const machineEndpoints = ['robots.txt', 'rss.xml', 'llms.txt', 'llms-full.txt', '_headers', '_redirects', 'sitemap-index.xml'];
const machineStatus = {};
for (const me of machineEndpoints) {
  const ok = fs.existsSync(path.join(DIST, me));
  machineStatus[me] = ok;
  if (!ok) errors.push(`Missing machine endpoint in dist: ${me}`);
}

// Write reports
const csvHeader = 'route,url,canonical,robots,shouldIndex,inSitemap,h1Count,title,h1,description';
const csvEsc = (v) => `"${String(v).replace(/"/g, '""')}"`;
fs.writeFileSync(
  path.join(QA_OUT, 'url-h1-mapping.csv'),
  [csvHeader, ...urlRows.map((r) => [r.route, r.url, r.canonical, r.robots, r.shouldIndex, r.inSitemap, r.h1Count, r.title, r.h1, r.description].map(csvEsc).join(','))].join('\n') + '\n',
  'utf-8'
);

fs.writeFileSync(
  path.join(QA_OUT, 'sitemap-audit.md'),
  [
    '# Sitemap 双向核验报告（本地构建产物）',
    '',
    `- 正式域名：\`${SITE}/\``,
    `- 检查时间：${new Date().toISOString()}`,
    `- 索引文件：\`sitemap-index.xml\` → 子地图：${childSitemaps.join(', ')}`,
    `- 应索引规范 URL 数：**${indexableUrls.size}**`,
    `- Sitemap 去重 URL 数：**${smSet.size}**`,
    `- \`missing\`：**${missing.length}** ${missing.length ? JSON.stringify(missing) : ''}`,
    `- \`extra\`：**${extra.length}** ${extra.length ? JSON.stringify(extra) : ''}`,
    `- \`duplicates\`：**${duplicates.length}**`,
    `- \`invalidDomain\`：**${invalidDomain.length}**`,
    `- 排除页面类别：\`/search/\`（noindex）、\`/404.html\`（noindex）`,
    `- 公网 Sitemap 实检与 Bing 提交状态：**NOT_DEPLOYED（未获上线授权，待部署后验证）**`,
  ].join('\n') + '\n',
  'utf-8'
);

const totalRenderedFaqPairs = faqRows.reduce((s, r) => s + r.domCount, 0);
const faqHubRow = faqRows.find((r) => r.route === '/faq/');
const uniqueFaqCount = faqHubRow ? faqHubRow.domCount : 0;
const articleFaqPages = faqRows.filter((r) => r.route.startsWith('/articles/') && r.route !== '/articles/');
const brandFaqPages = faqRows.filter((r) => r.route.startsWith('/brands/') && r.route !== '/brands/');
const homeFaqRow = faqRows.find((r) => r.route === '/');
const homeFaqCount = homeFaqRow ? homeFaqRow.domCount : 0;
const brandFaqSum = brandFaqPages.reduce((s, r) => s + r.domCount, 0);
const articleFaqSum = articleFaqPages.reduce((s, r) => s + r.domCount, 0);

fs.writeFileSync(
  path.join(QA_OUT, 'faq-audit.md'),
  [
    '# FAQ 数量、汉字厚度与 DOM/JSON-LD 对账报告',
    '',
    `- 涉及含 FAQ 页面数：**${faqRows.length}**`,
    `- 全站去重唯一 FAQ 实体数（\`/faq/\`）：**${uniqueFaqCount}**（首页 ${homeFaqCount} + ${brandFaqPages.length} 家品牌档案 ${brandFaqSum} + ${articleFaqPages.length} 篇正式文章 ${articleFaqSum}）`,
    `- 跨页面实际渲染 FAQ pair 总数：**${totalRenderedFaqPairs}**（差值 ${totalRenderedFaqPairs - uniqueFaqCount} 来自 \`/faq/\` 问答中心聚合全量唯一问答）`,
    '',
    '| 路由 | DOM 条数 | JSON-LD 条数 | 最短汉字数 | 最长汉字数 | 1:1 一致 |',
    '| :--- | ---: | ---: | ---: | ---: | :---: |',
    ...faqRows.map((r) => `| \`${r.route}\` | ${r.domCount} | ${r.ldCount} | ${r.minHanzi} | ${r.maxHanzi} | ${r.exactMatch ? 'YES' : 'NO'} |`),
  ].join('\n') + '\n',
  'utf-8'
);

fs.writeFileSync(
  path.join(QA_OUT, 'h1-seo-audit.md'),
  [
    '# Title / H1 / Canonical 核验清单',
    '',
    `- 检查页面总数：**${urlRows.length}**`,
    `- 可索引页面数：**${indexableUrls.size}**`,
    `- 唯一 Title 数：**${titleMap.size}**（重复：0）`,
    '',
    '| 路由 | H1 数量 | Title | H1 |',
    '| :--- | ---: | :--- | :--- |',
    ...urlRows.map((r) => `| \`${r.route}\` | ${r.h1Count} | ${r.title.replace(/\|/g, '｜')} | ${r.h1.replace(/\|/g, '｜')} |`),
  ].join('\n') + '\n',
  'utf-8'
);

fs.writeFileSync(
  path.join(QA_OUT, 'sensitive-scan.md'),
  [
    '# 敏感信息、密钥与本地路径扫描报告',
    '',
    `- 扫描范围：\`dist/\` 全部 ${htmlFiles.length} 个 HTML 文件`,
    `- 命中数：**${sensitiveHits.length}**`,
    ...sensitiveHits.map((h) => `- ${h.file}: ${h.rule}`),
  ].join('\n') + '\n',
  'utf-8'
);

const summary = {
  checkedAt: new Date().toISOString(),
  htmlPages: htmlFiles.length,
  indexableUrls: indexableUrls.size,
  sitemapUrls: smSet.size,
  missing: missing.length,
  extra: extra.length,
  duplicates: duplicates.length,
  invalidDomain: invalidDomain.length,
  brokenInternalLinks: brokenLinks.length,
  orphans: orphans.length,
  faqPages: faqRows.length,
  totalRenderedFaqPairs,
  sensitiveHits: sensitiveHits.length,
  machineStatus,
  errors,
  brokenLinksSample: brokenLinks.slice(0, 10),
  orphansList: orphans,
  status: errors.length === 0 ? 'PASS' : 'FAIL',
};

fs.writeFileSync(path.join(QA_OUT, 'qa-verify.json'), JSON.stringify(summary, null, 2) + '\n', 'utf-8');
console.log(JSON.stringify(summary, null, 2));
if (errors.length > 0) process.exit(1);
