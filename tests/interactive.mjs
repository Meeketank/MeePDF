// Drives the interactive tools (editor, organize, compare, scan, workflows) and takes screenshots.
import { createRequire } from 'node:module';
import { spawn } from 'node:child_process';
import { mkdirSync, rmSync } from 'node:fs';
const { chromium } = createRequire('/opt/node-tools/')('playwright');
const F = (n) => new URL(`./fixtures/${n}`, import.meta.url).pathname;
const OUT = new URL('./out2/', import.meta.url).pathname, SHOT = process.env.SHOTS || '/tmp/shots/';
rmSync(OUT, { recursive: true, force: true }); mkdirSync(OUT, { recursive: true }); mkdirSync(SHOT, { recursive: true });
const srv = spawn('node', ['node_modules/vite/bin/vite.js', 'preview', '--port', '4174', '--strictPort'], { stdio: 'ignore' });
await new Promise((r) => setTimeout(r, 3500));
const browser = await chromium.launch();
const ctx = await browser.newContext({ acceptDownloads: true, viewport: { width: 1280, height: 900 } });
const res = [];
const note = (id, ok, d = '') => { res.push({ id, ok, d }); console.log(ok ? 'PASS' : 'FAIL', id, d); };
const open = async (hash, vp) => { const p = await ctx.newPage(); if (vp) await p.setViewportSize(vp); const logs = []; p.on('pageerror', (e) => logs.push(e.message)); p.logs = logs; await p.goto('http://localhost:4174/' + hash); await p.waitForTimeout(500); return p; };
const save = async (p, name) => { const [dl] = await Promise.all([p.waitForEvent('download'), p.locator('.rrow .btn').first().click()]); const f = OUT + name; await dl.saveAs(f); return f; };
const step = async (id, fn) => { try { await fn(); } catch (e) { note(id, false, String(e).slice(0, 250)); } };

await step('edit', async () => {
  const p = await open('#/tool/edit');
  await p.setInputFiles('.drop input[type=file]', F('a.pdf'));
  await p.waitForSelector('.pg canvas');
  await p.waitForTimeout(800);
  const pg = p.locator('.layer').first(); const bb = await pg.boundingBox();
  await p.getByRole('button', { name: 'Text', exact: true }).click();
  await p.mouse.click(bb.x + 100, bb.y + 250);
  await p.keyboard.type('Hello MeePDF edit');
  await p.keyboard.press('Escape');
  await p.getByRole('button', { name: 'Rectangle' }).click();
  await p.mouse.move(bb.x + 100, bb.y + 320); await p.mouse.down(); await p.mouse.move(bb.x + 250, bb.y + 380, { steps: 5 }); await p.mouse.up();
  await p.getByRole('button', { name: 'Draw' }).click();
  await p.mouse.move(bb.x + 100, bb.y + 410); await p.mouse.down(); for (let i = 0; i < 20; i++) await p.mouse.move(bb.x + 100 + i * 8, bb.y + 410 + (i % 2) * 14); await p.mouse.up();
  await p.getByRole('button', { name: 'Highlight' }).click();
  await p.mouse.move(bb.x + 100, bb.y + 120); await p.mouse.down(); await p.mouse.move(bb.x + 300, bb.y + 140, { steps: 4 }); await p.mouse.up();
  await p.setInputFiles('input[type=file][accept="image/*"]', []).catch(() => {});
  await p.screenshot({ path: SHOT + 'editor-desktop.png' });
  const n = await p.locator('.ob').count();
  await p.getByRole('button', { name: 'Save PDF' }).click();
  await p.waitForSelector('.result', { timeout: 30000 });
  const f = await save(p, 'edited.pdf');
  note('edit', n >= 4, `${n} objects, saved ${f.split('/').pop()}, errors ${p.logs.length}`);
});

await step('sign', async () => {
  const p = await open('#/tool/sign');
  await p.setInputFiles('.drop input[type=file]', F('a.pdf'));
  await p.waitForSelector('.pg canvas');
  await p.getByRole('button', { name: 'Signature' }).click();
  await p.waitForSelector('.dlg');
  await p.getByRole('button', { name: 'Type' }).click();
  await p.fill('.dlg input[type=text]', 'Asha Rao');
  await p.screenshot({ path: SHOT + 'sign-dialog.png' });
  await p.getByRole('button', { name: 'Use it' }).click();
  await p.waitForSelector('.ob.t-image');
  await p.getByRole('button', { name: 'Date' }).click();
  await p.getByRole('button', { name: 'Save signed PDF' }).click();
  await p.waitForSelector('.result', { timeout: 30000 });
  const f = await save(p, 'signed.pdf');
  note('sign', true, f.split('/').pop() + ` errors ${p.logs.length}`);
});

await step('redact', async () => {
  const p = await open('#/tool/redact');
  await p.setInputFiles('.drop input[type=file]', F('a.pdf'));
  await p.waitForSelector('.pg canvas');
  await p.fill('.find input', 'invoices');
  await p.getByRole('button', { name: 'Find and mark' }).click();
  await p.waitForTimeout(1500);
  const n = await p.locator('.ob.t-redact').count();
  await p.screenshot({ path: SHOT + 'redact.png' });
  await p.getByRole('button', { name: 'Apply redaction and save' }).click();
  await p.waitForSelector('.result', { timeout: 60000 });
  const f = await save(p, 'redacted.pdf');
  note('redact', n >= 3, `${n} boxes ${f.split('/').pop()}`);
});

await step('crop', async () => {
  const p = await open('#/tool/crop');
  await p.setInputFiles('.drop input[type=file]', F('a.pdf'));
  await p.waitForSelector('.pg canvas');
  const bb = await p.locator('.layer').first().boundingBox();
  await p.getByRole('button', { name: 'Crop area' }).click();
  await p.mouse.move(bb.x + 40, bb.y + 40); await p.mouse.down(); await p.mouse.move(bb.x + bb.width - 60, bb.y + bb.height / 2, { steps: 5 }); await p.mouse.up();
  await p.getByRole('button', { name: 'Same crop on every page' }).click();
  await p.getByRole('button', { name: 'Crop and save' }).click();
  await p.waitForSelector('.result', { timeout: 30000 });
  const f = await save(p, 'cropped.pdf');
  note('crop', true, f.split('/').pop());
});

await step('forms', async () => {
  const p = await open('#/tool/forms');
  await p.setInputFiles('.drop input[type=file]', F('form.pdf'));
  await p.waitForSelector('.sidepanel label', { timeout: 8000 });
  await p.fill('.sidepanel input[type=text]', 'Jane Q Public');
  await p.locator('.sidepanel input[type=checkbox]').first().check();
  await p.getByRole('button', { name: 'Save form' }).click();
  await p.waitForSelector('.result', { timeout: 30000 });
  const f = await save(p, 'filled.pdf');
  const q = await open('#/tool/forms');
  await q.setInputFiles('.drop input[type=file]', F('a.pdf'));
  await q.waitForSelector('.pg canvas');
  const bb = await q.locator('.layer').first().boundingBox();
  await q.getByRole('button', { name: 'Text field' }).click();
  await q.mouse.move(bb.x + 80, bb.y + 300); await q.mouse.down(); await q.mouse.move(bb.x + 260, bb.y + 326, { steps: 4 }); await q.mouse.up();
  await q.getByRole('button', { name: 'Checkbox' }).click();
  await q.mouse.move(bb.x + 80, bb.y + 360); await q.mouse.down(); await q.mouse.move(bb.x + 96, bb.y + 376, { steps: 3 }); await q.mouse.up();
  await q.getByRole('button', { name: 'Save form' }).click();
  await q.waitForSelector('.result', { timeout: 30000 });
  const g = await save(q, 'newform.pdf');
  note('forms', true, `${f.split('/').pop()} ${g.split('/').pop()}`);
});

await step('organize', async () => {
  const p = await open('#/tool/organize');
  await p.setInputFiles('.drop input[type=file]', [F('a.pdf'), F('b.pdf')]);
  await p.waitForSelector('.pcell');
  await p.waitForTimeout(1200);
  const before = await p.locator('.pcell').count();
  await p.locator('.pcell').nth(0).locator('button[aria-label="Rotate right"]').click();
  await p.locator('.pcell').nth(1).locator('button[aria-label="Delete"]').click();
  await p.getByRole('button', { name: 'Add blank page' }).click();
  await p.waitForTimeout(800);
  await p.screenshot({ path: SHOT + 'organize.png' });
  await p.getByRole('button', { name: 'Save PDF' }).click();
  await p.waitForSelector('.result');
  const f = await save(p, 'organized.pdf');
  note('organize', before === 5, `${before} pages in, ${f.split('/').pop()}`);
});

await step('compare', async () => {
  const p = await open('#/tool/compare');
  await p.setInputFiles('.cmpzone >> nth=0 >> input[type=file]', F('a.pdf'));
  await p.setInputFiles('.cmpzone >> nth=1 >> input[type=file]', F('a2.pdf'));
  await p.waitForSelector('.cmprow canvas', { timeout: 15000 });
  const t = await p.locator('.rnote').first().innerText();
  await p.screenshot({ path: SHOT + 'compare.png' });
  note('compare', /added/.test(t), t);
});

await step('scan', async () => {
  const p = await open('#/tool/scan');
  await p.setInputFiles('input[type=file][multiple]', [F('photo1.jpg'), F('scan.png')]);
  await p.waitForSelector('.pcell');
  await p.getByRole('button', { name: 'Create PDF' }).click();
  await p.waitForSelector('.result');
  const f = await save(p, 'scan.pdf');
  note('scan', true, f.split('/').pop());
});

await step('workflows', async () => {
  const p = await open('#/tool/workflows');
  await p.waitForSelector('select[aria-label="Add a step"]');
  await p.selectOption('select[aria-label="Add a step"]', 'pagenumbers');
  await p.selectOption('select[aria-label="Add a step"]', 'compress');
  await p.setInputFiles('.drop input[type=file]', [F('a.pdf')]);
  await p.getByRole('button', { name: 'Run workflow' }).click();
  await p.waitForSelector('.result', { timeout: 30000 });
  const f = await save(p, 'workflow.pdf');
  note('workflows', true, f.split('/').pop());
});

for (const [name, hash, vp] of [['landing-desktop', '#/', { width: 1280, height: 900 }], ['tools-desktop', '#/tools', { width: 1280, height: 900 }], ['tool-merge-desktop', '#/tool/merge', { width: 1280, height: 800 }], ['landing-phone', '#/', { width: 390, height: 844 }], ['tools-phone', '#/tools', { width: 390, height: 844 }], ['tool-phone', '#/tool/compress', { width: 390, height: 844 }], ['landing-tablet', '#/', { width: 820, height: 1100 }]]) {
  const p = await open(hash, vp);
  if (name === 'tool-merge-desktop') { await p.setInputFiles('.drop input[type=file]', [F('a.pdf'), F('b.pdf')]); await p.waitForTimeout(1200); }
  await p.screenshot({ path: SHOT + name + '.png', fullPage: name.startsWith('landing') });
  const w = await p.evaluate(() => document.documentElement.scrollWidth - innerWidth);
  note('layout-' + name, w <= 1, `overflow ${w}px`);
}
{
  const p = await open('#/tool/edit', { width: 390, height: 844 });
  await p.setInputFiles('.drop input[type=file]', F('a.pdf')); await p.waitForSelector('.pg canvas'); await p.waitForTimeout(800);
  await p.screenshot({ path: SHOT + 'editor-phone.png' });
  const w = await p.evaluate(() => document.documentElement.scrollWidth - innerWidth);
  note('layout-editor-phone', w <= 1, `overflow ${w}px`);
  const d = await ctx.newPage(); await d.goto('http://localhost:4174/'); await d.evaluate(() => { document.documentElement.dataset.theme = 'dark'; }); await d.screenshot({ path: SHOT + 'landing-dark.png' });
}
await browser.close(); srv.kill();
