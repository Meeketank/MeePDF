import type * as PdfjsLib from 'pdfjs-dist';
import workerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';
import { PDFDocument } from 'pdf-lib';

/** pdf.js is loaded the first time a PDF is opened, so the home page does not carry it. */
let pdfjsP: Promise<typeof PdfjsLib> | null = null;
export const loadPdfjs = () => (pdfjsP ??= import('pdfjs-dist').then((m) => { m.GlobalWorkerOptions.workerSrc = workerUrl; return m; }));

export type Out = { name: string; data: Uint8Array | Blob; mime: string };
export const MIME_PDF = 'application/pdf';

export const bytesOf = async (f: File | Blob) => new Uint8Array(await f.arrayBuffer());
export const baseName = (n: string) => n.replace(/\.[^.]+$/, '');
export const pdfOut = (name: string, data: Uint8Array): Out => ({ name, data, mime: MIME_PDF });

export function fmtSize(n: number) {
  if (n < 1024) return `${n} B`;
  if (n < 1048576) return `${(n / 1024).toFixed(1)} KB`;
  return `${(n / 1048576).toFixed(2)} MB`;
}

const base = import.meta.env.BASE_URL;
export async function openPdf(data: Uint8Array, password?: string) {
  // pdf.js takes ownership of the buffer, so hand it a copy
  const pdfjs = await loadPdfjs();
  return pdfjs.getDocument({
    data: data.slice(),
    password,
    standardFontDataUrl: `${base}vendor/pdfjs/standard_fonts/`,
    cMapUrl: `${base}vendor/pdfjs/cmaps/`,
    cMapPacked: true,
    wasmUrl: `${base}vendor/pdfjs/wasm/`,
    fontExtraProperties: true,
  }).promise;
}
export type PdfJsDoc = Awaited<ReturnType<typeof openPdf>>;

export async function renderPage(doc: PdfJsDoc, n: number, scale: number, canvas?: HTMLCanvasElement) {
  const page = await doc.getPage(n);
  const vp = page.getViewport({ scale });
  const c = canvas ?? document.createElement('canvas');
  c.width = Math.ceil(vp.width);
  c.height = Math.ceil(vp.height);
  await page.render({ canvas: c, viewport: vp }).promise;
  return c;
}

export const canvasBlob = (c: HTMLCanvasElement, type = 'image/jpeg', q = 0.85) =>
  new Promise<Blob>((res, rej) => c.toBlob((b) => (b ? res(b) : rej(new Error('Could not encode image'))), type, q));

export async function loadLib(data: Uint8Array) {
  try {
    return await PDFDocument.load(data, { updateMetadata: false });
  } catch (e) {
    const m = String((e as Error).message || e);
    if (/encrypt/i.test(m)) throw new Error('This PDF is password protected. Use Unlock PDF first.');
    throw new Error('This file could not be read as a PDF. Try Repair PDF.');
  }
}

export { parseRanges } from './ranges';

export function download(out: Out) {
  const blob = out.data instanceof Blob ? out.data : new Blob([out.data as BlobPart], { type: out.mime });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = out.name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 60000);
}

export async function zipOuts(outs: Out[], name = 'meepdf.zip'): Promise<Out> {
  const { default: JSZip } = await import('jszip');
  const z = new JSZip();
  const used = new Set<string>();
  for (const o of outs) {
    let n = o.name;
    for (let i = 2; used.has(n); i++) n = o.name.replace(/(\.[^.]+)?$/, ` (${i})$1`);
    used.add(n);
    z.file(n, o.data);
  }
  return { name, data: await z.generateAsync({ type: 'uint8array' }), mime: 'application/zip' };
}

/** Symbol-font private-use characters (Word bullets and ticks) written as real Unicode, so they show in any font. */
const SYMBOLS: Record<string, string> = { '\uF0B7': '\u2022', '\uF0A7': '\u25AA', '\uF0D8': '\u27A2', '\uF076': '\u2756', '\uF0FC': '\u2713', '\uF0A8': '\u2610', '\uF06E': '\u25A0', '\uF0E0': '\u2192' };
export type TextLine = { text: string; x: number; y: number; size: number; w: number; bold: boolean; items: { str: string; x: number; w: number; size?: number; bold?: boolean; italic?: boolean; fam?: 'r' | 's' | 'm'; color?: string; face?: string; bg?: string }[] };
export type PageText = { width: number; height: number; lines: TextLine[] };

/** Small filled round shapes (list bullets that a PDF draws as a vector disc, not as a character): centre in page points, top-down. */
async function vectorDots(page: { getOperatorList(): Promise<{ fnArray: number[]; argsArray: unknown[] }> }, pageH: number) {
  const O = (await loadPdfjs()).OPS;
  const ops = await page.getOperatorList();
  let m = [1, 0, 0, 1, 0, 0];
  const st: number[][] = [];
  const out: { x: number; y: number; d: number }[] = [];
  for (let i = 0; i < ops.fnArray.length; i++) {
    const fn = ops.fnArray[i], a = ops.argsArray[i] as unknown[];
    if (fn === O.save) st.push(m.slice());
    else if (fn === O.restore) m = st.pop() ?? m;
    else if (fn === O.transform) { const t = a as number[]; m = [t[0] * m[0] + t[1] * m[2], t[0] * m[1] + t[1] * m[3], t[2] * m[0] + t[3] * m[2], t[2] * m[1] + t[3] * m[3], t[4] * m[0] + t[5] * m[2] + m[4], t[4] * m[1] + t[5] * m[3] + m[5]]; }
    else if (fn === O.constructPath && a[0] === O.fill) {
      const d = Object.values(a[1] as Record<string, number>[])[0] as unknown as Record<string, number>, mm = a[2] as Record<string, number>;
      const v = Object.values(d ?? {}), x0 = mm[0], y0 = mm[1], x1 = mm[2], y1 = mm[3];
      let curved = false;
      for (let k = 0; k < v.length;) { const t = v[k]; if (t === 2) { curved = true; break; } k += t === 0 || t === 1 ? 3 : t === 2 ? 7 : 1; }
      if (!curved) continue;
      const w = Math.hypot(m[0], m[1]) * (x1 - x0), h = Math.hypot(m[2], m[3]) * (y1 - y0);
      if (w < 1.5 || w > 9 || Math.abs(w - h) > w * 0.35) continue;
      const cx = m[0] * (x0 + x1) / 2 + m[2] * (y0 + y1) / 2 + m[4], cy = m[1] * (x0 + x1) / 2 + m[3] * (y0 + y1) / 2 + m[5];
      out.push({ x: cx, y: pageH - cy, d: w });
    }
  }
  return out;
}


/** Text of one page grouped into lines, y measured from the top in PDF points. */
export async function pageText(doc: PdfJsDoc, n: number, withColor = false): Promise<PageText> {
  const page = await doc.getPage(n);
  const vp = page.getViewport({ scale: 1 });
  const tc = await page.getTextContent();
  let pix: ImageData | null = null;
  const SC = 1.5;
  if (withColor) { try { const c = document.createElement('canvas'); await renderPage(doc, n, SC, c); pix = c.getContext('2d')!.getImageData(0, 0, c.width, c.height); } catch { pix = null; } }
  /** The page colour just left of a text box (a table cell's fill), when it is not white. */
  const bgAt = (x: number, top: number, h: number): string | undefined => {
    if (!pix) return undefined;
    const xx = Math.max(0, Math.min(pix.width - 1, Math.round((x - 2) * SC))), yy = Math.max(0, Math.min(pix.height - 1, Math.round((top + h / 2) * SC)));
    const i = (yy * pix.width + xx) * 4, r = pix.data[i], g = pix.data[i + 1], b = pix.data[i + 2];
    return r + g + b > 735 ? undefined : [r, g, b].map((v) => v.toString(16).padStart(2, '0')).join('');
  };
  /** The ink colour of a text box: the pixel that is furthest from white. */
  const inkAt = (x: number, top: number, w: number, h: number): string | undefined => {
    if (!pix) return undefined;
    // text on a coloured fill (white on navy, say): measure against that fill, not against white
    const bgc = bgAt(x, top, h), ref = bgc ? [0, 2, 4].map((k) => parseInt(bgc.slice(k, k + 2), 16)) : [255, 255, 255];
    const x0 = Math.max(0, Math.floor(x * SC)), x1 = Math.min(pix.width, Math.ceil((x + w) * SC)), y0 = Math.max(0, Math.floor(top * SC)), y1 = Math.min(pix.height, Math.ceil((top + h) * SC));
    let best = 0, br = 0, bg = 0, bb = 0;
    for (let yy = y0; yy < y1; yy++) for (let xx = x0; xx < x1; xx++) { const i = (yy * pix.width + xx) * 4; const d = Math.abs(pix.data[i] - ref[0]) + Math.abs(pix.data[i + 1] - ref[1]) + Math.abs(pix.data[i + 2] - ref[2]); if (d > best) { best = d; br = pix.data[i]; bg = pix.data[i + 1]; bb = pix.data[i + 2]; } }
    if (best < 60) return undefined;
    if (br < 70 && bg < 70 && bb < 70 && Math.max(br, bg, bb) - Math.min(br, bg, bb) < 30) return undefined;
    return [br, bg, bb].map((v) => v.toString(16).padStart(2, '0')).join('');
  };
  type It = { str: string; x: number; y: number; size: number; w: number; bold: boolean; italic: boolean; fam: 'r' | 's' | 'm'; color?: string; face?: string; bg?: string };
  const items: It[] = [];
  for (const it of tc.items as { str: string; transform: number[]; width: number; fontName?: string }[]) {
    if (!('str' in it) || !it.str.trim()) continue;
    const [a, b, , d, e, f] = it.transform;
    const size = Math.hypot(a, b) || Math.abs(d);
    const style = (tc.styles as Record<string, { fontFamily?: string }>)[it.fontName ?? ''];
    const bold = /bold|black|heavy/i.test(`${it.fontName ?? ''} ${style?.fontFamily ?? ''}`);
    const fn = `${it.fontName ?? ''} ${style?.fontFamily ?? ''}`;
    const fam = /mono|courier|consolas/i.test(fn) ? 'm' : /serif/i.test(style?.fontFamily ?? '') && !/sans/i.test(style?.fontFamily ?? '') ? 'r' : /times|georgia|garamond|palatino|crimson|book|minion|cambria/i.test(fn) ? 'r' : 's';
    let face: string | undefined;
    try { const fo = it.fontName && page.commonObjs.has(it.fontName) ? (page.commonObjs.get(it.fontName) as { name?: string }) : null; face = fo?.name; } catch { /* not loaded */ }
    items.push({ str: it.str.replace(/[\uF000-\uF8FF]/g, (c) => SYMBOLS[c] ?? '\u2022'), x: e, y: vp.height - f, size, w: it.width, bold: bold || /bold/i.test(face ?? ''), italic: /italic|oblique/i.test(fn + (face ?? '')), fam, color: inkAt(e, vp.height - f - size * 0.85, it.width, size * 1.05), face, bg: bgAt(e, vp.height - f - size * 0.85, size * 1.05) });
  }
  if (withColor) {
    // bullets drawn as small discs: give each one a real bullet character just before its line's text
    for (const dot of await vectorDots(page, vp.height)) {
      const nb = items.filter((q) => Math.abs((q.y - q.size * 0.3) - dot.y) < q.size * 0.6 && q.x > dot.x && q.x - dot.x < q.size * 3).sort((p, q) => p.x - q.x)[0];
      if (nb && !items.some((q) => q.x <= dot.x && q.x + q.w >= dot.x && Math.abs(q.y - nb.y) < 2)) items.push({ ...nb, str: '\u2022', x: dot.x - dot.d / 2, w: dot.d * 1.2 });
    }
  }
  const lines: TextLine[] = [];
  const sorted = items.sort((p, q) => Math.abs(p.y - q.y) < Math.min(p.size, q.size) * 0.5 ? p.x - q.x : p.y - q.y);
  for (const it of sorted) {
    const l = lines.find((ln) => Math.abs(ln.y - it.y) < Math.max(2, it.size * 0.4));
    if (l) l.items.push({ str: it.str, x: it.x, w: it.w, size: it.size, bold: it.bold, italic: it.italic, fam: it.fam, color: it.color, face: it.face, bg: it.bg });
    else lines.push({ text: '', x: it.x, y: it.y, size: it.size, w: 0, bold: it.bold, items: [{ str: it.str, x: it.x, w: it.w, size: it.size, bold: it.bold, italic: it.italic, fam: it.fam, color: it.color, face: it.face, bg: it.bg }] });
  }
  for (const l of lines) {
    l.items.sort((p, q) => p.x - q.x);
    let s = '';
    let prevEnd = -1;
    for (const i of l.items) {
      if (prevEnd >= 0 && i.x - prevEnd > l.size * 0.15 && !s.endsWith(' ') && !i.str.startsWith(' ')) s += ' ';
      s += i.str;
      prevEnd = i.x + i.w;
    }
    l.text = s.replace(/\s+/g, ' ').trim();
    l.x = l.items[0].x;
    l.w = prevEnd - l.x;
  }
  lines.sort((a, b) => a.y - b.y);
  return { width: vp.width, height: vp.height, lines: lines.filter((l) => l.text) };
}

export async function allText(doc: PdfJsDoc, onPage?: (n: number) => void, withColor = false) {
  const pages: PageText[] = [];
  for (let i = 1; i <= doc.numPages; i++) { pages.push(await pageText(doc, i, withColor)); onPage?.(i); }
  return pages;
}

export const toBlobPart = (u: Uint8Array) => u as unknown as BlobPart;

/** Splits a line into cells where there is a wide horizontal gap (table-like text). */
export function cellsOf(l: TextLine): string[] {
  const cells: string[] = [];
  let cur = '', end = -1;
  for (const it of l.items) {
    if (end >= 0 && it.x - end > Math.max(8, l.size * 0.9) && cur.trim()) { cells.push(cur.trim()); cur = ''; }
    cur += it.str; end = it.x + it.w;
  }
  if (cur.trim()) cells.push(cur.trim());
  return cells;
}
export const isRow = (l: TextLine) => { const c = cellsOf(l); return c.length >= 2 && l.items.some((it, i) => i > 0 && it.x - (l.items[i - 1].x + l.items[i - 1].w) > l.size * 2); };
