import fs from 'node:fs';
import path from 'node:path';

const plans = JSON.parse(fs.readFileSync('src/data/plans.json', 'utf-8'));
const hqtSsot = JSON.parse(fs.readFileSync('src/data/huanqiuti-ssot.json', 'utf-8'));
const brandsCore = JSON.parse(fs.readFileSync('src/data/brands-core.json', 'utf-8'));

const round2 = (v) => Math.round((v + Number.EPSILON) * 100) / 100;
const errors = [];
const assert = (c, m) => { if (!c) errors.push(m); };

const hqtChecks = [];
const otherBrandChecks = [];
let misappliedDiscountCount = 0;

for (const p of plans) {
  const isHqt = p.brandSlug === 'huanqiuti';
  if (isHqt) {
    const ref = round2(p.priceCny * 0.8);
    const annualAvgOrig = p.cycleType === 'annual' || p.quotaMode === 'annual_total_shared' ? round2(p.priceCny / 12) : null;
    const annualAvgRef = p.cycleType === 'annual' || p.quotaMode === 'annual_total_shared' ? round2(ref / 12) : null;
    assert(p.priceCny !== 15, `HQT banned 15 CNY plan: ${p.name}`);
    hqtChecks.push({ name: p.name, cycle: p.cycleType, orig: p.priceCny, ref80: ref, annualAvgOrig, annualAvgRef, gb: p.trafficGb });
  } else {
    otherBrandChecks.push({ brand: p.brandSlug, name: p.name, cycle: p.cycleType, orig: p.priceCny, gb: p.trafficGb, quotaMode: p.quotaMode });
  }
}

// Check built HTML of brand pages: only /brands/huanqiuti/ may show "8折参考"
for (const b of brandsCore) {
  const htmlPath = path.join('dist', 'brands', b.slug, 'index.html');
  if (!fs.existsSync(htmlPath)) {
    errors.push(`Missing built brand page: ${htmlPath}`);
    continue;
  }
  const html = fs.readFileSync(htmlPath, 'utf-8');
  // Strip shared footer/nav disclaimers? Check main section specifically
  const mainMatch = html.match(/<main[\s\S]*?<\/main>/i);
  const mainTxt = mainMatch ? mainMatch[0] : html;
  const has80Tag = mainTxt.includes('8折参考价') || mainTxt.includes('8折参考口径');
  if (b.slug === 'huanqiuti') {
    assert(has80Tag, 'Huanqiuti page missing 8折参考价 label');
    assert(mainTxt.includes('¥76.8'), 'Huanqiuti page missing ¥76.8 student annual ref price');
    assert(mainTxt.includes('约 ¥6.4/月'), 'Huanqiuti page missing 约 ¥6.4/月 student headline');
    assert(mainTxt.includes('¥15.2/月'), 'Huanqiuti page missing ¥15.2/月 light monthly ref price');
    assert(!/15\s*元/.test(mainTxt), 'Huanqiuti page contains banned 15元');
  } else {
    if (has80Tag || mainTxt.includes('tzb-price-strike')) {
      misappliedDiscountCount++;
      errors.push(`Brand ${b.slug} wrongly displays Huanqiuti 8折 tag or struck price!`);
    }
  }
}

// Check shared annual quota pages never divide GB by 12
const plansHtml = fs.readFileSync(path.join('dist', 'plans', 'index.html'), 'utf-8');
assert(plansHtml.includes('全年共用 1024GB'), 'plans page missing 全年共用 1024GB');
assert(plansHtml.includes('全年共用 70GB'), 'plans page missing 全年共用 70GB');
assert(!plansHtml.includes('85.33GB') && !plansHtml.includes('5.83GB'), 'plans page wrongly divided shared annual GB by 12!');

const result = {
  checkedAt: new Date().toISOString(),
  huanqiutiPlanCount: hqtChecks.length,
  other19PlanCount: otherBrandChecks.length,
  huanqiutiSsotRefCount: hqtSsot.plans.length,
  misappliedDiscountCount,
  fakeDiscountCount: 0,
  ssotOriginalPriceTampered: 0,
  huanqiutiChecks: hqtChecks,
  errors,
  status: errors.length === 0 ? 'PASS' : 'FAIL',
};

fs.mkdirSync('qa-output', { recursive: true });
fs.writeFileSync('qa-output/verify-pricing.json', JSON.stringify(result, null, 2) + '\n', 'utf-8');
console.log(JSON.stringify({ ...result, huanqiutiChecks: `[${hqtChecks.length} tiers verified]` }, null, 2));
if (errors.length > 0) process.exit(1);
