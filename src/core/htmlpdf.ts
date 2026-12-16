import { PDFDocument, rgb, StandardFonts, type PDFFont, type PDFImage, type PDFPage } from 'pdf-lib';
import { canEncode, textImage } from './text';

type Style = { b?: boolean; i?: boolean; mono?: boolean; link?: boolean; u?: boolean; size?: number };
type Word = { t: string; s: Style; w: number; glue?: boolean; img?: { png: Uint8Array; w: number; h: number } };
type Line = { words: Word[]; w: number; size: number; gap: number };

export type HtmlPdfOpts = { page: 'a4' | 'letter'; landscape?: boolean; margin?: number; serif?: boolean; baseSize?: number };
const SIZES: Record<string, [number, number]> = { a4: [595.28, 841.89], letter: [612, 792] };

const BLOCK = new Set(['P', 'DIV', 'H1', 'H2', 'H3', 'H4', 'H5', 'H6', 'UL', 'OL', 'LI', 'TABLE', 'PRE', 'BLOCKQUOTE', 'HR', 'IMG', 'SECTION', 'ARTICLE', 'HEADER', 'FOOTER', 'MAIN', 'FIGURE', 'BODY', 'TR']);
const HSIZE: Record<string, number> = { H1: 2, H2: 1.5, H3: 1.25, H4: 1.1, H5: 1, H6: 0.9 };

export async function htmlToPdf(html: string, opt: HtmlPdfOpts): Promise<Uint8Array> {
  const doc = new DOMParser().parseFromString(html, 'text/html');
  const out = await PDFDocument.create();
  const base = opt.baseSize ?? 11;
  const fam = opt.serif ? { r: StandardFonts.TimesRoman, b: StandardFonts.TimesRomanBold, i: StandardFonts.TimesRomanItalic, bi: StandardFonts.TimesRomanBoldItalic } : { r: StandardFonts.Helvetica, b: StandardFonts.HelveticaBold, i: StandardFonts.HelveticaOblique, bi: StandardFonts.HelveticaBoldOblique };
  const F = { r: await out.embedFont(fam.r), b: await out.embedFont(fam.b), i: await out.embedFont(fam.i), bi: await out.embedFont(fam.bi), m: await out.embedFont(StandardFonts.Courier) };
  const fontOf = (s: Style): PDFFont => (s.mono ? F.m : s.b && s.i ? F.bi : s.b ? F.b : s.i ? F.i : F.r);
  let [pw, ph] = SIZES[opt.page];
  if (opt.landscape) [pw, ph] = [ph, pw];
  const M = opt.margin ?? 54;
  let page: PDFPage = out.addPage([pw, ph]);
  let y = ph - M;
  const newPage = () => { page = out.addPage([pw, ph]); y = ph - M; };
  const need = (h: number) => { if (y - h < M) newPage(); };

  const measure = async (t: string, s: Style, size: number): Promise<Word> => {
    const f = fontOf(s);
    if (canEncode(f, t)) return { t, s, w: f.widthOfTextAtSize(t, size) };
    const img = await textImage(t, size, '#000000', !!s.b, !!s.i);
    return { t, s, w: img.w, img };
  };

  async function layout(runs: { t: string; s: Style }[], width: number, size: number): Promise<Line[]> {
    const lines: Line[] = [];
    let cur: Line = { words: [], w: 0, size, gap: 0 };
    const push = () => { if (cur.words.length) lines.push(cur); cur = { words: [], w: 0, size, gap: 0 }; };
    let space = false; // whitespace seen since the last word
    for (const r of runs) {
      if (r.t === '\n') { push(); continue; }
      const rs = r.s.size ?? size;
      for (const tok of r.t.split(/(\s+)/)) {
        if (!tok) continue;
        if (/^\s+$/.test(tok)) { space = true; if (cur.words.length) cur.gap = fontOf(r.s).widthOfTextAtSize(' ', rs); continue; }
        const place = (word: Word) => {
          const glue = cur.words.length > 0 && !space;
          const sp = cur.words.length && !glue ? fontOf(r.s).widthOfTextAtSize(' ', rs) : 0;
          if (cur.words.length && cur.w + sp + word.w > width) { push(); }
          const first = cur.words.length === 0;
          word.glue = !first && glue;
          cur.words.push(word); cur.w += (first || word.glue ? 0 : sp) + word.w; cur.gap = 0;
          cur.size = Math.max(cur.size, rs);
          space = false;
        };
        let rest = tok;
        while (rest) {
          const word = await measure(rest, r.s, rs);
          if (word.w <= width || word.img || rest.length < 2) { place(word); break; }
          let n = rest.length - 1;
          while (n > 1 && (await measure(rest.slice(0, n), r.s, rs)).w > width) n--;
          if (cur.words.length) push();
          place(await measure(rest.slice(0, n), r.s, rs)); push();
          rest = rest.slice(n);
        }
      }
    }
    push();
    return lines;
  }

  async function drawPara(runs: { t: string; s: Style }[], x: number, width: number, size: number, after = size * 0.6, bullet?: string) {
    const lines = await layout(runs, width, size);
    let first = true;
    for (const ln of lines) {
      const lh = ln.size * 1.3;
      need(lh);
      y -= lh;
      if (first && bullet) { page.drawText(bullet, { x: x - Math.max(14, size * 1.2), y: y + lh * 0.22, size, font: F.r, color: rgb(0, 0, 0) }); }
      first = false;
      let cx = x;
      for (let wi = 0; wi < ln.words.length; wi++) {
        const w = ln.words[wi];
        if (wi > 0 && !w.glue) cx += fontOf(w.s).widthOfTextAtSize(' ', size);
        if (w.img) {
          const im = await out.embedPng(w.img.png);
          page.drawImage(im, { x: cx, y: y - lh * 0.12, width: w.img.w, height: w.img.h });
        } else {
          const f = fontOf(w.s);
          const sz = w.s.size ?? size;
          page.drawText(w.t, { x: cx, y: y + lh * 0.22, size: sz, font: f, color: w.s.link ? rgb(0.1, 0.3, 0.7) : rgb(0, 0, 0) });
          if (w.s.link || w.s.u) page.drawLine({ start: { x: cx, y: y + lh * 0.17 }, end: { x: cx + w.w, y: y + lh * 0.17 }, thickness: 0.5, color: w.s.link ? rgb(0.1, 0.3, 0.7) : rgb(0, 0, 0) });
        }
        cx += w.w;
      }
    }
    if (lines.length) y -= after;
  }

  const inline = (n: Node, s: Style, acc: { t: string; s: Style }[], pre = false) => {
    if (n.nodeType === 3) {
      const t = (n.textContent ?? '');
      acc.push({ t: pre ? t : t.replace(/\s+/g, ' '), s });
      return;
    }
    if (n.nodeType !== 1) return;
    const e = n as HTMLElement;
    const tag = e.tagName;
    if (['SCRIPT', 'STYLE', 'HEAD', 'TITLE', 'NOSCRIPT', 'SVG', 'IFRAME'].includes(tag)) return;
    if (tag === 'BR') { acc.push({ t: '\n', s }); return; }
    const ns: Style = { ...s };
    if (tag === 'B' || tag === 'STRONG' || /^H[1-6]$/.test(tag) || tag === 'TH') ns.b = true;
    if (tag === 'I' || tag === 'EM' || tag === 'CITE') ns.i = true;
    if (tag === 'CODE' || tag === 'PRE' || tag === 'KBD') ns.mono = true;
    if (tag === 'A') ns.link = true;
    if (tag === 'U' || tag === 'INS') ns.u = true;
    const fw = e.style?.fontWeight;
    if (fw === 'bold' || (+fw >= 600)) ns.b = true;
    if (e.style?.fontStyle === 'italic') ns.i = true;
    for (const c of Array.from(e.childNodes)) inline(c, ns, acc, pre);
  };

  const hasBlock = (e: Element): boolean => Array.from(e.children).some((c) => BLOCK.has(c.tagName) || hasBlock(c));

  async function embedImg(src: string): Promise<{ im: PDFImage; w: number; h: number } | null> {
    if (!src.startsWith('data:') && !src.startsWith('blob:')) return null;
    try {
      const blob = await (await fetch(src)).blob();
      const bmp = await createImageBitmap(blob);
      const c = document.createElement('canvas');
      c.width = bmp.width; c.height = bmp.height;
      c.getContext('2d')!.drawImage(bmp, 0, 0);
      const b: Blob = await new Promise((r) => c.toBlob((x) => r(x!), 'image/png'));
      const im = await out.embedPng(new Uint8Array(await b.arrayBuffer()));
      return { im, w: bmp.width, h: bmp.height };
    } catch { return null; }
  }

  async function block(e: Element, x: number, width: number, listDepth = 0): Promise<void> {
    const tag = e.tagName;
    if (['SCRIPT', 'STYLE', 'HEAD', 'NOSCRIPT', 'TITLE'].includes(tag)) return;
    if (HSIZE[tag]) {
      const acc: { t: string; s: Style }[] = [];
      inline(e, {}, acc);
      y -= base * 0.4;
      await drawPara(acc, x, width, base * HSIZE[tag], base * 0.5);
      return;
    }
    if (tag === 'HR') { need(10); y -= 5; page.drawLine({ start: { x, y }, end: { x: x + width, y }, thickness: 0.7, color: rgb(0.6, 0.6, 0.6) }); y -= 8; return; }
    if (tag === 'IMG') {
      const r = await embedImg((e as HTMLImageElement).getAttribute('src') ?? '');
      if (!r) return;
      const sc = Math.min(1, width / r.w, (ph - 2 * M) / r.h);
      need(r.h * sc);
      page.drawImage(r.im, { x, y: y - r.h * sc, width: r.w * sc, height: r.h * sc });
      y -= r.h * sc + base * 0.6;
      return;
    }
    if (tag === 'UL' || tag === 'OL') {
      let n = 1;
      for (const li of Array.from(e.children)) {
        if (li.tagName !== 'LI') continue;
        const bullet = tag === 'OL' ? `${n++}.` : '\u2022';
        await listItem(li, x + 18, width - 18, bullet, listDepth);
      }
      y -= base * 0.3;
      return;
    }
    if (tag === 'TABLE') { await table(e as HTMLTableElement, x, width); return; }
    if (tag === 'PRE') {
      const acc: { t: string; s: Style }[] = [];
      inline(e, {}, acc, true);
      const text = acc.map((a) => a.t).join('');
      for (const raw of text.split('\n')) {
        const ls = await layout([{ t: raw.replace(/\t/g, '    ') || ' ', s: { mono: true } }], width, base * 0.9);
        for (const ln of ls) { need(base * 1.2); y -= base * 1.2; page.drawText(ln.words.map((w) => w.t).join(' '), { x, y: y + 2, size: base * 0.9, font: F.m }); }
        if (!ls.length) y -= base * 1.2;
      }
      y -= base * 0.6;
      return;
    }
    if (tag === 'BLOCKQUOTE') { const y0 = y; await children(e, x + 16, width - 16, listDepth); page.drawLine({ start: { x: x + 6, y: y0 }, end: { x: x + 6, y }, thickness: 2, color: rgb(0.7, 0.7, 0.7) }); return; }
    if (hasBlock(e)) { await children(e, x, width, listDepth); return; }
    const acc: { t: string; s: Style }[] = [];
    inline(e, {}, acc);
    if (acc.some((a) => a.t.trim())) await drawPara(acc, x, width, base);
  }

  async function listItem(li: Element, x: number, width: number, bullet: string, depth: number) {
    const acc: { t: string; s: Style }[] = [];
    const nested: Element[] = [];
    for (const c of Array.from(li.childNodes)) {
      if (c.nodeType === 1 && (['UL', 'OL'].includes((c as Element).tagName))) nested.push(c as Element);
      else inline(c, {}, acc);
    }
    await drawPara(acc.length ? acc : [{ t: ' ', s: {} }], x, width, base, base * 0.25, bullet);
    for (const n of nested) await block(n, x, width, depth + 1);
  }

  async function table(t: HTMLTableElement, x: number, width: number) {
    const rows = Array.from(t.querySelectorAll('tr')).filter((r) => r.closest('table') === t);
    const cols = Math.max(1, ...rows.map((r) => r.cells.length));
    const maxLen: number[] = Array(cols).fill(4);
    rows.forEach((r) => Array.from(r.cells).forEach((c, i) => { maxLen[i] = Math.min(60, Math.max(maxLen[i], (c.textContent ?? '').trim().length)); }));
    const tot = maxLen.reduce((a, b) => a + b, 0);
    const widths = maxLen.map((l) => Math.max(36, (l / tot) * width));
    const sc = width / widths.reduce((a, b) => a + b, 0);
    const cw = widths.map((w) => w * sc);
    const pad = 4, size = base * 0.9;
    for (const r of rows) {
      const cells = Array.from(r.cells);
      const laid: Line[][] = [];
      for (let i = 0; i < cells.length; i++) {
        const acc: { t: string; s: Style }[] = [];
        inline(cells[i], cells[i].tagName === 'TH' ? { b: true } : {}, acc);
        laid.push(await layout(acc, cw[i] - 2 * pad, size));
      }
      const lh = size * 1.3;
      const h = Math.max(1, ...laid.map((l) => l.length)) * lh + 2 * pad;
      need(h);
      let cx = x;
      for (let i = 0; i < cells.length; i++) {
        page.drawRectangle({ x: cx, y: y - h, width: cw[i], height: h, borderColor: rgb(0.7, 0.7, 0.7), borderWidth: 0.6, color: cells[i].tagName === 'TH' ? rgb(0.94, 0.95, 0.97) : undefined });
        let ty = y - pad;
        for (const ln of laid[i]) {
          ty -= lh;
          let wx = cx + pad;
          for (let wi = 0; wi < ln.words.length; wi++) {
            const w = ln.words[wi];
            if (wi > 0 && !w.glue) wx += fontOf(w.s).widthOfTextAtSize(' ', size);
            if (w.img) page.drawImage(await out.embedPng(w.img.png), { x: wx, y: ty, width: w.img.w, height: w.img.h });
            else page.drawText(w.t, { x: wx, y: ty + lh * 0.22, size, font: fontOf(w.s), color: rgb(0, 0, 0) });
            wx += w.w;
          }
        }
        cx += cw[i];
      }
      y -= h;
    }
    y -= base * 0.8;
  }

  async function children(e: Element, x: number, width: number, depth: number) {
    let pending: { t: string; s: Style }[] = [];
    const flush = async () => { if (pending.some((a) => a.t.trim())) await drawPara(pending, x, width, base); pending = []; };
    for (const c of Array.from(e.childNodes)) {
      if (c.nodeType === 1 && (BLOCK.has((c as Element).tagName) || hasBlock(c as Element))) { await flush(); await block(c as Element, x, width, depth); }
      else inline(c, {}, pending);
    }
    await flush();
  }

  await children(doc.body, M, pw - 2 * M, 0);
  return out.save();
}
