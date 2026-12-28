import { showCtx } from './ctxmenu';
import { PDFDocument, degrees, rgb } from 'pdf-lib';
import { baseName, bytesOf, canvasBlob, loadLib, openPdf, pageText, renderPage, type Out, type PdfJsDoc, pdfOut } from '../core/pdf';
import { canEncode, textImage } from '../core/text';
import { fontName } from '../tools/pdfedit';
import { hexRgb } from '../tools/types';
import { h, svgIcon, toast } from './dom';
import { openSignDialog, loadSigs } from './sign';

export type ObjType = 'text' | 'image' | 'rect' | 'ellipse' | 'line' | 'ink' | 'highlight' | 'whiteout' | 'redact' | 'crop' | 'field';
export type Obj = {
  id: number; page: number; t: ObjType; x: number; y: number; w: number; h: number;
  text?: string; size?: number; color?: string; fill?: string; stroke?: number; font?: string; bold?: boolean; italic?: boolean;
  src?: string; pts?: number[][]; fk?: 'text' | 'check' | 'drop'; name?: string; opts?: string;
};
export type Mode = 'edit' | 'sign' | 'redact' | 'crop' | 'forms';

type ToolDef = { id: string; label: string; glyph: string; draw?: boolean };
const G = {
  select: '<path d="M7 5l10 6-4.5 1.2L11 17z"/>',
  text: '<path d="M7 7h10M12 7v10M10 17h4"/>',
  image: '<rect x="5" y="6" width="14" height="12" rx="1.5"/><circle cx="9.5" cy="10.5" r="1.2"/><path d="M6 17l4-4 3 3 2-2 3 3"/>',
  rect: '<rect x="6" y="7" width="12" height="10" rx="1"/>',
  ellipse: '<ellipse cx="12" cy="12" rx="7" ry="5"/>',
  line: '<path d="M6 17L18 7"/>',
  pen: '<path d="M5 18c3-1 3-7 6-7s1 6 4 6 3-3 4-5"/>',
  highlight: '<path d="M7 16l8-8 3 3-8 8H7zM6 20h12"/>',
  whiteout: '<rect x="6" y="8" width="12" height="8" rx="1" stroke-dasharray="2 2"/>',
  sign: '<path d="M5 17c3 0 3-9 6-9s0 8 3 8 3-4 5-4M5 20h14"/>',
  redact: '<rect x="5" y="9" width="14" height="6" fill="currentColor"/>',
  crop: '<path d="M8 4v12h12M4 8h12v12"/>',
  field: '<rect x="5" y="8" width="14" height="8" rx="1"/><path d="M8 12h4"/>',
  check: '<rect x="6" y="6" width="12" height="12" rx="1.5"/><path d="M9 12l2 2 4-4"/>',
  drop: '<rect x="5" y="8" width="14" height="8" rx="1"/><path d="M14 11l2 2 2-2"/>',
};
const TOOLS: Record<Mode, ToolDef[]> = {
  edit: [
    { id: 'select', label: 'Select', glyph: G.select }, { id: 'text', label: 'Text', glyph: G.text, draw: true }, { id: 'image', label: 'Image', glyph: G.image },
    { id: 'rect', label: 'Rectangle', glyph: G.rect, draw: true }, { id: 'ellipse', label: 'Ellipse', glyph: G.ellipse, draw: true }, { id: 'line', label: 'Line', glyph: G.line, draw: true },
    { id: 'ink', label: 'Draw', glyph: G.pen, draw: true }, { id: 'highlight', label: 'Highlight', glyph: G.highlight, draw: true }, { id: 'whiteout', label: 'White out', glyph: G.whiteout, draw: true },
  ],
  sign: [
    { id: 'select', label: 'Select', glyph: G.select }, { id: 'signature', label: 'Signature', glyph: G.sign }, { id: 'initials', label: 'Initials', glyph: G.sign },
    { id: 'date', label: 'Date', glyph: G.text }, { id: 'text', label: 'Text', glyph: G.text, draw: true }, { id: 'tick', label: 'Tick', glyph: G.check },
  ],
  redact: [{ id: 'select', label: 'Select', glyph: G.select }, { id: 'redact', label: 'Redact area', glyph: G.redact, draw: true }],
  crop: [{ id: 'select', label: 'Select', glyph: G.select }, { id: 'crop', label: 'Crop area', glyph: G.crop, draw: true }],
  forms: [
    { id: 'select', label: 'Select', glyph: G.select }, { id: 'ftext', label: 'Text field', glyph: G.field, draw: true },
    { id: 'fcheck', label: 'Checkbox', glyph: G.check, draw: true }, { id: 'fdrop', label: 'Dropdown', glyph: G.drop, draw: true },
  ],
};

const FONT_CSS: Record<string, string> = { Helvetica: 'Helvetica, Arial, sans-serif', TimesRoman: '"Times New Roman", Times, serif', Courier: '"Courier New", monospace' };
type Snapshot = string;

export class PageEditor {
  el: HTMLElement;
  doc!: PdfJsDoc;
  data!: Uint8Array;
  name = 'document.pdf';
  objs: Obj[] = [];
  sel: number | null = null;
  tool = 'select';
  private nextId = 1;
  private pages: { box: HTMLElement; canvas: HTMLCanvasElement; layer: HTMLElement; w: number; h: number; rot: number; done: boolean }[] = [];
  private s = 1; // css px per pdf point
  private zoom = 1;
  private undoStack: Snapshot[] = [];
  private bar = h('div.etools');
  private props = h('div.eprops');
  private scroller = h('div.epages');
  private observer?: IntersectionObserver;
  private style = { color: '#d32f2f', fill: '', stroke: 2, size: 16, font: 'Helvetica', bold: false, italic: false };
  onCountChange?: (n: number) => void;

  constructor(public mode: Mode) {
    this.style.color = mode === 'sign' ? '#1d4ed8' : mode === 'edit' ? '#d32f2f' : '#000000';
    this.el = h('div.editor', this.bar, this.props, this.scroller);
    window.addEventListener('keydown', this.onKey);
    this.scroller.addEventListener('contextmenu', this.onCtx);
    // pinch or Ctrl+wheel over the pages zooms the pages only, never the whole website
    this.scroller.addEventListener('wheel', (e) => { if (!e.ctrlKey) return; e.preventDefault(); this.zoomBy(Math.exp(-e.deltaY * (Math.abs(e.deltaY) >= 50 ? 0.002 : 0.01)), e.clientX, e.clientY); }, { passive: false });
    let d0 = 0, z0 = 1;
    const dist = (t: TouchList) => Math.hypot(t[0].clientX - t[1].clientX, t[0].clientY - t[1].clientY);
    this.scroller.addEventListener('touchstart', (e) => { if (e.touches.length === 2) { d0 = dist(e.touches); z0 = this.zoom; } }, { passive: true });
    this.scroller.addEventListener('touchmove', (e) => {
      if (e.touches.length !== 2 || !d0) return;
      e.preventDefault();
      const t = e.touches;
      this.zoomTo(z0 * dist(t) / d0, (t[0].clientX + t[1].clientX) / 2, (t[0].clientY + t[1].clientY) / 2);
    }, { passive: false });
    this.scroller.addEventListener('touchend', () => { d0 = 0; });
  }
  private zoomBy(f: number, cx: number, cy: number) { this.zoomTo(this.zoom * f, cx, cy); }
  /** Set the zoom and keep the point under the fingers or the mouse where it is. */
  private zoomTo(z: number, cx: number, cy: number) {
    const nz = Math.max(0.4, Math.min(4, z));
    if (nz === this.zoom || !this.pages.length) return;
    const sr = this.scroller.getBoundingClientRect();
    const k = nz / this.zoom;
    const px = cx - sr.left + this.scroller.scrollLeft, py = cy - sr.top + this.scroller.scrollTop;
    this.zoom = nz;
    this.fit(false);
    this.scroller.scrollLeft = px * k - (cx - sr.left);
    this.scroller.scrollTop = py * k - (cy - sr.top);
    clearTimeout(this.zt);
    this.zt = window.setTimeout(() => this.fit(), 160);
  }
  private zt = 0;
  private onCtx = (e: MouseEvent) => {
    const t = e.target as HTMLElement;
    const ob = t.closest<HTMLElement>('.ob');
    if (t.closest('[contenteditable="true"]')) return; // typing inside a text box: the app's field menu handles it
    e.preventDefault();
    if (ob) this.select(+ob.dataset.id!);
    const mid = { x: this.scroller.getBoundingClientRect().left + this.scroller.clientWidth / 2, y: this.scroller.getBoundingClientRect().top + this.scroller.clientHeight / 2 };
    showCtx(e.clientX, e.clientY, [
      { label: 'Undo', hint: 'Ctrl+Z', disabled: !this.undoStack.length, run: () => this.undo() },
      { label: 'Delete', hint: 'Del', disabled: this.sel === null, run: () => this.del() },
      'sep',
      { label: 'Zoom in', run: () => this.zoomBy(1.25, mid.x, mid.y) },
      { label: 'Zoom out', run: () => this.zoomBy(0.8, mid.x, mid.y) },
      { label: 'Fit to width', run: () => { this.zoom = 1; this.fit(); } },
    ]);
  };
  destroy() { clearTimeout(this.zt); window.removeEventListener('keydown', this.onKey); this.observer?.disconnect(); }

  async load(file: File | Uint8Array, name?: string) {
    this.data = file instanceof Uint8Array ? file : await bytesOf(file);
    this.name = name ?? (file instanceof File ? file.name : 'document.pdf');
    this.doc = await openPdf(this.data);
    this.objs = []; this.sel = null; this.undoStack = [];
    this.scroller.innerHTML = '';
    this.pages = [];
    for (let i = 1; i <= this.doc.numPages; i++) {
      const pg = await this.doc.getPage(i);
      const vp = pg.getViewport({ scale: 1 });
      const canvas = h('canvas');
      const layer = h('div.layer', { 'data-page': i - 1 });
      const box = h('div.pg', { 'data-page': i - 1 }, canvas, layer, h('div.pgno', String(i)));
      this.scroller.append(box);
      this.pages.push({ box, canvas, layer, w: vp.width, h: vp.height, rot: pg.rotate, done: false });
      layer.addEventListener('pointerdown', (e) => this.layerDown(e, i - 1));
    }
    this.fit();
    this.observer?.disconnect();
    this.observer = new IntersectionObserver((es) => es.forEach((en) => { if (en.isIntersecting) void this.paint(+(en.target as HTMLElement).dataset.page!); }), { root: this.scroller, rootMargin: '400px' });
    this.pages.forEach((p) => this.observer!.observe(p.box));
    this.buildBar();
  }

  private fit(repaint = true) {
    const avail = Math.max(240, this.scroller.clientWidth - 20 || (this.el.clientWidth - 20) || 700);
    const maxW = Math.max(...this.pages.map((p) => p.w));
    this.s = Math.min(avail / maxW, 1.6) * this.zoom;
    this.pages.forEach((p) => { p.box.style.width = `${p.w * this.s}px`; p.box.style.height = `${p.h * this.s}px`; p.canvas.style.width = `${p.w * this.s}px`; p.canvas.style.height = `${p.h * this.s}px`; p.done = false; });
    this.renderObjs();
    if (!repaint) return;
    this.pages.forEach((p, i) => { const r = p.box.getBoundingClientRect(), sr = this.scroller.getBoundingClientRect(); if (r.bottom > sr.top - 400 && r.top < sr.bottom + 400) void this.paint(i); });
  }
  private async paint(i: number) {
    const p = this.pages[i];
    if (p.done) return;
    p.done = true;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    await renderPage(this.doc, i + 1, this.s * dpr, p.canvas);
    p.canvas.style.width = `${p.w * this.s}px`;
    p.canvas.style.height = `${p.h * this.s}px`;
  }

  /* ---------------------------- toolbar ---------------------------- */
  private buildBar() {
    this.bar.innerHTML = '';
    for (const t of TOOLS[this.mode]) {
      this.bar.append(h('button.tb' + (this.tool === t.id ? '.on' : ''), { title: t.label, 'aria-label': t.label, onclick: () => this.pick(t.id) }, svgIcon(t.glyph, 20), h('span', t.label)));
    }
    this.bar.append(h('span.sp'));
    this.bar.append(
      h('button.tb', { title: 'Undo', 'aria-label': 'Undo', onclick: () => this.undo() }, svgIcon('<path d="M9 8L5 12l4 4M5 12h9a5 5 0 0 1 0 8"/>', 20), h('span', 'Undo')),
      h('button.tb', { title: 'Zoom out', 'aria-label': 'Zoom out', onclick: () => { this.zoom = Math.max(0.4, this.zoom - 0.2); this.fit(); } }, svgIcon('<circle cx="11" cy="11" r="5"/><path d="M8 11h6M15 15l4 4"/>', 20)),
      h('button.tb', { title: 'Zoom in', 'aria-label': 'Zoom in', onclick: () => { this.zoom = Math.min(3, this.zoom + 0.2); this.fit(); } }, svgIcon('<circle cx="11" cy="11" r="5"/><path d="M8 11h6M11 8v6M15 15l4 4"/>', 20)),
    );
    if (this.mode === 'crop') this.bar.append(h('button.tb.wide', { onclick: () => this.cropAll() }, 'Same crop on every page'));
    if (this.mode === 'redact') this.bar.append(this.redactFind());
    this.renderProps();
  }
  private redactFind() {
    const inp = h('input', { type: 'text', placeholder: 'Find text to redact', 'aria-label': 'Find text to redact' });
    const go = async () => {
      const q = inp.value.trim().toLowerCase();
      if (!q) return;
      this.snap();
      let n = 0;
      for (let i = 0; i < this.pages.length; i++) {
        const t = await pageText(this.doc, i + 1);
        for (const l of t.lines) for (const it of l.items) {
          const hay = it.str.toLowerCase();
          let at = hay.indexOf(q);
          while (at >= 0) {
            const per = it.w / Math.max(1, it.str.length);
            this.objs.push({ id: this.nextId++, page: i, t: 'redact', x: it.x + at * per - 1, y: l.y - l.size * 0.85, w: q.length * per + 2, h: l.size * 1.1 });
            n++; at = hay.indexOf(q, at + q.length);
          }
        }
      }
      this.renderObjs();
      toast(n ? `Marked ${n} match${n === 1 ? '' : 'es'}. Check the boxes, then apply.` : 'No matches on text pages. Scanned pages need OCR first.', n ? 'ok' : 'err');
    };
    inp.addEventListener('keydown', (e) => { if (e.key === 'Enter') void go(); });
    return h('span.find', inp, h('button.tb.wide', { onclick: () => void go() }, 'Find and mark'));
  }
  private cropAll() {
    const cur = this.objs.find((o) => o.t === 'crop' && o.id === this.sel) ?? this.objs.find((o) => o.t === 'crop');
    if (!cur) { toast('Draw a crop area on one page first.', 'err'); return; }
    this.snap();
    const src = this.pages[cur.page];
    this.objs = this.objs.filter((o) => o.t !== 'crop');
    this.pages.forEach((p, i) => this.objs.push({ ...cur, id: this.nextId++, page: i, x: cur.x / src.w * p.w, w: cur.w / src.w * p.w, y: cur.y / src.h * p.h, h: cur.h / src.h * p.h }));
    this.renderObjs();
  }
  /** Starts crop and redact on the draw tool so a first drag draws the box (also on phones). */
  start() { if (this.mode === 'crop' || this.mode === 'redact') this.pick(this.mode); }
  private pick(id: string) {
    this.tool = id;
    if (id === 'image') { this.tool = 'select'; this.pickImage(); }
    if (id === 'signature' || id === 'initials') { this.tool = 'select'; void this.addSignature(id === 'initials'); }
    if (id === 'date') { this.tool = 'select'; this.addText(new Date().toLocaleDateString('en-GB'), 14); }
    if (id === 'tick') { this.tool = 'select'; this.addText('\u2713', 22); }
    this.buildBar();
    this.scroller.classList.toggle('drawing', this.tool !== 'select');
  }
  private visiblePage() {
    const r = this.scroller.getBoundingClientRect();
    let best = 0, bestV = -1;
    this.pages.forEach((p, i) => { const b = p.box.getBoundingClientRect(); const v = Math.min(b.bottom, r.bottom) - Math.max(b.top, r.top); if (v > bestV) { bestV = v; best = i; } });
    return best;
  }
  private place(page: number, w: number, h2: number) { const p = this.pages[page]; return { x: Math.max(0, (p.w - w) / 2), y: Math.max(0, (p.h - h2) / 3) }; }
  private addText(text: string, size = 16) {
    const page = this.visiblePage();
    this.snap();
    const o: Obj = { id: this.nextId++, page, t: 'text', ...this.place(page, 80, size * 1.3), w: 80, h: size * 1.3, text, size, color: this.style.color, font: this.style.font };
    this.objs.push(o); this.sel = o.id; this.renderObjs(); this.renderProps();
  }
  private async addSignature(initials: boolean) {
    const sigs = loadSigs(initials);
    const src = await openSignDialog(initials, sigs);
    if (!src) return;
    const im = new Image();
    await new Promise((r) => { im.onload = r; im.src = src; });
    const page = this.visiblePage();
    const w = Math.min(160, this.pages[page].w * 0.4), hh = w * im.naturalHeight / im.naturalWidth;
    this.snap();
    const o: Obj = { id: this.nextId++, page, t: 'image', ...this.place(page, w, hh), w, h: hh, src };
    this.objs.push(o); this.sel = o.id; this.renderObjs(); this.renderProps();
  }
  private pickImage() {
    const inp = h('input', { type: 'file', accept: 'image/*', onchange: async () => {
      const f = inp.files?.[0]; if (!f) return;
      const src = await new Promise<string>((res) => { const r = new FileReader(); r.onload = () => res(r.result as string); r.readAsDataURL(f); });
      const im = new Image();
      await new Promise((r) => { im.onload = r; im.src = src; });
      const page = this.visiblePage();
      const w = Math.min(200, this.pages[page].w * 0.5), hh = w * im.naturalHeight / im.naturalWidth;
      this.snap();
      const o: Obj = { id: this.nextId++, page, t: 'image', ...this.place(page, w, hh), w, h: hh, src };
      this.objs.push(o); this.sel = o.id; this.renderObjs(); this.renderProps();
    } });
    inp.click();
  }

  /* ---------------------------- properties ---------------------------- */
  private renderProps() {
    this.props.innerHTML = '';
    const o = this.objs.find((x) => x.id === this.sel);
    const cur = o ?? null;
    const upd = (patch: Partial<Obj>, st?: Partial<typeof this.style>) => { if (cur) { this.snap(); Object.assign(cur, patch); this.renderObjs(); } if (st) Object.assign(this.style, st); };
    const t = cur?.t ?? (TOOLS[this.mode].find((x) => x.id === this.tool) ? ({ ftext: 'field', fcheck: 'field', fdrop: 'field' } as Record<string, ObjType>)[this.tool] ?? (this.tool as ObjType) : 'text');
    const color = (label: string, key: 'color' | 'fill', val: string) => h('label.pr', label, h('input', { type: 'color', value: val || '#000000', oninput: (e: Event) => upd({ [key]: (e.target as HTMLInputElement).value }, { [key]: (e.target as HTMLInputElement).value }) }));
    if (t === 'text') {
      this.props.append(
        h('label.pr', 'Size', h('input', { type: 'number', min: 6, max: 144, value: String(cur?.size ?? this.style.size), onchange: (e: Event) => upd({ size: +(e.target as HTMLInputElement).value }, { size: +(e.target as HTMLInputElement).value }) })),
        color('Color', 'color', cur?.color ?? this.style.color),
        h('label.pr', 'Font', h('select', { onchange: (e: Event) => upd({ font: (e.target as HTMLSelectElement).value }, { font: (e.target as HTMLSelectElement).value }) }, ...['Helvetica', 'TimesRoman', 'Courier'].map((f) => h('option', { value: f, selected: (cur?.font ?? this.style.font) === f }, f === 'TimesRoman' ? 'Serif' : f === 'Courier' ? 'Mono' : 'Sans')))),
        h('button.tb' + ((cur?.bold ?? this.style.bold) ? '.on' : ''), { onclick: () => { const v = !(cur?.bold ?? this.style.bold); upd({ bold: v }, { bold: v }); this.renderProps(); } }, h('b', 'B')),
        h('button.tb' + ((cur?.italic ?? this.style.italic) ? '.on' : ''), { onclick: () => { const v = !(cur?.italic ?? this.style.italic); upd({ italic: v }, { italic: v }); this.renderProps(); } }, h('i', 'I')),
      );
    } else if (['rect', 'ellipse', 'line', 'ink', 'highlight'].includes(t)) {
      this.props.append(color(t === 'highlight' ? 'Color' : 'Line', 'color', cur?.color ?? (t === 'highlight' ? '#ffe600' : this.style.color)));
      if (t !== 'highlight') this.props.append(h('label.pr', 'Width', h('input', { type: 'number', min: 1, max: 30, value: String(cur?.stroke ?? this.style.stroke), onchange: (e: Event) => upd({ stroke: +(e.target as HTMLInputElement).value }, { stroke: +(e.target as HTMLInputElement).value }) })));
      if (t === 'rect' || t === 'ellipse') this.props.append(color('Fill', 'fill', cur?.fill || '#ffffff'), h('button.tb', { onclick: () => upd({ fill: '' }) }, 'No fill'));
    } else if (cur?.t === 'field') {
      this.props.append(h('label.pr', 'Field name', h('input', { type: 'text', value: cur.name ?? '', onchange: (e: Event) => upd({ name: (e.target as HTMLInputElement).value }) })));
      if (cur.fk === 'drop') this.props.append(h('label.pr', 'Options, comma separated', h('input', { type: 'text', value: cur.opts ?? '', onchange: (e: Event) => upd({ opts: (e.target as HTMLInputElement).value }) })));
    }
    if (cur) this.props.append(h('button.tb.danger', { onclick: () => this.del() }, svgIcon('<path d="M6 8h12M10 8V6h4v2M8 8l1 10h6l1-10"/>', 18), 'Delete'));
    this.props.classList.toggle('empty', !this.props.childNodes.length);
  }

  /* ---------------------------- objects on screen ---------------------------- */
  private bbox(o: Obj) { return { x: Math.min(o.x, o.x + o.w), y: Math.min(o.y, o.y + o.h), w: Math.abs(o.w), h: Math.abs(o.h) }; }

  renderObjs() {
    this.pages.forEach((p) => { p.layer.querySelectorAll('.ob').forEach((n) => n.remove()); });
    const s = this.s;
    for (const o of this.objs) {
      const layer = this.pages[o.page]?.layer; if (!layer) continue;
      const b = this.bbox(o);
      const el = h('div.ob.t-' + o.t + (o.id === this.sel ? '.sel' : ''), { 'data-id': o.id });
      Object.assign(el.style, { left: `${b.x * s}px`, top: `${b.y * s}px`, width: `${b.w * s}px`, height: `${b.h * s}px` });
      const svg = (inner: string) => { const e = document.createElementNS('http://www.w3.org/2000/svg', 'svg'); e.setAttribute('viewBox', `0 0 ${b.w * s} ${b.h * s}`); e.setAttribute('width', String(b.w * s)); e.setAttribute('height', String(b.h * s)); e.innerHTML = inner; e.style.overflow = 'visible'; return e; };
      const sw = (o.stroke ?? 2) * s;
      if (o.t === 'text') {
        el.style.height = 'auto'; el.style.width = 'auto'; el.style.minWidth = `${20 * s}px`;
        const ed = h('div.txt', { contentEditable: 'true', spellcheck: false, 'data-ph': 'Type here' });
        ed.textContent = o.text ?? '';
        Object.assign(ed.style, { fontSize: `${(o.size ?? 16) * s}px`, color: o.color ?? '#000', fontFamily: FONT_CSS[o.font ?? 'Helvetica'], fontWeight: o.bold ? '700' : '400', fontStyle: o.italic ? 'italic' : 'normal', lineHeight: '1.2' });
        ed.addEventListener('input', () => { o.text = ed.innerText; });
        ed.addEventListener('blur', () => {
          o.text = ed.innerText.replace(/\n$/, '');
          const r = ed.getBoundingClientRect();
          o.w = r.width / s; o.h = r.height / s;
          if (!o.text.trim()) { this.objs = this.objs.filter((x) => x !== o); this.sel = null; el.remove(); this.renderProps(); }
        });
        el.append(ed);
        if (o.text === '' ) queueMicrotask(() => ed.focus());
      } else if (o.t === 'image') { el.append(h('img', { src: o.src, draggable: false, alt: '' })); }
      else if (o.t === 'rect' || o.t === 'whiteout' || o.t === 'redact' || o.t === 'crop' || o.t === 'field' || o.t === 'highlight') {
        if (o.t === 'rect') el.append(svg(`<rect x="${sw / 2}" y="${sw / 2}" width="${Math.max(0, b.w * s - sw)}" height="${Math.max(0, b.h * s - sw)}" fill="${o.fill || 'none'}" stroke="${o.color}" stroke-width="${sw}"/>`));
        if (o.t === 'highlight') { el.style.background = o.color ?? '#ffe600'; el.style.mixBlendMode = 'multiply'; el.style.opacity = '0.6'; }
        if (o.t === 'whiteout') el.style.background = '#fff';
        if (o.t === 'field') { el.append(h('span.fl', o.fk === 'check' ? '\u2610' : o.name || (o.fk === 'drop' ? 'Dropdown' : 'Text field'))); }
        if (o.t === 'crop') el.append(h('span.fl', 'Keep this area'));
      } else if (o.t === 'ellipse') el.append(svg(`<ellipse cx="${b.w * s / 2}" cy="${b.h * s / 2}" rx="${Math.max(0, b.w * s / 2 - sw / 2)}" ry="${Math.max(0, b.h * s / 2 - sw / 2)}" fill="${o.fill || 'none'}" stroke="${o.color}" stroke-width="${sw}"/>`));
      else if (o.t === 'line') {
        const x1 = (o.x - b.x) * s, y1 = (o.y - b.y) * s, x2 = (o.x + o.w - b.x) * s, y2 = (o.y + o.h - b.y) * s;
        el.append(svg(`<line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" stroke="${o.color}" stroke-width="${sw}" stroke-linecap="round"/>`));
      } else if (o.t === 'ink') {
        el.append(svg(`<polyline fill="none" stroke="${o.color}" stroke-width="${sw}" stroke-linecap="round" stroke-linejoin="round" points="${(o.pts ?? []).map((q) => `${(q[0] - b.x) * s},${(q[1] - b.y) * s}`).join(' ')}"/>`));
      }
      if (o.id === this.sel && o.t !== 'ink') el.append(h('span.handle', { 'data-h': '1' }));
      el.addEventListener('pointerdown', (e) => this.objDown(e, o, el));
      layer.append(el);
    }
    this.onCountChange?.(this.objs.length);
  }

  private pt(e: PointerEvent, page: number) {
    const r = this.pages[page].layer.getBoundingClientRect();
    return { x: (e.clientX - r.left) / this.s, y: (e.clientY - r.top) / this.s };
  }

  private layerDown(e: PointerEvent, page: number) {
    if ((e.target as HTMLElement).closest('.ob')) return;
    if (this.tool === 'select') { this.select(null); return; }
    const t = this.tool;
    e.preventDefault();
    const start = this.pt(e, page);
    this.snap();
    if (t === 'text') {
      const o: Obj = { id: this.nextId++, page, t: 'text', x: start.x, y: start.y - this.style.size * 0.6, w: 60, h: this.style.size * 1.3, text: '', size: this.style.size, color: this.style.color, font: this.style.font, bold: this.style.bold, italic: this.style.italic };
      this.objs.push(o); this.sel = o.id; this.tool = 'select'; this.buildBar(); this.renderObjs();
      return;
    }
    const map: Record<string, ObjType> = { rect: 'rect', ellipse: 'ellipse', line: 'line', ink: 'ink', highlight: 'highlight', whiteout: 'whiteout', redact: 'redact', crop: 'crop', ftext: 'field', fcheck: 'field', fdrop: 'field' };
    const ty = map[t]; if (!ty) return;
    if (ty === 'crop') this.objs = this.objs.filter((o) => !(o.t === 'crop' && o.page === page));
    const o: Obj = { id: this.nextId++, page, t: ty, x: start.x, y: start.y, w: 0, h: 0, color: ty === 'highlight' ? '#ffe600' : this.style.color, stroke: this.style.stroke, fill: ty === 'rect' || ty === 'ellipse' ? this.style.fill : undefined };
    if (ty === 'ink') o.pts = [[start.x, start.y]];
    if (ty === 'field') { o.fk = t === 'fcheck' ? 'check' : t === 'fdrop' ? 'drop' : 'text'; o.name = `${o.fk}_${o.id}`; o.opts = 'Option 1, Option 2'; }
    this.objs.push(o);
    const layer = this.pages[page].layer;
    layer.setPointerCapture(e.pointerId);
    const move = (ev: PointerEvent) => {
      const p = this.pt(ev, page);
      if (ty === 'ink') { o.pts!.push([p.x, p.y]); const xs = o.pts!.map((q) => q[0]), ys = o.pts!.map((q) => q[1]); o.x = Math.min(...xs); o.y = Math.min(...ys); o.w = Math.max(...xs) - o.x; o.h = Math.max(...ys) - o.y; }
      else { o.w = p.x - start.x; o.h = p.y - start.y; if (ty !== 'line') { o.x = Math.min(start.x, p.x); o.y = Math.min(start.y, p.y); o.w = Math.abs(o.w); o.h = Math.abs(o.h); } }
      this.renderObjs();
    };
    const up = () => {
      layer.removeEventListener('pointermove', move); layer.removeEventListener('pointerup', up); layer.removeEventListener('pointercancel', up);
      if (ty !== 'ink' && Math.abs(o.w) < 3 && Math.abs(o.h) < 3) {
        if (ty === 'field') { o.w = o.fk === 'check' ? 14 : 140; o.h = o.fk === 'check' ? 14 : 22; }
        else if (ty === 'ellipse' || ty === 'rect') { o.w = 80; o.h = 50; }
        else if (ty === 'line') { o.w = 100; o.h = 0; }
        else { this.objs = this.objs.filter((x) => x !== o); this.renderObjs(); return; }
      }
      if (ty === 'field' && o.fk === 'check') { o.w = Math.max(o.w, 14); o.h = o.w; }
      if (ty !== 'ink') { this.sel = o.id; this.tool = 'select'; this.buildBar(); }
      this.renderObjs(); this.renderProps();
    };
    layer.addEventListener('pointermove', move); layer.addEventListener('pointerup', up); layer.addEventListener('pointercancel', up);
  }

  private select(id: number | null) {
    if (this.sel === id) return;
    this.sel = id; this.renderObjs(); this.renderProps();
  }

  private objDown(e: PointerEvent, o: Obj, el: HTMLElement) {
    if (this.tool !== 'select') return;
    const isEdit = (e.target as HTMLElement).classList.contains('txt') && o.id === this.sel;
    if (isEdit) return; // let the caret work
    e.stopPropagation();
    if (this.sel !== o.id) { this.sel = o.id; this.renderObjs(); this.renderProps(); const again = this.pages[o.page].layer.querySelector(`[data-id="${o.id}"]`) as HTMLElement | null; if (again) el = again; }
    const resize = (e.target as HTMLElement).dataset.h === '1';
    e.preventDefault();
    this.snap();
    const sx = e.clientX, sy = e.clientY, ox = o.x, oy = o.y, ow = o.w, oh = o.h, opts = o.pts?.map((q) => [...q]);
    const p = this.pages[o.page];
    let moved = false;
    const move = (ev: PointerEvent) => {
      const dx = (ev.clientX - sx) / this.s, dy = (ev.clientY - sy) / this.s;
      if (Math.abs(dx) + Math.abs(dy) > 1) moved = true;
      if (resize) {
        if (o.t === 'text') { o.size = Math.max(6, Math.round((oh + dy) / 1.3)); }
        else if (o.t === 'line') { o.w = ow + dx; o.h = oh + dy; }
        else if (o.t === 'image' && o.src) { const ratio = ow / oh; o.w = Math.max(10, ow + dx); o.h = o.w / ratio; }
        else { o.w = Math.max(6, ow + dx); o.h = Math.max(6, oh + dy); }
      } else {
        o.x = Math.min(Math.max(-o.w / 2, ox + dx), p.w - 4); o.y = Math.min(Math.max(-4, oy + dy), p.h - 4);
        if (opts) o.pts = opts.map((q) => [q[0] + o.x - ox, q[1] + o.y - oy]);
      }
      this.renderObjs();
      void el;
    };
    const up = () => { window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', up); if (!moved) this.undoStack.pop(); else this.renderProps(); };
    window.addEventListener('pointermove', move); window.addEventListener('pointerup', up);
  }

  private onKey = (e: KeyboardEvent) => {
    if (!this.el.isConnected) return;
    const ed = (e.target as HTMLElement).closest('input,textarea,select,[contenteditable="true"]');
    if (ed) { if (e.key === 'Escape') (ed as HTMLElement).blur(); return; }
    if ((e.key === 'Delete' || e.key === 'Backspace') && this.sel) { e.preventDefault(); this.del(); }
    if ((e.ctrlKey || e.metaKey) && e.key === 'z') { e.preventDefault(); this.undo(); }
    if (e.key === 'Escape') { this.tool = 'select'; this.buildBar(); this.select(null); }
  };
  private snap() { this.undoStack.push(JSON.stringify(this.objs)); if (this.undoStack.length > 60) this.undoStack.shift(); }
  undo() { const s = this.undoStack.pop(); if (s === undefined) return; this.objs = JSON.parse(s); this.sel = null; this.renderObjs(); this.renderProps(); }
  private del() { if (this.sel === null) return; this.snap(); this.objs = this.objs.filter((o) => o.id !== this.sel); this.sel = null; this.renderObjs(); this.renderProps(); }

  /* ---------------------------- export ---------------------------- */
  has(t?: ObjType) { return t ? this.objs.some((o) => o.t === t) : this.objs.length > 0; }

  async export(opts: { flatten?: boolean } = {}): Promise<Out[]> {
    let d = await loadLib(this.data);
    const base = baseName(this.name);
    const redactPages = new Set(this.objs.filter((o) => o.t === 'redact').map((o) => o.page));
    // Redaction rebuilds the affected pages as pictures so the covered text is really gone, not just hidden.
    if (redactPages.size) {
      const picked = await PDFDocument.create();
      for (let i = 0; i < d.getPageCount(); i++) {
        if (!redactPages.has(i)) { const [cp] = await picked.copyPages(d, [i]); picked.addPage(cp); continue; }
        const scale = 200 / 72;
        const c = await renderPage(this.doc, i + 1, scale);
        const g = c.getContext('2d')!;
        g.fillStyle = '#000';
        for (const o of this.objs) if (o.page === i && o.t === 'redact') { const b = this.bbox(o); g.fillRect(b.x * scale, b.y * scale, b.w * scale, b.h * scale); }
        const img = await picked.embedJpg(new Uint8Array(await (await canvasBlob(c, 'image/jpeg', 0.9)).arrayBuffer()));
        const pg = this.pages[i];
        picked.addPage([pg.w, pg.h]).drawImage(img, { x: 0, y: 0, width: pg.w, height: pg.h });
      }
      d = await loadLib(await picked.save());
    }
    return this.finishOverlays(d, base, opts);
  }

  private async finishOverlays(d: PDFDocument, base: string, opts: { flatten?: boolean }) {
    const pagesL = d.getPages();
    const fontCache = new Map<string, Awaited<ReturnType<PDFDocument['embedFont']>>>();
    const getFont = async (f: string, b: boolean, i: boolean) => { const k = `${f}${b}${i}`; if (!fontCache.has(k)) fontCache.set(k, await d.embedFont(fontName(f, b, i))); return fontCache.get(k)!; };
    // map a point on the on-screen page (rotated view, top-left origin, points) to PDF user space
    const mapper = (pi: number) => {
      const pg = pagesL[pi]; const cb = pg.getCropBox(); const rot = ((pg.getRotation().angle % 360) + 360) % 360;
      const W = cb.width, H = cb.height;
      return { pg, rot, W, H, f: (vx: number, vy: number) => rot === 90 ? { x: cb.x + vy, y: cb.y + vx } : rot === 180 ? { x: cb.x + W - vx, y: cb.y + vy } : rot === 270 ? { x: cb.x + W - vy, y: cb.y + H - vx } : { x: cb.x + vx, y: cb.y + H - vy } };
    };
    const rawFields: Obj[] = [];
    for (const o of this.objs) {
      const m = mapper(o.page);
      const b = this.bbox(o);
      const rot = degrees(m.rot);
      const [cr, cg, cb] = hexRgb(o.color ?? '#000000');
      const bl = m.f(b.x, b.y + b.h); // bottom-left of the box on screen
      if (o.t === 'text' && (o.text ?? '').trim()) {
        const size = o.size ?? 16;
        const lines = (o.text ?? '').split('\n');
        const f = await getFont(o.font ?? 'Helvetica', !!o.bold, !!o.italic);
        for (let li = 0; li < lines.length; li++) {
          const ln = lines[li]; if (!ln) continue;
          const p = m.f(o.x, o.y + li * size * 1.2 + size * 0.95);
          if (canEncode(f, ln)) m.pg.drawText(ln, { x: p.x, y: p.y, size, font: f, color: rgb(cr, cg, cb), rotate: rot });
          else {
            const im = await textImage(ln, size, o.color ?? '#000000', !!o.bold, !!o.italic);
            const q = m.f(o.x, o.y + li * size * 1.2 + size * 1.2);
            m.pg.drawImage(await d.embedPng(im.png), { x: q.x, y: q.y, width: im.w, height: im.h, rotate: rot });
          }
        }
      } else if (o.t === 'image' && o.src) {
        const bytes = new Uint8Array(await (await fetch(o.src)).arrayBuffer());
        const im = o.src.startsWith('data:image/jpeg') ? await d.embedJpg(bytes) : await d.embedPng(bytes);
        m.pg.drawImage(im, { x: bl.x, y: bl.y, width: b.w, height: b.h, rotate: rot });
      } else if (o.t === 'rect') {
        const [fr, fg, fb] = hexRgb(o.fill || '#ffffff');
        m.pg.drawRectangle({ x: bl.x, y: bl.y, width: b.w, height: b.h, rotate: rot, borderColor: rgb(cr, cg, cb), borderWidth: o.stroke ?? 2, color: o.fill ? rgb(fr, fg, fb) : undefined });
      } else if (o.t === 'ellipse') {
        const c = m.f(b.x + b.w / 2, b.y + b.h / 2);
        const [fr, fg, fb] = hexRgb(o.fill || '#ffffff');
        m.pg.drawEllipse({ x: c.x, y: c.y, xScale: b.w / 2, yScale: b.h / 2, rotate: rot, borderColor: rgb(cr, cg, cb), borderWidth: o.stroke ?? 2, color: o.fill ? rgb(fr, fg, fb) : undefined });
      } else if (o.t === 'line') {
        m.pg.drawLine({ start: m.f(o.x, o.y), end: m.f(o.x + o.w, o.y + o.h), thickness: o.stroke ?? 2, color: rgb(cr, cg, cb) });
      } else if (o.t === 'ink' && o.pts && o.pts.length > 1) {
        for (let i = 1; i < o.pts.length; i++) m.pg.drawLine({ start: m.f(o.pts[i - 1][0], o.pts[i - 1][1]), end: m.f(o.pts[i][0], o.pts[i][1]), thickness: o.stroke ?? 2, color: rgb(cr, cg, cb), lineCap: 1 });
      } else if (o.t === 'highlight') {
        // multiply blend keeps the text readable; pdf-lib has no blend modes, so use a translucent fill
        m.pg.drawRectangle({ x: bl.x, y: bl.y, width: b.w, height: b.h, rotate: rot, color: rgb(cr, cg, cb), opacity: 0.4 });
      } else if (o.t === 'whiteout') {
        m.pg.drawRectangle({ x: bl.x, y: bl.y, width: b.w, height: b.h, rotate: rot, color: rgb(1, 1, 1) });
      } else if (o.t === 'field') rawFields.push(o);
    }
    // crop
    const crops = this.objs.filter((o) => o.t === 'crop');
    for (const c of crops) {
      const m = mapper(c.page); const b = this.bbox(c);
      const p1 = m.f(b.x, b.y), p2 = m.f(b.x + b.w, b.y + b.h);
      const x = Math.min(p1.x, p2.x), y = Math.min(p1.y, p2.y), w = Math.abs(p1.x - p2.x), hh = Math.abs(p1.y - p2.y);
      m.pg.setCropBox(x, y, w, hh); m.pg.setMediaBox(x, y, w, hh);
    }
    if (rawFields.length) {
      const form = d.getForm();
      for (const o of rawFields) {
        const m = mapper(o.page); const b = this.bbox(o); const bl = m.f(b.x, b.y + b.h);
        const name = (o.name || `field_${o.id}`).replace(/[^\w.-]/g, '_');
        const where = { x: bl.x, y: bl.y, width: b.w, height: b.h };
        try {
          if (o.fk === 'check') form.createCheckBox(name).addToPage(m.pg, where);
          else if (o.fk === 'drop') { const dd = form.createDropdown(name); dd.addOptions((o.opts ?? '').split(',').map((x) => x.trim()).filter(Boolean)); dd.addToPage(m.pg, where); }
          else form.createTextField(name).addToPage(m.pg, { ...where, borderWidth: 1 });
        } catch (e) { throw new Error(`Field "${name}": ${(e as Error).message}`); }
      }
    }
    if (opts.flatten) { try { d.getForm().flatten(); } catch { /* no form */ } }
    d.setProducer('MeePDF');
    return [pdfOut(`${base}-${this.mode === 'sign' ? 'signed' : this.mode === 'redact' ? 'redacted' : this.mode === 'crop' ? 'cropped' : this.mode === 'forms' ? 'form' : 'edited'}.pdf`, await d.save())];
  }
}
