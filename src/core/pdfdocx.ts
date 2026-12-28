/**
 * PDF to Word that keeps the page: same page size and margins, each PDF page on its own Word page,
 * paragraphs rebuilt with their alignment, indents, spacing and line pitch, bold/italic/size runs,
 * pictures in place, repeating headers and footers turned into a real header, footer and page number.
 * shortcut: two columns of running text become a real two-column Word section; three or more columns are read as one flow.
 * Vector drawings, text that wraps around a picture and table border colours are not rebuilt.
 */
import { loadPdfjs, type PageText, type TextLine, type PdfJsDoc } from './pdf';
import { isRow } from './pdf';
import type { HF, LCell, LDoc, LPara, LRun } from './ooxml';

export type Placed = { x: number; top: number; w: number; h: number; canvas: HTMLCanvasElement };

/** Pictures on a page with their position, found by following the drawing matrix. */
export async function placedImages(doc: PdfJsDoc, n: number): Promise<Placed[]> {
  const page = await doc.getPage(n);
  const vp = page.getViewport({ scale: 1 });
  const ops = await page.getOperatorList();
  const O = (await loadPdfjs()).OPS;
  let m = [1, 0, 0, 1, 0, 0];
  const stack: number[][] = [];
  const mul = (a: number[], b: number[]) => [a[0] * b[0] + a[1] * b[2], a[0] * b[1] + a[1] * b[3], a[2] * b[0] + a[3] * b[2], a[2] * b[1] + a[3] * b[3], a[4] * b[0] + a[5] * b[2] + b[4], a[4] * b[1] + a[5] * b[3] + b[5]];
  const res: Placed[] = [];
  for (let i = 0; i < ops.fnArray.length; i++) {
    const fn = ops.fnArray[i];
    if (fn === O.save) stack.push(m.slice());
    else if (fn === O.restore) m = stack.pop() ?? m;
    else if (fn === O.transform) m = mul(ops.argsArray[i] as number[], m);
    else if (fn === O.paintImageXObject || fn === O.paintInlineImageXObject) {
      const arg = (ops.argsArray[i] as unknown[])[0];
      const obj = (typeof arg === 'string'
        ? await new Promise((r) => { (arg.startsWith('g_') ? page.commonObjs : page.objs).get(arg, r); })
        : arg) as { width: number; height: number; data?: Uint8ClampedArray; kind?: number; bitmap?: ImageBitmap } | null;
      if (!obj || obj.width < 8 || obj.height < 8) continue;
      const c = document.createElement('canvas');
      c.width = obj.width; c.height = obj.height;
      const g = c.getContext('2d')!;
      if (obj.bitmap) g.drawImage(obj.bitmap, 0, 0);
      else if (obj.data) {
        const px = new Uint8ClampedArray(obj.width * obj.height * 4);
        const d = obj.data;
        if (obj.kind === 3) px.set(d);
        else if (obj.kind === 2) for (let p = 0, q = 0; p < d.length; p += 3, q += 4) { px[q] = d[p]; px[q + 1] = d[p + 1]; px[q + 2] = d[p + 2]; px[q + 3] = 255; }
        else for (let p = 0, q = 0; p < d.length; p++, q += 4) { const v = d[p >> 3] & (0x80 >> (p & 7)) ? 255 : 0; px[q] = px[q + 1] = px[q + 2] = obj.kind === 1 ? v : d[p]; px[q + 3] = 255; }
        g.putImageData(new ImageData(px, obj.width, obj.height), 0, 0);
      } else continue;
      const w = Math.hypot(m[0], m[1]), h = Math.hypot(m[2], m[3]);
      // the picture's corners on the page, so flipped or rotated placements still land in the right place
      const xs = [m[4], m[4] + m[0] + m[2]], ys = [m[5], m[5] + m[1] + m[3]];
      res.push({ x: Math.min(...xs), top: vp.height - Math.max(...ys), w, h, canvas: c });
    }
  }
  return res;
}

const pct = (a: number[], q: number) => { if (!a.length) return 0; const s = [...a].sort((x, y) => x - y); return s[Math.min(s.length - 1, Math.max(0, Math.floor(q * (s.length - 1))))]; };
const norm = (t: string) => t.toLowerCase().replace(/\d+/g, '#').replace(/\s+/g, ' ').trim();
const median = (a: number[]) => pct(a, 0.5);

const mctx = (() => { try { return document.createElement('canvas').getContext('2d'); } catch { return null; } })();
const FAMS = { r: '"Times New Roman", "Liberation Serif", Tinos, serif', s: 'Arial, "Liberation Sans", Arimo, sans-serif', m: '"Courier New", "Liberation Mono", monospace' };
/** Width of a string in the Word font we will write (Times, Arial or Courier), so line breaks can be matched. */
const measure = (s: string, size: number, fam: 'r' | 's' | 'm', b: boolean, i: boolean) => {
  if (!mctx) return s.length * size * 0.5;
  mctx.font = `${i ? 'italic ' : ''}${b ? 'bold ' : ''}100px ${FAMS[fam]}`;
  return mctx.measureText(s).width * size / 100;
};
/** 'BAAAAA+CrimsonText-Italic' becomes 'Crimson Text'. */
export const faceName = (face?: string) => {
  if (!face) return undefined;
  let n = face.replace(/^[A-Z]{6}\+/, '').replace(/[-,](Regular|Bold|Italic|Oblique|BoldItalic|BoldOblique|Light|Medium|SemiBold|Black|Roman|Book|It)+.*$/i, '').replace(/(PS)?MT$/, '').replace(/([a-z])([A-Z])/g, '$1 $2').replace(/_/g, ' ').trim();
  if (/^(g_d\d|f\d|font)/i.test(n) || n.length < 3) n = '';
  return n || undefined;
};
const SPACED = /^\S( \S)+$/;

function runsOf(lines: TextLine[], spLines: TextLine[], table: Map<string, number>): LRun[] {
  const runs: (LRun & { dw: number; n: number })[] = [];
  const spSet = new Set(spLines);
  lines.forEach((l, li) => {
    const letterSpaced = l.items.some((it) => SPACED.test(it.str.trim()));
    const singles = l.items.filter((it) => it.str.trim().length <= 1).length > l.items.length * 0.6 && l.items.length > 3;
    const gaps = l.items.slice(1).map((it, k) => it.x - (l.items[k].x + l.items[k].w)).filter((g) => g > 0).sort((a, b) => a - b);
    const thr = singles ? Math.max(l.size * 0.15, (gaps[Math.floor(gaps.length / 2)] ?? 0) * 1.8) : l.size * 0.15;
    let prevEnd = -1;
    for (const it of l.items) {
      let t = it.str;
      if (SPACED.test(t.trim())) t = t.trim().replace(/ /g, '');
      const gapOK = prevEnd >= 0 && it.x - prevEnd > (letterSpaced && !singles ? l.size * 0.15 : thr);
      if (gapOK && !t.startsWith(' ') && !(runs[runs.length - 1]?.text.endsWith(' '))) t = ' ' + t;
      const size = it.size ?? l.size, b = it.bold ?? l.bold, i = !!it.italic, font = it.fam ?? 'r';
      const sz = Math.round(size * 2) / 2;
      const color = it.color && it.color !== '000000' ? it.color : undefined, face = faceName(it.face);
      const last = runs[runs.length - 1];
      const use = spSet.has(l) && !face; // tracking is measured against Times/Arial/Courier only; a named real font is written as is
      const trk = use && singles ? (gaps.filter((g) => g < thr)[Math.floor(gaps.filter((g) => g < thr).length / 2)] ?? 0) : 0;
      const diff = use ? it.w - measure(t.trim() === t ? t : t.trim(), size, font, b, i) + trk * Math.max(1, t.trim().length) : 0;
      const cnt = use ? Math.max(1, t.trim().length) : 0;
      if (last && last.b === b && last.i === i && last.size === sz && last.font === font && last.color === color && last.face === face) { last.text += t; last.dw += diff; last.n += cnt; }
      else runs.push({ text: t, b, i, size: sz, font, color, face, dw: diff, n: cnt });
      prevEnd = it.x + it.w;
    }
    if (li < lines.length - 1) {
      const last = runs[runs.length - 1];
      if (last && /[A-Za-z]-$/.test(last.text) && /^[a-z]/.test(lines[li + 1].text)) last.text = last.text.slice(0, -1);
      else if (last) last.text += ' ';
    }
  });
  const first = runs[0]; if (first) first.text = first.text.replace(/^\s+/, '');
  const last = runs[runs.length - 1]; if (last) last.text = last.text.replace(/\s+$/, '');
  return runs.filter((r) => r.text).map(({ dw, n, ...r }) => { if (r.face) return r; const sp = n ? Math.max(-1.5, Math.min(8, dw / n)) : Math.max(-1.5, Math.min(0.5, table.get(`${r.font}${r.size}${r.b ? 'b' : ''}${r.i ? 'i' : ''}`) ?? 0)); const sp2 = sp - (r.size ?? 12) * (n ? 0.01 : 0.024); return Math.abs(sp2) > 0.03 ? { ...r, sp: Math.round(sp2 * 100) / 100 } : r; });
}


type ColRegion = { g: number; y0: number; y1: number; l1: number; r1: number; l2: number; r2: number };
const lineOf = (items: TextLine['items'], ref: TextLine): TextLine => {
  let s = '', prevEnd = -1;
  for (const i of items) { if (prevEnd >= 0 && i.x - prevEnd > ref.size * 0.15 && !s.endsWith(' ') && !i.str.startsWith(' ')) s += ' '; s += i.str; prevEnd = i.x + i.w; }
  return { ...ref, items, text: s.replace(/\s+/g, ' ').trim(), x: items[0].x, w: prevEnd - items[0].x };
};
/** Finds two columns of running text on a page: lines that split in two by one wide gap, in the same place, line after line. */
function findColumns(lines: TextLine[], L: number, R: number): ColRegion | null {
  type Q = { l: TextLine; g0: number; g1: number; i: number };
  const qs: Q[] = [];
  const oneGap = new Map<TextLine, { a: number; b: number }>();
  lines.forEach((l) => {
    const gaps: { k: number; a: number; b: number }[] = [];
    l.items.forEach((it, k) => { if (k) { const a = l.items[k - 1].x + l.items[k - 1].w; if (it.x - a > Math.max(10, l.size * 0.9)) gaps.push({ k, a, b: it.x }); } });
    if (gaps.length !== 1) return;
    oneGap.set(l, gaps[0]);
    const k = gaps[0].k;
    const lt = l.items.slice(0, k).map((i) => i.str).join('').trim().length, rt = l.items.slice(k).map((i) => i.str).join('').trim().length;
    if (lt >= 12 && rt >= 12) qs.push({ l, g0: gaps[0].a, g1: gaps[0].b, i: k });
  });
  if (qs.length < 4) return null;
  const c = pct(qs.map((q) => (q.g0 + q.g1) / 2), 0.5);
  const use = qs.filter((q) => q.g0 <= c && q.g1 >= c);
  if (use.length < 4) return null;
  const g0 = Math.max(...use.map((q) => q.g0)), g1 = Math.min(...use.map((q) => q.g1));
  if (g1 - g0 < 4) return null;
  const g = (g0 + g1) / 2;
  const lefts = use.map((q) => q.l.items.slice(0, q.i)), rights = use.map((q) => q.l.items.slice(q.i));
  const l1 = pct(lefts.map((a) => a[0].x), 0.1), r1 = pct(lefts.map((a) => a[a.length - 1].x + a[a.length - 1].w), 0.9);
  const l2 = pct(rights.map((a) => a[0].x), 0.1), r2 = pct(rights.map((a) => a[a.length - 1].x + a[a.length - 1].w), 0.9);
  // running text fills its column; table cells and short labels do not
  if (pct(lefts.map((a) => a[a.length - 1].x + a[a.length - 1].w), 0.5) < g0 - 0.2 * (g0 - L) - 6) return null;
  void R;
  // the block of lines around them that stays on one side of the gutter or splits at it
  const sideOf = (l: TextLine) => { const straddle = l.items.some((it) => it.x < g - 1 && it.x + it.w > g + 1); if (straddle) return 0; const left = l.items.some((it) => it.x + it.w <= g), right = l.items.some((it) => it.x >= g); return left && right ? 3 : left ? 1 : right ? 2 : 0; };
  let best: { a: number; b: number; n: number } | null = null, a = -1, n = 0;
  const set = new Set(use.map((q) => q.l));
  for (let i = 0; i <= lines.length; i++) {
    // a line with text on both sides must be one of the two-column lines (one gap), not a table row
    const ok = i < lines.length && sideOf(lines[i]) !== 0 && (sideOf(lines[i]) !== 3 || (oneGap.has(lines[i]) && oneGap.get(lines[i])!.a <= g + 2 && oneGap.get(lines[i])!.b >= g - 2));
    if (ok) { if (a < 0) { a = i; n = 0; } if (set.has(lines[i])) n++; }
    else { if (a >= 0 && n >= 4 && (!best || n > best.n)) best = { a, b: i - 1, n }; a = -1; }
  }
  if (!best) return null;
  return { g, y0: lines[best.a].y - lines[best.a].size, y1: lines[best.b].y + lines[best.b].size * 0.3, l1, r1, l2, r2 };
}

export type PdfWordPage = { lines: TextLine[]; images: Placed[]; scan?: { canvas: HTMLCanvasElement } | { text: string } };

export function layoutDocument(pages: PageText[], imgs: Placed[][], keepPages: boolean): { paras: LPara[]; doc: LDoc; pagesOf: number[] } {
  const pw = pages[0].width, ph = pages[0].height;
  const n = pages.length;
  /* repeating header and footer lines */
  const seen = new Map<string, number>();
  const zone = (l: TextLine, p: PageText) => (l.y < p.height * 0.1 ? 'h' : l.y > p.height * 0.9 ? 'f' : '');
  if (n >= 3) for (const p of pages) { const keys = new Set<string>(); for (const l of p.lines) { const z = zone(l, p); if (z) keys.add(z + norm(l.text)); } for (const k of keys) seen.set(k, (seen.get(k) ?? 0) + 1); }
  const isHF = (l: TextLine, p: PageText) => { const z = zone(l, p); if (!z || n < 3) return ''; return (seen.get(z + norm(l.text)) ?? 0) >= Math.max(3, n * 0.4) ? z : ''; };
  const hfLines: { h?: TextLine; f?: TextLine }[] = [];
  const body: TextLine[][] = pages.map((p, pi) => {
    const rec: { h?: TextLine; f?: TextLine } = {};
    const keep = p.lines.filter((l) => { const z = isHF(l, p); if (z === 'h') { rec.h = l; return false; } if (z === 'f') { rec.f = l; return false; } return true; });
    hfLines[pi] = rec;
    return keep;
  });
  const all = body.flat();
  let L = pct(all.map((l) => l.x), 0.1), R = pct(all.map((l) => l.x + l.w), 0.9);
  let mid = (L + R) / 2;
  const Lg = L, Rg = R, midg = mid;
  const regions = body.map((b) => findColumns(b, L, R));
  const Rmax = pct(all.map((l) => l.x + l.w), 0.98);
  const firstTops = body.map((b) => (b[0] ? b[0].y - b[0].size * 0.95 : Infinity)).filter((v) => isFinite(v));
  const lastBots = body.map((b) => (b.length ? b[b.length - 1].y + b[b.length - 1].size * 0.25 : -Infinity)).filter((v) => isFinite(v));
  const top = Math.max(0, Math.floor(pct(firstTops, 0.1)));
  const hdrRef = hfLines.map((r) => r.h).find(Boolean), ftrRef = hfLines.map((r) => r.f).find(Boolean);
  const mkHF = (ref: TextLine | undefined, which: 'h' | 'f'): HF | undefined => {
    if (!ref) return undefined;
    const rr = runsOf([ref], [ref], new Map());
    const t = rr.map((r) => r.text).join('');
    const m = /\d+/.exec(t);
    const c = ref.x + ref.w / 2;
    const align: HF['align'] = Math.abs(c - pw / 2) < 8 ? 'center' : ref.x + ref.w > R - 4 && ref.x > mid ? 'right' : 'left';
    const it = ref.items[0];
    void which;
    return { before: m ? t.slice(0, m.index) : t, after: m ? t.slice(m.index + m[0].length) : '', hasPage: !!m, align, size: Math.round(ref.size * 2) / 2, font: it?.fam ?? 'r', b: it?.bold, i: it?.italic, sp: rr[0]?.sp, color: rr[0]?.color, face: rr[0]?.face };
  };
  const header = mkHF(hdrRef, 'h'), footer = mkHF(ftrRef, 'f');
  const hdrDist = hdrRef ? Math.max(0, Math.round(hdrRef.y - hdrRef.size * 0.9)) : 30;
  const ftrDist = ftrRef ? Math.max(0, Math.round(ph - ftrRef.y - ftrRef.size * 0.25)) : 30;
  /* line pitch */
  const ratios: number[] = [];
  // line pitch is measured down one column at a time
  const seqs: TextLine[][] = [];
  body.forEach((b, pi) => {
    const reg = regions[pi];
    if (!reg) { seqs.push(b); return; }
    const inR = (l: TextLine) => l.y >= reg.y0 && l.y <= reg.y1;
    seqs.push(b.filter((l) => !inR(l)));
    seqs.push(b.filter((l) => inR(l) && l.items.some((it) => it.x + it.w / 2 < reg.g)).map((l) => lineOf(l.items.filter((it) => it.x + it.w / 2 < reg.g), l)));
    seqs.push(b.filter((l) => inR(l) && l.items.some((it) => it.x + it.w / 2 >= reg.g)).map((l) => lineOf(l.items.filter((it) => it.x + it.w / 2 >= reg.g), l)));
  });
  for (const b of seqs) for (let i = 1; i < b.length; i++) { const g = b[i].y - b[i - 1].y; if (Math.abs(b[i].size - b[i - 1].size) < 0.5 && g > 0 && g < b[i].size * 2.2) ratios.push(g / b[i].size); }
  const ratio = median(ratios) || 1.3;
  let bottom = Math.max(10, Math.floor(ph - pct(lastBots, 0.9) - 6));
  const sparePitch = (median(all.map((l) => l.size)) || 11) * ratio;
  bottom = Math.max(10, Math.floor(bottom - sparePitch));
  if (ftrRef) bottom = Math.max(bottom, Math.round(ftrDist + ftrRef.size * 1.4));
  const doc: LDoc = { w: pw, h: ph, top, bottom, left: Math.max(0, Math.floor(L)), right: Math.max(0, Math.floor(pw - R)), hdr: hdrDist, ftr: ftrDist, header, footer };

  const bodySize = median(all.map((l) => l.size)) || 11;
  void bodySize;

  const spTable = new Map<string, number>();
  {
    const acc = new Map<string, number[]>();
    for (const l of all) {
      if (R - (l.x + l.w) < 8 || l.text.length < 12) continue;
      for (const it of l.items) {
        const str = SPACED.test(it.str.trim()) ? it.str.trim().replace(/ /g, '') : it.str;
        if (str.trim().length < 6) continue;
        const size = Math.round((it.size ?? l.size) * 2) / 2, fam = it.fam ?? 'r', b = it.bold ?? l.bold, i = !!it.italic;
        const key = `${fam}${size}${b ? 'b' : ''}${i ? 'i' : ''}`;
        (acc.get(key) ?? acc.set(key, []).get(key)!).push((it.w - measure(str.trim(), it.size ?? l.size, fam, b, i)) / str.trim().length);
      }
    }
    for (const [k, v] of acc) spTable.set(k, median(v));
  }
  let curCol = 0, firstInCol = false, regGap = 0;
  const centered = (l: TextLine) => (Math.abs(l.x + l.w / 2 - mid) < 4 || (curCol === 0 && Math.abs(l.x + l.w / 2 - pw / 2) < 4)) && l.x - L > 6 && R - (l.x + l.w) > 6;
  const paras: LPara[] = [];
  const pagesOf: number[] = [];
  const sigs = pages.map((_, i) => `${hfLines[i].h ? 'h' : '-'}${hfLines[i].f ? 'f' : '-'}`);
  let prevBottom = 0;
  let secStart: number | undefined;
  const numOf = (i: number) => { const t = hfLines[i].f?.text ?? hfLines[i].h?.text; const m = t && /\d+/.exec(t); return m ? Number(m[0]) : undefined; };

  for (let pi = 0; pi < n; pi++) {
    type Item = { y: number; line?: TextLine; img?: Placed; col?: 1 | 2 };
    const reg = regions[pi];
    const inReg = (y: number) => !!reg && y >= reg.y0 && y <= reg.y1;
    const lineItems: Item[] = [];
    for (const l of body[pi]) {
      if (!reg || !inReg(l.y)) { lineItems.push({ y: l.y - l.size, line: l }); continue; }
      const li = l.items.filter((it) => it.x + it.w / 2 < reg.g), ri = l.items.filter((it) => it.x + it.w / 2 >= reg.g);
      if (li.length) lineItems.push({ y: l.y - l.size, line: li.length === l.items.length ? l : lineOf(li, l), col: 1 });
      if (ri.length) lineItems.push({ y: l.y - l.size, line: ri.length === l.items.length ? l : lineOf(ri, l), col: 2 });
    }
    const imgItems: Item[] = (imgs[pi] ?? []).filter((im) => im.w > 6 && im.h > 6).map((im) => ({ y: im.top, img: im, col: reg && inReg(im.top + im.h / 2) && im.w < (reg.r2 - reg.l1) * 0.6 ? (im.x + im.w / 2 < reg.g ? 1 : 2) : undefined } as Item));
    let items: Item[] = [...lineItems, ...imgItems].sort((a, b) => a.y - b.y);
    if (reg) { const c1 = items.filter((i) => i.col === 1), c2 = items.filter((i) => i.col === 2), rest = items.filter((i) => !i.col); items = [...rest.filter((i) => i.y < reg.y0), ...c1, ...c2, ...rest.filter((i) => i.y >= reg.y0)]; }
    const startIdx = paras.length;
    if (pi === 0 || sigs[pi] !== sigs[pi - 1]) secStart = numOf(pi);
    prevBottom = top;
    let cur: TextLine[] = [];
    curCol = 0; firstInCol = false; regGap = 0;
    const geom = reg ? { w1: reg.r1 - reg.l1 + 2, gap: Math.max(6, reg.l2 - reg.r1 - 2), w2: reg.r2 - reg.l2 + 2 } : undefined;
    const tag = () => {
      const q = paras[paras.length - 1];
      if (curCol && geom) { q.cols = 2; q.cgeom = geom; if (firstInCol) { q.before = curCol === 1 ? Math.round((regGap + (q.before ?? 0)) * 10) / 10 : 0; if (curCol === 2) { const pv = paras[paras.length - 2]; if (pv?.runs && pv.cols === 2) pv.colBreakAfter = true; else q.colBreak = true; } firstInCol = false; } }
    };
    const flush = () => {
      if (!cur.length) return;
      const ls = cur; cur = [];
      const first = ls[0];
      const gaps = ls.slice(1).map((l, i) => l.y - ls[i].y);
      const pitch = gaps.length ? median(gaps) : first.size * ratio;
      const c = ls.every(centered);
      const rightFlush = ls.length > 1 && ls.slice(0, -1).every((l) => Math.abs(l.x + l.w - R) < 3);
      const lefts = ls.slice(1).map((l) => l.x);
      const minRest = lefts.length ? Math.min(...lefts) : first.x;
      let align: LPara['align'] = c ? 'center' : rightFlush ? 'both' : 'left';
      if (!c && ls.length === 1 && (first.x + first.w > R - 3 || Math.abs(first.x + first.w - Rmax) < 4) && first.x - L > (R - L) * 0.3) align = 'right';
      const left = c || align === 'right' ? 0 : Math.max(0, minRest - L);
      const firstInd = c || align === 'right' ? 0 : ls.length > 1 ? first.x - minRest : 0;
      const topOfLine = first.y - 0.8 * pitch;
      const before = Math.max(0, topOfLine - prevBottom);
      const spLines = align === 'both' ? [] : ls;
      paras.push({ runs: runsOf(ls, spLines, spTable), align, left: left > 1 ? Math.round(left * 10) / 10 : 0, first: Math.abs(firstInd) > 1 ? Math.round(firstInd * 10) / 10 : 0, before: Math.round(before * 10) / 10, line: Math.round(pitch * 10) / 10, pageBreak: false });
      pagesOf[paras.length - 1] = pi; tag();
      prevBottom = ls[ls.length - 1].y + 0.2 * pitch;
    };
    const rowRun: TextLine[] = [];
    const flushRows = () => {
      if (!rowRun.length) return;
      const rows = rowRun.splice(0);
      const split = rows.map((l) => {
        const g: TextLine['items'][] = []; let end = -1;
        for (const it of l.items) { if (end >= 0 && it.x - end > Math.max(5.5, l.size * 0.6) && g.length) g.push([it]); else if (g.length) g[g.length - 1].push(it); else g.push([it]); end = it.x + it.w; }
        return g;
      });
      const PAD = 4;
      const nCols = split[0].length;
      const same = nCols >= 2 && split.every((r) => r.length === nCols);
      const box = (c: TextLine['items']) => [c[0].x, c[c.length - 1].x + c[c.length - 1].w] as const;
      let edges: number[], colOf: (x: number, ri: number, ci: number) => number;
      if (same) {
        // every row has the same cells: column k is the k-th cell, its edge falls between the text of neighbouring columns
        const lo = Array.from({ length: nCols }, (_, k) => Math.min(...split.map((r) => box(r[k])[0])));
        const hi = Array.from({ length: nCols }, (_, k) => Math.max(...split.map((r) => box(r[k])[1])));
        edges = lo.map((x, k) => (k === 0 ? Math.max(0, x - PAD) : Math.min(x - PAD, (hi[k - 1] + x) / 2)));
        colOf = (_x, _ri, ci) => ci;
      } else {
        const xs = split.flat().map((c) => c[0].x).sort((a, b) => a - b);
        const starts: number[] = [];
        for (const x of xs) { if (!starts.length || x - starts[starts.length - 1] > 6) starts.push(x); }
        edges = starts.map((x, k) => (k === 0 ? Math.max(0, x - PAD) : x - PAD));
        colOf = (x) => { let k = 0; for (let i = 0; i < starts.length; i++) if (x >= starts[i] - 3) k = i; return k; };
      }
      const tr = Math.max(R, ...rows.map((l) => l.x + l.w + PAD));
      const colw = edges.map((e, k) => (k + 1 < edges.length ? edges[k + 1] : Math.min(tr, Rg + 1)) - e).map((w) => Math.max(18, Math.round(w * 10) / 10));
      // a column is right or centre aligned when its cells line up on that edge in at least two rows
      const colAlign = edges.map((_, k): 'left' | 'right' | 'center' => {
        const bs = split.map((r, ri) => ({ b: same ? box(r[k]) : box(r.find((c) => colOf(c[0].x, ri, 0) === k) ?? r[0]) }));
        if (bs.length < 2) return 'left';
        const lefts = bs.map((q) => q.b[0]), rights = bs.map((q) => q.b[1]), centres = bs.map((q) => (q.b[0] + q.b[1]) / 2);
        const fits = (v: number[]) => v.filter((x) => Math.abs(x - pct(v, 0.5)) < 2).length >= Math.max(2, Math.ceil(v.length * 0.5));
        if (fits(lefts)) return 'left';
        if (fits(rights)) return 'right';
        if (fits(centres)) return 'center';
        return 'left';
      });
      const cells: LCell[][] = rows.map((l, ri) => {
        const row: LCell[] = edges.map(() => ({ runs: [] }));
        split[ri].forEach((its, ci) => {
          const k = colOf(its[0].x, ri, ci);
          const cl = lineOf(its, l), [cx0, cx1] = box(its);
          const colMid = colAlign[k] === 'right' ? pct(split.map((r) => (same ? box(r[k])[1] : cx1)), 0.5) : 0;
          const exact = colAlign[k] === 'right' ? Math.abs(cx1 - colMid) < 2 : colAlign[k] === 'center' ? Math.abs((cx0 + cx1) / 2 - pct(split.map((r) => (same ? (box(r[k])[0] + box(r[k])[1]) / 2 : 0)), 0.5)) < 2 : false;
          // aligned columns use real Word alignment; any other cell is placed at its exact position with an indent
          // a cell that sits against its column's right edge is right aligned, never pushed there with a huge indent
          const atRight = !exact && Math.abs(cx1 - (edges[k] + colw[k] - PAD)) < 6 && cx0 - (edges[k] + PAD) > colw[k] * 0.3;
          row[k] = { runs: runsOf([cl], [], spTable), align: exact ? colAlign[k] : atRight ? 'right' : 'left', ind: exact || atRight ? 0 : Math.max(0, Math.min(cx0 - (edges[k] + PAD), colw[k] * 0.45)), fill: its[0].bg };
        });
        const f = row.find((c) => c.fill)?.fill; if (f) for (const c of row) if (!c.runs.length) c.fill = f;
        return row;
      });
      const rowh = rows.map((l, i) => (rows[i + 1] ? Math.max(0, rows[i + 1].y - l.y) : l.size * 1.55));
      const first = rows[0];
      paras.push({ cells, colw, rowh, before: Math.max(0, first.y - 0.8 * first.size * ratio - prevBottom), left: 0 });
      pagesOf[paras.length - 1] = pi; tag();
      prevBottom = rows[rows.length - 1].y + (rowh[rowh.length - 1] - rows[rows.length - 1].size) * 0.5 + 2;
    };
    for (const it of items) {
      if ((it.col ?? 0) !== curCol) {
        flushRows(); flush();
        curCol = it.col ?? 0;
        if (curCol && reg) { firstInCol = true; if (curCol === 1) { regGap = Math.max(0, reg.y0 - prevBottom); } if (curCol === 1) { L = reg.l1; R = reg.r1; } else { L = reg.l2; R = reg.r2; } mid = (L + R) / 2; prevBottom = reg.y0; }
        else { L = Lg; R = Rg; mid = midg; if (reg) prevBottom = reg.y1; }
      }
      if (it.img) {
        flushRows(); flush();
        const im = it.img;
        const mx = pw - doc.left - doc.right;
        const sc = im.w > mx ? mx / im.w : 1;
        const w = im.w * sc, h = im.h * sc;
        const cx = im.x + im.w / 2;
        const isC = Math.abs(cx - pw / 2) < 6;
        let alpha = false;
        const px = im.canvas.getContext('2d')!.getImageData(0, 0, Math.min(im.canvas.width, 64), Math.min(im.canvas.height, 64)).data;
        for (let k = 3; k < px.length; k += 4) if (px[k] < 250) { alpha = true; break; }
        paras.push({ image: { data: new Uint8Array(0), ext: alpha ? 'png' : 'jpg', w, h }, align: isC ? 'center' : 'left', left: isC ? 0 : Math.max(0, Math.round((im.x - doc.left) * 10) / 10), before: Math.round(Math.max(0, im.top - prevBottom) * 10) / 10, pageBreak: false });
        (paras[paras.length - 1] as LPara & { _c?: HTMLCanvasElement })._c = im.canvas;
        pagesOf[paras.length - 1] = pi; tag();
        prevBottom = im.top + h;
        continue;
      }
      const l = it.line!;
      if (isRow(l)) { flush(); rowRun.push(l); continue; }
      flushRows();
      const prev = cur[cur.length - 1];
      let isNew = false;
      if (prev) {
        const gap = l.y - prev.y;
        const pitch = prev.size * ratio;
        const shortPrev = R - (prev.x + prev.w) > (R - L) * 0.25;
        const endsSentence = /[.!?:"\u201d\u2019)]$/.test(prev.text);
        const mediumShort = R - (prev.x + prev.w) > (R - L) * 0.1;
        const listy = /^(\d+[.)]|[\u2022\u25cf\u25aa\u2013*-])\s/.test(l.text);
        const prevListy = /^(\d+[.)]|[\u2022\u25cf\u25aa\u2013*-])\s/.test(cur[0].text) && cur.length === 1;
        const midSentence = !endsSentence && /^[a-z(,;]/.test(l.text);
        isNew = (centered(l) && centered(prev) && !midSentence && gap < pitch * 1.4 ? true : false) || gap > pitch * 1.4 || Math.abs(l.size - prev.size) > 0.6 || l.bold !== prev.bold || centered(l) !== centered(prev) || listy
          || (l.x - prev.x > prev.size * 0.7 && !prevListy && !centered(l)) || (shortPrev && !centered(prev)) || (mediumShort && endsSentence && !centered(prev));
        if (centered(l) && centered(prev) && midSentence && gap < pitch * 1.4) isNew = false;
        if (!isNew && cur.length > 1 && l.x - Math.min(...cur.slice(1).map((q) => q.x)) > prev.size * 0.7) isNew = true;
      }
      if (isNew) flush();
      cur.push(l);
    }
    flushRows(); flush(); L = Lg; R = Rg; mid = midg;
    if (paras.length === startIdx && keepPages) { paras.push({ runs: [{ text: '', size: 2 }], line: 4, before: 0, pageBreak: pi > 0 }); pagesOf[paras.length - 1] = pi; }
    if (paras.length > startIdx) {
      paras[startIdx].pageBreak = keepPages && pi > 0 && !paras.slice(0, startIdx).reverse().find(() => true)?.sectEnd;
    }
    // section break when the header or footer pattern changes on the next page
    if (pi < n - 1 && sigs[pi] !== sigs[pi + 1] && paras.length > startIdx) paras[paras.length - 1].sectEnd = { header: !!hfLines[pi].h, footer: !!hfLines[pi].f, start: secStart };
  }
  doc.last = { header: !!hfLines[n - 1].h, footer: !!hfLines[n - 1].f, start: secStart };
  return { paras, doc, pagesOf };
}
