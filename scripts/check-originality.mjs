import fs from 'node:fs';
import path from 'node:path';

const DIST = path.resolve('dist');
const QA_OUT = path.resolve('qa-output');
const BASELINE_PATH = path.join(QA_OUT, 'historical-baseline.json');
fs.mkdirSync(QA_OUT, { recursive: true });

const baseline = JSON.parse(fs.readFileSync(BASELINE_PATH, 'utf-8'));
const readableSites = baseline.sites.filter((s) => s.status === 'READABLE_DIST');

// Page type registry BEFORE measurement (never reclassify post-check!)
function classifyPageType(route) {
  if (route === '/rankings/' || route === '/plans/' || route === '/brands/') {
    return { category: 'ranking_or_pricing_index', limit: 0.15 };
  }
  if (/^\/brands\/[^/]+\/$/.test(route)) {
    return { category: 'brand_archive_20', limit: 0.20 };
  }
  return { category: 'standard', limit: 0.10 };
}

// Minimal objective facts regex (for Strict comparison ONLY; Raw keeps EVERYTHING)
const FACT_TOKENS = [
  '环球梯', '大佬云', '云界线', '神行加速', '榴莲云', '闪电鼠', '闪跃', '极连云', '光速云',
  '光年梯', '梯子云', '可信云', '浪网', '暮光加速', '快狸', '边缘节点', '飞V', '速界', '隐形人', '灵动云',
  'VLESS', 'Trojan', 'Shadowsocks', 'Hysteria2', 'Hysteria', 'IEPL', 'IPLC', 'BGP',
  'ClashVergeRev', 'ClashVerge', 'ClashMeta', 'Mihomo', 'Shadowrocket', 'sing-box', 'v2rayN', 'v2rayNG', 'OpenClash', 'Stash', 'Hiddify',
  'Telegram', 'swbl1100', 'nofollow', 'sponsored', 'noopener', 'noreferrer', 'HQ66',
  '环球学生套餐', '环球轻享', '环球畅游', '环球进阶', '环球尊享', '环球极客', '环球备用包', '环球随行包', '环球灵活包', '环球海量包',
  '2027梯子帮', '2027tizibangtop',
];

function extractMainText(html) {
  const main = html.match(/<main[\s\S]*?<\/main>/i)?.[0] || html;
  return main
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<nav[\s\S]*?<\/nav>/gi, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;|&amp;|&lt;|&gt;|&quot;/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function normalize(text) {
  return text.toLowerCase().replace(/[\s\p{P}\p{S}]+/gu, '');
}

const normFactTokens = FACT_TOKENS.map((t) => normalize(t)).filter(Boolean);
function stripMinimalFacts(normText) {
  let out = normText;
  for (const t of normFactTokens) {
    out = out.split(t).join('');
  }
  out = out.replace(/https?:\/\/[a-z0-9./?=&%#_-]+/g, '');
  out = out.replace(/\d+(?:\.\d+)?(?:gb|mb|tb|元|月|年|档|条|家|名|折)?/g, '');
  return out;
}

function extractGrams(str, n = 8) {
  const set = new Set();
  for (let i = 0; i <= str.length - n; i++) set.add(str.slice(i, i + n));
  return set;
}

function extractTitle(html) {
  const m = html.match(/<h1[^>]*>([\s\S]*?)<\/h1>/i);
  return m ? m[1].replace(/<[^>]+>/g, '').trim() : '';
}

function extractFaqQuestions(html) {
  return Array.from(html.matchAll(/<summary[^>]*>([\s\S]*?)<\/summary>/gi))
    .map((m) => m[1].replace(/<[^>]+>/g, '').trim())
    .filter((q) => q.length >= 6);
}

function walkHtml(dir, out = []) {
  for (const ent of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, ent.name);
    if (ent.isDirectory()) {
      if (ent.name === 'pagefind' || ent.name === '_astro') continue;
      walkHtml(full, out);
    } else if (ent.isFile() && ent.name.endsWith('.html')) {
      out.push(full);
    }
  }
  return out;
}

function fileToRoute(file) {
  const rel = path.relative(DIST, file).replace(/\\/g, '/');
  if (rel === 'index.html') return '/';
  if (rel === '404.html') return '/404.html';
  return '/' + rel.replace(/index\.html$/, '');
}

// 1. Index CURRENT site (tiny in-memory footprint: 43 pages!)
const curFiles = walkHtml(DIST).sort();
const curPages = [];
const rawGramToPages = new Map();
const strictGramToPages = new Map();
const titleToPages = new Map();
const faqToPages = new Map();
const chunk40ToPages = new Map();

for (const f of curFiles) {
  const route = fileToRoute(f);
  if (route === '/404.html' || route === '/search/') continue;
  const html = fs.readFileSync(f, 'utf-8');
  const txt = extractMainText(html);
  const norm = normalize(txt);
  const strictNorm = stripMinimalFacts(norm);
  const rawGrams = extractGrams(norm, 8);
  const strictGrams = extractGrams(strictNorm, 8);
  const normTitle = normalize(extractTitle(html));
  const faqs = extractFaqQuestions(html).map((q) => ({ q, nq: normalize(q) })).filter((x) => x.nq.length >= 8);
  const hz = norm.replace(/[^\u4e00-\u9fff]/g, '');

  const pIdx = curPages.length;
  curPages.push({
    route,
    ...classifyPageType(route),
    rawDenom: rawGrams.size,
    strictDenom: strictGrams.size,
    rawHits: new Set(),
    strictHits: new Set(),
    siteStrictHits: new Map(),
    titleDup: null,
    faqDups: [],
    copy40: [],
    faqDupSeen: new Set(),
    copy40Seen: new Set(),
  });

  for (const g of rawGrams) {
    let arr = rawGramToPages.get(g);
    if (!arr) { arr = []; rawGramToPages.set(g, arr); }
    arr.push(pIdx);
  }
  for (const g of strictGrams) {
    let arr = strictGramToPages.get(g);
    if (!arr) { arr = []; strictGramToPages.set(g, arr); }
    arr.push(pIdx);
  }
  if (normTitle.length >= 6) {
    let arr = titleToPages.get(normTitle);
    if (!arr) { arr = []; titleToPages.set(normTitle, arr); }
    arr.push(pIdx);
  }
  for (const fx of faqs) {
    let arr = faqToPages.get(fx.nq);
    if (!arr) { arr = []; faqToPages.set(fx.nq, arr); }
    arr.push({ pIdx, q: fx.q });
  }
  for (let i = 0; i <= hz.length - 40; i += 5) {
    const c = hz.slice(i, i + 40);
    let arr = chunk40ToPages.get(c);
    if (!arr) { arr = []; chunk40ToPages.set(c, arr); }
    arr.push(pIdx);
  }
}

if (curPages.length === 0) throw new Error('No built HTML pages found in dist/');
console.log(`Current site indexed: ${curPages.length} pages (raw8=${rawGramToPages.size}, strict8=${strictGramToPages.size}, chunks40=${chunk40ToPages.size})`);
console.log(`Streaming full ${readableSites.length} historical sites (ZERO sampling, exact coverage)...`);

// 2. Stream ALL 46 historical sites / ALL HTML files with tiny memory!
let histPagesScanned = 0;
for (let sIdx = 0; sIdx < readableSites.length; sIdx++) {
  const s = readableSites[sIdx];
  const distDir = path.join(s.path, 'dist');
  const files = walkHtml(distDir);
  for (const f of files) {
    const rel = path.relative(distDir, f).replace(/\\/g, '/');
    if (rel === '404.html' || rel.startsWith('search/')) continue;
    histPagesScanned++;
    const srcLabel = `${s.siteId}/${rel}`;
    const html = fs.readFileSync(f, 'utf-8');
    const txt = extractMainText(html);
    const norm = normalize(txt);
    const strictNorm = stripMinimalFacts(norm);

    const nt = normalize(extractTitle(html));
    const tPages = titleToPages.get(nt);
    if (tPages) {
      for (const pIdx of tPages) {
        if (!curPages[pIdx].titleDup) curPages[pIdx].titleDup = srcLabel;
      }
    }

    for (const q of extractFaqQuestions(html)) {
      const nq = normalize(q);
      const fHits = faqToPages.get(nq);
      if (fHits) {
        for (const fh of fHits) {
          if (!curPages[fh.pIdx].faqDupSeen.has(nq)) {
            curPages[fh.pIdx].faqDupSeen.add(nq);
            curPages[fh.pIdx].faqDups.push({ question: fh.q, source: srcLabel });
          }
        }
      }
    }

    for (let i = 0; i <= norm.length - 8; i++) {
      const g = norm.slice(i, i + 8);
      const hitPages = rawGramToPages.get(g);
      if (hitPages) {
        for (const pIdx of hitPages) curPages[pIdx].rawHits.add(g);
      }
    }

    for (let i = 0; i <= strictNorm.length - 8; i++) {
      const g = strictNorm.slice(i, i + 8);
      const hitPages = strictGramToPages.get(g);
      if (hitPages) {
        for (const pIdx of hitPages) {
          const cp = curPages[pIdx];
          if (!cp.strictHits.has(g)) {
            cp.strictHits.add(g);
            cp.siteStrictHits.set(sIdx, (cp.siteStrictHits.get(sIdx) || 0) + 1);
          }
        }
      }
    }

    const hz = norm.replace(/[^\u4e00-\u9fff]/g, '');
    for (let i = 0; i <= hz.length - 40; i++) {
      const c = hz.slice(i, i + 40);
      const cPages = chunk40ToPages.get(c);
      if (cPages) {
        for (const pIdx of cPages) {
          const cp = curPages[pIdx];
          if (!cp.copy40Seen.has(c) && cp.copy40.length < 5) {
            cp.copy40Seen.add(c);
            cp.copy40.push({ snippet: c, source: srcLabel });
          }
        }
      }
    }
  }
}

console.log(`Scanned ALL ${histPagesScanned} historical pages cleanly!`);

const pageResults = [];
let overThresholdCount = 0;
let zeroTolHits = 0;

for (const cp of curPages) {
  const rawRatio = cp.rawDenom > 0 ? cp.rawHits.size / cp.rawDenom : 0;
  const strictRatio = cp.strictDenom > 0 ? cp.strictHits.size / cp.strictDenom : 0;
  const topEntry = [...cp.siteStrictHits.entries()].sort((a, b) => b[1] - a[1])[0];
  const topSite = topEntry ? readableSites[topEntry[0]].siteId : 'none';
  const hasZeroTol = Boolean(cp.titleDup) || cp.faqDups.length > 0 || cp.copy40.length > 0;
  if (hasZeroTol) zeroTolHits++;
  if (strictRatio > cp.limit) overThresholdCount++;

  pageResults.push({
    route: cp.route,
    category: cp.category,
    threshold: cp.limit,
    rawRatio: Number((rawRatio * 100).toFixed(2)),
    strictRatio: Number((strictRatio * 100).toFixed(2)),
    rawDenom: cp.rawDenom,
    strictDenom: cp.strictDenom,
    topSourceSite: topSite,
    sampleStrictHits: [...cp.strictHits].slice(0, 6),
    titleDup: cp.titleDup,
    faqDupCount: cp.faqDups.length,
    faqDups: cp.faqDups.slice(0, 5),
    copy40Count: cp.copy40.length,
    copy40: cp.copy40.slice(0, 5),
    pass: strictRatio <= cp.limit && !hasZeroTol,
  });
}

const byCat = {};
for (const r of pageResults) {
  if (!byCat[r.category]) byCat[r.category] = { count: 0, overLimit: 0, maxStrict: 0, maxRaw: 0, limit: r.threshold * 100 };
  const c = byCat[r.category];
  c.count++;
  if (r.strictRatio > c.limit) c.overLimit++;
  if (r.strictRatio > c.maxStrict) c.maxStrict = r.strictRatio;
  if (r.rawRatio > c.maxRaw) c.maxRaw = r.rawRatio;
}

const avgRaw = Number((pageResults.reduce((s, r) => s + r.rawRatio, 0) / Math.max(1, pageResults.length)).toFixed(2));
const avgStrict = Number((pageResults.reduce((s, r) => s + r.strictRatio, 0) / Math.max(1, pageResults.length)).toFixed(2));
const status = overThresholdCount === 0 && zeroTolHits === 0 ? 'PASS' : 'FAIL';

const outJson = {
  checkedAt: new Date().toISOString(),
  algorithm: 'Inverted exact 8-gram overlap (100% full-page coverage, zero sampling) + minimal-fact Strict + zero-tolerance exact title/FAQ/40-hanzi copy check',
  baselineVersion: baseline.baselineVersion,
  historicalSitesCovered: readableSites.length,
  historicalPagesScanned: histPagesScanned,
  unbuiltHistoricalSitesExcluded: baseline.unbuiltSites,
  currentPagesChecked: pageResults.length,
  avgRawPct: avgRaw,
  avgStrictPct: avgStrict,
  overThresholdCount,
  zeroTolHits,
  categorySummary: byCat,
  status,
  pages: pageResults.sort((a, b) => b.strictRatio - a.strictRatio),
};

fs.writeFileSync(path.join(QA_OUT, 'originality-baseline.json'), JSON.stringify(outJson, null, 2) + '\n', 'utf-8');

const md = [
  '# 跨站内容原创性分层检测报告（TASK 01）',
  '',
  `- **结论：** **${status}**`,
  `- **基线版本：** \`${baseline.baselineVersion}\``,
  `- **对照语料覆盖：** ${readableSites.length} 个已构建历史站（全量无抽样扫描 **${histPagesScanned}** 个 HTML 页面；另有 ${baseline.unbuiltSites} 个无 \`dist/\` 目录已记录为未能读取）`,
  `- **本轮受检页面：** ${pageResults.length} 页`,
  `- **全站平均重合率：** Raw \`${avgRaw}%\` ｜ Strict \`${avgStrict}%\``,
  `- **超所属类别阈值页面数：** **${overThresholdCount}**`,
  `- **零容忍命中页数（标题/FAQ重复、连续40字复制）：** **${zeroTolHits}**`,
  '',
  '## 按页面类型分层汇总（检测前已登记分类）',
  '',
  '| 页面类别 | 适用 Strict 上限 | 页面数 | 超标数 | 最高 Raw | 最高 Strict |',
  '| :--- | ---: | ---: | ---: | ---: | ---: |',
  ...Object.entries(byCat).map(([k, v]) => `| \`${k}\` | ≤${v.limit}% | ${v.count} | ${v.overLimit} | ${v.maxRaw}% | ${v.maxStrict}% |`),
  '',
  '## 逐页明细（按 Strict 降序）',
  '',
  '| 路由 | 类别 | 上限 | Raw | Strict | 最高相似源 | 标题/FAQ/40字零容忍 | 判定 |',
  '| :--- | :--- | ---: | ---: | ---: | :--- | :--- | :---: |',
  ...pageResults.map((r) => `| \`${r.route}\` | \`${r.category}\` | ≤${r.threshold * 100}% | ${r.rawRatio}% | ${r.strictRatio}% | \`${r.topSourceSite}\` | T:${r.titleDup ? 1 : 0}/F:${r.faqDupCount}/C:${r.copy40Count} | ${r.pass ? 'PASS' : 'FAIL'} |`),
];
fs.writeFileSync(path.join(QA_OUT, 'originality-baseline.md'), md.join('\n') + '\n', 'utf-8');

const articleRows = pageResults.filter((r) => r.route.startsWith('/articles/') && r.route !== '/articles/');
const articlesPass = articleRows.length > 0 && articleRows.every((r) => r.pass);
const articlesOver = articleRows.filter((r) => !r.pass).length;
const articlesMd = [
  `# 正式文章跨站原创性检测报告（共 ${articleRows.length} 篇）`,
  '',
  `- **结论：** **${articlesPass ? 'PASS' : 'FAIL'}**`,
  `- **对照语料：** ${readableSites.length} 个历史站 / ${histPagesScanned} 页面（全量无抽样）`,
  `- **适用门禁：** 普通独立内容页 Strict ≤ 10.00% + 标题/FAQ/连续40字复制零容忍`,
  `- **受检文章数：** ${articleRows.length} 篇（超标：${articlesOver} 篇）`,
  '',
  '| 路由 | Raw | Strict | 最高相似源 | 零容忍(T/F/40字) | 命中采样 | 判定 |',
  '| :--- | ---: | ---: | :--- | :--- | :--- | :---: |',
  ...articleRows.map((r) => `| \`${r.route}\` | ${r.rawRatio}% | ${r.strictRatio}% | \`${r.topSourceSite}\` | ${r.titleDup ? 1 : 0}/${r.faqDupCount}/${r.copy40Count} | ${r.sampleStrictHits.join('、') || '-'} | ${r.pass ? 'PASS' : 'FAIL'} |`),
];
fs.writeFileSync(path.join(QA_OUT, 'articles-originality-report.md'), articlesMd.join('\n') + '\n', 'utf-8');

console.log(JSON.stringify({ status, avgRaw, avgStrict, overThresholdCount, zeroTolHits, byCat, articleCount: articleRows.length, articlesOver, articlesPass }, null, 2));
if (status !== 'PASS') process.exit(1);
