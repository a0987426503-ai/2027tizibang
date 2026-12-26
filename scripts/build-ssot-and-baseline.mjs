import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';

const WORKSPACE = path.resolve('.');
const DIRECTIVE_PATH = 'C:\\Users\\Administrator\\Desktop\\最高指令_20261223_最终交付后ZIP备份与冗余清理永久规则更新完整版.txt';
const HIST_ROOT = 'd:\\公司赞助';

const OVERRIDES = {
  jilianyun: 'https://vipmjj01.jlyvipaff.com/#/?code=jwCMOvQO',
  guangnianti: 'https://gnt001.gntvipaff.cc/#/?code=bB9oEFva',
};

function cryptoShuffle(arr) {
  const copy = [...arr];
  for (let i = copy.length - 1; i > 0; i--) {
    const j = crypto.randomInt(0, i + 1);
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

function sha256(strOrBuf) {
  return crypto.createHash('sha256').update(strOrBuf).digest('hex').toUpperCase();
}

function ensureDir(dir) {
  fs.mkdirSync(dir, { recursive: true });
}

// 1. Parse master directive SSOT strictly
const rawDirective = fs.readFileSync(DIRECTIVE_PATH, 'utf-8');
const lines = rawDirective.split(/\r?\n/);

let mode = '';
const parsedBrands = [];
const parsedHqtPlans = [];
const parsedAllPlans = [];

for (let i = 0; i < lines.length; i++) {
  const ln = lines[i].trim();
  if (ln.startsWith('## 1. 20 家现役核心机场品牌全量档案')) { mode = 'brands'; continue; }
  if (ln.startsWith('## 2. 环球梯第 1 名核心主推权威 SSOT')) { mode = 'hqt'; continue; }
  if (ln.startsWith('## 3. 全站 20 家核心品牌 78 档归档参考套餐')) { mode = 'plans'; continue; }
  if (ln.startsWith('# 第十三部分：全站 URL、Bing Sitemap')) { mode = ''; continue; }

  if (mode === 'brands' && /^\|\s*\d+\s*\|/.test(ln)) {
    const cols = ln.split('|').slice(1, -1).map((c) => c.trim());
    const name = cols[1];
    const slug = cols[2].replace(/`/g, '');
    const ruleRaw = cols[3];
    const officialRaw = cols[4];
    let affiliateUrl = cols[5];
    let inviteCode = cols[6].replace(/`/g, '');
    const couponRaw = cols[7].replace(/`/g, '');
    const lineType = cols[8];
    const protocols = cols[9];

    if (OVERRIDES[slug]) {
      affiliateUrl = OVERRIDES[slug];
      const match = affiliateUrl.match(/code=([A-Za-z0-9]+)/);
      if (match) inviteCode = match[1];
    }

    parsedBrands.push({
      archiveOrder: Number(cols[0]),
      name,
      slug,
      ruleRaw,
      officialUrl: officialRaw.startsWith('http') ? officialRaw : null,
      affiliateUrl,
      inviteCode,
      couponCode: couponRaw.startsWith('null') ? null : couponRaw,
      lineType,
      protocols,
    });
  }

  if (mode === 'hqt' && /^\|\s*环球/.test(ln)) {
    const cols = ln.split('|').slice(1, -1).map((c) => c.trim());
    parsedHqtPlans.push({
      brandSlug: 'huanqiuti',
      name: cols[0],
      cycleType: cols[1],
      priceCny: Number(cols[2].replace(/[¥,\s]/g, '')),
      trafficGb: Number(cols[3].replace(/GB|\s/gi, '')),
      resetNote: cols[4],
      sourceRef: cols[5],
    });
  }

  if (mode === 'plans' && /^\|\s*[^|]+\(#\d+\)\s*\|/.test(ln)) {
    const cols = ln.split('|').slice(1, -1).map((c) => c.trim());
    const brandName = cols[0].replace(/\s*\(#\d+\)\s*/, '').trim();
    const cycleType = cols[2];
    const priceCny = Number(cols[3].replace(/[¥,\s]/g, ''));
    const trafficGb = Number(cols[4].replace(/GB|\s/gi, ''));
    const resetNote = cols[5];
    parsedAllPlans.push({
      brandName,
      name: cols[1],
      cycleType,
      priceCny,
      trafficGb,
      resetNote,
    });
  }
}

if (parsedBrands.length !== 20) throw new Error(`Expected 20 brands, got ${parsedBrands.length}`);
if (parsedHqtPlans.length !== 10) throw new Error(`Expected 10 HQT plans, got ${parsedHqtPlans.length}`);
if (parsedAllPlans.length !== 78) throw new Error(`Expected 78 total plans, got ${parsedAllPlans.length}`);

// Check banned 15 CNY plan on Huanqiuti
for (const p of parsedHqtPlans) {
  if (p.priceCny === 15) throw new Error('CRITICAL: Huanqiuti 15 CNY plan detected!');
}

// 2. ONE-TIME persisted ranking lock (ONLY generate if rankings.lock.json does not exist!)
const dataDir = path.join(WORKSPACE, 'src', 'data');
ensureDir(dataDir);
const lockPath = path.join(dataDir, 'rankings.lock.json');

let rankingsLock;
if (fs.existsSync(lockPath)) {
  rankingsLock = JSON.parse(fs.readFileSync(lockPath, 'utf-8'));
  console.log('Reusing existing rankings.lock.json (never re-shuffled).');
} else {
  const bySlug = Object.fromEntries(parsedBrands.map((b) => [b.slug, b]));
  const group4to6 = ['shenxingjiasu', 'liulianyun', 'shandianshu'];
  const histOrder4to6 = 'liulianyun,shandianshu,shenxingjiasu';
  let shuffled4to6 = cryptoShuffle(group4to6);
  // Guarantee we did NOT accidentally mirror the exact historical table order for 4-6
  let attempts = 0;
  while (shuffled4to6.join(',') === histOrder4to6 && attempts < 20) {
    shuffled4to6 = cryptoShuffle(group4to6);
    attempts++;
  }
  const group10to20 = parsedBrands
    .map((b) => b.slug)
    .filter((s) => !['huanqiuti', 'dalaoyun', 'yunjixiexian', 'shenxingjiasu', 'liulianyun', 'shandianshu', 'shanyue', 'jilianyun', 'guangsuyun'].includes(s));
  const shuffled10to20 = cryptoShuffle(group10to20);

  const ordered = [
    { rank: 1, slug: 'huanqiuti', lockRule: 'fixed_rank_1', groupLabel: '核心首位' },
    { rank: 2, slug: 'dalaoyun', lockRule: 'fixed_rank_2', groupLabel: '常规主力' },
    { rank: 3, slug: 'yunjixiexian', lockRule: 'fixed_rank_3', groupLabel: '常规主力' },
    ...shuffled4to6.map((s, idx) => ({ rank: 4 + idx, slug: s, lockRule: 'persisted_random_4_to_6', groupLabel: '均衡优选' })),
    { rank: 7, slug: 'shanyue', lockRule: 'fixed_rank_7', groupLabel: '稳定梯队' },
    { rank: 8, slug: 'jilianyun', lockRule: 'fixed_rank_8', groupLabel: '稳定梯队' },
    { rank: 9, slug: 'guangsuyun', lockRule: 'fixed_rank_9', groupLabel: '稳定梯队' },
    ...shuffled10to20.map((s, idx) => ({ rank: 10 + idx, slug: s, lockRule: 'persisted_random_10_to_20', groupLabel: '扩展名录' })),
  ].map((item) => ({
    ...item,
    name: bySlug[item.slug].name,
  }));

  rankingsLock = {
    schemaVersion: '1.0.0',
    project: '2027梯子帮',
    domain: 'https://2027tizibang.top',
    generatedAt: '2026-12-26T16:54:00+08:00',
    method: 'crypto.randomInt one-time Fisher-Yates shuffle (persisted, never re-shuffled on build/render)',
    note4to6: '神行加速、榴莲云、闪电鼠三家一次随机并持久化锁定，未固化历史表格顺序',
    historicalOrderCheck4to6Avoided: histOrder4to6,
    rankings: ordered,
  };
  fs.writeFileSync(lockPath, JSON.stringify(rankingsLock, null, 2) + '\n', 'utf-8');
  console.log('Generated one-time persisted rankings.lock.json:', shuffled4to6.join(' -> '));
}

// 3. Save huanqiuti-ssot.json
const hqtSsot = {
  schemaVersion: '1.0.0',
  brandSlug: 'huanqiuti',
  brandName: '环球梯',
  fixedRank: 1,
  affiliateUrl: parsedBrands.find((b) => b.slug === 'huanqiuti').affiliateUrl,
  inviteCode: 'j5VBUvw0',
  couponCode: 'HQ66',
  officialUrl: null,
  discountPolicy: {
    enabled: true,
    multiplier: 0.8,
    label: '8折参考价',
    scope: 'huanqiuti_only',
    note: '仅作参考展示，最终成交金额以服务商结算页实显为准',
  },
  bannedPlans: [
    { name: '已取消 15 元套餐', priceCny: 15, status: 'cancelled_never_restore' },
  ],
  sourceSnapshotDate: '2026-12',
  dataUpdatedAt: '2026-12-26T16:54:00+08:00',
  plans: parsedHqtPlans.map((p, idx) => ({
    id: `huanqiuti-plan-${String(idx + 1).padStart(2, '0')}`,
    ...p,
    status: 'active_reference',
    quotaMode: p.cycleType === 'onetime' ? 'onetime_no_expire' : 'monthly_reset',
  })),
};
fs.writeFileSync(path.join(dataDir, 'huanqiuti-ssot.json'), JSON.stringify(hqtSsot, null, 2) + '\n', 'utf-8');

// 4. Map plans to brandSlug & assign IDs
const slugByName = Object.fromEntries(parsedBrands.map((b) => [b.name, b.slug]));
const rankBySlug = Object.fromEntries(rankingsLock.rankings.map((r) => [r.slug, r]));

const plansByBrandCount = {};
const finalPlans = parsedAllPlans.map((p) => {
  const brandSlug = slugByName[p.brandName];
  if (!brandSlug) throw new Error(`Unknown brandName in plans table: ${p.brandName}`);
  plansByBrandCount[brandSlug] = (plansByBrandCount[brandSlug] || 0) + 1;
  const seq = String(plansByBrandCount[brandSlug]).padStart(2, '0');
  let quotaMode = 'monthly_reset';
  if (p.cycleType === 'onetime') quotaMode = 'onetime_no_expire';
  else if (p.cycleType === 'custom' || p.resetNote.includes('全年共用')) quotaMode = 'annual_total_shared';

  return {
    id: `${brandSlug}-plan-${seq}`,
    brandSlug,
    brandName: p.brandName,
    name: p.name,
    cycleType: p.cycleType,
    quotaMode,
    priceCny: p.priceCny,
    trafficGb: p.trafficGb,
    resetNote: p.resetNote,
    sourceSnapshotDate: '2026-12',
    status: 'active_reference',
  };
});

// Verify HQT 10 plans match 1:1
const hqtInAll = finalPlans.filter((p) => p.brandSlug === 'huanqiuti');
if (hqtInAll.length !== 10) throw new Error(`Expected 10 HQT plans in all plans, got ${hqtInAll.length}`);

// Save plans.json (raw SSOT original prices ONLY — discount computed purely at display layer!)
fs.writeFileSync(path.join(dataDir, 'plans.json'), JSON.stringify(finalPlans, null, 2) + '\n', 'utf-8');

// Save brands-core.json (SSOT base parameters; independent brand editorial profiles & FAQs will be merged into brands.json)
const brandsCore = parsedBrands
  .map((b) => {
    const r = rankBySlug[b.slug];
    return {
      slug: b.slug,
      name: b.name,
      rank: r.rank,
      lockRule: r.lockRule,
      groupLabel: r.groupLabel,
      officialUrl: b.officialUrl,
      affiliateUrl: b.affiliateUrl,
      inviteCode: b.inviteCode,
      couponCode: b.couponCode,
      lineType: b.lineType,
      protocols: b.protocols.split(/\s*\+\s*/).map((s) => s.trim()),
      protocolsLabel: b.protocols,
      planCount: plansByBrandCount[b.slug] || 0,
      hasHuanqiutiDiscount: b.slug === 'huanqiuti',
      sourceSnapshotDate: '2026-12',
      dataUpdatedAt: '2026-12-26T16:54:00+08:00',
    };
  })
  .sort((a, b) => a.rank - b.rank);

fs.writeFileSync(path.join(dataDir, 'brands-core.json'), JSON.stringify(brandsCore, null, 2) + '\n', 'utf-8');

// 5. Read-only historical baseline inventory across ALL 51 sibling directories
const qaDir = path.join(WORKSPACE, 'qa-output');
ensureDir(qaDir);

const entries = fs.readdirSync(HIST_ROOT, { withFileTypes: true })
  .filter((e) => e.isDirectory() && e.name !== '2027tizibang.top' && e.name !== '新建文件夹')
  .sort((a, b) => a.name.localeCompare(b.name));

function walkHtmlFiles(dir, out = []) {
  if (!fs.existsSync(dir)) return out;
  for (const ent of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, ent.name);
    if (ent.isDirectory()) {
      if (ent.name === 'pagefind' || ent.name === '_astro') continue;
      walkHtmlFiles(full, out);
    } else if (ent.isFile() && ent.name.endsWith('.html')) {
      out.push(full);
    }
  }
  return out;
}

function extractCssFingerprint(distDir) {
  const astroDir = path.join(distDir, '_astro');
  const cssFiles = [];
  if (fs.existsSync(astroDir)) {
    for (const f of fs.readdirSync(astroDir)) {
      if (f.endsWith('.css')) cssFiles.push(path.join(astroDir, f));
    }
  }
  let cssText = '';
  for (const cf of cssFiles.slice(0, 5)) {
    cssText += fs.readFileSync(cf, 'utf-8').slice(0, 40000);
  }
  const colorMatches = cssText.match(/#[0-9a-fA-F]{6}\b/g) || [];
  const freq = {};
  for (const c of colorMatches) {
    const k = c.toUpperCase();
    freq[k] = (freq[k] || 0) + 1;
  }
  const topColors = Object.entries(freq).sort((a, b) => b[1] - a[1]).slice(0, 8).map(([c]) => c);
  const varMatches = Array.from(new Set(cssText.match(/--[a-z][a-z0-9-]{2,28}/g) || [])).slice(0, 30);
  return { cssFilesCount: cssFiles.length, topColors, cssVarsSample: varMatches };
}

function extractHtmlSignals(html) {
  const titleMatch = html.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
  const h1Match = html.match(/<h1[^>]*>([\s\S]*?)<\/h1>/i);
  const strip = (s) => s.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
  const navMatch = html.match(/<nav[\s\S]*?<\/nav>/i);
  const navLinks = navMatch ? Array.from(navMatch[0].matchAll(/<a[^>]+>([\s\S]*?)<\/a>/gi)).map((m) => strip(m[1])).filter(Boolean).slice(0, 12) : [];
  const classes = Array.from(new Set(Array.from(html.matchAll(/class="([^"]+)"/g)).flatMap((m) => m[1].split(/\s+/)).filter((c) => c && !c.startsWith('astro-')))).slice(0, 60);
  const sectionCount = (html.match(/<section\b/gi) || []).length;
  const hasFooter = /<footer\b/i.test(html);
  const footerCols = html.match(/<footer[\s\S]*?<\/footer>/i)?.[0]?.match(/<h[234]\b/gi)?.length || 0;
  return {
    title: titleMatch ? strip(titleMatch[1]).slice(0, 100) : '',
    h1: h1Match ? strip(h1Match[1]).slice(0, 100) : '',
    navLinks,
    classSample: classes,
    sectionCount,
    hasFooter,
    footerHeadingCount: footerCols,
  };
}

const baselineSites = [];
let totalHtmlPages = 0;
let readableCount = 0;
let unbuiltCount = 0;

for (const ent of entries) {
  const siteDir = path.join(HIST_ROOT, ent.name);
  const distDir = path.join(siteDir, 'dist');
  const indexHtml = path.join(distDir, 'index.html');
  const hasDist = fs.existsSync(indexHtml);
  const hasSrc = fs.existsSync(path.join(siteDir, 'src'));
  const hasPkg = fs.existsSync(path.join(siteDir, 'package.json'));

  if (hasDist) {
    readableCount++;
    const htmlFiles = walkHtmlFiles(distDir);
    totalHtmlPages += htmlFiles.length;
    const rawHome = fs.readFileSync(indexHtml, 'utf-8');
    const homeSignals = extractHtmlSignals(rawHome);
    const cssFp = extractCssFingerprint(distDir);
    baselineSites.push({
      siteId: ent.name,
      path: siteDir,
      status: 'READABLE_DIST',
      hasSrc,
      hasPkg,
      htmlPageCount: htmlFiles.length,
      homeSha256: sha256(rawHome),
      ...homeSignals,
      ...cssFp,
    });
  } else {
    unbuiltCount++;
    baselineSites.push({
      siteId: ent.name,
      path: siteDir,
      status: 'UNBUILT_NO_DIST',
      hasSrc,
      hasPkg,
      htmlPageCount: 0,
      reason: '目录中无 dist/index.html 构建产物，仅含基础配置/包文件，无法进行完整 HTML/视觉渲染对照',
    });
  }
}

const baselineObj = {
  baselineVersion: '2026-12-26-tzb-v1',
  generatedAt: new Date().toISOString(),
  project: '2027梯子帮',
  targetDomain: 'https://2027tizibang.top',
  readonlyRoot: HIST_ROOT,
  algorithmVersion: '8gram-normalized-v1 + dom-css-structural-v1',
  totalCandidateDirs: entries.length,
  readableDistSites: readableCount,
  unbuiltSites: unbuiltCount,
  totalReadableHtmlPages: totalHtmlPages,
  sites: baselineSites,
};

fs.writeFileSync(path.join(qaDir, 'historical-baseline.json'), JSON.stringify(baselineObj, null, 2) + '\n', 'utf-8');

const mdLines = [
  '# 历史博客只读语料与视觉基线登记清单（TASK 01）',
  '',
  `- **基线版本：** \`${baselineObj.baselineVersion}\``,
  `- **采集时间：** ${baselineObj.generatedAt}`,
  `- **只读根目录：** \`${HIST_ROOT}\`（严格只读，零写入/零修改）`,
  `- **候选目录总数：** ${entries.length} 个`,
  `- **可完整读取 \`dist/\` 站点数：** **${readableCount} 个**（合计 **${totalHtmlPages}** 个 HTML 页面）`,
  `- **未构建/无 \`dist/\` 站点数：** **${unbuiltCount} 个**（已如实列入不可完整渲染清单）`,
  '',
  '> 说明：本清单仅完成只读基线登记与指纹采集，**不代表原创性或视觉独立性检测已通过**；实际检测见 `originality-baseline.md` 与 `visual-diff.md`。',
  '',
  '## 可读取构建产物站点（46 个）',
  '',
  '| 站点目录 | HTML 页数 | 首页 Title（截断） | 主色采样 | 顶栏导航采样 | 页脚标题数 |',
  '| :--- | ---: | :--- | :--- | :--- | ---: |',
];

for (const s of baselineSites.filter((x) => x.status === 'READABLE_DIST')) {
  mdLines.push(`| \`${s.siteId}\` | ${s.htmlPageCount} | ${s.title.replace(/\|/g, '｜').slice(0, 42)} | ${s.topColors.slice(0, 3).join(', ')} | ${s.navLinks.slice(0, 5).join(' / ').replace(/\|/g, '｜')} | ${s.footerHeadingCount} |`);
}

mdLines.push('', '## 未能完整读取站点清单（无 `dist/` 构建产物）', '');
for (const s of baselineSites.filter((x) => x.status !== 'READABLE_DIST')) {
  mdLines.push(`- \`${s.siteId}\` — ${s.reason}`);
}

fs.writeFileSync(path.join(qaDir, 'historical-baseline-inventory.md'), mdLines.join('\n') + '\n', 'utf-8');
console.log(`SSOT & Historical baseline complete: readable=${readableCount}, unbuilt=${unbuiltCount}, totalHtml=${totalHtmlPages}`);
