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
  const cmd = `Add-Type -AssemblyName System.IO.Compression; Add-Type -AssemblyName System.IO.Compression.FileSystem; $sDir = '${srcDir.replace(/'/g, "''")}'; $z = [IO.Compression.ZipFile]::Open('${zipPath.replace(/'/g, "''")}', [IO.Compression.ZipArchiveMode]::Create); Get-ChildItem -LiteralPath $sDir -Recurse -File | Sort-Object FullName | ForEach-Object { $rel = $_.FullName.Substring($sDir.Length).TrimStart('\\','/').Replace('\\','/'); [void][IO.Compression.ZipFileExtensions]::CreateEntryFromFile($z, $_.FullName, $rel, [IO.Compression.CompressionLevel]::Optimal) }; $z.Dispose()`;
  execFileSync('powershell.exe', ['-NoProfile', '-Command', cmd], { encoding: 'utf-8' });
}

const pkg = JSON.parse(fs.readFileSync(path.join(WORKSPACE, 'package.json'), 'utf-8'));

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
      `- 项目版本：${pkg.version}`,
      `- 任务编号：TASK 01（终审整改版）`,
      `- 对应完整 Git Commit SHA：\`${meta.commit}\``,
      `- 交付类别：${meta.kind}`,
      `- 清单文件数（不含 MANIFEST/SHA256SUMS/README 自身）：${files.length}`,
      `- 生成时间：${new Date().toISOString()}`,
      `- 说明：${meta.desc}`,
    ].join('\n') + '\n',
    'utf-8'
  );
}

const fullCommit = execFileSync('git', ['rev-parse', 'HEAD'], { encoding: 'utf-8' }).trim();
const shortCommit = fullCommit.slice(0, 7);
const zipLabel = (process.env.ZIP_LABEL || 'final-200').trim();
const stageTag = zipLabel.toUpperCase();

// 1. Source ZIP from exact git archive + MANIFEST.txt / SHA256SUMS.txt / README.md (NO qa-output/planning/visual/dist)
const srcStage = path.join(OUT_DIR, '_stage_src');
const srcRawZip = path.join(OUT_DIR, '_tmp_raw_source.zip');
fs.rmSync(srcStage, { recursive: true, force: true });
fs.rmSync(srcRawZip, { force: true });
fs.mkdirSync(srcStage, { recursive: true });
execFileSync('git', ['archive', '--format=zip', `-o`, srcRawZip, fullCommit]);
execFileSync('powershell.exe', [
  '-NoProfile',
  '-Command',
  `Add-Type -AssemblyName System.IO.Compression.FileSystem; [IO.Compression.ZipFile]::ExtractToDirectory('${srcRawZip.replace(/'/g, "''")}', '${srcStage.replace(/'/g, "''")}')`,
]);
fs.rmSync(srcRawZip, { force: true });

const stagedSrcFiles = walkFiles(srcStage);
const gitFilesCount = execFileSync('git', ['ls-tree', '-r', '--name-only', fullCommit], { encoding: 'utf-8' })
  .split(/\r?\n/).filter(Boolean).length;
if (stagedSrcFiles.length !== gitFilesCount) {
  throw new Error(`Staged source files ${stagedSrcFiles.length} != git ls-tree count ${gitFilesCount}`);
}
const forbiddenInSrc = stagedSrcFiles.filter((f) => /^(qa-output|deliverables|planning|dist|node_modules|\.env)(\/|$)/.test(f));
if (forbiddenInSrc.length > 0) {
  throw new Error(`Forbidden files leaked into source ZIP: ${forbiddenInSrc.join(', ')}`);
}

writeManifestAndReadme(srcStage, {
  title: `2027梯子帮 ${stageTag} 正式源码包`,
  commit: fullCommit,
  kind: 'Source ZIP (Clean Git Snapshot + Integrity Manifest)',
  desc: '仅包含正式追踪源码、配置与脚本，不含 qa-output、视觉截图、内部 planning 规划目录、构建产物 dist 或 node_modules。内部 200 篇规划文件独立归档于 QA 证据包；在干净目录复验 qa:ssot 时可通过 --plan-path 或环境变量 PLAN_200_PATH 传入。',
});

const srcZip = path.join(OUT_DIR, `2027tizibang-top-${zipLabel}-source-${shortCommit}.zip`);
createZipFromDir(srcStage, srcZip);
const srcCheck = testZipWithPwsh(srcZip);
fs.rmSync(srcStage, { recursive: true, force: true });
if (srcCheck.count !== gitFilesCount + 3) {
  throw new Error(`Source ZIP file count ${srcCheck.count} != expected ${gitFilesCount + 3}`);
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
  'articles-originality-report.md', 'pilot10-originality-report.md', 'final-200-reconciliation.md',
  'visual-diff.json', 'visual-diff.md', 'browser-qa.json',
  'npm-audit.json', 'npm-audit-before.json', 'qa-all.log', 'qa-final-polish.log',
  'clean-recheck-f368c76.log', 'clean-recheck-batch2-758de04.log', 'clean-recheck-batch3-b4d9875.log', 'clean-recheck-batch4-bb41973.log', 'clean-recheck.log', 'git-audit.txt',
];
for (const f of qaFiles) {
  const src = path.join(WORKSPACE, 'qa-output', f);
  if (fs.existsSync(src)) fs.copyFileSync(src, path.join(qaStage, f));
}
if (fs.existsSync(path.join(WORKSPACE, 'planning'))) {
  fs.cpSync(path.join(WORKSPACE, 'planning'), path.join(qaStage, 'planning'), { recursive: true });
}
writeManifestAndReadme(qaStage, {
  title: `2027梯子帮 ${stageTag} QA 原始证据包`,
  commit: fullCommit,
  kind: 'QA / Raw Evidence ZIP',
  desc: '包含完整 QA 日志、SSOT/价格核验、Sitemap 双向对账、FAQ 审计、原创性分层检测、全部已发布文章原创性报告、浏览器测试结果及内部 200 篇规划台账。',
});
const qaZip = path.join(OUT_DIR, `2027tizibang-top-${zipLabel}-qa-evidence-${shortCommit}.zip`);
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
  title: `2027梯子帮 ${stageTag} 视觉证据包`,
  commit: fullCommit,
  kind: 'Visual Evidence ZIP',
  desc: '包含当前站关键页桌面/移动/320px截图、最相似 TOP 10 历史站原始截图及并排对比图、视觉检测脚本与结果。',
});
const visZip = path.join(OUT_DIR, `2027tizibang-top-${zipLabel}-visual-evidence-${shortCommit}.zip`);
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
