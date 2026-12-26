import fs from 'node:fs';
import path from 'node:path';

const DIST = path.resolve('dist');
const QA_OUT = path.resolve('qa-output');
fs.mkdirSync(QA_OUT, { recursive: true });

const baseline = JSON.parse(fs.readFileSync(path.join(QA_OUT, 'historical-baseline.json'), 'utf-8'));
const readableSites = baseline.sites.filter((s) => s.status === 'READABLE_DIST');

function extractSiteFp(distDir) {
  const indexHtml = fs.readFileSync(path.join(distDir, 'index.html'), 'utf-8');
  const astroDir = path.join(distDir, '_astro');
  let cssText = '';
  if (fs.existsSync(astroDir)) {
    for (const f of fs.readdirSync(astroDir)) {
      if (f.endsWith('.css')) cssText += fs.readFileSync(path.join(astroDir, f), 'utf-8').slice(0, 50000);
    }
  }
  const colorSet = new Set((cssText.match(/#[0-9a-fA-F]{6}\b/g) || []).map((c) => c.toUpperCase()));
  const varSet = new Set(cssText.match(/--[a-z][a-z0-9-]{2,28}/g) || []);
  const classSet = new Set(
    Array.from(indexHtml.matchAll(/class="([^"]+)"/g))
      .flatMap((m) => m[1].split(/\s+/))
      .filter((c) => c && !c.startsWith('astro-'))
  );
  const strip = (s) => s.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
  const navMatch = indexHtml.match(/<nav[\s\S]*?<\/nav>/i);
  const navSet = new Set(navMatch ? Array.from(navMatch[0].matchAll(/<a[^>]+>([\s\S]*?)<\/a>/gi)).map((m) => strip(m[1])).filter(Boolean) : []);
  const fontMatch = cssText.match(/font-family:\s*([^;}]+)/i);
  const fontStr = fontMatch ? fontMatch[1].toLowerCase().replace(/["'\s]+/g, '') : '';
  const hasSerif = /noto serif|songti|georgia|playfair|serif/i.test(fontMatch?.[1] || '') && !/sans-serif/.test((fontMatch?.[1] || '').split(',')[0]);
  const sectionCount = (indexHtml.match(/<section\b/gi) || []).length;
  const footerCols = indexHtml.match(/<footer[\s\S]*?<\/footer>/i)?.[0]?.match(/<h[234]\b/gi)?.length || 0;
  const htmlTagsSeq = Array.from(indexHtml.match(/<main[\s\S]*?<\/main>/i)?.[0]?.matchAll(/<(section|header|aside|table|article|nav|ul|details)\b/gi) || [])
    .slice(0, 30)
    .map((m) => m[1].toLowerCase());
  return { colorSet, varSet, classSet, navSet, fontStr, hasSerif, sectionCount, footerCols, htmlTagsSeq };
}

function jaccard(a, b) {
  if (a.size === 0 && b.size === 0) return 0;
  let inter = 0;
  for (const x of a) if (b.has(x)) inter++;
  const union = a.size + b.size - inter;
  return union === 0 ? 0 : inter / union;
}

function seqOverlap(a, b) {
  if (!a.length || !b.length) return 0;
  const maxL = Math.max(a.length, b.length);
  let same = 0;
  for (let i = 0; i < Math.min(a.length, b.length); i++) if (a[i] === b[i]) same++;
  return same / maxL;
}

const cur = extractSiteFp(DIST);
const weights = {
  cssVars: 0.20,
  classes: 0.25,
  colors: 0.20,
  navLabels: 0.15,
  domSequence: 0.12,
  footerStructure: 0.08,
};

const scores = [];
for (const s of readableSites) {
  const hDist = path.join(s.path, 'dist');
  if (!fs.existsSync(path.join(hDist, 'index.html'))) continue;
  const h = extractSiteFp(hDist);

  const dims = {
    cssVars: jaccard(cur.varSet, h.varSet),
    classes: jaccard(cur.classSet, h.classSet),
    colors: jaccard(cur.colorSet, h.colorSet),
    navLabels: jaccard(cur.navSet, h.navSet),
    domSequence: seqOverlap(cur.htmlTagsSeq, h.htmlTagsSeq),
    footerStructure: 1 - Math.min(1, Math.abs(cur.footerCols - h.footerCols) / 8),
  };

  // Weighted similarity (strictly note: automated structural fingerprint != human visual perception!)
  const weighted =
    dims.cssVars * weights.cssVars +
    dims.classes * weights.classes +
    dims.colors * weights.colors +
    dims.navLabels * weights.navLabels +
    dims.domSequence * weights.domSequence +
    dims.footerStructure * weights.footerStructure;

  scores.push({
    siteId: s.siteId,
    similarityPct: Number((weighted * 100).toFixed(2)),
    dimsPct: Object.fromEntries(Object.entries(dims).map(([k, v]) => [k, Number((v * 100).toFixed(2))])),
    historicalColorsSample: [...h.colorSet].slice(0, 5),
    historicalFooterHeadings: h.footerCols,
    pass: weighted <= 0.10,
  });
}

scores.sort((a, b) => b.similarityPct - a.similarityPct);
const maxSim = scores[0]?.similarityPct || 0;
const avgSim = Number((scores.reduce((s, x) => s + x.similarityPct, 0) / Math.max(1, scores.length)).toFixed(2));
const overCount = scores.filter((x) => !x.pass).length;

const out = {
  checkedAt: new Date().toISOString(),
  algorithm: 'weighted DOM/CSS/palette/nav/section-sequence structural fingerprint (threshold <= 10.00%)',
  note: '自动化结构/样式指纹与人眼视觉观感是独立指标，需配合 TOP 10 桌面与移动端并排截图进行人工审查',
  weights,
  currentTokensCount: cur.varSet.size,
  currentClassesCount: cur.classSet.size,
  currentColorsSample: [...cur.colorSet].slice(0, 10),
  currentNavLabels: [...cur.navSet],
  currentFooterHeadings: cur.footerCols,
  historicalSitesCompared: scores.length,
  maxSimilarityPct: maxSim,
  avgSimilarityPct: avgSim,
  over10PctCount: overCount,
  top10SimilarSites: scores.slice(0, 10),
  status: overCount === 0 ? 'PASS' : 'FAIL',
  allScores: scores,
};

fs.writeFileSync(path.join(QA_OUT, 'visual-diff.json'), JSON.stringify(out, null, 2) + '\n', 'utf-8');

const md = [
  '# 跨站模板 / 视觉指纹差异检测报告（TASK 01）',
  '',
  `- **自动化指纹结论：** **${out.status}**（阈值 ≤ 10.00%）`,
  `- **对照已构建历史站数量：** ${scores.length} 个`,
  `- **最高相似度：** **${maxSim}%**（${scores[0]?.siteId || '-'}）`,
  `- **平均相似度：** ${avgSim}%`,
  `- **超 10% 站点数：** **${overCount}**`,
  `- **权重公式：** cssVars(${weights.cssVars}) + classes(${weights.classes}) + colors(${weights.colors}) + navLabels(${weights.navLabels}) + domSequence(${weights.domSequence}) + footerStructure(${weights.footerStructure})`,
  '',
  '> 说明：本报告衡量自动化 DOM/CSS/令牌/结构相似度，**不替代人工截图视觉复核**。请结合 `top1-5-side-by-side.png`、`top6-10-side-by-side.png` 及当前站关键页面截图综合判断。',
  '',
  '## 最相似 TOP 10 历史站明细',
  '',
  '| 排名 | 历史站 | 综合相似度 | CSS变量 | 类名 | 色板 | 导航 | DOM序 | 页脚结构 | 判定 |',
  '|---:|:---|---:|---:|---:|---:|---:|---:|---:|:---:|',
  ...scores.slice(0, 10).map((s, i) => `| ${i + 1} | \`${s.siteId}\` | **${s.similarityPct}%** | ${s.dimsPct.cssVars}% | ${s.dimsPct.classes}% | ${s.dimsPct.colors}% | ${s.dimsPct.navLabels}% | ${s.dimsPct.domSequence}% | ${s.dimsPct.footerStructure}% | ${s.pass ? 'PASS' : 'FAIL'} |`),
];
fs.writeFileSync(path.join(QA_OUT, 'visual-diff.md'), md.join('\n') + '\n', 'utf-8');

console.log(JSON.stringify({ status: out.status, maxSim, avgSim, overCount, top5: scores.slice(0, 5).map((s) => `${s.siteId}:${s.similarityPct}%`) }, null, 2));
if (overCount > 0) process.exit(1);
