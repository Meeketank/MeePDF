/**
 * PDF to Word that keeps the page: same page size and margins, each PDF page on its own Word page,
 * paragraphs rebuilt with their alignment, indents, spacing and line pitch, bold/italic/size runs,
 * pictures in place, repeating headers and footers turned into a real header, footer and page number.
 * shortcut: colours, letter spacing and exact font names are not available from PDF text, so black text
 * in Times/Arial/Courier is written, and columns are read as one flow.
 */
import * as pdfjs from 'pdfjs-dist';
import type { PageText, TextLine, PdfJsDoc } from './pdf';
import { cellsOf, isRow } from './pdf';
import type { HF, LDoc, LPara, LRun } from './ooxml';

export type Placed = { x: number; top: number; w: number; h: number; canvas: HTMLCanvasElement };

/** Pictures on a page with their position, found by following the drawing matrix. */
export async function placedImages(doc: PdfJsDoc, n: number): Promise<Placed[]> {
  const page = await doc.getPage(n);
  const vp = page.getViewport({ scale: 1 });
  const ops = await page.getOperatorList();
  const O = pdfjs.OPS;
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
      res.push({ x: m[4], top: vp.height - (m[5] + m[3]), w, h, canvas: c });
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
  const L = pct(all.map((l) => l.x), 0.1), R = pct(all.map((l) => l.x + l.w), 0.9);
  const mid = (L + R) / 2;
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
  for (const b of body) for (let i = 1; i < b.length; i++) { const g = b[i].y - b[i - 1].y; if (Math.abs(b[i].size - b[i - 1].size) < 0.5 && g > 0 && g < b[i].size * 2.2) ratios.push(g / b[i].size); }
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
  const centered = (l: TextLine) => Math.abs(l.x + l.w / 2 - mid) < 4 && l.x - L > 6 && R - (l.x + l.w) > 6;
  const paras: LPara[] = [];
  const pagesOf: number[] = [];
  const sigs = pages.map((_, i) => `${hfLines[i].h ? 'h' : '-'}${hfLines[i].f ? 'f' : '-'}`);
  let prevBottom = 0;
  let secStart: number | undefined;
  const numOf = (i: number) => { const t = hfLines[i].f?.text ?? hfLines[i].h?.text; const m = t && /\d+/.exec(t); return m ? Number(m[0]) : undefined; };

  for (let pi = 0; pi < n; pi++) {
    type Item = { y: number; line?: TextLine; img?: Placed };
    const items: Item[] = [...body[pi].map((l) => ({ y: l.y - l.size, line: l })), ...(imgs[pi] ?? []).filter((im) => im.w > 6 && im.h > 6 && im.w < pw * 1.05).map((im) => ({ y: im.top, img: im }))].sort((a, b) => a.y - b.y);
    const startIdx = paras.length;
    if (pi === 0 || sigs[pi] !== sigs[pi - 1]) secStart = numOf(pi);
    prevBottom = top;
    let cur: TextLine[] = [];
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
      if (!c && ls.length === 1 && Math.abs(first.x + first.w - R) < 3 && first.x - L > (R - L) * 0.3) align = 'right';
      const left = c || align === 'right' ? 0 : Math.max(0, minRest - L);
      const firstInd = c || align === 'right' ? 0 : ls.length > 1 ? first.x - minRest : 0;
      const topOfLine = first.y - 0.8 * pitch;
      const before = Math.max(0, topOfLine - prevBottom);
      const spLines = align === 'both' ? [] : ls;
      paras.push({ runs: runsOf(ls, spLines, spTable), align, left: left > 1 ? Math.round(left * 10) / 10 : 0, first: Math.abs(firstInd) > 1 ? Math.round(firstInd * 10) / 10 : 0, before: Math.round(before * 10) / 10, line: Math.round(pitch * 10) / 10, pageBreak: false });
      pagesOf[paras.length - 1] = pi;
      prevBottom = ls[ls.length - 1].y + 0.2 * pitch;
    };
    const rowRun: string[][] = [];
    const flushRows = () => {
      if (!rowRun.length) return;
      const w = Math.max(...rowRun.map((r) => r.length));
      paras.push({ table: rowRun.splice(0).map((r) => Array.from({ length: w }, (_, c) => r[c] ?? '')), before: 0 });
      pagesOf[paras.length - 1] = pi;
    };
    for (const it of items) {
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
        pagesOf[paras.length - 1] = pi;
        prevBottom = im.top + h;
        continue;
      }
      const l = it.line!;
      if (isRow(l)) { flush(); rowRun.push(cellsOf(l)); prevBottom = l.y + 4; continue; }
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
    flushRows(); flush();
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
