import { PDFDocument, StandardFonts, degrees, rgb, type PDFFont, type PDFPage } from 'pdf-lib';
import { baseName, bytesOf, loadLib, parseRanges, pdfOut } from '../core/pdf';
import { canEncode, textImage } from '../core/text';
import { inView, viewOf } from '../core/view';
import { hexRgb, num, str, type Opt, type Tool } from './types';

export const FONT_CHOICES: [string, string][] = [['Helvetica', 'Sans (Helvetica)'], ['TimesRoman', 'Serif (Times)'], ['Courier', 'Mono (Courier)']];
export const fontName = (family: string, bold: boolean, italic: boolean): StandardFonts => {
  const f = family === 'TimesRoman' ? 'Times' : family;
  const key = f === 'Times'
    ? (bold && italic ? 'TimesRomanBoldItalic' : bold ? 'TimesRomanBold' : italic ? 'TimesRomanItalic' : 'TimesRoman')
    : (bold && italic ? `${f}BoldOblique` : bold ? `${f}Bold` : italic ? `${f}Oblique` : f);
  return (StandardFonts as Record<string, StandardFonts>)[key];
};

const POS: [string, string][] = [
  ['tl', 'Top left'], ['tc', 'Top center'], ['tr', 'Top right'],
  ['ml', 'Middle left'], ['mc', 'Center'], ['mr', 'Middle right'],
  ['bl', 'Bottom left'], ['bc', 'Bottom center'], ['br', 'Bottom right'],
];
const anchor = (pos: string, pw: number, ph: number, w: number, h: number, m: number) => {
  const col = pos[1], row = pos[0];
  const x = col === 'l' ? m : col === 'r' ? pw - w - m : (pw - w) / 2;
  const y = row === 't' ? ph - h - m : row === 'b' ? m : (ph - h) / 2;
  return { x, y };
};
/** Visible page size, taking the page rotation into account is left to the viewer: we draw in unrotated user space. */

export const pageNumbers: Tool = {
  id: 'pagenumbers', name: 'Page numbers', cat: 'edit', perFile: true, accept: '.pdf,application/pdf', step: true,
  desc: 'Add page numbers into PDFs with ease. Choose your positions, dimensions, typography.',
  glyph: '<path d="M10 9l2-1v8M9 16h6"/>',
  opts: [
    { id: 'pos', label: 'Position', type: 'select', def: 'bc', choices: POS },
    { id: 'fmt', label: 'Text', type: 'select', def: '{n}', choices: [['{n}', '1, 2, 3'], ['Page {n}', 'Page 1'], ['Page {n} of {total}', 'Page 1 of 10'], ['{n} / {total}', '1 / 10'], ['custom', 'Custom text']] },
    { id: 'custom', label: 'Custom text, use {n} and {total}', type: 'text', def: '- {n} -', showIf: (o) => o.fmt === 'custom' },
    { id: 'first', label: 'First number', type: 'number', def: 1 },
    { id: 'from', label: 'Start numbering on page', type: 'number', def: 1, min: 1 },
    { id: 'font', label: 'Font', type: 'select', def: 'Helvetica', choices: FONT_CHOICES },
    { id: 'size', label: 'Size', type: 'number', def: 11, min: 4, max: 72 },
    { id: 'color', label: 'Color', type: 'color', def: '#333333' },
    { id: 'margin', label: 'Margin from edge (pt)', type: 'number', def: 28, min: 0 },
  ],
  run: async (files, o) => {
    const d = await loadLib(await bytesOf(files[0]));
    const font = await d.embedFont(fontName(str(o.font, 'Helvetica'), false, false));
    const size = num(o.size, 11), [r, g, b] = hexRgb(str(o.color, '#333333'));
    const fmt = o.fmt === 'custom' ? str(o.custom, '{n}') : str(o.fmt, '{n}');
    if (!fmt.trim()) throw new Error('Enter the text for the page numbers.');
    const from = Math.max(1, num(o.from, 1));
    const first = Math.max(0, Math.floor(num(o.first, 1)));
    const pages = d.getPages();
    if (from > pages.length) throw new Error(`This PDF has ${pages.length} page${pages.length === 1 ? '' : 's'}, so numbering cannot start on page ${from}.`);
    for (let i = 0; i < pages.length; i++) {
      if (i + 1 < from) continue;
      const p = pages[i];
      const n = first + (i + 1 - from);
      const t = fmt.replace(/\{n\}/g, String(n)).replace(/\{total\}/g, String(pages.length - from + first));
      const margin = num(o.margin, 28);
      if (canEncode(font, t)) {
        const w = font.widthOfTextAtSize(t, size);
        inView(p, (width, height) => { const { x, y } = anchor(str(o.pos, 'bc'), width, height, w, size, margin); p.drawText(t, { x, y, size, font, color: rgb(r, g, b) }); });
      } else {
        const ti = await textImage(t, size, str(o.color, '#333333'), false, false);
        const img = await d.embedPng(ti.png);
        inView(p, (width, height) => { const { x, y } = anchor(str(o.pos, 'bc'), width, height, ti.w, ti.h, margin); p.drawImage(img, { x, y, width: ti.w, height: ti.h }); });
      }
    }
    return [pdfOut(`${baseName(files[0].name)}-numbered.pdf`, await d.save())];
  },
};

async function drawMark(d: PDFDocument, page: PDFPage, o: Record<string, unknown>, font: PDFFont, img: Awaited<ReturnType<PDFDocument['embedPng']>> | null, extra: { text: string; ti?: { png: Uint8Array; w: number; h: number }; tiImg?: Awaited<ReturnType<PDFDocument['embedPng']>> }) {
  const { width: pw, height: ph } = viewOf(page);
  const opacity = (num(o.opacity as number, 40)) / 100;
  const rot = num(o.rot as number, 45) * Math.PI / 180;
  const [r, g, b] = hexRgb(str(o.color as string, '#888888'));
  let w: number, h: number;
  if (img) { const sc = (num(o.scale as number, 50) / 100) * pw / img.width; w = img.width * sc; h = img.height * sc; }
  else if (extra.tiImg) { w = extra.ti!.w * num(o.size as number, 48) / 48 * 1; h = extra.ti!.h; const k = num(o.size as number, 48) / 48; w = extra.ti!.w * k; h = extra.ti!.h * k; }
  else { w = font.widthOfTextAtSize(extra.text, num(o.size as number, 48)); h = num(o.size as number, 48); }
  const place = (cx: number, cy: number) => {
    const hh = h / 2, ww = w / 2;
    const x = cx - (ww * Math.cos(rot) - hh * Math.sin(rot));
    const y = cy - (ww * Math.sin(rot) + hh * Math.cos(rot));
    if (img) page.drawImage(img, { x, y, width: w, height: h, rotate: degrees(rot * 180 / Math.PI), opacity });
    else if (extra.tiImg) page.drawImage(extra.tiImg, { x, y, width: w, height: h, rotate: degrees(rot * 180 / Math.PI), opacity });
    else page.drawText(extra.text, { x, y: y + h * 0.15, size: h, font, color: rgb(r, g, b), opacity, rotate: degrees(rot * 180 / Math.PI) });
  };
  if (o.tile) {
    const gap = Math.max(w, h) * 0.9;
    for (let cy = gap / 2; cy < ph + gap; cy += h + gap / 2) for (let cx = gap / 2; cx < pw + gap; cx += w + gap) place(cx, cy);
  } else {
    const m = num(o.margin as number, 20);
    const p = anchor(str(o.pos as string, 'mc'), pw, ph, w, h, m);
    place(p.x + w / 2, p.y + h / 2);
  }
  void d;
}

export const watermark: Tool = {
  id: 'watermark', name: 'Watermark', cat: 'edit', perFile: true, accept: '.pdf,application/pdf', step: true,
  desc: 'Stamp an image or text over your PDF in seconds. Choose the typography, transparency and position.',
  glyph: '<path d="M12 6c3 4 5 6 5 8.5a5 5 0 0 1-10 0C7 12 9 10 12 6z"/>',
  opts: [
    { id: 'kind', label: 'Watermark type', type: 'select', def: 'text', choices: [['text', 'Text'], ['image', 'Image']] },
    { id: 'text', label: 'Text', type: 'text', def: 'CONFIDENTIAL', showIf: (o) => o.kind === 'text' },
    { id: 'font', label: 'Font', type: 'select', def: 'Helvetica', choices: FONT_CHOICES, showIf: (o) => o.kind === 'text' },
    { id: 'size', label: 'Size', type: 'number', def: 56, min: 6, max: 300, showIf: (o) => o.kind === 'text' },
    { id: 'color', label: 'Color', type: 'color', def: '#666666', showIf: (o) => o.kind === 'text' },
    { id: 'image', label: 'Image (PNG or JPG)', type: 'file', accept: 'image/png,image/jpeg,image/webp', showIf: (o) => o.kind === 'image' },
    { id: 'scale', label: 'Image width (% of page)', type: 'number', def: 50, min: 5, max: 100, showIf: (o) => o.kind === 'image' },
    { id: 'pos', label: 'Position', type: 'select', def: 'mc', choices: POS },
    { id: 'rot', label: 'Rotation', type: 'select', def: '45', choices: [['0', '0°'], ['45', '45°'], ['90', '90°'], ['-45', '-45°']] },
    { id: 'opacity', label: 'Opacity %', type: 'range', def: 40, min: 5, max: 100 },
    { id: 'tile', label: 'Repeat across the page', type: 'check', def: false },
    { id: 'layer', label: 'Layer', type: 'select', def: 'over', choices: [['over', 'Over the content'], ['below', 'Below the content']], hint: 'Below rebuilds each page, so links and form fields on the page are not kept.' },
    { id: 'pages', label: 'Pages (blank for all)', type: 'text', def: '' },
  ],
  run: async (files, o) => {
    const src = await loadLib(await bytesOf(files[0]));
    const total = src.getPageCount();
    const sel = new Set(str(o.pages).trim() ? parseRanges(str(o.pages), total) : src.getPageIndices());
    const below = o.layer === 'below';
    const d = below ? await PDFDocument.create() : src;
    const font = await d.embedFont(fontName(str(o.font, 'Helvetica'), false, false));
    let img = null;
    const extra: Parameters<typeof drawMark>[5] = { text: str(o.text) };
    if (o.kind === 'image') {
      const f = o.image as File | undefined;
      if (!f) throw new Error('Choose an image for the watermark.');
      const b = await bytesOf(f);
      img = f.type === 'image/jpeg' ? await d.embedJpg(b) : f.type === 'image/png' ? await d.embedPng(b) : await d.embedPng(await toPngBytes(f));
    } else {
      if (!extra.text.trim()) throw new Error('Enter the watermark text.');
      if (!canEncode(font, extra.text)) {
        extra.ti = await textImage(extra.text, 48, str(o.color, '#888888'), false, false);
        extra.tiImg = await d.embedPng(extra.ti.png);
      }
    }
    if (!below) {
      src.getPages().forEach((p, i) => { if (sel.has(i)) inView(p, () => void drawMark(d, p, o, font, img, extra)); });
    } else {
      for (let i = 0; i < total; i++) {
        const sp = src.getPage(i);
        const cb = sp.getCropBox();
        const emb = await d.embedPage(sp, { left: cb.x, bottom: cb.y, right: cb.x + cb.width, top: cb.y + cb.height });
        const p = d.addPage([cb.width, cb.height]);
        p.setRotation(sp.getRotation());
        if (sel.has(i)) inView(p, () => void drawMark(d, p, o, font, img, extra));
        p.drawPage(emb);
      }
    }
    return [pdfOut(`${baseName(files[0].name)}-watermarked.pdf`, await d.save())];
  },
};

export async function toPngBytes(f: Blob): Promise<Uint8Array> {
  const bmp = await createImageBitmap(f, { imageOrientation: 'from-image' });
  const c = document.createElement('canvas');
  c.width = bmp.width; c.height = bmp.height;
  c.getContext('2d')!.drawImage(bmp, 0, 0);
  const b: Blob = await new Promise((r) => c.toBlob((x) => r(x!), 'image/png'));
  return new Uint8Array(await b.arrayBuffer());
}

export type { Opt };
