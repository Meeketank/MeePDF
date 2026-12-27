// End-to-end run in headless Chromium: node tests/e2e.mjs [toolId ...]
import { createRequire } from 'node:module';
const { chromium } = createRequire('/opt/node-tools/')('playwright');
import { mkdirSync, rmSync, readdirSync } from 'node:fs';
import { spawn } from 'node:child_process';

const F = (n) => new URL(`./fixtures/${n}`, import.meta.url).pathname;
const OUT = new URL('./out/', import.meta.url).pathname;
rmSync(OUT, { recursive: true, force: true }); mkdirSync(OUT, { recursive: true });
const PORT = 4173, BASE = `http://localhost:${PORT}`;
const srv = spawn('node', ['node_modules/vite/bin/vite.js', 'preview', '--port', String(PORT), '--strictPort'], { stdio: 'ignore' });
await new Promise((r) => setTimeout(r, 2500));
const browser = await chromium.launch();
const ctx = await browser.newContext({ acceptDownloads: true, viewport: { width: 1280, height: 900 } });
const results = [];

async function tool(id, files, opts = {}, { name = id, timeout = 120000 } = {}) {
  const page = await ctx.newPage();
  const logs = [];
  page.on('pageerror', (e) => logs.push('pageerror: ' + e.message));
  page.on('console', (m) => { if (m.type() === 'error') logs.push('console: ' + m.text()); });
  await page.goto(`${BASE}/#/tool/${id}`);
  await page.waitForSelector('.tool');
  if (files.length) await page.setInputFiles('.drop input[type=file]', files);
  for (const [k, v] of Object.entries(opts)) {
    const el = page.locator(`#o_${k}`);
    if (typeof v === 'boolean') await el.setChecked(v);
    else if (typeof v === 'string' && v.startsWith('file:')) await el.setInputFiles(v.slice(5));
    else if ((await el.evaluate((e) => e.tagName)) === 'SELECT') await el.selectOption(String(v));
    else await el.fill(String(v));
  }
  await page.waitForTimeout(600);
  await page.locator('.btn.big').click();
  const r = await Promise.race([
    page.waitForSelector('.result', { timeout }).then(() => 'ok'),
    page.waitForSelector('.status .err', { timeout }).then(() => 'err'),
  ]).catch(() => 'timeout');
  let detail = '', saved = [];
  if (r === 'ok') {
    const rows = await page.locator('.rrow').count();
    detail = `${rows} output(s)`;
    for (let i = 0; i < Math.min(rows, 12); i++) {
      const [dl] = await Promise.all([page.waitForEvent('download'), page.locator('.rrow .btn').nth(i).click()]);
      const p = `${OUT}${name}__${dl.suggestedFilename()}`; await dl.saveAs(p); saved.push(p);
    }
    const note = await page.locator('.rnote').allInnerTexts(); detail += ' | ' + note.join(' | ');
  } else if (r === 'err') detail = await page.locator('.status .err').innerText();
  results.push({ id: name, status: r, detail, saved: saved.map((s) => s.replace(OUT, '')), logs });
  await page.close();
  return saved;
}
export { tool, ctx, browser, results, F, OUT, BASE };

const only = process.argv.slice(2);
const run = async (n, fn) => { if (only.length && !only.includes(n)) return; try { await fn(); } catch (e) { results.push({ id: n, status: 'crash', detail: String(e).slice(0, 300), saved: [], logs: [] }); } };

await run('merge', () => tool('merge', [F('a.pdf'), F('b.pdf')]));
await run('split', async () => { await tool('split', [F('a.pdf')], { mode: 'ranges', ranges: '1, 2-3' }, { name: 'split-ranges' }); await tool('split', [F('a.pdf')], { mode: 'pages' }, { name: 'split-pages' }); });
await run('remove', () => tool('remove', [F('a.pdf')], { pages: '2' }));
await run('extract', () => tool('extract', [F('a.pdf')], { pages: '3,1' }));
await run('rotate', () => tool('rotate', [F('a.pdf')], { angle: '90', which: 'custom', range: '1' }));
await run('pagenumbers', () => tool('pagenumbers', [F('a.pdf')], { fmt: 'Page {n} of {total}' }));
await run('watermark', async () => { await tool('watermark', [F('a.pdf')], { text: 'DRAFT' }, { name: 'watermark-text' }); await tool('watermark', [F('a.pdf')], { kind: 'image', image: 'file:' + F('photo2.png') }, { name: 'watermark-img' }).catch(() => {}); await tool('watermark', [F('a.pdf')], { text: 'BELOW', layer: 'below', tile: true }, { name: 'watermark-below' }); });
await run('compress', async () => { for (const l of ['low', 'rec', 'high', 'flat']) await tool('compress', [F('a.pdf')], { level: l }, { name: 'compress-' + l }); });
await run('protect', () => tool('protect', [F('a.pdf')], { pw: 'secret1', pw2: 'secret1' }));
await run('unlock', async () => { const [p] = await tool('protect', [F('b.pdf')], { pw: 'abc123', pw2: 'abc123' }, { name: 'protect-for-unlock' }); await tool('unlock', [p], { pw: 'abc123' }); await tool('unlock', [p], { pw: 'wrong' }, { name: 'unlock-wrong' }); });
await run('repair', async () => { await tool('repair', [F('broken.pdf')], {}, { name: 'repair-broken' }); await tool('repair', [F('b.pdf')]); });
await run('pdfa', () => tool('pdfa', [F('a.pdf')]));
await run('jpg2pdf', async () => { await tool('jpg2pdf', [F('photo1.jpg'), F('photo2.jpg'), F('photo1.png')], { size: 'a4' }); await tool('jpg2pdf', [F('photo1.jpg'), F('photo2.jpg')], { size: 'fit', merge: false }, { name: 'jpg2pdf-sep' }); });
await run('pdf2jpg', async () => { await tool('pdf2jpg', [F('a.pdf')], { mode: 'pages', dpi: '72' }); await tool('pdf2jpg', [F('a.pdf')], { mode: 'images' }, { name: 'pdf2jpg-images' }); });
await run('pdf2md', () => tool('pdf2md', [F('a.pdf')]));
await run('pdf2word', async () => { await tool('pdf2word', [F('a.pdf')]); await tool('pdf2word', [new URL('./data/mixed-pages.pdf', import.meta.url).pathname], {}, { name: 'pdf2word-mixed' }); await tool('pdf2word', [new URL('./data/two-columns.pdf', import.meta.url).pathname], {}, { name: 'pdf2word-columns' }); await tool('pdf2word', [F('scan.pdf')], { scan: 'ocr' }, { name: 'pdf2word-scan' }); });
await run('pdf2ppt', async () => { await tool('pdf2ppt', [F('b.pdf')], { mode: 'text' }, { name: 'pdf2ppt-text' }); await tool('pdf2ppt', [F('b.pdf')], { mode: 'img' }, { name: 'pdf2ppt-img' }); });
await run('pdf2excel', () => tool('pdf2excel', [F('a.pdf')]));
await run('word2pdf', () => tool('word2pdf', [F('sample.docx')]));
await run('excel2pdf', () => tool('excel2pdf', [F('sample.xlsx')]));
await run('ppt2pdf', () => tool('ppt2pdf', [F('sample.pptx')]));
await run('html2pdf', async () => { await tool('html2pdf', [F('page.html')]); });
await run('ocr', async () => { await tool('ocr', [F('scan.pdf')], { out: 'both' }); });
await run('summarize', () => tool('summarize', [F('a.pdf')]));
await run('translate', () => tool('translate', [F('a.pdf')]));

if (!only.length || only.includes('_')) { /* interactive tools are driven by tests/interactive.mjs */ }
console.log(JSON.stringify(results, null, 1));
await browser.close(); srv.kill();
