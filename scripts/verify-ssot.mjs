import fs from 'node:fs';
import path from 'node:path';

const readJson = (p) => JSON.parse(fs.readFileSync(path.resolve(p), 'utf-8'));
const errors = [];
const assert = (cond, msg) => { if (!cond) errors.push(msg); };

function resolvePlan200Path() {
  const args = process.argv.slice(2);
  for (let i = 0; i < args.length; i++) {
    if (args[i] === '--plan-path' && args[i + 1]) return path.resolve(args[i + 1]);
    if (args[i].startsWith('--plan-path=')) return path.resolve(args[i].slice('--plan-path='.length));
  }
  if (process.env.PLAN_200_PATH) return path.resolve(process.env.PLAN_200_PATH);
  return path.resolve('planning/articles-plan-200.json');
}

const plan200Path = resolvePlan200Path();
if (!fs.existsSync(plan200Path)) {
  console.error(
    `Missing internal topic plan file: ${plan200Path}\n` +
    `Provide it via isolated QA evidence directory using: --plan-path <path> or PLAN_200_PATH=<path>`
  );
  process.exit(1);
}

const lock = readJson('src/data/rankings.lock.json');
const core = readJson('src/data/brands-core.json');
const hqt = readJson('src/data/huanqiuti-ssot.json');
const plans = readJson('src/data/plans.json');
const ed1 = readJson('src/data/brands-editorial-1-10.json');
const ed2 = readJson('src/data/brands-editorial-11-20.json');
const art1 = readJson('src/data/articles-part1.json');
const art2 = readJson('src/data/articles-part2.json');
const b2Files = [
  'src/data/articles-b2-s1.json',
  'src/data/articles-b2-s2.json',
  'src/data/articles-b2-s3.json',
  'src/data/articles-b2-s4.json',
  'src/data/articles-b2-s5.json',
];
const b3Files = [
  'src/data/articles-b3-s1.json',
  'src/data/articles-b3-s2.json',
  'src/data/articles-b3-s3.json',
  'src/data/articles-b3-s4.json',
  'src/data/articles-b3-s5.json',
];
const b4Files = [
  'src/data/articles-b4-s1.json',
  'src/data/articles-b4-s2.json',
  'src/data/articles-b4-s3.json',
  'src/data/articles-b4-s4.json',
  'src/data/articles-b4-s5.json',
];
const b5Files = [
  'src/data/articles-b5-s1.json',
  'src/data/articles-b5-s2.json',
  'src/data/articles-b5-s3.json',
  'src/data/articles-b5-s4.json',
];
const b2Articles = b2Files.flatMap((f) => readJson(f));
const b3Articles = b3Files.flatMap((f) => readJson(f));
const b4Articles = b4Files.flatMap((f) => readJson(f));
const b5Articles = b5Files.flatMap((f) => readJson(f));
const homeFaqs = readJson('src/data/home-faqs.json');
const plan200 = JSON.parse(fs.readFileSync(plan200Path, 'utf-8'));

const allEd = { ...ed1, ...ed2 };
const articles = [...art1, ...art2, ...b2Articles, ...b3Articles, ...b4Articles, ...b5Articles];

// 1. Counts
assert(core.length === 20, `Expected 20 brands, got ${core.length}`);
assert(lock.rankings.length === 20, `Expected 20 rankings, got ${lock.rankings.length}`);
assert(hqt.plans.length === 10, `Expected 10 HQT plans, got ${hqt.plans.length}`);
assert(plans.length === 78, `Expected 78 total plans, got ${plans.length}`);
assert(Object.keys(allEd).length === 20, `Expected 20 editorial profiles, got ${Object.keys(allEd).length}`);
assert(articles.length === 200, `Expected EXACTLY 200 published articles, got ${articles.length}`);
assert(homeFaqs.length === 10, `Expected 10 home FAQs, got ${homeFaqs.length}`);
assert(plan200.length === 200, `Expected 200 topic plan rows, got ${plan200.length}`);

// 2. Fixed rank locks & non-historical 4-6 shuffle
const byRank = Object.fromEntries(lock.rankings.map((r) => [r.rank, r.slug]));
assert(byRank[1] === 'huanqiuti', `Rank 1 must be huanqiuti, got ${byRank[1]}`);
assert(byRank[2] === 'dalaoyun', `Rank 2 must be dalaoyun, got ${byRank[2]}`);
assert(byRank[3] === 'yunjixiexian', `Rank 3 must be yunjixiexian, got ${byRank[3]}`);
assert(byRank[7] === 'shanyue', `Rank 7 must be shanyue, got ${byRank[7]}`);
assert(byRank[8] === 'jilianyun', `Rank 8 must be jilianyun, got ${byRank[8]}`);
assert(byRank[9] === 'guangsuyun', `Rank 9 must be guangsuyun, got ${byRank[9]}`);
const g46 = [byRank[4], byRank[5], byRank[6]].sort().join(',');
assert(g46 === 'liulianyun,shandianshu,shenxingjiasu', `Ranks 4-6 invalid members: ${g46}`);
const g46Actual = [byRank[4], byRank[5], byRank[6]].join(',');
assert(g46Actual !== 'liulianyun,shandianshu,shenxingjiasu', `Ranks 4-6 matched historical table order verbatim`);

// 3. Affiliate overrides verbatim
const bySlug = Object.fromEntries(core.map((b) => [b.slug, b]));
assert(bySlug.jilianyun.affiliateUrl === 'https://vipmjj01.jlyvipaff.com/#/?code=jwCMOvQO', 'Jilianyun affiliate URL mismatch');
assert(bySlug.guangnianti.affiliateUrl === 'https://gnt001.gntvipaff.cc/#/?code=bB9oEFva', 'Guangnianti affiliate URL mismatch');
assert(bySlug.huanqiuti.affiliateUrl === 'https://123pps01.huanqiutiaff.com/#/?code=j5VBUvw0', 'Huanqiuti affiliate URL mismatch');
assert(bySlug.huanqiuti.couponCode === 'HQ66', 'Huanqiuti couponCode mismatch');

// 4. Banned 15 CNY plan on HQT
for (const p of plans.filter((x) => x.brandSlug === 'huanqiuti')) {
  assert(p.priceCny !== 15, `Banned 15 CNY HQT plan found: ${p.name}`);
}

// 5. FAQ uniqueness & hanzi floor (>=50)
const countHanzi = (s) => (s.match(/[\u4e00-\u9fff]/g) || []).length;
const allFaqs = [
  ...homeFaqs,
  ...Object.values(allEd).flatMap((e) => e.faqs || []),
  ...articles.flatMap((a) => a.faqs || []),
];
assert(allFaqs.length === 2210, `Expected 2210 total FAQs (10+200+2000), got ${allFaqs.length}`);

const qSeen = new Set();
const idSeen = new Set();
let minHanzi = Infinity;
for (const f of allFaqs) {
  assert(!idSeen.has(f.id), `Duplicate FAQ ID: ${f.id}`);
  idSeen.add(f.id);
  const qk = f.question.trim();
  assert(!qSeen.has(qk), `Duplicate FAQ question: ${qk}`);
  qSeen.add(qk);
  const hz = countHanzi(f.answer);
  if (hz < minHanzi) minHanzi = hz;
  assert(hz >= 50, `FAQ answer < 50 hanzi (${hz}): ${f.id}`);
}

// 6. Plan 200 uniqueness (id, slug, title, primaryKeyword)
const pIds = new Set();
const pSlugs = new Set();
const pTitles = new Set();
const pKws = new Set();
for (const row of plan200) {
  assert(Boolean(row.id) && !pIds.has(row.id), `Plan200 invalid/dup id: ${row.id}`);
  assert(Boolean(row.slug) && !pSlugs.has(row.slug), `Plan200 invalid/dup slug: ${row.slug}`);
  assert(Boolean(row.title) && !pTitles.has(row.title), `Plan200 invalid/dup title: ${row.title}`);
  assert(Boolean(row.primaryKeyword) && !pKws.has(row.primaryKeyword), `Plan200 invalid/dup keyword: ${row.primaryKeyword}`);
  pIds.add(row.id);
  pSlugs.add(row.slug);
  pTitles.add(row.title);
  pKws.add(row.primaryKeyword);
}

// 7. Forbidden strings across public content JSONs
const forbidden = [
  '待核实', '尚未核实', '资料缺失', '证据不足', '未知', '不确定', '尚未确认', '信息不完整',
  '无法确认', '待验证', '内部审核中', '试生产', '首轮10篇', '首批试生产', '首批10篇',
  '第1批', '第2批', '第3批', '第4批', '批次编号', '分片', 'Shard', 'PASS', 'FAIL', 'BLOCKED',
  'CONDITIONAL', '披露提示', '结算提示', '佣金回报', '环球梯专题', '环球梯专栏', '环球梯专区',
  '永久固定榜首', '全网第一', '@ace668811', 'PQhPFDhO', 'haozevpn.jlyvipaff.com', '0.115元',
];
const scanFiles = [
  'src/data/home-faqs.json',
  'src/data/brands-editorial-1-10.json',
  'src/data/brands-editorial-11-20.json',
  'src/data/articles-part1.json',
  'src/data/articles-part2.json',
  ...b2Files,
  ...b3Files,
  ...b4Files,
  ...b5Files,
];
for (const sf of scanFiles) {
  const txt = fs.readFileSync(path.resolve(sf), 'utf-8').replaceAll('MTU 与分片问题', 'MTU_FRAG_TOPIC');
  for (const w of forbidden) {
    assert(!txt.includes(w), `Forbidden string "${w}" found in ${sf}`);
  }
  if (/15\s*元/.test(txt)) errors.push(`Potential banned "15元" hit in ${sf}`);
}

// 8. Check uniqueness across all 60 published articles (id, slug, title, primaryKeyword) & exact plan alignment
const aIds = new Set();
const aSlugs = new Set();
const aTitles = new Set();
const aKws = new Set();
for (const a of articles) {
  assert(Boolean(a.id) && !aIds.has(a.id), `Duplicate article id: ${a.id}`);
  assert(Boolean(a.slug) && !aSlugs.has(a.slug), `Duplicate article slug: ${a.slug}`);
  assert(Boolean(a.title) && !aTitles.has(a.title), `Duplicate article title: ${a.title}`);
  assert(Boolean(a.primaryKeyword) && !aKws.has(a.primaryKeyword), `Duplicate article keyword: ${a.primaryKeyword}`);
  aIds.add(a.id); aSlugs.add(a.slug); aTitles.add(a.title); aKws.add(a.primaryKeyword);
}
for (const row of plan200) {
  assert(aSlugs.has(row.slug), `Plan row missing from published 200: ${row.slug}`);
}

// Check 6 distinct articleTypes check across 10 articles
const types = new Set(articles.map((a) => a.articleType));
assert(types.size >= 5, `Pilot 10 articles must cover >=5 distinct articleTypes, got ${types.size}`);

// Summary
const out = {
  checkedAt: new Date().toISOString(),
  brands: core.length,
  plans: plans.length,
  huanqiutiPlans: hqt.plans.length,
  articles: articles.length,
  articleTypesCount: types.size,
  plan200Count: plan200.length,
  plan200SourceFile: path.basename(plan200Path),
  plan200UniqueIds: pIds.size,
  plan200UniqueSlugs: pSlugs.size,
  plan200UniqueTitles: pTitles.size,
  plan200UniqueKeywords: pKws.size,
  homeFaqs: homeFaqs.length,
  brandFaqs: Object.values(allEd).reduce((s, e) => s + (e.faqs?.length || 0), 0),
  articleFaqs: articles.reduce((s, a) => s + (a.faqs?.length || 0), 0),
  uniqueFaqs: allFaqs.length,
  minFaqHanzi: minHanzi,
  ranks4to6Persisted: g46Actual,
  errors,
  status: errors.length === 0 ? 'PASS' : 'FAIL',
};

fs.mkdirSync('qa-output', { recursive: true });
fs.writeFileSync('qa-output/verify-ssot.json', JSON.stringify(out, null, 2) + '\n', 'utf-8');
console.log(JSON.stringify(out, null, 2));
if (errors.length > 0) process.exit(1);
