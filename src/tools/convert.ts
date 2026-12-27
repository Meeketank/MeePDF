import { PDFDocument } from 'pdf-lib';
import { allText, baseName, bytesOf, canvasBlob, cellsOf, isRow, loadPdfjs, openPdf, pdfOut, renderPage, type Out, type PageText } from '../core/pdf';
import { htmlToPdf } from '../core/htmlpdf';
import { domToPdf } from '../core/domtopdf';
import { xlsxToPdf } from '../core/xlsxpdf';
import { docxToPdf } from '../core/docxpdf';
import { faceName, layoutDocument, placedImages } from '../core/pdfdocx';
import { customSets, embedOpenFont, metrics, ttfFor } from '../core/fonts';
import { readPptx, readXlsx, writeDocx, writeDocxLayout, writePptx, writeXlsx, type DocPara, type SlideSpec } from '../core/ooxml';
import { canEncode, textImage } from '../core/text';
import { ocrCanvas } from '../core/ocr';
import { StandardFonts, rgb, type PDFFont } from 'pdf-lib';
import { num, str, type Tool } from './types';

const PDF = '.pdf,application/pdf';
const jpgBytes = async (c: HTMLCanvasElement, q = 0.85) => new Uint8Array(await (await canvasBlob(c, 'image/jpeg', q)).arrayBuffer());

/* ------------------------------- JPG to PDF ------------------------------- */
export const jpgToPdf: Tool = {
  id: 'jpg2pdf', name: 'JPG to PDF', cat: 'to', multi: true, sortFiles: true, accept: 'image/*,.jpg,.jpeg,.png,.webp,.gif,.bmp,.avif', step: true,
  desc: 'Convert JPG images to PDF in seconds. Easily adjust orientation and margins.',
  glyph: '<circle cx="9.5" cy="10" r="1.3"/><path d="M7 17l3.5-4 2.5 2.5 2-2 2 3.5"/>',
  opts: [
    { id: 'size', label: 'Page size', type: 'select', def: 'fit', choices: [['fit', 'Same as the image'], ['a4', 'A4'], ['letter', 'US Letter']] },
    { id: 'orient', label: 'Orientation', type: 'select', def: 'auto', choices: [['auto', 'Automatic'], ['p', 'Portrait'], ['l', 'Landscape']], showIf: (o) => o.size !== 'fit' },
    { id: 'margin', label: 'Margin', type: 'select', def: '0', choices: [['0', 'None'], ['20', 'Small'], ['50', 'Big']] },
    { id: 'merge', label: 'Merge all images into one PDF', type: 'check', def: true },
  ],
  run: async (files, o, ctx) => {
    const sizes: Record<string, [number, number]> = { a4: [595.28, 841.89], letter: [612, 792] };
    const mk = async (fs: File[]) => {
      const d = await PDFDocument.create();
      for (const f of fs) {
        const bmp = await createImageBitmap(f, { imageOrientation: 'from-image' }).catch(() => { throw new Error(`${f.name} is not an image the browser can read.`); });
        const c = document.createElement('canvas');
        c.width = bmp.width; c.height = bmp.height;
        const g = c.getContext('2d')!;
        const png = f.type === 'image/png' || f.type === 'image/gif' || f.type === 'image/webp';
        if (!png) { g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height); }
        g.drawImage(bmp, 0, 0);
        const img = png ? await d.embedPng(new Uint8Array(await (await canvasBlob(c, 'image/png')).arrayBuffer())) : await d.embedJpg(await jpgBytes(c, 0.95));
        const m = num(o.margin, 0);
        let [pw, ph] = o.size === 'fit' ? [img.width + 2 * m, img.height + 2 * m] : sizes[str(o.size, 'a4')];
        if (o.size !== 'fit') {
          const land = o.orient === 'l' || (o.orient === 'auto' && img.width > img.height);
          if (land !== pw > ph) [pw, ph] = [ph, pw];
        }
        const page = d.addPage([pw, ph]);
        const sc = Math.min((pw - 2 * m) / img.width, (ph - 2 * m) / img.height);
        const w = img.width * sc, h = img.height * sc;
        page.drawImage(img, { x: (pw - w) / 2, y: (ph - h) / 2, width: w, height: h });
      }
      return d.save();
    };
    if (o.merge) { ctx.progress(0.3); return [pdfOut('images.pdf', await mk(files))]; }
    const outs: Out[] = [];
    for (const f of files) outs.push(pdfOut(`${baseName(f.name)}.pdf`, await mk([f])));
    return outs;
  },
};

/* ------------------------------- PDF to JPG ------------------------------- */
async function pageImages(doc: Awaited<ReturnType<typeof openPdf>>, n: number): Promise<HTMLCanvasElement[]> {
  const page = await doc.getPage(n);
  const ops = await page.getOperatorList();
  const pdfjs = await loadPdfjs();
  const found: HTMLCanvasElement[] = [];
  for (let i = 0; i < ops.fnArray.length; i++) {
    const fn = ops.fnArray[i];
    if (fn !== pdfjs.OPS.paintImageXObject && fn !== pdfjs.OPS.paintInlineImageXObject) continue;
    const arg = ops.argsArray[i][0];
    const obj: { width: number; height: number; data?: Uint8ClampedArray; kind?: number; bitmap?: ImageBitmap } | null = typeof arg === 'string'
      ? await new Promise((res) => { (arg.startsWith('g_') ? page.commonObjs : page.objs).get(arg, res); })
      : arg;
    if (!obj || obj.width < 24 || obj.height < 24) continue;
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
    found.push(c);
  }
  return found;
}

export const pdfToJpg: Tool = {
  id: 'pdf2jpg', name: 'PDF to JPG', cat: 'from', perFile: true, accept: PDF, step: true,
  desc: 'Convert each PDF page into a JPG or extract all images contained in a PDF.',
  glyph: '<circle cx="9.5" cy="10" r="1.3"/><path d="M7 17l3.5-4 2.5 2.5 2-2 2 3.5"/>',
  opts: [
    { id: 'mode', label: 'Mode', type: 'select', def: 'pages', choices: [['pages', 'Convert every page'], ['images', 'Extract the images inside']] },
    { id: 'fmt', label: 'Format', type: 'select', def: 'jpg', choices: [['jpg', 'JPG'], ['png', 'PNG']] },
    { id: 'dpi', label: 'Quality', type: 'select', def: '150', choices: [['72', 'Normal (72 dpi)'], ['150', 'High (150 dpi)'], ['300', 'Best (300 dpi)']], showIf: (o) => o.mode === 'pages' },
  ],
  run: async (files, o, ctx) => {
    const doc = await openPdf(await bytesOf(files[0]));
    const name = baseName(files[0].name);
    const outs: Out[] = [];
    const png = o.fmt === 'png';
    const enc = async (c: HTMLCanvasElement) => new Uint8Array(await (await canvasBlob(c, png ? 'image/png' : 'image/jpeg', 0.92)).arrayBuffer());
    for (let i = 1; i <= doc.numPages; i++) {
      ctx.progress((i - 1) / doc.numPages, `Page ${i} of ${doc.numPages}`);
      if (o.mode === 'images') {
        const imgs = await pageImages(doc, i);
        for (let k = 0; k < imgs.length; k++) outs.push({ name: `${name}-p${i}-img${k + 1}.${png ? 'png' : 'jpg'}`, data: await enc(imgs[k]), mime: png ? 'image/png' : 'image/jpeg' });
      } else {
        const c = await renderPage(doc, i, num(o.dpi, 150) / 72);
        outs.push({ name: `${name}-${String(i).padStart(String(doc.numPages).length, '0')}.${png ? 'png' : 'jpg'}`, data: await enc(c), mime: png ? 'image/png' : 'image/jpeg' });
      }
    }
    if (!outs.length) throw new Error('No pictures were found inside this PDF.');
    return outs;
  },
};

/* --------------------------- structure from text --------------------------- */
type Block = { kind: 'h1' | 'h2' | 'h3' | 'p' | 'li' | 'row'; text: string; page: number; size: number; cells?: string[] };
export function blocksFromPages(pages: PageText[]): Block[] {
  const sizes: number[] = [];
  for (const p of pages) for (const l of p.lines) for (let i = 0; i < l.text.length; i++) sizes.push(l.size);
  sizes.sort((a, b) => a - b);
  const body = sizes[Math.floor(sizes.length / 2)] || 11;
  const out: Block[] = [];
  pages.forEach((p, pi) => {
    let prev: { y: number; size: number } | null = null;
    for (const l of p.lines) {
      const r = l.size / body;
      if (isRow(l)) { out.push({ kind: 'row', text: l.text, page: pi, size: l.size, cells: cellsOf(l) }); prev = { y: l.y, size: l.size }; continue; }
      const kind: Block['kind'] = r > 1.6 ? 'h1' : r > 1.3 ? 'h2' : r > 1.12 || (l.bold && l.text.length < 70 && r >= 1) ? 'h3' : /^([\u2022\u25cf\u25aa\-*\u2013]|\d+[.)])\s+/.test(l.text) ? 'li' : 'p';
      const last = out[out.length - 1];
      const joins = kind === 'p' && last && last.kind === 'p' && last.page === pi && prev && l.y - prev.y < prev.size * 1.8;
      if (joins) last.text += (last.text.endsWith('-') ? '' : ' ') + l.text;
      else out.push({ kind, text: kind === 'li' ? l.text.replace(/^([\u2022\u25cf\u25aa\-*\u2013])\s+/, '') : l.text, page: pi, size: l.size });
      prev = { y: l.y, size: l.size };
    }
  });
  return out;
}

export const pdfToMarkdown: Tool = {
  id: 'pdf2md', name: 'PDF to Markdown', cat: 'from', perFile: true, accept: PDF, step: true,
  desc: 'Turn PDFs into Markdown files. Headings, lists and links are kept.',
  glyph: '<path d="M7 15V9l2.5 3L12 9v6M15 9v6m0 0l-1.5-1.5M15 15l1.5-1.5"/>',
  partial: 'Headings and lists are detected from font sizes, so unusual layouts can need a quick tidy. Tables are rebuilt only when columns are clearly spaced.',
  opts: [{ id: 'sep', label: 'Mark page breaks', type: 'check', def: true }],
  run: async (files, o, ctx) => {
    const doc = await openPdf(await bytesOf(files[0]));
    const pages = await allText(doc, (n) => ctx.progress(n / doc.numPages));
    // links: wrap the text items inside each link rectangle
    for (let i = 1; i <= doc.numPages; i++) {
      const page = await doc.getPage(i);
      const vp = page.getViewport({ scale: 1 });
      for (const a of await page.getAnnotations()) {
        if (a.subtype !== 'Link' || !a.url) continue;
        const [x0, y0, x1, y1] = a.rect as number[];
        const top = vp.height - y1, bot = vp.height - y0;
        for (const l of pages[i - 1].lines) {
          if (l.y < top - 2 || l.y > bot + 4) continue;
          const hit = l.items.filter((it) => it.x + it.w / 2 >= x0 - 1 && it.x + it.w / 2 <= x1 + 1);
          if (!hit.length) continue;
          const t = hit.map((h) => h.str).join('').trim();
          if (t && l.text.includes(t)) l.text = l.text.replace(t, `[${t}](${a.url})`);
        }
      }
    }
    const blocks = blocksFromPages(pages);
    let md = '';
    let page = 0;
    for (let bi = 0; bi < blocks.length; bi++) {
      const b = blocks[bi];
      if (o.sep && b.page !== page) { md += '\n---\n\n'; page = b.page; }
      if (b.kind === 'row') {
        const first = blocks[bi - 1]?.kind !== 'row' || blocks[bi - 1].page !== b.page;
        const cols = b.cells!.length;
        md += `| ${b.cells!.join(' | ')} |\n`;
        if (first) md += `|${' --- |'.repeat(cols)}\n`;
        if (blocks[bi + 1]?.kind !== 'row' || blocks[bi + 1].page !== b.page) md += '\n';
        continue;
      }
      md += (b.kind === 'h1' ? '# ' : b.kind === 'h2' ? '## ' : b.kind === 'h3' ? '### ' : b.kind === 'li' ? '- ' : '') + b.text.replace(/^(\d+[.)])\s+/, b.kind === 'li' ? '' : '$1 ') + (b.kind === 'li' ? (blocks[bi + 1]?.kind === 'li' ? '\n' : '\n\n') : '\n\n');
    }
    return [{ name: `${baseName(files[0].name)}.md`, data: new TextEncoder().encode(md.trim() + '\n'), mime: 'text/markdown' }];
  },
};

/* ------------------------------- PDF to Word ------------------------------- */
export const pdfToWord: Tool = {
  id: 'pdf2word', name: 'PDF to Word', cat: 'from', perFile: true, accept: PDF, step: true,
  desc: 'Convert your PDF into an editable DOCX document.',
  glyph: '<path d="M8 9l1.5 6L12 10l2.5 5L16 9"/>',
  partial: 'Keeps the page size, margins, alignment, indents, spacing, bold and italic, pictures, headers, footers and page numbers. Keeps text colours, real font names, two-column text, table fills and pictures where they sit. Drawn lines, shapes and charts made of vectors are not rebuilt, text that wraps around a picture is kept above or below it, and fonts that are not installed on your computer fall back to a similar one. Pages that are only scans are read with OCR, which gives plain paragraphs.',
  opts: [
    { id: 'scan', label: 'Pages without text', type: 'select', def: 'ocr', choices: [['ocr', 'Read them with OCR (English)'], ['img', 'Keep them as pictures'], ['skip', 'Skip them']] },
    { id: 'pb', label: 'Keep each PDF page on its own Word page', type: 'check', def: true },
  ],
  run: async (files, o, ctx) => {
    const doc = await openPdf(await bytesOf(files[0]));
    const paras: DocPara[] = [];
    const pages = await allText(doc, undefined, true);
    const scanned = pages.map((p) => !p.lines.length);
    // Any document with at least one text page keeps its layout; pages without text keep their pictures (or a picture of the page).
    if (!scanned.every(Boolean)) {
      const imgs: Awaited<ReturnType<typeof placedImages>>[] = [];
      for (let i = 0; i < doc.numPages; i++) {
        ctx.progress(i / doc.numPages * 0.8, `Page ${i + 1} of ${doc.numPages}`);
        if (scanned[i] && o.scan === 'img') { const c = await renderPage(doc, i + 1, 2); imgs.push([{ x: 0, top: 0, w: pages[i].width, h: pages[i].height, canvas: c }]); }
        else if (scanned[i] && o.scan === 'skip') imgs.push([]);
        else {
          const found = await placedImages(doc, i + 1);
          // A page with neither text nor pictures (drawings only) is kept as a picture so nothing is lost.
          if (scanned[i] && !found.length) { const c = await renderPage(doc, i + 1, 2); imgs.push([{ x: 0, top: 0, w: pages[i].width, h: pages[i].height, canvas: c }]); }
          else imgs.push(found);
        }
      }
      const lay = layoutDocument(pages, imgs, !!o.pb);
      for (const p of lay.paras as (typeof lay.paras[number] & { _c?: HTMLCanvasElement })[]) {
        if (p.image && p._c) p.image.data = new Uint8Array(await (await canvasBlob(p._c, p.image.ext === 'png' ? 'image/png' : 'image/jpeg', 0.9)).arrayBuffer());
      }
      ctx.progress(0.95, 'Writing the Word file');
      return [{ name: `${baseName(files[0].name)}.docx`, data: await writeDocxLayout(lay.paras.filter((p) => !p.image || p.image.data.length), { ...lay.doc, getFont: ttfFor }), mime: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' }];
    }
    const blocks = blocksFromPages(pages);
    for (let i = 0; i < doc.numPages; i++) {
      ctx.progress(i / doc.numPages, `Page ${i + 1} of ${doc.numPages}`);
      const mine = blocks.filter((b) => b.page === i);
      let first = true;
      const pb = !!o.pb && i > 0;
      if (!mine.length && o.scan !== 'skip') {
        const c = await renderPage(doc, i + 1, 2);
        if (o.scan === 'ocr') {
          const r = await ocrCanvas(c, 'eng', (p) => ctx.progress((i + p) / doc.numPages, `Reading page ${i + 1}`));
          r.text.split(/\n{2,}/).map((t) => t.replace(/\n/g, ' ').trim()).filter(Boolean).forEach((t, k) => paras.push({ text: t, pageBreak: pb && k === 0 }));
        } else {
          const w = 450;
          paras.push({ text: '', pageBreak: pb, image: { data: await jpgBytes(c, 0.8), w, h: w * c.height / c.width } });
        }
        continue;
      }
      for (let bi = 0; bi < mine.length; bi++) {
        const b = mine[bi];
        if (b.kind === 'row') {
          if (mine[bi - 1]?.kind === 'row') continue;
          const rows: string[][] = [];
          for (let k = bi; mine[k]?.kind === 'row'; k++) rows.push(mine[k].cells!);
          const w = Math.max(...rows.map((r) => r.length));
          paras.push({ text: '', table: rows.map((r) => Array.from({ length: w }, (_, c) => r[c] ?? '')), pageBreak: pb && first });
          first = false;
          continue;
        }
        const sz = b.kind === 'h1' ? 20 : b.kind === 'h2' ? 16 : b.kind === 'h3' ? 13 : 11;
        paras.push({ text: (b.kind === 'li' ? '\u2022 ' : '') + b.text, size: sz, bold: b.kind.startsWith('h'), pageBreak: pb && first });
        first = false;
      }
    }
    if (!paras.length) throw new Error('No text was found in this PDF.');
    return [{ name: `${baseName(files[0].name)}.docx`, data: await writeDocx(paras), mime: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' }];
  },
};

/* ----------------------------- PDF to PowerPoint ----------------------------- */
export const pdfToPpt: Tool = {
  id: 'pdf2ppt', name: 'PDF to PowerPoint', cat: 'from', perFile: true, accept: PDF, step: true,
  desc: 'Turn your PDF files into PPTX slideshows.',
  glyph: '<path d="M10 16V8h3a2.2 2.2 0 0 1 0 4.4h-3"/>',
  partial: 'Editable mode places each line as a text box with its colour, font name, bold and italic, keeps pictures and the page background colour, and drops vector shapes. Picture mode keeps the look exactly but is not editable.',
  opts: [{ id: 'mode', label: 'Slides', type: 'select', def: 'text', choices: [['text', 'Editable text boxes'], ['img', 'Page pictures, exact look']] }],
  run: async (files, o, ctx) => {
    const doc = await openPdf(await bytesOf(files[0]));
    const slides: SlideSpec[] = [];
    for (let i = 1; i <= doc.numPages; i++) {
      ctx.progress((i - 1) / doc.numPages, `Slide ${i} of ${doc.numPages}`);
      const pg = await doc.getPage(i);
      const vp = pg.getViewport({ scale: 1 });
      const s: SlideSpec = { w: vp.width, h: vp.height, boxes: [] };
      if (o.mode === 'img') s.boxes.push({ x: 0, y: 0, w: vp.width, h: vp.height, image: { data: await jpgBytes(await renderPage(doc, i, 2), 0.85), ext: 'jpg' } });
      else {
        const small = await renderPage(doc, i, 0.5);
        const px = small.getContext('2d')!.getImageData(2, 2, 1, 1).data;
        if (px[3] && (px[0] < 250 || px[1] < 250 || px[2] < 250)) s.bg = [px[0], px[1], px[2]].map((v) => v.toString(16).padStart(2, '0')).join('').toUpperCase();
        for (const im of await placedImages(doc, i)) {
          const alpha = (() => { try { const g = im.canvas.getContext('2d')!.getImageData(0, 0, Math.min(im.canvas.width, 64), Math.min(im.canvas.height, 64)).data; for (let q = 3; q < g.length; q += 4) if (g[q] < 255) return true; } catch { /* unreadable */ } return false; })();
          s.boxes.push({ x: im.x, y: im.top, w: im.w, h: im.h, image: alpha ? { data: new Uint8Array(await (await canvasBlob(im.canvas, 'image/png')).arrayBuffer()), ext: 'png' } : { data: await jpgBytes(im.canvas, 0.92), ext: 'jpg' } });
        }
        const t = await (await import('../core/pdf')).pageText(doc, i, true);
        for (const l of t.lines) { const it = l.items[0]; s.boxes.push({ x: l.x, y: l.y - l.size, w: Math.max(l.w * 1.15, 20), h: l.size * 1.4, text: l.text, size: Math.max(6, Math.round(l.size)), bold: l.bold, italic: !!it?.italic, color: it?.color && it.color !== '000000' ? it.color : undefined, face: faceName(it?.face) }); }
      }
      slides.push(s);
    }
    return [{ name: `${baseName(files[0].name)}.pptx`, data: await writePptx(slides), mime: 'application/vnd.openxmlformats-officedocument.presentationml.presentation' }];
  },
};

/* ------------------------------- PDF to Excel ------------------------------- */
export const pdfToExcel: Tool = {
  id: 'pdf2excel', name: 'PDF to Excel', cat: 'from', perFile: true, accept: PDF, step: true,
  desc: 'Pull data straight from PDFs into Excel spreadsheets.',
  glyph: '<path d="M9 8l6 8M15 8l-6 8"/>',
  partial: 'Cells are found by how text lines up on the page. Clean digital tables convert well. Scans need OCR first, and merged cells are not recreated.',
  opts: [{ id: 'sheets', label: 'Sheets', type: 'select', def: 'page', choices: [['page', 'One sheet per page'], ['one', 'Everything on one sheet']] }],
  run: async (files, o, ctx) => {
    const doc = await openPdf(await bytesOf(files[0]));
    const pages = await allText(doc, (n) => ctx.progress(n / doc.numPages));
    const sheets = pages.map((p, i) => ({
      name: `Page ${i + 1}`,
      rows: p.lines.map((l) => {
        const cells = cellsOf(l);
        return cells.map((c) => { const t = String(c); return /^-?[\d,]+(\.\d+)?%?$/.test(t) && !/^0\d/.test(t) ? Number(t.replace(/[,%]/g, '')) : t; });
      }),
    }));
    if (!sheets.some((s) => s.rows.length)) throw new Error('No text was found in this PDF. Run OCR PDF first.');
    const final = o.sheets === 'one' ? [{ name: 'Sheet1', rows: sheets.flatMap((s) => s.rows) }] : sheets;
    return [{ name: `${baseName(files[0].name)}.xlsx`, data: await writeXlsx(final), mime: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }];
  },
};

/* --------------------------- Office / HTML to PDF --------------------------- */
const pageOpts = [
  { id: 'page', label: 'Page size', type: 'select' as const, def: 'a4', choices: [['a4', 'A4'], ['letter', 'US Letter']] as [string, string][] },
  { id: 'land', label: 'Landscape', type: 'check' as const, def: false },
];

export const wordToPdf: Tool = {
  id: 'word2pdf', name: 'Word to PDF', cat: 'to', multi: true, perFile: true, accept: '.docx', step: true,
  desc: 'Make DOCX files easy to read by converting them to PDF.',
  glyph: '<path d="M8 9l1.5 6L12 10l2.5 5L16 9"/>',
  partial: 'Handles .docx only (not the old .doc). Page size, margins, headers, footers, page numbers, spacing, alignment, lists, tables and pictures follow the document. Fonts are swapped for the closest built-in PDF font, and columns, text boxes and floating pictures are not reproduced.',
  opts: [
    { id: 'page', label: 'Page size', type: 'select', def: 'doc', choices: [['doc', 'Same as the document'], ['a4', 'A4'], ['letter', 'US Letter']] },
    { id: 'land', label: 'Landscape', type: 'check', def: false },
    { id: 'serif', label: 'Use a serif font when the document font is unknown', type: 'check', def: false },
  ],
  run: async (files, o) => {
    const data = await bytesOf(files[0]);
    const name = `${baseName(files[0].name)}.pdf`;
    try {
      return [pdfOut(name, await docxToPdf(data, { page: o.page as 'doc', landscape: !!o.land, serif: !!o.serif }))];
    } catch (e) {
      if (/too large once unpacked/.test((e as Error).message)) throw e;
      if (!/not a Word|could not be read/.test((e as Error).message) && !/zip|central directory/i.test((e as Error).message)) console.warn('layout engine failed, using simple converter', e);
      let html: string;
      try { html = (await (await import('mammoth')).default.convertToHtml({ arrayBuffer: data.buffer.slice(data.byteOffset, data.byteOffset + data.byteLength) as ArrayBuffer })).value; } catch { throw new Error('This file could not be read as a Word .docx document.'); }
      return [pdfOut(name, await htmlToPdf(html, { page: o.page === 'doc' ? 'a4' : (o.page as 'a4'), landscape: !!o.land, serif: !!o.serif }))];
    }
  },
};

export const excelToPdf: Tool = {
  id: 'excel2pdf', name: 'Excel to PDF', cat: 'to', multi: true, perFile: true, accept: '.xlsx,.xlsm', step: true,
  desc: 'Make spreadsheets easy to read by converting them to PDF.',
  glyph: '<path d="M9 8l6 8M15 8l-6 8"/>',
  partial: 'Each sheet is drawn as a grid with its real column widths, row heights, fills, borders, fonts, colours, alignment, merged cells and number formats. Formulas show their last saved result. Charts, pictures, conditional formatting and date formats are not reproduced. Old .xls is not supported.',
  opts: [...pageOpts.map((p) => (p.id === 'land' ? { ...p, def: true } : p)), { id: 'fit', label: 'Shrink wide sheets to fit the page width', type: 'check', def: true }],
  run: async (files, o) => {
    const sheets = await readXlsx(await bytesOf(files[0]));
    const dims = o.page === 'letter' ? [612, 792] : [595.28, 841.89];
    const [pw, ph] = o.land ? [dims[1], dims[0]] : dims;
    return [pdfOut(`${baseName(files[0].name)}.pdf`, await xlsxToPdf(sheets, { w: pw, h: ph, fit: !!o.fit }))];
  },
};

export const pptToPdf: Tool = {
  id: 'ppt2pdf', name: 'PowerPoint to PDF', cat: 'to', multi: true, perFile: true, accept: '.pptx', step: true,
  desc: 'Make PPTX slideshows easy to view by converting them to PDF.',
  glyph: '<path d="M10 16V8h3a2.2 2.2 0 0 1 0 4.4h-3"/>',
  partial: 'Handles .pptx only. Text boxes, pictures and solid shapes are placed where they sit on the slide. Text keeps its colour, alignment, bold and italic, and the slide background colour is drawn. Fonts are matched to the closest bundled open font when yours is not one of them. Gradients, charts, SmartArt, bullets and animations are not drawn.',
  run: async (files, _o, ctx) => {
    const slides = await readPptx(await bytesOf(files[0]));
    if (!slides.length) throw new Error('No slides were found.');
    const d = await PDFDocument.create();
    const std = { r: await d.embedFont(StandardFonts.Helvetica), b: await d.embedFont(StandardFonts.HelveticaBold), i: await d.embedFont(StandardFonts.HelveticaOblique), bi: await d.embedFont(StandardFonts.HelveticaBoldOblique) };
    const cache = new Map<string, Awaited<ReturnType<typeof embedOpenFont>>>();
    const fontFor = async (face: string | undefined, b: boolean, i: boolean) => {
      const key = `${face}|${b}|${i}`;
      if (!cache.has(key)) cache.set(key, await embedOpenFont(d, face, b, i).catch(() => null));
      return cache.get(key) ?? (b ? (i ? std.bi : std.b) : i ? std.i : std.r);
    };
    const fits = (f: PDFFont, t: string) => { const set = customSets.get(f); return set ? [...t].every((c) => set.has(c.codePointAt(0)!)) : canEncode(f, t); };
    const hex = (c?: string) => { const n = parseInt(c ?? '000000', 16); return rgb((n >> 16) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255); };
    let k = 0;
    for (const s of slides) {
      ctx.progress(k++ / slides.length, `Slide ${k} of ${slides.length}`);
      const page = d.addPage([s.w, s.h]);
      if (s.bg) page.drawRectangle({ x: 0, y: 0, width: s.w, height: s.h, color: hex(s.bg) });
      for (const sh of s.shapes) {
        const y0 = s.h - sh.y - sh.h;
        if (sh.fill) page.drawRectangle({ x: sh.x, y: y0, width: sh.w, height: sh.h, color: hex(sh.fill) });
        if (sh.image) {
          try {
            const bytes = sh.image.ext === 'png' ? sh.image.data : sh.image.ext === 'jpg' || sh.image.ext === 'jpeg' ? sh.image.data : null;
            if (bytes) { const im = sh.image.ext === 'png' ? await d.embedPng(bytes) : await d.embedJpg(bytes); page.drawImage(im, { x: sh.x, y: y0, width: sh.w, height: sh.h }); }
          } catch { /* skip pictures the PDF writer cannot take */ }
        }
        let ty = s.h - sh.y;
        for (const p of sh.paras) {
          let size = p.size;
          const font = await fontFor(p.face, p.bold, !!p.italic);
          const lh = () => size * (metrics.get(font)?.lh ?? 1.2);
          const words = p.text.split(/\s+/);
          const lines: string[] = [];
          const wrap = () => { lines.length = 0; let cur = ''; for (const w of words) { const t = cur ? `${cur} ${w}` : w; if (!fits(font, t) || font.widthOfTextAtSize(t, size) <= sh.w || !cur) cur = t; else { lines.push(cur); cur = w; } } if (cur) lines.push(cur); };
          wrap();
          while (size > 6 && lines.length * lh() > Math.max(sh.h, size * 1.3) * 1.6) { size -= 1; wrap(); }
          for (const ln of lines) {
            ty -= lh();
            const w = fits(font, ln) ? font.widthOfTextAtSize(ln, size) : sh.w;
            const x = p.align === 'ctr' ? sh.x + (sh.w - w) / 2 : p.align === 'r' ? sh.x + sh.w - w : sh.x;
            const base = ty + (metrics.get(font)?.ds ?? 0.2) * size;
            if (fits(font, ln)) page.drawText(ln, { x, y: base, size, font, color: hex(p.color) });
            else { const im = await textImage(ln, size, '#' + (p.color ?? '000000'), p.bold, !!p.italic); page.drawImage(await d.embedPng(im.png), { x: p.align === 'ctr' ? sh.x + (sh.w - im.w) / 2 : sh.x, y: ty, width: im.w, height: im.h }); }
          }
        }
      }
    }
    return [pdfOut(`${baseName(files[0].name)}.pdf`, await d.save())];
  },
};

export const htmlToPdfTool: Tool = {
  id: 'html2pdf', name: 'HTML to PDF', cat: 'to', accept: '.html,.htm,text/html', multi: true, perFile: true,
  desc: 'Convert HTML pages to PDF. Upload a file or paste the HTML.',
  glyph: '<path d="M10 8l-3 4 3 4M14 8l3 4-3 4"/>',
  partial: 'Runs in your browser, so it cannot fetch other websites (they block it). Upload a saved page or paste the HTML. The browser lays the page out, so CSS colours, fonts, sizes, backgrounds, borders, tables, lists and embedded pictures are kept. Scripts, gradients, shadows, rounded corners and background pictures are not drawn.',
  opts: [
    { id: 'paste', label: 'Or paste HTML here (used when no file is added)', type: 'area', def: '' },
    ...pageOpts,
  ],
  run: async (files, o) => {
    const html = files[0] ? await files[0].text() : str(o.paste);
    if (!html.trim()) throw new Error('Add an HTML file or paste some HTML.');
    const dims = o.page === 'letter' ? [612, 792] : [595.28, 841.89];
    const [pw, ph] = o.land ? [dims[1], dims[0]] : dims;
    let data: Uint8Array;
    try { data = await domToPdf(html, { w: pw, h: ph, margin: 36 }); } catch (e) { console.warn('browser layout failed, using the simple layout', e); data = await htmlToPdf(html, { page: o.page as 'a4', landscape: !!o.land }); }
    return [pdfOut(`${files[0] ? baseName(files[0].name) : 'page'}.pdf`, data)];
  },
};

