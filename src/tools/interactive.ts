import { diffWordsWithSpace } from 'diff';
import { PDFCheckBox, PDFDocument, PDFDropdown, PDFOptionList, PDFRadioGroup, PDFTextField, degrees } from 'pdf-lib';
import { baseName, bytesOf, canvasBlob, fmtSize, loadLib, openPdf, pageText, pdfOut, renderPage, type Out, type PdfJsDoc } from '../core/pdf';
import { PageEditor, type Mode } from '../ui/editor';
import { h, svgIcon, toast } from '../ui/dom';
import { dropzone, handoff, progressBar, resultCard } from '../ui/shared';
import { buildOptions, defaults, NEXT_STEPS } from '../ui/toolpage';
import type { Tool } from './types';

type Goto = (id: string, files?: File[]) => void;
const PDFACC = '.pdf,application/pdf';

const finish = (host: HTMLElement, outs: Out[], goto: Goto, before?: number) => {
  host.innerHTML = '';
  host.append(resultCard(outs, { before, next: NEXT_STEPS.map((id) => ({ id, name: id })), onNext: (id, fs) => goto(id, fs) }));
  host.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
};

function editorTool(mode: Mode, apply: string, intro: string, extra?: (ed: PageEditor, side: HTMLElement) => { before?: () => void; after?: (o: Out[]) => Promise<Out[]> }): Tool['mount'] {
  return (el, goto) => {
    const stage = h('div.stage');
    const res = h('div.resulthost');
    const msg = h('p.intro', intro);
    let ed: PageEditor | null = null;
    const open = async (f: File) => {
      stage.innerHTML = ''; res.innerHTML = '';
      const loading = h('div.loading', 'Opening the file...');
      stage.append(loading);
      try {
        ed = new PageEditor(mode);
        const side = h('div.sidepanel');
        const hooks = extra?.(ed, side) ?? {};
        const go = h('button.btn.big', { onclick: async () => {
          go.disabled = true;
          const pb = progressBar(); res.innerHTML = ''; res.append(pb.el); pb.set(0.4, 'Building your PDF');
          try {
            hooks.before?.();
            if ((mode === 'crop' || mode === 'redact') && !ed!.objs.some((o) => o.t === mode)) throw new Error(mode === 'crop' ? 'Draw the area to keep on a page first, then press Crop and save.' : 'Draw a box over what to hide, or search for a word and mark it, then apply.');
            let outs = await ed!.export();
            if (hooks.after) outs = await hooks.after(outs);
            finish(res, outs, goto, f.size);
          } catch (e) { res.innerHTML = ''; res.append(h('div.err', { role: 'alert' }, (e as Error).message)); }
          go.disabled = false;
        } }, apply);
        const wrap = h('div.edwrap', ed.el, h('div.edside', side, go, h('button.btn.ghost', { onclick: () => { ed?.destroy(); stage.innerHTML = ''; res.innerHTML = ''; stage.append(dz); } }, 'Choose another file')));
        stage.innerHTML = '';
        stage.append(wrap);
        await ed.load(f);
        ed.start();
        ed.renderObjs();
      } catch (e) {
        stage.innerHTML = '';
        const m = String((e as Error).message ?? e);
        stage.append(h('div.err', { role: 'alert' }, /password/i.test(m) ? 'This PDF is password protected. Unlock it first.' : `Could not open this file: ${m}`), dz);
      }
    };
    const dz = dropzone({ accept: PDFACC, onFiles: (fs) => void open(fs[0]), label: 'Choose a PDF' });
    stage.append(dz);
    el.append(msg, stage, res);
    if (handoff.files.length) { const f = handoff.files[0]; handoff.files = []; void open(f); }
  };
}

const icon = {
  edit: '<path d="M6 18l1-4 8-8 3 3-8 8-4 1zM14 7l3 3"/>',
  sign: '<path d="M5 17c3 0 3-9 6-9s0 8 3 8 3-4 5-4M5 20h14"/>',
  redact: '<rect x="5" y="9" width="14" height="6" fill="currentColor"/>',
  crop: '<path d="M8 4v12h12M4 8h12v12"/>',
  forms: '<rect x="5" y="6" width="14" height="12" rx="1.5"/><path d="M8 10h8M8 14h5"/>',
};

export const editPdf: Tool = {
  id: 'edit', name: 'Edit PDF', cat: 'edit', desc: 'Add text, images, shapes or freehand annotations to a PDF document. Edit the size, font, and color of the added content.',
  glyph: icon.edit, accept: PDFACC,
  partial: 'You can add text, pictures, shapes, highlights and drawings, and white out areas. Changing the original text already in the PDF is not possible.',
  mount: editorTool('edit', 'Save PDF', 'Pick a tool, then click or drag on a page. Select an object to move or resize it. Delete removes it.'),
};
export const signPdf: Tool = {
  id: 'sign', name: 'Sign PDF', cat: 'security', desc: 'Sign yourself. Draw, type or upload your signature, then place it anywhere.',
  glyph: icon.sign, accept: PDFACC,
  partial: 'Signing yourself works fully. Requesting signatures from other people needs a server and an account, so it is not part of this free offline app. The signature is a picture on the page, not a certified digital signature.',
  mount: editorTool('sign', 'Save signed PDF', 'Choose Signature, Initials, Date or Text, then drag the result to the right place and resize it with the corner handle.'),
};
export const redactPdf: Tool = {
  id: 'redact', name: 'Redact PDF', cat: 'security', desc: 'Redact text and graphics to permanently remove sensitive information from a PDF.',
  glyph: icon.redact, accept: PDFACC,
  partial: 'Pages that contain a redaction are rebuilt as pictures, so the covered text is truly gone and cannot be copied. Those pages lose their selectable text. Other pages are untouched.',
  mount: editorTool('redact', 'Apply redaction and save', 'Draw boxes over what must disappear, or search for words and mark every match. Apply makes it permanent.'),
};
export const cropPdf: Tool = {
  id: 'crop', name: 'Crop PDF', cat: 'edit', desc: 'Crop margins of PDF documents or select specific areas, then apply the changes to one page or the whole document.',
  glyph: icon.crop, accept: PDFACC,
  mount: editorTool('crop', 'Crop and save', 'Draw the area to keep on a page. Use "Same crop on every page" to apply it to the whole document.'),
};

export const formsPdf: Tool = {
  id: 'forms', name: 'PDF Forms', cat: 'edit', desc: 'Fill PDF forms, or create interactive fillable PDFs with text fields, checkboxes and dropdown lists.',
  glyph: icon.forms, accept: PDFACC,
  partial: 'Fills existing form fields and creates new text, checkbox and dropdown fields. Automatic detection of fields in a flat (non-form) PDF is not included.',
  mount: editorTool('forms', 'Save form', 'Fill the fields listed on the right, or draw new fields on the page.', (ed, side) => {
    const vals = new Map<string, string | boolean>();
    let flatten = false;
    const build = async () => {
      side.innerHTML = '';
      try {
        const d = await loadLib(ed.data);
        const fields = d.getForm().getFields();
        if (!fields.length) { side.append(h('p.hint', 'This PDF has no form fields yet. Draw fields on the page to create some.')); return; }
        side.append(h('h4', `Fields (${fields.length})`));
        for (const f of fields) {
          const n = f.getName();
          let ctl: HTMLElement | null = null;
          if (f instanceof PDFTextField) ctl = h('input', { type: 'text', value: f.getText() ?? '', oninput: (e: Event) => vals.set(n, (e.target as HTMLInputElement).value) });
          else if (f instanceof PDFCheckBox) ctl = h('input', { type: 'checkbox', checked: f.isChecked(), onchange: (e: Event) => vals.set(n, (e.target as HTMLInputElement).checked) });
          else if (f instanceof PDFDropdown || f instanceof PDFRadioGroup || f instanceof PDFOptionList) ctl = h('select', { onchange: (e: Event) => vals.set(n, (e.target as HTMLSelectElement).value) }, h('option', { value: '' }, '(none)'), ...f.getOptions().map((o) => h('option', { value: o }, o)));
          if (ctl) side.append(h('label.pr.col', n, ctl));
        }
      } catch { side.append(h('p.hint', 'Could not read the form fields.')); }
      side.append(h('label.pr', h('input', { type: 'checkbox', onchange: (e: Event) => { flatten = (e.target as HTMLInputElement).checked; } }), 'Flatten (make the fields plain text)'));
    };
    queueMicrotask(() => { const t = setInterval(() => { if (ed.data) { clearInterval(t); void build(); } }, 100); });
    return {
      after: async (outs) => {
        if (!vals.size && !flatten) return outs;
        const d = await loadLib(outs[0].data as Uint8Array);
        const form = d.getForm();
        for (const [n, v] of vals) {
          try {
            const f = form.getField(n);
            if (f instanceof PDFTextField) f.setText(String(v));
            else if (f instanceof PDFCheckBox) { if (v) f.check(); else f.uncheck(); }
            else if (v && (f instanceof PDFDropdown || f instanceof PDFRadioGroup || f instanceof PDFOptionList)) f.select(String(v));
          } catch { /* skip fields that cannot take this value */ }
        }
        if (flatten) form.flatten();
        return [pdfOut(outs[0].name, await d.save())];
      },
    };
  }),
};

/* --------------------------------- Organize --------------------------------- */
type Pg = { src: number; i: number; rot: number; blank?: boolean; cv?: HTMLCanvasElement };

export const organize: Tool = {
  id: 'organize', name: 'Organize PDF', cat: 'organize', multi: true, accept: PDFACC,
  desc: 'Sort pages of your PDF file however you like. Delete PDF pages or add PDF pages to your document at your convenience.',
  glyph: '<rect x="6" y="6" width="5" height="5" rx="1"/><rect x="13" y="6" width="5" height="5" rx="1"/><rect x="6" y="13" width="5" height="5" rx="1"/><rect x="13" y="13" width="5" height="5" rx="1"/>',
  mount: (el, goto) => {
    const srcs: { name: string; data: Uint8Array; js: PdfJsDoc }[] = [];
    let pages: Pg[] = [];
    const grid = h('div.pgrid');
    const res = h('div.resulthost');
    const bar = h('div.obar');
    const stage = h('div.stage');
    const doneBtn = h('button.btn.big', { onclick: () => void save() }, 'Save PDF');
    let dragFrom = -1;
    const draw = () => {
      grid.innerHTML = '';
      pages.forEach((p, idx) => {
        const cv = h('canvas');
        const cell = h('div.pcell' + (p.blank ? '.blank' : ''), { draggable: true, 'data-i': idx },
          h('div.pthumb', cv),
          h('div.pnum', String(idx + 1)),
          h('div.pbtns',
            h('button.ib', { 'aria-label': 'Move earlier', disabled: idx === 0, onclick: () => { [pages[idx - 1], pages[idx]] = [pages[idx], pages[idx - 1]]; draw(); } }, svgIcon('<path d="M14 7l-5 5 5 5"/>', 16)),
            h('button.ib', { 'aria-label': 'Rotate left', onclick: () => { p.rot = (p.rot + 270) % 360; draw(); } }, svgIcon('<path d="M8 8a5 5 0 1 1-1.5 4M8 4v4h4"/>', 16)),
            h('button.ib', { 'aria-label': 'Rotate right', onclick: () => { p.rot = (p.rot + 90) % 360; draw(); } }, svgIcon('<path d="M16 8a5 5 0 1 0 1.5 4M16 4v4h-4"/>', 16)),
            h('button.ib', { 'aria-label': 'Duplicate', onclick: () => { pages.splice(idx + 1, 0, { ...p }); draw(); } }, svgIcon('<rect x="8" y="8" width="9" height="9" rx="1"/><path d="M6 14V6h8"/>', 16)),
            h('button.ib', { 'aria-label': 'Delete', onclick: () => { pages.splice(idx, 1); draw(); } }, svgIcon('<path d="M7 7l10 10M17 7L7 17"/>', 16)),
            h('button.ib', { 'aria-label': 'Move later', disabled: idx === pages.length - 1, onclick: () => { [pages[idx + 1], pages[idx]] = [pages[idx], pages[idx + 1]]; draw(); } }, svgIcon('<path d="M10 7l5 5-5 5"/>', 16))));
        cell.addEventListener('dragstart', () => { dragFrom = idx; cell.classList.add('drag'); });
        cell.addEventListener('dragend', () => cell.classList.remove('drag'));
        cell.addEventListener('dragover', (e) => e.preventDefault());
        cell.addEventListener('drop', (e) => { e.preventDefault(); if (dragFrom < 0 || dragFrom === idx) return; const [m] = pages.splice(dragFrom, 1); pages.splice(idx, 0, m); dragFrom = -1; draw(); });
        grid.append(cell);
        if (p.blank) { cv.width = 90; cv.height = 120; cv.style.transform = `rotate(${p.rot}deg)`; return; }
        void (async () => {
          const c = p.cv ?? (p.cv = await renderPage(srcs[p.src].js, p.i + 1, 0.3));
          cv.width = c.width; cv.height = c.height; cv.getContext('2d')!.drawImage(c, 0, 0);
          cv.style.transform = `rotate(${p.rot}deg)`;
          if (p.rot % 180) cv.classList.add('side'); else cv.classList.remove('side');
        })();
      });
      doneBtn.disabled = !pages.length;
      bar.querySelector('.cnt')!.textContent = `${pages.length} page${pages.length === 1 ? '' : 's'}`;
    };
    const addFiles = async (fs: File[]) => {
      for (const f of fs) {
        try {
          const data = await bytesOf(f);
          const js = await openPdf(data);
          srcs.push({ name: f.name, data, js });
          const si = srcs.length - 1;
          for (let i = 0; i < js.numPages; i++) pages.push({ src: si, i, rot: 0 });
        } catch (e) { toast(`${f.name}: ${/password/i.test(String((e as Error).message)) ? 'password protected, unlock it first' : 'could not be read'}`, 'err'); }
      }
      stage.innerHTML = ''; stage.append(bar, grid, h('div.edside.row', doneBtn));
      draw();
    };
    const addInput = h('input', { type: 'file', accept: PDFACC, multiple: true, hidden: true, onchange: () => { void addFiles(Array.from(addInput.files ?? [])); addInput.value = ''; } });
    bar.append(h('span.cnt'), h('span.sp'), h('button.tb.wide', { onclick: () => addInput.click() }, 'Add PDFs'), h('button.tb.wide', { onclick: () => { pages.push({ src: -1, i: 0, rot: 0, blank: true }); draw(); } }, 'Add blank page'), h('button.tb.wide', { onclick: () => { pages.reverse(); draw(); } }, 'Reverse order'), h('button.tb.wide', { onclick: () => { pages = pages.filter((_, i) => i % 2 === 0 ? true : true); pages.forEach((p) => { p.rot = 0; }); draw(); } }, 'Reset rotation'), addInput);
    async function save() {
      doneBtn.disabled = true;
      try {
        const out = await PDFDocument.create();
        const libs = await Promise.all(srcs.map((s) => loadLib(s.data)));
        for (const p of pages) {
          if (p.blank) { const last = out.getPages().at(-1)?.getSize() ?? { width: 595.28, height: 841.89 }; const np = out.addPage([last.width, last.height]); np.setRotation(degrees(p.rot)); continue; }
          const [cp] = await out.copyPages(libs[p.src], [p.i]);
          cp.setRotation(degrees((cp.getRotation().angle + p.rot) % 360));
          out.addPage(cp);
        }
        finish(res, [pdfOut(`${baseName(srcs[0]?.name ?? 'organized')}-organized.pdf`, await out.save())], goto);
      } catch (e) { res.innerHTML = ''; res.append(h('div.err', (e as Error).message)); }
      doneBtn.disabled = false;
    }
    stage.append(dropzone({ accept: PDFACC, multi: true, label: 'Choose PDFs', onFiles: (fs) => void addFiles(fs) }));
    el.append(h('p.intro', 'Drag pages to reorder, or use the small buttons on each page. You can also rotate, duplicate and delete pages, add blank pages, and bring in more PDFs.'), stage, res);
    if (handoff.files.length) { const f = handoff.files; handoff.files = []; void addFiles(f); }
  },
};

/* --------------------------------- Compare --------------------------------- */
export const compare: Tool = {
  id: 'compare', name: 'Compare PDF', cat: 'security', accept: PDFACC,
  desc: 'Show a side-by-side document comparison and easily spot changes between different file versions.',
  glyph: '<rect x="4" y="6" width="7" height="12" rx="1"/><rect x="13" y="6" width="7" height="12" rx="1"/>',
  mount: (el) => {
    let A: PdfJsDoc | null = null, B: PdfJsDoc | null = null;
    const names = ['', ''];
    const zone = (k: 0 | 1, label: string) => {
      const box = h('div.cmpzone', h('h4', label));
      const set = async (f: File) => {
        try { const d = await openPdf(await bytesOf(f)); if (k === 0) A = d; else B = d; names[k] = f.name; box.innerHTML = ''; box.append(h('h4', label), h('div.fname', f.name), h('div.fmeta', `${fmtSize(f.size)}, ${d.numPages} pages`)); void maybe(); }
        catch { toast(`${f.name} could not be opened (password protected or damaged).`, 'err'); }
      };
      box.append(dropzone({ accept: PDFACC, compact: true, label: 'Choose a PDF', onFiles: (fs) => void set(fs[0]) }));
      return box;
    };
    const out = h('div.cmpout');
    const z = h('div.cmpzones', zone(0, 'Original'), zone(1, 'Changed'));
    let page = 1;
    let mode: 'visual' | 'text' = 'visual';
    async function maybe() { if (A && B) { page = 1; await show(); } }
    async function show() {
      if (!A || !B) return;
      const total = Math.max(A.numPages, B.numPages);
      out.innerHTML = '';
      const nav = h('div.cmpnav',
        h('button.tb', { disabled: page <= 1, onclick: () => { page--; void show(); } }, 'Previous'),
        h('span', `Page ${page} of ${total}`),
        h('button.tb', { disabled: page >= total, onclick: () => { page++; void show(); } }, 'Next'),
        h('span.sp'),
        h('button.tb' + (mode === 'visual' ? '.on' : ''), { onclick: () => { mode = 'visual'; void show(); } }, 'Visual'),
        h('button.tb' + (mode === 'text' ? '.on' : ''), { onclick: () => { mode = 'text'; void show(); } }, 'Text changes'));
      out.append(nav);
      const ta = page <= A.numPages ? (await pageText(A, page)).lines.map((l) => l.text).join('\n') : '';
      const tb = page <= B.numPages ? (await pageText(B, page)).lines.map((l) => l.text).join('\n') : '';
      const parts = diffWordsWithSpace(ta, tb);
      const added = parts.filter((p) => p.added).reduce((n, p) => n + p.value.split(/\s+/).filter(Boolean).length, 0);
      const removed = parts.filter((p) => p.removed).reduce((n, p) => n + p.value.split(/\s+/).filter(Boolean).length, 0);
      out.append(h('p.rnote', added || removed ? `This page: ${added} word${added === 1 ? '' : 's'} added, ${removed} removed.` : 'No text differences on this page.'));
      if (mode === 'text') {
        const box = h('div.cmptext');
        for (const p of parts) box.append(h(p.added ? 'ins' : p.removed ? 'del' : 'span', p.value));
        out.append(box);
      } else {
        const row = h('div.cmprow');
        const ca = page <= A.numPages ? await renderPage(A, page, 1.2) : h('canvas'), cb = page <= B.numPages ? await renderPage(B, page, 1.2) : h('canvas');
        const w = Math.max(ca.width, cb.width), hh = Math.max(ca.height, cb.height);
        const cd = h('canvas'); cd.width = w; cd.height = hh;
        const g = cd.getContext('2d')!;
        g.fillStyle = '#fff'; g.fillRect(0, 0, w, hh);
        g.globalAlpha = 0.35; g.drawImage(ca, 0, 0); g.globalAlpha = 1;
        const da = ca.width ? ca.getContext('2d')!.getImageData(0, 0, ca.width, ca.height) : null;
        const db = cb.width ? cb.getContext('2d')!.getImageData(0, 0, cb.width, cb.height) : null;
        const od = g.getImageData(0, 0, w, hh);
        const px = (im: ImageData | null, x: number, y: number) => { if (!im || x >= im.width || y >= im.height) return 255; const i = (y * im.width + x) * 4; return (im.data[i] + im.data[i + 1] + im.data[i + 2]) / 3; };
        for (let y = 0; y < hh; y++) for (let x = 0; x < w; x++) {
          const a = px(da, x, y), b = px(db, x, y), i = (y * w + x) * 4;
          if (Math.abs(a - b) > 40) { if (b < a) { od.data[i] = 20; od.data[i + 1] = 150; od.data[i + 2] = 60; } else { od.data[i] = 220; od.data[i + 1] = 40; od.data[i + 2] = 40; } od.data[i + 3] = 255; }
          else if (a < 200) { od.data[i] = od.data[i + 1] = od.data[i + 2] = 150; od.data[i + 3] = 255; }
        }
        g.putImageData(od, 0, 0);
        row.append(h('figure', ca, h('figcaption', names[0])), h('figure', cb, h('figcaption', names[1])), h('figure', cd, h('figcaption', 'Differences: green is added, red is removed')));
        out.append(row);
      }
    }
    el.append(h('p.intro', 'Add the original and the changed version. Pages are compared one to one.'), z, out);
  },
};

/* ---------------------------------- Scan ---------------------------------- */
type Scan = { bmp: ImageBitmap; filter: 'color' | 'gray' | 'bw' | 'boost'; rot: number };
function renderScan(s: Scan, maxW = 1600): HTMLCanvasElement {
  const sw = s.rot % 180 ? s.bmp.height : s.bmp.width, sh = s.rot % 180 ? s.bmp.width : s.bmp.height;
  const k = Math.min(1, maxW / Math.max(sw, sh));
  const c = document.createElement('canvas'); c.width = Math.round(sw * k); c.height = Math.round(sh * k);
  const g = c.getContext('2d', { willReadFrequently: true })!;
  g.translate(c.width / 2, c.height / 2); g.rotate(s.rot * Math.PI / 180);
  const dw = s.bmp.width * k, dh = s.bmp.height * k;
  g.drawImage(s.bmp, -dw / 2, -dh / 2, dw, dh);
  g.setTransform(1, 0, 0, 1, 0, 0);
  if (s.filter === 'color') return c;
  const im = g.getImageData(0, 0, c.width, c.height), d = im.data;
  const lum = new Uint8ClampedArray(c.width * c.height);
  for (let i = 0, j = 0; i < d.length; i += 4, j++) lum[j] = 0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2];
  let lo = 255, hi = 0; const hist = new Uint32Array(256);
  lum.forEach((v) => { hist[v]++; });
  let acc = 0; const n = lum.length;
  for (let v = 0; v < 256; v++) { acc += hist[v]; if (lo === 255 && acc > n * 0.02) lo = v; if (acc > n * 0.9) { hi = v; break; } }
  let thr = 128;
  if (s.filter === 'bw') { // Otsu
    let sum = 0; for (let v = 0; v < 256; v++) sum += v * hist[v];
    let wB = 0, sB = 0, best = 0;
    for (let v = 0; v < 256; v++) { wB += hist[v]; if (!wB) continue; const wF = n - wB; if (!wF) break; sB += v * hist[v]; const mB = sB / wB, mF = (sum - sB) / wF; const bt = wB * wF * (mB - mF) ** 2; if (bt > best) { best = bt; thr = v; } }
  }
  for (let i = 0, j = 0; i < d.length; i += 4, j++) {
    let v = lum[j];
    if (s.filter === 'bw') v = v > thr ? 255 : 0;
    else if (s.filter === 'boost') v = Math.max(0, Math.min(255, ((v - lo) / Math.max(1, hi - lo)) * 255));
    d[i] = d[i + 1] = d[i + 2] = v;
  }
  g.putImageData(im, 0, 0);
  return c;
}

export const scan: Tool = {
  id: 'scan', name: 'Scan to PDF', cat: 'organize', accept: 'image/*',
  desc: 'Capture document scans with your camera or pick photos, clean them up and turn them into a PDF.',
  glyph: '<path d="M5 9V6h3M16 6h3v3M19 15v3h-3M8 18H5v-3"/><circle cx="12" cy="12" r="2.5"/>',
  partial: 'Takes pictures with your device camera (or from your photo library), then straightens and cleans them with filters. Automatic page-edge detection and sending a scan from phone to computer are not included.',
  mount: (el, goto) => {
    const scans: Scan[] = [];
    const list = h('div.pgrid');
    const res = h('div.resulthost');
    const make = h('button.btn.big', { onclick: () => void build() }, 'Create PDF');
    const cam = h('div.camhost');
    const add = async (fs: File[]) => { for (const f of fs) scans.push({ bmp: await createImageBitmap(f, { imageOrientation: 'from-image' }), filter: 'boost', rot: 0 }); draw(); };
    const fileIn = h('input', { type: 'file', accept: 'image/*', multiple: true, hidden: true, onchange: () => { void add(Array.from(fileIn.files ?? [])); fileIn.value = ''; } });
    const camIn = h('input', { type: 'file', accept: 'image/*', capture: 'environment', hidden: true, onchange: () => { void add(Array.from(camIn.files ?? [])); camIn.value = ''; } });
    const draw = () => {
      list.innerHTML = '';
      scans.forEach((s, i) => {
        const c = renderScan(s, 360);
        list.append(h('div.pcell', h('div.pthumb', c), h('div.pnum', String(i + 1)),
          h('div.pbtns', h('select', { 'aria-label': 'Filter', onchange: (e: Event) => { s.filter = (e.target as HTMLSelectElement).value as Scan['filter']; draw(); } }, ...[['boost', 'Clean'], ['color', 'Color'], ['gray', 'Gray'], ['bw', 'Black and white']].map(([v, l]) => h('option', { value: v, selected: s.filter === v }, l))),
            h('button.ib', { 'aria-label': 'Rotate', onclick: () => { s.rot = (s.rot + 90) % 360; draw(); } }, svgIcon('<path d="M16 8a5 5 0 1 0 1.5 4M16 4v4h-4"/>', 16)),
            h('button.ib', { 'aria-label': 'Earlier', disabled: i === 0, onclick: () => { [scans[i - 1], scans[i]] = [scans[i], scans[i - 1]]; draw(); } }, svgIcon('<path d="M14 7l-5 5 5 5"/>', 16)),
            h('button.ib', { 'aria-label': 'Remove', onclick: () => { scans.splice(i, 1); draw(); } }, svgIcon('<path d="M7 7l10 10M17 7L7 17"/>', 16)))));
      });
      make.disabled = !scans.length;
    };
    const startCam = async () => {
      try {
        const stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment', width: { ideal: 2560 } }, audio: false });
        const v = h('video', { autoplay: true, playsInline: true, muted: true }); v.srcObject = stream;
        const stop = () => { stream.getTracks().forEach((t) => t.stop()); cam.innerHTML = ''; };
        cam.innerHTML = '';
        cam.append(v, h('div.camact', h('button.btn', { onclick: async () => { const c = document.createElement('canvas'); c.width = v.videoWidth; c.height = v.videoHeight; c.getContext('2d')!.drawImage(v, 0, 0); scans.push({ bmp: await createImageBitmap(c), filter: 'boost', rot: 0 }); draw(); } }, 'Capture'), h('button.btn.ghost', { onclick: stop }, 'Close camera')));
      } catch { toast('The camera is not available here. Use "Take a photo" or pick images instead.', 'err'); }
    };
    async function build() {
      make.disabled = true;
      try {
        const d = await PDFDocument.create();
        for (const s of scans) {
          const c = renderScan(s, 2200);
          const img = await d.embedJpg(new Uint8Array(await (await canvasBlob(c, 'image/jpeg', 0.85)).arrayBuffer()));
          const k = 595.28 / Math.max(c.width, c.height) * (c.width > c.height ? 1.414 : 1);
          const w = c.width * Math.min(k, 595.28 / c.width * 1), hh = c.height * (w / c.width);
          const sc = Math.min(595.28 / c.width, 841.89 / c.height, 842 / c.width);
          void w; void hh;
          const pw = c.width * sc, ph = c.height * sc;
          d.addPage([pw, ph]).drawImage(img, { x: 0, y: 0, width: pw, height: ph });
        }
        finish(res, [pdfOut('scan.pdf', await d.save())], goto);
      } catch (e) { res.innerHTML = ''; res.append(h('div.err', (e as Error).message)); }
      make.disabled = false;
    }
    el.append(
      h('div.scanbar', h('button.btn', { onclick: () => camIn.click() }, 'Take a photo'), h('button.btn', { onclick: () => void startCam() }, 'Open live camera'), h('button.btn.ghost', { onclick: () => fileIn.click() }, 'Pick images'), fileIn, camIn),
      cam, list, h('div.edside.row', make), res);
    draw();
    if (handoff.files.length) { const f = handoff.files; handoff.files = []; void add(f); }
  },
};

/* -------------------------------- Workflows -------------------------------- */
const WF_IDS = ['merge', 'split', 'remove', 'extract', 'rotate', 'pagenumbers', 'watermark', 'compress', 'protect', 'unlock', 'repair', 'pdfa', 'ocr'];
type Step = { id: string; vals: Record<string, unknown> };
const WK = 'meepdf.workflows';
const loadWf = (): Record<string, Step[]> => { try { return JSON.parse(localStorage.getItem(WK) ?? '{}'); } catch { return {}; } };

export const workflows: Tool = {
  id: 'workflows', name: 'Workflows', cat: 'organize', accept: PDFACC,
  desc: 'Chain tools together once, then run the whole sequence on any files, any time.',
  glyph: '<circle cx="7" cy="12" r="2"/><circle cx="17" cy="7" r="2"/><circle cx="17" cy="17" r="2"/><path d="M9 12h3l3-4M12 12l3 4"/>',
  partial: 'Chains tools that take a PDF and give back a PDF (merge, split, rotate, watermark, compress, protect and more). Saved on this device only.',
  mount: async (el, goto) => {
    const { TOOLS } = await import('./registry');
    const tools = WF_IDS.map((id) => TOOLS.find((t) => t.id === id)!).filter(Boolean);
    let steps: Step[] = [];
    let files: File[] = [];
    const stepsHost = h('div.wfsteps');
    const res = h('div.resulthost');
    const status = h('div.status');
    const nameIn = h('input', { type: 'text', placeholder: 'Name this workflow', 'aria-label': 'Workflow name' });
    const savedSel = h('select', { 'aria-label': 'Saved workflows', onchange: () => { const w = loadWf()[savedSel.value]; if (w) { steps = JSON.parse(JSON.stringify(w)); nameIn.value = savedSel.value; drawSteps(); } } });
    const refreshSaved = () => { savedSel.innerHTML = ''; savedSel.append(h('option', { value: '' }, 'Saved workflows'), ...Object.keys(loadWf()).map((k) => h('option', { value: k }, k))); };
    const filesBox = h('div.fmeta');
    const runBtn = h('button.btn.big', { onclick: () => void run() }, 'Run workflow');
    const drawSteps = () => {
      stepsHost.innerHTML = '';
      steps.forEach((s, i) => {
        const t = tools.find((x) => x.id === s.id)!;
        const vals = s.vals as Record<string, never>;
        stepsHost.append(h('div.wfstep', h('div.wfhead', h('span.wfn', String(i + 1)), h('b', t.name),
          h('span.sp'),
          h('button.ib', { 'aria-label': 'Move up', disabled: i === 0, onclick: () => { [steps[i - 1], steps[i]] = [steps[i], steps[i - 1]]; drawSteps(); } }, svgIcon('<path d="M7 14l5-5 5 5"/>', 16)),
          h('button.ib', { 'aria-label': 'Move down', disabled: i === steps.length - 1, onclick: () => { [steps[i + 1], steps[i]] = [steps[i], steps[i + 1]]; drawSteps(); } }, svgIcon('<path d="M7 10l5 5 5-5"/>', 16)),
          h('button.ib', { 'aria-label': 'Remove step', onclick: () => { steps.splice(i, 1); drawSteps(); } }, svgIcon('<path d="M7 7l10 10M17 7L7 17"/>', 16))),
          t.opts?.length ? buildOptions(t.opts.filter((o) => o.type !== 'file'), vals, () => {}) : h('p.hint', 'No options')));
      });
      if (!steps.length) stepsHost.append(h('p.hint', 'No steps yet. Add the first tool below.'));
      runBtn.disabled = !steps.length || !files.length;
    };
    const addSel = h('select', { 'aria-label': 'Add a step' }, h('option', { value: '' }, 'Add a step...'), ...tools.map((t) => h('option', { value: t.id }, t.name)));
    addSel.addEventListener('change', () => { if (!addSel.value) return; steps.push({ id: addSel.value, vals: defaults(tools.find((t) => t.id === addSel.value)!.opts) as Record<string, unknown> }); addSel.value = ''; drawSteps(); });
    async function run() {
      runBtn.disabled = true; res.innerHTML = ''; status.innerHTML = '';
      const pb = progressBar(); status.append(pb.el);
      try {
        let cur = files;
        for (let i = 0; i < steps.length; i++) {
          const t = tools.find((x) => x.id === steps[i].id)!;
          const next: File[] = [];
          const groups = t.perFile ? cur.map((f) => [f]) : [cur];
          for (const gr of groups) {
            pb.set(i / steps.length, `Step ${i + 1} of ${steps.length}: ${t.name}`);
            const outs = await t.run!(gr, steps[i].vals as never, { progress: () => {} });
            next.push(...outs.map((o) => new File([o.data as BlobPart], o.name, { type: o.mime })));
          }
          cur = next;
        }
        status.innerHTML = '';
        const outs: Out[] = await Promise.all(cur.map(async (f) => ({ name: f.name, data: new Uint8Array(await f.arrayBuffer()), mime: f.type })));
        finish(res, outs, goto);
      } catch (e) { status.innerHTML = ''; status.append(h('div.err', { role: 'alert' }, (e as Error).message)); }
      runBtn.disabled = false;
    }
    const dz = dropzone({ accept: PDFACC, multi: true, compact: true, label: 'Add the PDFs to process', onFiles: (fs) => { files = [...files, ...fs]; filesBox.textContent = `${files.length} file${files.length === 1 ? '' : 's'} ready: ${files.map((f) => f.name).join(', ')}`; drawSteps(); } });
    refreshSaved();
    el.append(h('p.intro', 'Build a sequence of steps. Files flow from one step to the next. Save it to reuse later.'),
      h('div.wfbar', savedSel, nameIn, h('button.btn.sm', { onclick: () => { const n = nameIn.value.trim(); if (!n || !steps.length) { toast('Name it and add at least one step.', 'err'); return; } const all = loadWf(); all[n] = steps; localStorage.setItem(WK, JSON.stringify(all)); refreshSaved(); toast('Workflow saved on this device.'); } }, 'Save'),
        h('button.btn.sm.ghost', { onclick: () => { const all = loadWf(); delete all[nameIn.value.trim()]; localStorage.setItem(WK, JSON.stringify(all)); refreshSaved(); } }, 'Delete')),
      stepsHost, h('div.wfbar', addSel), dz, filesBox, h('div.edside.row', runBtn), status, res);
    drawSteps();
    if (handoff.files.length) { files = handoff.files; handoff.files = []; filesBox.textContent = `${files.length} file ready`; drawSteps(); }
  },
};
