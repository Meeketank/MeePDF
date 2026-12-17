import { PDFDocument, StandardFonts, rgb, pushGraphicsState, popGraphicsState, rectangle, clip, endPath, type PDFFont, type PDFPage } from 'pdf-lib';
import type { Anchor, CellStyle, ChartSpec, Sheet } from './ooxml';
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
    const rowH0 = (r: number) => sh.rowH?.get(r) ?? sh.defRowH ?? 15, colW0 = (c: number) => Math.round(((sh.colW?.[c] ?? sh.defColW ?? 8.43) * 7 + 5)) * 0.75;
    const endCol = (a: Anchor) => { if (a.c1 != null) return a.c1 + 1; let c = a.c0, x = -a.dc0; while (x < (a.w ?? 200) && c < 200) x += colW0(c++); return c; };
    const endRow = (a: Anchor) => { if (a.r1 != null) return a.r1 + 1; let r = a.r0, y = -a.dr0; while (y < (a.h ?? 150) && r < 5000) y += rowH0(r++); return r; };
    const nR = Math.max(sh.rows.length, ...(sh.anchors ?? []).map(endRow)), nC = Math.max(1, ...sh.rows.map((r) => r.length), ...(sh.merges ?? []).map((m) => m[3] + 1), ...(sh.anchors ?? []).map(endCol));
    if (!nR) continue;
    const cwOf = (c: number) => Math.round(((sh.colW?.[c] ?? sh.defColW ?? 8.43) * 7 + 5)) * 0.75;
    const cw = Array.from({ length: nC }, (_, c) => cwOf(c));
    const sumW = (n: number) => Array.from({ length: n }, (_, c) => cwOf(c)).reduce((a, b) => a + b, 0);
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
        const colX0 = cw.slice(0, c0).reduce((a, b) => a + b, 0), rowY0 = Array.from({ length: rows[0] }, (_, k) => rh(k)).reduce((a, b) => a + b, 0);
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
        for (const an of sh.anchors ?? []) {
          const ax = sumW(an.c0) + an.dc0, ay = Array.from({ length: an.r0 }, (_, k) => rh(k)).reduce((a, b) => a + b, 0) + an.dr0;
          const aw = an.c1 != null ? sumW(an.c1) + (an.dc1 ?? 0) - ax : an.w ?? 200, ah = an.r1 != null ? Array.from({ length: an.r1 }, (_, k) => rh(k)).reduce((a, b) => a + b, 0) + (an.dr1 ?? 0) - ay : an.h ?? 150;
          if (ax + aw <= colX0 || ax >= colX0 + (xEnd - M) / sc + 1 || ay + ah <= rowY0 || ay >= rowY0 + (o.h - 2 * M) / sc) continue;
          const gx = M + (ax - colX0) * sc, gy = o.h - M - (ay - rowY0 + ah) * sc;
          page.pushOperators(pushGraphicsState(), rectangle(M, M, o.w - 2 * M, o.h - 2 * M), clip(), endPath());
          await drawAnchor(d, page, an, gx, gy, aw * sc, ah * sc, fontFor);
          page.pushOperators(popGraphicsState());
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

const PALETTE = ['4472C4', 'ED7D31', 'A5A5A5', 'FFC000', '5B9BD5', '70AD47', '264478', '9E480E'];

async function drawAnchor(d: PDFDocument, page: PDFPage, an: Anchor, x: number, y: number, w: number, h: number, fontFor: (f: string | undefined, b: boolean, i: boolean) => Promise<PDFFont>) {
  if (an.image) {
    try { const im = an.image.ext === 'png' ? await d.embedPng(an.image.data) : await d.embedJpg(an.image.data); page.drawImage(im, { x, y, width: w, height: h }); } catch { /* formats the PDF writer cannot take (gif, emf) are skipped */ }
  } else if (an.chart) await drawChart(page, an.chart, x, y, w, h, await fontFor('Calibri', false, false), await fontFor('Calibri', true, false));
}

function drawChart(page: PDFPage, c: ChartSpec, x: number, y: number, w: number, h: number, f: PDFFont, fb: PDFFont) {
  page.drawRectangle({ x, y, width: w, height: h, color: rgb(1, 1, 1), borderColor: rgb(0.85, 0.85, 0.85), borderWidth: 0.5 });
  const colorOf = (i: number, own?: string) => hex(own ?? PALETTE[i % PALETTE.length]);
  let top = y + h - 6;
  if (c.title) { const sz = 13; page.drawText(c.title, { x: x + (w - fb.widthOfTextAtSize(c.title, sz)) / 2, y: top - sz, size: sz, font: fb, color: rgb(0.35, 0.35, 0.35) }); top -= sz + 10; }
  const legendNames = c.kind === 'pie' ? c.cats : c.series.map((s) => s.name);
  const lh = 12; let lx = x + 8; const ly = y + 6;
  legendNames.forEach((n, i) => { const tw = f.widthOfTextAtSize(n, 8) + 20; if (lx + tw > x + w) return; page.drawRectangle({ x: lx, y: ly + 1, width: 7, height: 7, color: colorOf(i, c.kind === 'pie' ? undefined : c.series[i]?.color) }); page.drawText(n, { x: lx + 10, y: ly, size: 8, font: f, color: rgb(0.35, 0.35, 0.35) }); lx += tw; });
  const bottom = y + 6 + lh + 4;
  if (c.kind === 'pie') {
    const vals = c.series[0]?.vals ?? [], tot = vals.reduce((a, b) => a + Math.max(0, b), 0) || 1;
    const r = Math.max(10, Math.min(w, top - bottom) / 2 - 8), cx0 = x + w / 2, cy0 = (top + bottom) / 2;
    let a0 = Math.PI / 2;
    vals.forEach((v, i) => {
      const a1 = a0 - (Math.max(0, v) / tot) * Math.PI * 2;
      const px = (a: number) => cx0 + Math.cos(a) * r, py = (a: number) => cy0 + Math.sin(a) * r;
      const large = a0 - a1 > Math.PI ? 1 : 0;
      page.drawSvgPath(`M 0 0 L ${px(a0) - cx0} ${-(py(a0) - cy0)} A ${r} ${r} 0 ${large} 1 ${px(a1) - cx0} ${-(py(a1) - cy0)} Z`, { x: cx0, y: cy0, color: colorOf(i), borderColor: rgb(1, 1, 1), borderWidth: 0.8 });
      a0 = a1;
    });
    return;
  }
  const n = Math.max(c.cats.length, ...c.series.map((s) => s.vals.length), 1);
  const sums = Array.from({ length: n }, (_, i) => c.series.reduce((a, s) => a + (s.vals[i] ?? 0), 0));
  const maxV = Math.max(1e-9, c.stacked ? Math.max(...sums) : Math.max(...c.series.flatMap((s) => s.vals)));
  const minV = Math.min(0, ...c.series.flatMap((s) => s.vals));
  const step = niceStep((maxV - minV) / 5), hi = Math.ceil(maxV / step) * step, lo = Math.floor(minV / step) * step;
  const px0 = x + 34, px1 = x + w - 10, pyB = bottom + 12, pyT = top - 4;
  const yv = (v: number) => pyB + ((v - lo) / (hi - lo || 1)) * (pyT - pyB);
  for (let v = lo; v <= hi + 1e-9; v += step) { const yy = yv(v); page.drawLine({ start: { x: px0, y: yy }, end: { x: px1, y: yy }, thickness: 0.4, color: rgb(0.85, 0.85, 0.85) }); const t = String(+v.toFixed(2)); page.drawText(t, { x: px0 - 4 - f.widthOfTextAtSize(t, 8), y: yy - 3, size: 8, font: f, color: rgb(0.35, 0.35, 0.35) }); }
  const horiz = c.kind === 'bar'; void horiz; // horizontal bars are drawn as columns
  const band = (px1 - px0) / n;
  c.cats.forEach((t, i) => { const tt = t.length > 12 ? t.slice(0, 11) + '.' : t; page.drawText(tt, { x: px0 + band * (i + 0.5) - f.widthOfTextAtSize(tt, 8) / 2, y: pyB - 10, size: 8, font: f, color: rgb(0.35, 0.35, 0.35) }); });
  if (c.kind === 'col' || c.kind === 'bar') {
    const k = c.stacked ? 1 : c.series.length, bw = (band * 0.7) / k;
    for (let i = 0; i < n; i++) { let base = 0; c.series.forEach((s, si) => { const v = s.vals[i] ?? 0; const x0 = px0 + band * i + band * 0.15 + (c.stacked ? 0 : bw * si); const y0 = yv(c.stacked ? base : 0), y1 = yv(c.stacked ? base + v : v); page.drawRectangle({ x: x0, y: Math.min(y0, y1), width: bw, height: Math.abs(y1 - y0), color: colorOf(si, s.color) }); base += v; }); }
  } else {
    c.series.forEach((s, si) => {
      const pts = s.vals.map((v, i) => ({ x: px0 + band * (i + 0.5), y: yv(v) }));
      if (c.kind === 'area' && pts.length > 1) page.drawSvgPath(`M ${pts[0].x} 0 ${pts.map((p) => `L ${p.x} ${-(p.y - pyB)}`).join(' ')} L ${pts[pts.length - 1].x} 0 Z`, { x: 0, y: pyB, color: colorOf(si, s.color), opacity: 0.6 });
      for (let i = 1; i < pts.length; i++) page.drawLine({ start: pts[i - 1], end: pts[i], thickness: 2, color: colorOf(si, s.color) });
      for (const p of pts) page.drawCircle({ x: p.x, y: p.y, size: 2.2, color: colorOf(si, s.color) });
    });
  }
  page.drawLine({ start: { x: px0, y: yv(0) }, end: { x: px1, y: yv(0) }, thickness: 0.8, color: rgb(0.6, 0.6, 0.6) });
}
const niceStep = (raw: number) => { const p = 10 ** Math.floor(Math.log10(raw || 1)), m = raw / p; return (m <= 1 ? 1 : m <= 2 ? 2 : m <= 5 ? 5 : 10) * p; };
