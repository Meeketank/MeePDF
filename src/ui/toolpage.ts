import { bytesOf, fmtSize, openPdf, renderPage, type Out } from '../core/pdf';
import type { Ctx, Opt, Opts, Tool } from '../tools/types';
import { h, svgIcon, toast } from './dom';
import { dropzone, handoff, matches, progressBar, resultCard } from './shared';

export const NEXT_STEPS = ['compress', 'watermark', 'pagenumbers', 'protect', 'rotate', 'merge', 'split'];

export function buildOptions(opts: Opt[], vals: Opts, onChange: () => void) {
  const root = h('div.opts');
  const redraw = () => {
    root.innerHTML = '';
    for (const o of opts) {
      if (o.showIf && !o.showIf(vals)) continue;
      const id = `o_${o.id}`;
      let ctl: HTMLElement;
      const set = (v: Opts[string], rerender = true) => { vals[o.id] = v; onChange(); if (rerender) redraw(); };
      if (o.type === 'select') ctl = h('select', { id, onchange: (e: Event) => set((e.target as HTMLSelectElement).value) }, ...o.choices!.map(([v, l]) => h('option', { value: v, selected: vals[o.id] === v }, l)));
      else if (o.type === 'check') { ctl = h('input', { id, type: 'checkbox', checked: !!vals[o.id], onchange: (e: Event) => set((e.target as HTMLInputElement).checked) }); }
      else if (o.type === 'number') ctl = h('input', { id, type: 'number', min: o.min, max: o.max, step: o.step ?? 1, value: String(vals[o.id] ?? ''), oninput: (e: Event) => set((e.target as HTMLInputElement).value === '' ? '' : +(e.target as HTMLInputElement).value, false) });
      else if (o.type === 'range') { const out = h('output', String(vals[o.id])); ctl = h('span.rg', h('input', { id, type: 'range', min: o.min, max: o.max, step: o.step ?? 1, value: String(vals[o.id]), oninput: (e: Event) => { const v = +(e.target as HTMLInputElement).value; out.textContent = String(v); set(v, false); } }), out); }
      else if (o.type === 'color') ctl = h('input', { id, type: 'color', value: String(vals[o.id] ?? '#000000'), oninput: (e: Event) => set((e.target as HTMLInputElement).value, false) });
      else if (o.type === 'file') ctl = h('input', { id, type: 'file', accept: o.accept, onchange: (e: Event) => set((e.target as HTMLInputElement).files?.[0], false) });
      else if (o.type === 'area') ctl = h('textarea', { id, rows: 6, placeholder: '<h1>Hello</h1>', oninput: (e: Event) => set((e.target as HTMLTextAreaElement).value, false) });
      else ctl = h('input', { id, type: o.type === 'password' ? 'password' : 'text', autocomplete: o.type === 'password' ? 'new-password' : 'off', value: String(vals[o.id] ?? ''), oninput: (e: Event) => set((e.target as HTMLInputElement).value, false) });
      if (o.type === 'check') root.append(h('div.opt.chk', ctl, h('label', { for: id }, o.label), o.hint ? h('div.ohint', o.hint) : null));
      else root.append(h('div.opt', h('label', { for: id }, o.label), ctl, o.hint ? h('div.ohint', o.hint) : null));
    }
  };
  redraw();
  return root;
}

export const defaults = (opts: Opt[] = []) => Object.fromEntries(opts.map((o) => [o.id, o.def])) as Opts;

async function thumb(f: File, into: HTMLElement, meta: HTMLElement) {
  try {
    if (f.type.startsWith('image/')) { into.append(h('img', { src: URL.createObjectURL(f), alt: '' })); return; }
    if (f.name.toLowerCase().endsWith('.pdf') || f.type === 'application/pdf') {
      const doc = await openPdf(await bytesOf(f));
      const c = await renderPage(doc, 1, 0.35);
      into.append(c);
      meta.textContent = `${fmtSize(f.size)}, ${doc.numPages} page${doc.numPages === 1 ? '' : 's'}`;
      return;
    }
  } catch (e) {
    const m = String((e as Error).message ?? e);
    meta.textContent = /password/i.test(m) ? `${fmtSize(f.size)}, password protected` : `${fmtSize(f.size)}, could not preview`;
  }
  if (!into.childNodes.length) into.append(h('span.ext', (f.name.split('.').pop() ?? 'file').toUpperCase().slice(0, 4)));
}

export function mountToolPage(tool: Tool, root: HTMLElement, goto: (id: string, files?: File[]) => void) {
  const vals = defaults(tool.opts);
  let files: File[] = [];
  const list = h('div.flist');
  const optsHost = h('div.optsbox');
  const runBtn = h('button.btn.big', { onclick: () => void run() }, 'Run');
  const status = h('div.status');
  const resultHost = h('div.resulthost');
  const accept = tool.accept ?? '.pdf,application/pdf';
  const need = tool.minFiles ?? (tool.id === 'html2pdf' ? 0 : 1);

  const refresh = () => {
    list.innerHTML = '';
    files.forEach((f, i) => {
      const tn = h('div.tn'), meta = h('div.fmeta', fmtSize(f.size));
      const row = h('div.frow', tn, h('div.finfo', h('div.fname', f.name), meta),
        h('div.fact',
          tool.sortFiles && files.length > 1 ? h('button.ib', { 'aria-label': 'Move up', disabled: i === 0, onclick: () => { [files[i - 1], files[i]] = [files[i], files[i - 1]]; refresh(); } }, svgIcon('<path d="M7 14l5-5 5 5"/>', 18)) : null,
          tool.sortFiles && files.length > 1 ? h('button.ib', { 'aria-label': 'Move down', disabled: i === files.length - 1, onclick: () => { [files[i + 1], files[i]] = [files[i], files[i + 1]]; refresh(); } }, svgIcon('<path d="M7 10l5 5 5-5"/>', 18)) : null,
          h('button.ib', { 'aria-label': 'Remove', onclick: () => { files.splice(i, 1); refresh(); } }, svgIcon('<path d="M7 7l10 10M17 7L7 17"/>', 18))));
      list.append(row);
      void thumb(f, tn, meta);
    });
    const have = files.length >= need;
    runBtn.disabled = !have;
    runBtn.textContent = !have && tool.minFiles ? `Add at least ${tool.minFiles} files` : runVerb(tool);
    drop.style.display = files.length && !tool.multi ? 'none' : '';
    resultHost.innerHTML = '';
  };
  const add = (fs: File[]) => {
    const ok = fs.filter((f) => matches(f, accept));
    if (ok.length < fs.length) toast(`Skipped ${fs.length - ok.length} file${fs.length - ok.length === 1 ? '' : 's'} of the wrong type.`, 'err');
    files = tool.multi ? [...files, ...ok] : ok.slice(0, 1);
    refresh();
  };
  const drop = dropzone({ accept, multi: !!tool.multi, onFiles: add, label: tool.multi ? `Choose ${accept.includes('image') ? 'images' : 'files'}` : 'Choose a file' });

  async function run() {
    runBtn.disabled = true;
    resultHost.innerHTML = '';
    const pb = progressBar();
    status.innerHTML = '';
    status.append(pb.el);
    const ctx: Ctx = { progress: (p, m) => pb.set(p, m) };
    const t0 = performance.now();
    try {
      const outs: Out[] = [];
      if (tool.perFile && files.length > 1) {
        for (let i = 0; i < files.length; i++) {
          pb.set(i / files.length, `File ${i + 1} of ${files.length}`);
          outs.push(...(await tool.run!([files[i]], vals, { progress: (p, m) => pb.set((i + p) / files.length, m) })));
        }
      } else outs.push(...(await tool.run!(files, vals, ctx)));
      pb.set(1, '');
      status.innerHTML = '';
      const before = files.length === 1 && ['compress', 'repair'].includes(tool.id) ? files[0].size : undefined;
      resultHost.append(resultCard(outs, { before, next: NEXT_STEPS.filter((i) => i !== tool.id).map((i) => ({ id: i, name: i })), onNext: (id, fs) => goto(id, fs), note: `Done in ${((performance.now() - t0) / 1000).toFixed(1)} s. Nothing left your device.` }));
      resultHost.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    } catch (e) {
      status.innerHTML = '';
      status.append(h('div.err', { role: 'alert' }, (e as Error).message || 'Something went wrong.'));
    } finally { runBtn.disabled = files.length < need; }
  }

  if (tool.partial) root.append(h('div.partial', svgIcon('<circle cx="12" cy="12" r="8"/><path d="M12 8v5M12 16v.5"/>', 18), h('span', tool.partial)));
  root.append(
    h('div.work', h('div.left', drop, list), h('aside.right', optsHost, runBtn, status)),
    resultHost,
  );
  if (tool.opts?.length) optsHost.append(h('h3', 'Options'), buildOptions(tool.opts, vals, () => {}));
  else optsHost.append(h('p.nohelp', 'No options needed. Add your file and run.'));
  if (handoff.files.length) { add(handoff.files); handoff.files = []; } else refresh();
}

const runVerb = (t: Tool) => ({ merge: 'Merge PDF', split: 'Split PDF', compress: 'Compress PDF', protect: 'Protect PDF', unlock: 'Unlock PDF', rotate: 'Rotate PDF', watermark: 'Add watermark', pagenumbers: 'Add page numbers', jpg2pdf: 'Convert to PDF', pdf2jpg: 'Convert to JPG', pdf2word: 'Convert to Word', pdf2ppt: 'Convert to PowerPoint', pdf2excel: 'Convert to Excel', word2pdf: 'Convert to PDF', ppt2pdf: 'Convert to PDF', excel2pdf: 'Convert to PDF', html2pdf: 'Convert to PDF', repair: 'Repair PDF', pdfa: 'Convert to PDF/A', pdf2md: 'Convert to Markdown', remove: 'Remove pages', extract: 'Extract pages', ocr: 'Make searchable' } as Record<string, string>)[t.id] ?? 'Run';
