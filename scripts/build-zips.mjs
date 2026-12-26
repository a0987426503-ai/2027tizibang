import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { execFileSync } from 'node:child_process';

const WORKSPACE = path.resolve('.');
const OUT_DIR = path.join(WORKSPACE, 'deliverables');
fs.mkdirSync(OUT_DIR, { recursive: true });

function sha256File(p) {
  return crypto.createHash('sha256').update(fs.readFileSync(p)).digest('hex').toUpperCase();
}

function walkFiles(dir, base = dir, out = []) {
  for (const ent of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, ent.name);
    if (ent.isDirectory()) walkFiles(full, base, out);
    else if (ent.isFile()) out.push(path.relative(base, full).replace(/\\/g, '/'));
  }
  return out.sort();
}

function testZipWithPwsh(zipPath) {
  const cmd = `Add-Type -AssemblyName System.IO.Compression.FileSystem; $z = [IO.Compression.ZipFile]::OpenRead('${zipPath.replace(/'/g, "''")}'); $files = $z.Entries | Where-Object { -not $_.FullName.EndsWith('/') -and -not $_.FullName.EndsWith('\\') }; $c = ($files | Measure-Object).Count; $d = $z.Entries.Count - $c; $s = ($files | Measure-Object -Property Length -Sum).Sum; $z.Dispose(); Write-Output "$c|$d|$s"`;
  const out = execFileSync('powershell.exe', ['-NoProfile', '-Command', cmd], { encoding: 'utf-8' }).trim();
  const [count, dirEntries, sum] = out.split('|').map(Number);
  return { count, dirEntries, uncompressedBytes: sum };
}

function createZipFromDir(srcDir, zipPath) {
  if (fs.existsSync(zipPath)) fs.unlinkSync(zipPath);
  const cmd = `Add-Type -AssemblyName System.IO.Compression.FileSystem; [IO.Compression.ZipFile]::CreateFromDirectory('${srcDir.replace(/'/g, "''")}', '${zipPath.replace(/'/g, "''")}', [IO.Compression.CompressionLevel]::Optimal, $false)`;
  execFileSync('powershell.exe', ['-NoProfile', '-Command', cmd], { encoding: 'utf-8' });
}

function writeManifestAndReadme(stageDir, meta) {
  const files = walkFiles(stageDir);
  const manifestLines = files.map((rel) => {
    const full = path.join(stageDir, rel);
    const sz = fs.statSync(full).size;
    return `${sha256File(full)}  ${sz}  ${rel}`;
  });
  fs.writeFileSync(path.join(stageDir, 'MANIFEST.txt'), manifestLines.join('\n') + '\n', 'utf-8');
  fs.writeFileSync(path.join(stageDir, 'SHA256SUMS.txt'), manifestLines.map((l) => {
    const [h, , r] = l.split(/\s{2,}/);
    return `${h}  ${r}`;
  }).join('\n') + '\n', 'utf-8');
  fs.writeFileSync(
    path.join(stageDir, 'README.md'),
    [
      `# ${meta.title}`,
      '',
      `- 项目名称：2027梯子帮`,
      `- 正式域名：https://2027tizibang.top/`,
      `- 任务编号：TASK 01`,
      `- 对应完整 Git Commit SHA：\`${meta.commit}\``,
      `- 交付类别：${meta.kind}`,
      `- 生成时间：${new Date().toISOString()}`,
      `- 说明：${meta.desc}`,
    ].join('\n') + '\n',
    'utf-8'
  );
}

const fullCommit = execFileSync('git', ['rev-parse', 'HEAD'], { encoding: 'utf-8' }).trim();
const shortCommit = fullCommit.slice(0, 7);

// 1. Source ZIP from exact git archive
const srcZip = path.join(OUT_DIR, `2027tizibang-top-task01-source-${shortCommit}.zip`);
if (fs.existsSync(srcZip)) fs.unlinkSync(srcZip);
execFileSync('git', ['archive', '--format=zip', `-o`, srcZip, fullCommit]);
const gitFilesCount = execFileSync('git', ['ls-tree', '-r', '--name-only', fullCommit], { encoding: 'utf-8' })
  .split(/\r?\n/).filter(Boolean).length;
const srcCheck = testZipWithPwsh(srcZip);
if (srcCheck.count !== gitFilesCount) {
  throw new Error(`Source ZIP count ${srcCheck.count} != git ls-tree count ${gitFilesCount}`);
}

// 2. QA Evidence ZIP
const qaStage = path.join(OUT_DIR, '_stage_qa');
fs.rmSync(qaStage, { recursive: true, force: true });
fs.mkdirSync(qaStage, { recursive: true });
const qaFiles = [
  'historical-baseline.json', 'historical-baseline-inventory.md',
  'verify-ssot.json', 'verify-pricing.json', 'qa-verify.json',
  'sitemap-audit.md', 'faq-audit.md', 'h1-seo-audit.md', 'url-h1-mapping.csv',
  'sensitive-scan.md', 'originality-baseline.json', 'originality-baseline.md',
  'pilot10-originality-report.md', 'visual-diff.json', 'visual-diff.md',
  'browser-qa.json', 'npm-audit.json', 'qa-all.log', 'git-audit.txt',
];
for (const f of qaFiles) {
  const src = path.join(WORKSPACE, 'qa-output', f);
  if (fs.existsSync(src)) fs.copyFileSync(src, path.join(qaStage, f));
}
if (fs.existsSync(path.join(WORKSPACE, 'planning'))) {
  fs.cpSync(path.join(WORKSPACE, 'planning'), path.join(qaStage, 'planning'), { recursive: true });
}
writeManifestAndReadme(qaStage, {
  title: '2027梯子帮 TASK 01 QA 原始证据包',
  commit: fullCommit,
  kind: 'QA / Raw Evidence ZIP',
  desc: '包含完整 QA 日志、SSOT/价格核验、Sitemap 双向对账、FAQ 审计、原创性分层检测、10 篇验证报告、浏览器测试结果及内部 200 篇规划台账。',
});
const qaZip = path.join(OUT_DIR, `2027tizibang-top-task01-qa-evidence-${shortCommit}.zip`);
createZipFromDir(qaStage, qaZip);
const qaCheck = testZipWithPwsh(qaZip);
fs.rmSync(qaStage, { recursive: true, force: true });

// 3. Visual Evidence ZIP
const visStage = path.join(OUT_DIR, '_stage_vis');
fs.rmSync(visStage, { recursive: true, force: true });
fs.mkdirSync(visStage, { recursive: true });
for (const sub of ['screenshots', 'historical-screenshots']) {
  const s = path.join(WORKSPACE, 'qa-output', sub);
  if (fs.existsSync(s)) fs.cpSync(s, path.join(visStage, sub), { recursive: true });
}
for (const f of ['top1-5-side-by-side.png', 'top6-10-side-by-side.png', 'visual-diff.json', 'visual-diff.md']) {
  const s = path.join(WORKSPACE, 'qa-output', f);
  if (fs.existsSync(s)) fs.copyFileSync(s, path.join(visStage, f));
}
fs.copyFileSync(path.join(WORKSPACE, 'scripts', 'check-template-diff.mjs'), path.join(visStage, 'check-template-diff.mjs'));
writeManifestAndReadme(visStage, {
  title: '2027梯子帮 TASK 01 视觉证据包',
  commit: fullCommit,
  kind: 'Visual Evidence ZIP',
  desc: '包含当前站关键页桌面/移动/320px截图、最相似 TOP 10 历史站原始截图及并排对比图、视觉检测脚本与结果。',
});
const visZip = path.join(OUT_DIR, `2027tizibang-top-task01-visual-evidence-${shortCommit}.zip`);
createZipFromDir(visStage, visZip);
const visCheck = testZipWithPwsh(visZip);
fs.rmSync(visStage, { recursive: true, force: true });

const receipts = [
  { name: path.basename(srcZip), path: srcZip, bytes: fs.statSync(srcZip).size, sha256: sha256File(srcZip), ...srcCheck, gitFilesCount },
  { name: path.basename(qaZip), path: qaZip, bytes: fs.statSync(qaZip).size, sha256: sha256File(qaZip), ...qaCheck },
  { name: path.basename(visZip), path: visZip, bytes: fs.statSync(visZip).size, sha256: sha256File(visZip), ...visCheck },
];

fs.writeFileSync(path.join(WORKSPACE, 'qa-output', 'zip-receipts.json'), JSON.stringify({ commit: fullCommit, generatedAt: new Date().toISOString(), receipts }, null, 2) + '\n', 'utf-8');
console.log(JSON.stringify({ commit: fullCommit, receipts }, null, 2));
