import { PDFDocument, StandardFonts } from 'pdf-lib';
import { allText, baseName, bytesOf, loadLib, openPdf, pdfOut, renderPage } from '../core/pdf';
import { htmlToPdf } from '../core/htmlpdf';
import { OCR_LANGS, ocrCanvas } from '../core/ocr';
import { extractiveSummary } from '../core/summary';
import { num, str, type Tool } from './types';

export const ocr: Tool = {
  id: 'ocr', name: 'OCR PDF', cat: 'optimize', perFile: true, multi: true, accept: '.pdf,application/pdf,image/*', step: true,
  desc: 'Convert scanned PDFs into searchable, selectable documents.',
  glyph: '<path d="M5 9V6h3M16 6h3v3M19 15v3h-3M8 18H5v-3M8 12h8"/>',
  partial: 'English runs fully offline inside the app. Other languages download their language file once from a public mirror. Layout is kept exactly: the original pages stay, with an invisible text layer on top.',
  opts: [
    { id: 'lang', label: 'Language of the document', type: 'select', def: 'eng', choices: OCR_LANGS },
    { id: 'out', label: 'Result', type: 'select', def: 'pdf', choices: [['pdf', 'Searchable PDF'], ['txt', 'Plain text'], ['both', 'Both']] },
    { id: 'skip', label: 'Skip pages that already have text', type: 'check', def: true },
  ],
  run: async (files, o, ctx) => {
    const f = files[0];
    const lang = str(o.lang, 'eng');
    const isImg = f.type.startsWith('image/');
    const out: PDFDocument = isImg ? await PDFDocument.create() : await loadLib(await bytesOf(f));
    const doc = isImg ? null : await openPdf(await bytesOf(f));
    const total = doc ? doc.numPages : 1;
    const font = await out.embedFont(StandardFonts.Helvetica);
    let text = '';
    let done = 0;
    for (let i = 1; i <= total; i++) {
      ctx.progress((i - 1) / total, `Reading page ${i} of ${total}`);
      let c: HTMLCanvasElement;
      let pw: number, ph: number;
      if (doc) {
        if (o.skip) {
          const tc = await (await doc.getPage(i)).getTextContent();
          if (tc.items.some((it) => 'str' in it && (it as { str: string }).str.trim().length > 2)) { text += `\n${(tc.items as { str: string }[]).map((x) => x.str).join(' ')}\n`; continue; }
        }
        c = await renderPage(doc, i, 2.5);
        const p = out.getPage(i - 1).getSize(); pw = p.width; ph = p.height;
        const rot = out.getPage(i - 1).getRotation().angle;
        if (rot === 90 || rot === 270) [pw, ph] = [ph, pw];
      } else {
        const bmp = await createImageBitmap(f, { imageOrientation: 'from-image' });
        c = document.createElement('canvas'); c.width = bmp.width; c.height = bmp.height; c.getContext('2d')!.drawImage(bmp, 0, 0);
        pw = bmp.width * 0.75; ph = bmp.height * 0.75;
        const img = await out.embedJpg(new Uint8Array(await (await new Promise<Blob>((r) => c.toBlob((b) => r(b!), 'image/jpeg', 0.92))).arrayBuffer()));
        out.addPage([pw, ph]).drawImage(img, { x: 0, y: 0, width: pw, height: ph });
      }
      const r = await ocrCanvas(c, lang, (p) => ctx.progress((i - 1 + p) / total, `Reading page ${i} of ${total}`));
      text += `\n${r.text}\n`;
      const page = out.getPage(i - 1);
      const kx = pw / c.width, ky = ph / c.height;
      for (const w of r.words) {
        const t = w.text.replace(/[^\x20-\x7e\xa0-\xff]/g, '');
        if (!t) continue;
        const bw = (w.x1 - w.x0) * kx, bh = (w.y1 - w.y0) * ky;
        const natural = font.widthOfTextAtSize(t, 10);
        const size = Math.min(bh * 1.1, (bw / natural) * 10);
        if (!(size > 1)) continue;
        // invisible text layer: selectable and searchable, nothing drawn
        page.drawText(t, { x: w.x0 * kx, y: ph - w.y1 * ky + bh * 0.2, size, font, opacity: 0 });
      }
      done++;
    }
    const name = baseName(f.name);
    const outs = [];
    if (o.out !== 'txt') outs.push(pdfOut(`${name}-ocr.pdf`, await out.save()));
    if (o.out !== 'pdf') outs.push({ name: `${name}.txt`, data: new TextEncoder().encode(text.trim() + '\n'), mime: 'text/plain' });
    if (!done && !text.trim()) throw new Error('Nothing to read.');
    ctx.progress(1, done ? '' : 'Every page already had text');
    return outs;
  },
};

/* ------------------------------ summarizer ------------------------------ */
type BuiltIn = { create(o: Record<string, unknown>): Promise<{ summarize(t: string): Promise<string>; destroy?(): void }>; availability(o?: Record<string, unknown>): Promise<string> };

export const summarize: Tool = {
  id: 'summarize', name: 'Summarizer', cat: 'ai', accept: '.pdf,application/pdf,.txt', perFile: true,
  desc: 'Get the key points of a PDF in seconds.',
  glyph: '<path d="M7 8h10M7 12h10M7 16h6"/>',
  partial: 'No cloud AI is used, so your document stays on your device. It uses the browser\'s built-in model when Chrome offers one, otherwise it picks the most important sentences (extractive, not written fresh).',
  opts: [{ id: 'len', label: 'Length', type: 'select', def: '8', choices: [['4', 'Short'], ['8', 'Medium'], ['16', 'Long']] }],
  run: async (files, o, ctx) => {
    const f = files[0];
    let text: string;
    if (f.name.toLowerCase().endsWith('.txt')) text = await f.text();
    else { const doc = await openPdf(await bytesOf(f)); text = (await allText(doc, (n) => ctx.progress(n / doc.numPages * 0.6))).map((p) => p.lines.map((l) => l.text).join(' ')).join('\n'); }
    if (text.trim().length < 80) throw new Error('There is not enough text. If this is a scan, run OCR PDF first.');
    const n = num(o.len, 8);
    let out = '';
    const S = (self as unknown as { Summarizer?: BuiltIn }).Summarizer;
    try {
      if (S && (await S.availability()) === 'available') {
        const s = await S.create({ type: 'key-points', format: 'plain-text', length: n <= 4 ? 'short' : n <= 8 ? 'medium' : 'long' });
        out = await s.summarize(text.slice(0, 20000)); s.destroy?.();
      }
    } catch { out = ''; }
    if (!out.trim()) out = extractiveSummary(text, n).map((s) => `- ${s}`).join('\n');
    return [{ name: `${baseName(f.name)}-summary.txt`, data: new TextEncoder().encode(out.trim() + '\n'), mime: 'text/plain' }];
  },
};

/* ------------------------------ translate ------------------------------ */
const LANGS: [string, string][] = [['en', 'English'], ['hi', 'Hindi'], ['es', 'Spanish'], ['fr', 'French'], ['de', 'German'], ['it', 'Italian'], ['pt', 'Portuguese'], ['ru', 'Russian'], ['ja', 'Japanese'], ['ko', 'Korean'], ['zh', 'Chinese'], ['ar', 'Arabic'], ['bn', 'Bengali'], ['ta', 'Tamil'], ['te', 'Telugu'], ['tr', 'Turkish']];
type Tr = { create(o: { sourceLanguage: string; targetLanguage: string }): Promise<{ translate(t: string): Promise<string> }>; availability(o: { sourceLanguage: string; targetLanguage: string }): Promise<string> };

export const translate: Tool = {
  id: 'translate', name: 'Translate PDF', cat: 'ai', perFile: true, accept: '.pdf,application/pdf',
  desc: 'Translate the text of a PDF into another language.',
  glyph: '<path d="M6 8h8M10 6v2M8 8c0 3 3 5 5 6M12 8c-1 3-3 5-6 6M13 18l3-7 3 7M14 16h4"/>',
  partial: 'Needs the translator built into Chrome or Edge on a computer (version 138 or newer). It runs on your device, no cloud. The result is a new text PDF without the original layout. Other browsers will see a clear message.',
  opts: [
    { id: 'from', label: 'From', type: 'select', def: 'en', choices: LANGS },
    { id: 'to', label: 'To', type: 'select', def: 'hi', choices: LANGS },
  ],
  run: async (files, o, ctx) => {
    const T = (self as unknown as { Translator?: Tr }).Translator;
    if (!T) throw new Error('This browser has no built-in translator. Use Chrome or Edge 138 or newer on a computer.');
    const pair = { sourceLanguage: str(o.from), targetLanguage: str(o.to) };
    if (pair.sourceLanguage === pair.targetLanguage) throw new Error('Pick two different languages.');
    const av = await Promise.race([T.availability(pair), new Promise<string>((r) => setTimeout(() => r('unavailable'), 8000))]);
    if (av === 'unavailable') throw new Error('This language pair is not available in your browser.');
    const tr = await T.create(pair);
    const doc = await openPdf(await bytesOf(files[0]));
    const pages = await allText(doc);
    const html: string[] = [];
    for (let i = 0; i < pages.length; i++) {
      ctx.progress(i / pages.length, `Translating page ${i + 1}`);
      const paras = pages[i].lines.reduce<string[]>((a, l) => { const last = a[a.length - 1]; if (last !== undefined && !/[.!?:]$/.test(last)) a[a.length - 1] = `${last} ${l.text}`; else a.push(l.text); return a; }, []);
      for (const p of paras) html.push(`<p>${(await tr.translate(p)).replace(/[<&>]/g, (c) => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;' })[c]!)}</p>`);
      if (i < pages.length - 1) html.push('<hr>');
    }
    if (!html.length) throw new Error('No text was found. If this is a scan, run OCR PDF first.');
    return [pdfOut(`${baseName(files[0].name)}-${pair.targetLanguage}.pdf`, await htmlToPdf(html.join(''), { page: 'a4' }))];
  },
};
