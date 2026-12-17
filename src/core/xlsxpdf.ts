import { PDFDocument, StandardFonts, rgb, pushGraphicsState, popGraphicsState, rectangle, clip, endPath, type PDFFont, type PDFPage } from 'pdf-lib';
import type { CellStyle, Sheet } from './ooxml';
import { customSets, embedOpenFont, metrics } from './fonts';
import { canEncode } from './text';

const hex = (c?: string) => { const n = parseInt(c ?? '000000', 16); return rgb((n >> 16) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255); };

/** Applies an Excel number format code to a value (decimals, thousands, percent, currency symbols). */
export function formatCell(v: string | number | null, code?: string) {
  if (v === null || v === '') return '';
  if (typeof v !== 'number') return String(v);
  if (!code || /general/i.test(code)) return String(+v.toFixed(10));
  const sec = code.split(';')[0].replace(/\[[^\]]*\]|"([^"]*)"|\\(.)/g, (_m, a, b) => a ?? b ?? '');
  const pct = sec.includes('%'), val = pct ? v * 100 : v;
  const dec = /\.([0#]+)/.exec(sec)?.[1].length ?? 0;
  const body = Math.abs(val).toLocaleString('en-US', { minimumFractionDigits: dec, maximumFractionDigits: dec, useGrouping: sec.includes(',') });
  const pre = /^[^0#.,]*/.exec(sec)?.[0].replace(/[_*?].?/g, '').replace('%', '') ?? '', post = /[^0#.,]*$/.exec(sec)?.[0].replace(/[_*?].?/g, '').replace('%', '') ?? '';
  return `${val < 0 ? '-' : ''}${pre}${body}${post}${pct ? '%' : ''}`;
}

export type XlsxPdfOpts = { w: number; h: number; fit: boolean };

/** Draws each sheet as a grid with its real column widths, row heights, fills, borders, fonts, colours and alignment. */
export async function xlsxToPdf(sheets: Sheet[], o: XlsxPdfOpts) {
  const d = await PDFDocument.create();
  const std = { r: await d.embedFont(StandardFonts.Helvetica), b: await d.embedFont(StandardFonts.HelveticaBold), i: await d.embedFont(StandardFonts.HelveticaOblique), bi: await d.embedFont(StandardFonts.HelveticaBoldOblique) };
  const cache = new Map<string, PDFFont>();
  const fontFor = async (face: string | undefined, b: boolean, i: boolean) => {
    const key = `${face}|${b}|${i}`;
    if (!cache.has(key)) cache.set(key, (await embedOpenFont(d, face, b, i).catch(() => null)) ?? (b ? (i ? std.bi : std.b) : i ? std.i : std.r));
    return cache.get(key)!;
  };
  const fits = (f: PDFFont, t: string) => { const set = customSets.get(f); return set ? [...t].every((c) => set.has(c.codePointAt(0)!)) : canEncode(f, t); };
  const M = 36;
  for (const sh of sheets) {
    const nR = sh.rows.length, nC = Math.max(1, ...sh.rows.map((r) => r.length), ...(sh.merges ?? []).map((m) => m[3] + 1));
    if (!nR) continue;
    const cw = Array.from({ length: nC }, (_, c) => Math.round(((sh.colW?.[c] ?? sh.defColW ?? 8.43) * 7 + 5)) * 0.75);
    const rh = (r: number) => sh.rowH?.get(r) ?? Math.max(sh.defRowH ?? 15, ...Array.from({ length: nC }, (_, c) => sh.styles?.get(r * 1000 + c)?.sz ?? 0).map((z) => z * 1.3));
    const total = cw.reduce((a, b) => a + b, 0), availW = o.w - 2 * M;
    const sc = o.fit ? Math.max(0.4, Math.min(1, availW / total)) : 1;
    // split columns into page-wide groups, then rows into page-high groups
    const colGroups: [number, number][] = []; let s0 = 0, acc = 0;
    for (let c = 0; c < nC; c++) { if (acc + cw[c] * sc > availW && c > s0) { colGroups.push([s0, c]); s0 = c; acc = 0; } acc += cw[c] * sc; }
    colGroups.push([s0, nC]);
    const merged = new Map<number, [number, number, number, number]>(), covered = new Set<number>();
    for (const m of sh.merges ?? []) { merged.set(m[0] * 1000 + m[1], m); for (let r = m[0]; r <= m[2]; r++) for (let c = m[1]; c <= m[3]; c++) if (r !== m[0] || c !== m[1]) covered.add(r * 1000 + c); }
    for (const [c0, c1] of colGroups) {
      let r = 0;
      while (r < nR) {
        const page = d.addPage([o.w, o.h]);
        let y = o.h - M; const rows: number[] = [];
        while (r < nR && (rows.length === 0 || y - rh(r) * sc >= M)) { y -= rh(r) * sc; rows.push(r); r++; }
        const xs: number[] = []; let x = M; for (let c = c0; c < c1; c++) { xs.push(x); x += cw[c] * sc; }
        const xEnd = x;
        let yy = o.h - M;
        for (const ri of rows) {
          const h = rh(ri) * sc, top = yy; yy -= h;
          for (let c = c0; c < c1; c++) {
            if (covered.has(ri * 1000 + c)) continue;
            const m = merged.get(ri * 1000 + c);
            const st: CellStyle = sh.styles?.get(ri * 1000 + c) ?? {};
            const wCell = (m ? cw.slice(c, m[3] + 1).reduce((a, b) => a + b, 0) : cw[c]) * sc;
            const hCell = m ? Array.from({ length: m[2] - ri + 1 }, (_, k) => rh(ri + k)).reduce((a, b) => a + b, 0) * sc : h;
            const cx = xs[c - c0], cy = top - hCell;
            if (st.fill) page.drawRectangle({ x: cx, y: cy, width: wCell, height: hCell, color: hex(st.fill) });
            const v = sh.rows[ri]?.[c] ?? null;
            const text = formatCell(v, st.fmt);
            if (text) await cellText(page, text, st, typeof v === 'number', cx, cy, wCell, hCell, sc, fontFor, fits, c, sh, ri, xs, c0, c1, cw, xEnd);
            if (st.bd) { const L = (x1: number, y1: number, x2: number, y2: number) => page.drawLine({ start: { x: x1, y: y1 }, end: { x: x2, y: y2 }, thickness: 0.6, color: rgb(0, 0, 0) }); if (st.bd[0]) L(cx, cy, cx, cy + hCell); if (st.bd[1]) L(cx + wCell, cy, cx + wCell, cy + hCell); if (st.bd[2]) L(cx, cy + hCell, cx + wCell, cy + hCell); if (st.bd[3]) L(cx, cy, cx + wCell, cy); }
          }
        }
      }
    }
  }
  return d.save();
}

async function cellText(page: PDFPage, text: string, st: CellStyle, isNum: boolean, cx: number, cy: number, w: number, h: number, sc: number, fontFor: (f: string | undefined, b: boolean, i: boolean) => Promise<PDFFont>, fits: (f: PDFFont, t: string) => boolean, c: number, sh: Sheet, ri: number, xs: number[], c0: number, c1: number, cw: number[], xEnd: number) {
  const font = await fontFor(st.face ?? 'Calibri', !!st.b, !!st.i);
  const size = (st.sz ?? 11) * sc, pad = 2 * sc, lh = size * (metrics.get(font)?.lh ?? 1.2);
  if (!fits(font, text)) text = [...text].filter((ch) => fits(font, ch)).join('');
  const align = st.h ?? (isNum ? 'right' : 'left');
  let lines = [text];
  if (st.wrap) {
    lines = []; let cur = '';
    for (const word of text.split(/\s+/)) { const t = cur ? `${cur} ${word}` : word; if (font.widthOfTextAtSize(t, size) <= w - 2 * pad || !cur) cur = t; else { lines.push(cur); cur = word; } }
    if (cur) lines.push(cur);
  }
  // left text may spill over empty cells to its right, like Excel
  let room = w;
  if (!st.wrap && align === 'left' && !isNum) for (let k = c + 1; k < c1 && (sh.rows[ri]?.[k] ?? null) === null; k++) room += cw[k] * sc;
  page.pushOperators(pushGraphicsState(), rectangle(cx, cy, room, h), clip(), endPath());
  const startY = cy + h - pad - (metrics.get(font) ? lh - (metrics.get(font)!.ds * size) : size * 0.9) ;
  const blockH = lines.length * lh;
  let y = st.wrap || blockH > h ? cy + h - pad - size * 0.85 : cy + pad / 2 + (metrics.get(font)?.ds ?? 0.2) * size;
  void startY; void xs; void c0; void xEnd;
  for (const ln of lines) {
    const tw = font.widthOfTextAtSize(ln, size);
    const x = align === 'center' ? cx + (w - tw) / 2 : align === 'right' ? cx + w - pad - tw : cx + pad;
    page.drawText(ln, { x, y, size, font, color: hex(st.color) });
    y -= lh;
  }
  page.pushOperators(popGraphicsState());
}
