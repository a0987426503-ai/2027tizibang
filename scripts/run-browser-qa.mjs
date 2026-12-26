import fs from 'node:fs';
import path from 'node:path';
import http from 'node:http';
import { spawn } from 'node:child_process';

const DIST = path.resolve('dist');
const QA_OUT = path.resolve('qa-output');
const SHOT_CUR = path.join(QA_OUT, 'screenshots');
const SHOT_HIST = path.join(QA_OUT, 'historical-screenshots');
fs.mkdirSync(SHOT_CUR, { recursive: true });
fs.mkdirSync(SHOT_HIST, { recursive: true });

const CHROME = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
if (!fs.existsSync(CHROME)) {
  console.error('Chrome binary not found at', CHROME);
  process.exit(1);
}

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.mjs': 'application/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.webp': 'image/webp',
  '.woff2': 'font/woff2',
  '.xml': 'application/xml; charset=utf-8',
  '.txt': 'text/plain; charset=utf-8',
  '.wasm': 'application/wasm',
  '.pf_meta': 'application/octet-stream',
  '.pf_index': 'application/octet-stream',
  '.pf_fragment': 'application/octet-stream',
  '.pagefind': 'application/octet-stream',
};

// Parse exact CSP from public/_headers so Pagefind WASM is tested under simulated Cloudflare Pages headers!
function getCspHeader() {
  const hPath = path.resolve('public/_headers');
  if (!fs.existsSync(hPath)) return null;
  const txt = fs.readFileSync(hPath, 'utf-8');
  const m = txt.match(/Content-Security-Policy:\s*(.+)/i);
  return m ? m[1].trim() : null;
}

const SIM_CSP = getCspHeader();

function startStaticServer(rootDir, applyCsp = false) {
  return new Promise((resolve) => {
    const srv = http.createServer((req, res) => {
      const urlPath = decodeURIComponent((req.url || '/').split('?')[0]);
      let filePath = path.join(rootDir, urlPath === '/' ? 'index.html' : urlPath);
      if (fs.existsSync(filePath) && fs.statSync(filePath).isDirectory()) {
        filePath = path.join(filePath, 'index.html');
      }
      if (!fs.existsSync(filePath) || !filePath.startsWith(rootDir)) {
        const notFound = path.join(rootDir, '404.html');
        res.statusCode = 404;
        if (applyCsp && SIM_CSP) res.setHeader('Content-Security-Policy', SIM_CSP);
        res.setHeader('Content-Type', 'text/html; charset=utf-8');
        res.end(fs.existsSync(notFound) ? fs.readFileSync(notFound) : 'Not Found');
        return;
      }
      const ext = path.extname(filePath).toLowerCase();
      res.statusCode = 200;
      res.setHeader('Content-Type', MIME[ext] || 'application/octet-stream');
      res.setHeader('X-Content-Type-Options', 'nosniff');
      res.setHeader('X-Frame-Options', 'DENY');
      if (applyCsp && SIM_CSP) {
        res.setHeader('Content-Security-Policy', SIM_CSP);
      }
      res.end(fs.readFileSync(filePath));
    });
    srv.listen(0, '127.0.0.1', () => {
      const addr = srv.address();
      resolve({ server: srv, url: `http://127.0.0.1:${addr.port}` });
    });
  });
}

async function waitForJson(url, tries = 40) {
  for (let i = 0; i < tries; i++) {
    try {
      const res = await fetch(url);
      if (res.ok) return await res.json();
    } catch { }
    await new Promise((r) => setTimeout(r, 150));
  }
  throw new Error('Timed out waiting for CDP endpoint ' + url);
}

class CDP {
  constructor(wsUrl) {
    this.ws = new WebSocket(wsUrl);
    this.id = 0;
    this.pending = new Map();
    this.events = [];
    this.listeners = new Map();
  }
  async open() {
    await new Promise((res, rej) => {
      this.ws.addEventListener('open', res, { once: true });
      this.ws.addEventListener('error', rej, { once: true });
    });
    this.ws.addEventListener('message', (ev) => {
      const msg = JSON.parse(String(ev.data));
      if (msg.id && this.pending.has(msg.id)) {
        const { resolve, reject } = this.pending.get(msg.id);
        this.pending.delete(msg.id);
        if (msg.error) reject(new Error(JSON.stringify(msg.error)));
        else resolve(msg.result);
      } else if (msg.method) {
        const list = this.listeners.get(msg.method);
        if (list) for (const fn of list) fn(msg.params);
      }
    });
  }
  on(method, fn) {
    if (!this.listeners.has(method)) this.listeners.set(method, []);
    this.listeners.get(method).push(fn);
  }
  send(method, params = {}) {
    const id = ++this.id;
    return new Promise((resolve, reject) => {
      this.pending.set(id, { resolve, reject });
      this.ws.send(JSON.stringify({ id, method, params }));
    });
  }
  close() {
    try { this.ws.close(); } catch { }
  }
}

async function launchChrome() {
  const port = 9200 + Math.floor(Math.random() * 600);
  const proc = spawn(
    CHROME,
    [
      '--headless=new',
      `--remote-debugging-port=${port}`,
      '--disable-gpu',
      '--no-sandbox',
      '--disable-dev-shm-usage',
      '--window-size=1440,900',
      'about:blank',
    ],
    { stdio: 'ignore' }
  );
  const list = await waitForJson(`http://127.0.0.1:${port}/json/list`);
  const pageTarget = list.find((t) => t.type === 'page') || list[0];
  const cdp = new CDP(pageTarget.webSocketDebuggerUrl);
  await cdp.open();
  await cdp.send('Page.enable');
  await cdp.send('Runtime.enable');
  await cdp.send('Log.enable');
  return { proc, cdp };
}

async function nav(cdp, url) {
  await cdp.send('Page.navigate', { url });
  await new Promise((r) => setTimeout(r, 450));
}

async function evalJs(cdp, expression) {
  const res = await cdp.send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
  if (res.exceptionDetails) throw new Error(res.exceptionDetails.text || JSON.stringify(res.exceptionDetails));
  return res.result?.value;
}

async function setViewport(cdp, width, height, mobile = false) {
  await cdp.send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile });
  await new Promise((r) => setTimeout(r, 120));
}

async function snap(cdp, outPath, fullPage = false) {
  const res = await cdp.send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: fullPage });
  fs.writeFileSync(outPath, Buffer.from(res.data, 'base64'));
}

async function composeGrid(cdp, items, outPath, title) {
  // items: [{ label, filePath }]
  const htmlItems = items
    .map((it) => {
      const b64 = fs.readFileSync(it.filePath).toString('base64');
      return `<div class="cell"><div class="cap">${it.label}</div><img src="data:image/png;base64,${b64}" /></div>`;
    })
    .join('');
  const pageHtml = `<!doctype html><html><head><meta charset="utf-8"><style>
    body{margin:0;padding:18px;background:#e8edf2;font-family:"Microsoft YaHei UI",system-ui,sans-serif;color:#121b26}
    h1{font-size:18px;margin:0 0 12px}
    .grid{display:grid;grid-template-columns:repeat(3,1fr);gap:12px}
    .cell{background:#fff;border:1px solid #ced6e0;padding:8px}
    .cap{font-size:12px;font-weight:700;margin-bottom:6px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
    img{width:100%;height:auto;display:block;border:1px solid #dfe5ec}
  </style></head><body><h1>${title}</h1><div class="grid">${htmlItems}</div></body></html>`;
  const tmpHtml = path.join(QA_OUT, '_tmp_grid.html');
  fs.writeFileSync(tmpHtml, pageHtml, 'utf-8');
  await setViewport(cdp, 1800, 1200, false);
  await nav(cdp, 'file:///' + tmpHtml.replace(/\\/g, '/'));
  await new Promise((r) => setTimeout(r, 350));
  const h = await evalJs(cdp, 'document.documentElement.scrollHeight');
  await setViewport(cdp, 1800, Math.min(3200, Math.max(900, h)), false);
  await snap(cdp, outPath, false);
  try { fs.unlinkSync(tmpHtml); } catch { }
}

const errors = [];
const consoleErrors = [];
const pageErrors = [];
const cspViolations = [];
const overflowFailures = [];
const interactionChecks = [];

const { server, url: baseUrl } = await startStaticServer(DIST, true);
const { proc, cdp } = await launchChrome();

cdp.on('Runtime.exceptionThrown', (p) => pageErrors.push(p.exceptionDetails?.text || 'exception'));
cdp.on('Log.entryAdded', (p) => {
  const txt = p.entry?.text || '';
  if (p.entry?.level === 'error') {
    if (/Content Security Policy|CSP/i.test(txt)) cspViolations.push(txt);
    consoleErrors.push(txt);
  }
});

try {
  // 1. Multi-viewport overflow & visible H1 audit across representative routes
  const keyRoutes = [
    '/', '/rankings/', '/brands/', '/brands/huanqiuti/', '/brands/dalaoyun/',
    '/plans/', '/articles/', '/articles/annual-vs-monthly-vs-onetime-billing/',
    '/faq/', '/tools/', '/search/', '/methodology/', '/disclosure/', '/contact/',
  ];
  const viewports = [320, 375, 390, 430, 768, 1024, 1440, 1920];
  let checksCount = 0;

  for (const r of keyRoutes) {
    await nav(cdp, `${baseUrl}${r}`);
    // H1 visibility check on desktop
    const h1Ok = await evalJs(cdp, `(() => {
      const h1s = document.querySelectorAll('h1');
      if (h1s.length !== 1) return { ok: false, reason: 'count=' + h1s.length };
      const el = h1s[0];
      const st = getComputedStyle(el);
      const rc = el.getBoundingClientRect();
      return { ok: el.textContent.trim().length > 0 && st.display !== 'none' && st.visibility !== 'hidden' && Number(st.opacity) > 0 && rc.width > 0 && rc.height > 0, text: el.textContent.trim() };
    })()`);
    if (!h1Ok.ok) errors.push(`Visible H1 fail on ${r}: ${JSON.stringify(h1Ok)}`);

    for (const w of viewports) {
      checksCount++;
      await setViewport(cdp, w, w < 768 ? 844 : 900, w < 768);
      const ov = await evalJs(cdp, 'Math.max(0, document.documentElement.scrollWidth - document.documentElement.clientWidth)');
      if (ov > 0) overflowFailures.push({ route: r, width: w, overflowPx: ov });
    }
  }

  // 2. Capture current site screenshots (desktop + mobile + 320px home)
  const shots = [
    ['home', '/'],
    ['rankings', '/rankings/'],
    ['brand-huanqiuti', '/brands/huanqiuti/'],
    ['plans', '/plans/'],
    ['articles', '/articles/'],
    ['article-detail', '/articles/annual-vs-monthly-vs-onetime-billing/'],
    ['faq', '/faq/'],
    ['tools', '/tools/'],
    ['search', '/search/'],
  ];
  for (const [name, r] of shots) {
    await setViewport(cdp, 1440, 900, false);
    await nav(cdp, `${baseUrl}${r}`);
    await snap(cdp, path.join(SHOT_CUR, `${name}-desktop.png`), false);
    await setViewport(cdp, 390, 844, true);
    await nav(cdp, `${baseUrl}${r}`);
    await snap(cdp, path.join(SHOT_CUR, `${name}-mobile.png`), false);
  }
  // Home 320px + mobile menu open + full footer
  await setViewport(cdp, 320, 640, true);
  await nav(cdp, `${baseUrl}/`);
  await snap(cdp, path.join(SHOT_CUR, `home-320.png`), false);
  await setViewport(cdp, 390, 844, true);
  await evalJs(cdp, `document.getElementById('tzb-menu-btn')?.click()`);
  await new Promise((r) => setTimeout(r, 150));
  const menuOpenOk = await evalJs(cdp, `document.getElementById('tzb-mobile-drawer')?.classList.contains('is-open') && document.getElementById('tzb-mobile-drawer').textContent.includes('阅读总目录') && document.getElementById('tzb-mobile-drawer').textContent.includes('常见疑问库')`);
  interactionChecks.push({ name: 'mobile_drawer_with_articles_and_faq', pass: Boolean(menuOpenOk) });
  await snap(cdp, path.join(SHOT_CUR, `home-mobile-menu.png`), false);

  await setViewport(cdp, 1440, 900, false);
  await nav(cdp, `${baseUrl}/`);
  await evalJs(cdp, `window.scrollTo(0, document.body.scrollHeight)`);
  await new Promise((r) => setTimeout(r, 200));
  await snap(cdp, path.join(SHOT_CUR, `footer-desktop.png`), false);

  await setViewport(cdp, 390, 844, true);
  await nav(cdp, `${baseUrl}/brands/huanqiuti/`);
  await evalJs(cdp, `document.getElementById('brand-plans-h2')?.scrollIntoView({ behavior: 'instant', block: 'start' })`);
  await new Promise((r) => setTimeout(r, 200));
  await snap(cdp, path.join(SHOT_CUR, `brand-huanqiuti-mobile-table.png`), false);

  // 3. Interactive controls checks
  // Rankings filter
  await nav(cdp, `${baseUrl}/rankings/`);
  const rankRes = await evalJs(cdp, `(() => {
    const sel = document.getElementById('rank-proto');
    sel.value = 'Trojan';
    sel.dispatchEvent(new Event('change'));
    return document.getElementById('rank-count')?.textContent;
  })()`);
  interactionChecks.push({ name: 'rankings_protocol_filter', pass: /共 \d+ 家/.test(rankRes || '') && !rankRes.includes('20'), detail: rankRes });

  // Plans filter
  await nav(cdp, `${baseUrl}/plans/?cycle=onetime`);
  const planRes = await evalJs(cdp, `document.getElementById('plan-count')?.textContent`);
  interactionChecks.push({ name: 'plans_url_cycle_filter', pass: /共 \d+ 档/.test(planRes || '') && !planRes.includes('78'), detail: planRes });

  // Articles directory filter
  await nav(cdp, `${baseUrl}/articles/`);
  const artCount = await evalJs(cdp, `document.getElementById('art-count')?.textContent`);
  interactionChecks.push({ name: 'articles_directory_all_160', pass: artCount === '共 160 篇', detail: artCount });

  // FAQ Hub search & expand
  await nav(cdp, `${baseUrl}/faq/`);
  const faqCheck = await evalJs(cdp, `(() => {
    const init = document.getElementById('faq-count')?.textContent;
    const q = document.getElementById('faq-q');
    q.value = '环球梯';
    q.dispatchEvent(new Event('input'));
    const filtered = document.getElementById('faq-count')?.textContent;
    return { init, filtered };
  })()`);
  interactionChecks.push({ name: 'faq_hub_1810_and_search', pass: faqCheck.init === '共 1810 条' && faqCheck.filtered !== faqCheck.init, detail: JSON.stringify(faqCheck) });

  // Tools calculator (annual shared quota must NOT divide GB by 12)
  await nav(cdp, `${baseUrl}/tools/`);
  const calcCheck = await evalJs(cdp, `(() => {
    const p = document.getElementById('calc-price');
    const g = document.getElementById('calc-gb');
    const m = document.getElementById('calc-mode');
    p.value = '134'; g.value = '1024'; m.value = 'annual_shared';
    m.dispatchEvent(new Event('change'));
    return {
      monthly: document.getElementById('out-monthly')?.textContent,
      totalGb: document.getElementById('out-totalgb')?.textContent,
      unit: document.getElementById('out-unit')?.textContent,
    };
  })()`);
  interactionChecks.push({ name: 'unit_calc_annual_shared_quota', pass: calcCheck.totalGb === '1024 GB' && /11\.17/.test(calcCheck.monthly || ''), detail: JSON.stringify(calcCheck) });

  // Pagefind WASM search under simulated Cloudflare CSP
  await nav(cdp, `${baseUrl}/search/`);
  await new Promise((r) => setTimeout(r, 600));
  const pfCheck = await evalJs(cdp, `(async () => {
    const input = document.querySelector('.pagefind-ui__search-input');
    if (!input) return { ok: false, reason: 'no pagefind input' };
    input.value = '环球梯';
    input.dispatchEvent(new Event('input', { bubbles: true }));
    await new Promise(r => setTimeout(r, 900));
    const results = document.querySelectorAll('.pagefind-ui__result');
    return { ok: results.length > 0, count: results.length };
  })()`);
  interactionChecks.push({ name: 'pagefind_wasm_under_csp', pass: Boolean(pfCheck.ok), detail: JSON.stringify(pfCheck) });

  for (const ic of interactionChecks) {
    if (!ic.pass) errors.push(`Interaction check failed: ${ic.name} (${ic.detail || ''})`);
  }

  // 4. Capture TOP 10 most-similar historical sites screenshots (READ-ONLY) & compose side-by-side grids
  const visDiff = JSON.parse(fs.readFileSync(path.join(QA_OUT, 'visual-diff.json'), 'utf-8'));
  const baseline = JSON.parse(fs.readFileSync(path.join(QA_OUT, 'historical-baseline.json'), 'utf-8'));
  const top10 = visDiff.top10SimilarSites.slice(0, 10);
  const histCaptured = [];

  for (const item of top10) {
    const sMeta = baseline.sites.find((s) => s.siteId === item.siteId);
    if (!sMeta) continue;
    const hDist = path.join(sMeta.path, 'dist');
    const hSrv = await startStaticServer(hDist, false);
    try {
      await setViewport(cdp, 1440, 900, false);
      await nav(cdp, `${hSrv.url}/`);
      const deskFile = path.join(SHOT_HIST, `${item.siteId}-desktop.png`);
      await snap(cdp, deskFile, false);
      await setViewport(cdp, 390, 844, true);
      await nav(cdp, `${hSrv.url}/`);
      const mobFile = path.join(SHOT_HIST, `${item.siteId}-mobile.png`);
      await snap(cdp, mobFile, false);
      histCaptured.push({ siteId: item.siteId, sim: item.similarityPct, deskFile, mobFile });
    } finally {
      hSrv.server.close();
    }
  }

  if (histCaptured.length >= 5) {
    await composeGrid(
      cdp,
      [{ label: '当前站: 2027梯子帮 (桌面)', filePath: path.join(SHOT_CUR, 'home-desktop.png') }, ...histCaptured.slice(0, 5).map((h) => ({ label: `${h.siteId} (${h.sim}%)`, filePath: h.deskFile }))],
      path.join(QA_OUT, 'top1-5-side-by-side.png'),
      '2027梯子帮 与 最相似 TOP 1–5 历史站 桌面端并排对照（1440×900）'
    );
  }
  if (histCaptured.length >= 10) {
    await composeGrid(
      cdp,
      [{ label: '当前站: 2027梯子帮 (桌面)', filePath: path.join(SHOT_CUR, 'home-desktop.png') }, ...histCaptured.slice(5, 10).map((h) => ({ label: `${h.siteId} (${h.sim}%)`, filePath: h.deskFile }))],
      path.join(QA_OUT, 'top6-10-side-by-side.png'),
      '2027梯子帮 与 最相似 TOP 6–10 历史站 桌面端并排对照（1440×900）'
    );
  }
} finally {
  cdp.close();
  proc.kill();
  server.close();
}

const ok = errors.length === 0 && overflowFailures.length === 0 && consoleErrors.length === 0 && pageErrors.length === 0 && cspViolations.length === 0;
const report = {
  checkedAt: new Date().toISOString(),
  simulatedCsp: SIM_CSP,
  viewportChecks: 14 * 8,
  overflowFailures,
  consoleErrors,
  pageErrors,
  cspViolations,
  interactionChecks,
  errors,
  status: ok ? 'PASS' : 'FAIL',
  note: 'CSP 为本地模拟 Cloudflare Pages _headers 响应头验证，正式公网响应头需在用户部署后复测。',
};

fs.writeFileSync(path.join(QA_OUT, 'browser-qa.json'), JSON.stringify(report, null, 2) + '\n', 'utf-8');
console.log(JSON.stringify(report, null, 2));
if (!ok) process.exit(1);
