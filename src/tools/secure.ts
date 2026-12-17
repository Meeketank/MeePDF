import { PDFArray, PDFDict, PDFDocument, PDFName, PDFNumber, PDFRawStream, PDFRef } from 'pdf-lib';
import { baseName, bytesOf, canvasBlob, fmtSize, loadLib, openPdf, pdfOut, renderPage } from '../core/pdf';
import { qpdf } from '../core/qpdf';
import { num, str, type Tool } from './types';

export const protect: Tool = {
  id: 'protect', name: 'Protect PDF', cat: 'security', perFile: true, multi: true, accept: '.pdf,application/pdf', step: true,
  desc: 'Protect PDF files with a password. Encrypt PDF documents to prevent unauthorized access.',
  glyph: '<rect x="7" y="11" width="10" height="7" rx="1.5"/><path d="M9 11V9a3 3 0 0 1 6 0v2"/>',
  opts: [
    { id: 'pw', label: 'Password to open', type: 'password', def: '' },
    { id: 'pw2', label: 'Repeat password', type: 'password', def: '' },
    { id: 'print', label: 'Allow printing', type: 'check', def: true },
    { id: 'copy', label: 'Allow copying text', type: 'check', def: true },
    { id: 'edit', label: 'Allow editing', type: 'check', def: false },
  ],
  run: async (files, o) => {
    const pw = str(o.pw);
    if (!pw) throw new Error('Enter a password.');
    if (pw !== str(o.pw2)) throw new Error('The two passwords do not match.');
    if (new TextEncoder().encode(pw).length > 100) throw new Error('Use a password of 100 characters or fewer.');
    const owner = pw + '#owner';
    const out = await qpdf(await bytesOf(files[0]), ['--encrypt', `--user-password=${pw}`, `--owner-password=${owner}`, '--bits=256', `--print=${o.print ? 'full' : 'none'}`, `--extract=${o.copy ? 'y' : 'n'}`, `--modify=${o.edit ? 'all' : 'none'}`, '--']).catch((e: Error) => { throw /password is not correct/.test(e.message) ? new Error('This PDF already has a password. Unlock it first, then protect it again.') : e; });
    return [pdfOut(`${baseName(files[0].name)}-protected.pdf`, out)];
  },
};

export const unlock: Tool = {
  id: 'unlock', name: 'Unlock PDF', cat: 'security', perFile: true, multi: true, accept: '.pdf,application/pdf', step: true,
  desc: 'Remove PDF password security, giving you the freedom to use your PDFs as you want.',
  glyph: '<rect x="7" y="11" width="10" height="7" rx="1.5"/><path d="M9 11V9a3 3 0 0 1 5.5-1.6"/>',
  opts: [{ id: 'pw', label: 'Password (leave blank if the file only has editing or printing limits)', type: 'password', def: '' }],
  run: async (files, o) => {
    const args = ['--decrypt'];
    if (str(o.pw)) args.unshift(`--password=${str(o.pw)}`);
    const out = await qpdf(await bytesOf(files[0]), args);
    return [pdfOut(`${baseName(files[0].name)}-unlocked.pdf`, out)];
  },
};

export const repair: Tool = {
  id: 'repair', name: 'Repair PDF', cat: 'optimize', perFile: true, multi: true, accept: '.pdf,application/pdf', step: true,
  desc: 'Repair a damaged PDF and recover data from corrupt PDF.',
  glyph: '<path d="M14.5 6.5a3.5 3.5 0 0 0-4.5 4.5L5.5 15.5l3 3L13 14a3.5 3.5 0 0 0 4.5-4.5l-2 2-2-.5-.5-2z"/>',
  opts: [{ id: 'rebuild', label: 'If the file cannot be fixed, rebuild it from page pictures', type: 'check', def: true }],
  run: async (files, o, ctx) => {
    const data = await bytesOf(files[0]);
    const name = `${baseName(files[0].name)}-repaired.pdf`;
    let why = '';
    try {
      const out = await qpdf(data, ['--object-streams=generate']);
      const doc = await openPdf(out);
      if (doc.numPages > 0) return [pdfOut(name, out)];
    } catch (e) { why = (e as Error).message; if (/password is not correct/.test(why)) throw new Error('This PDF is password protected. Unlock it first, then repair it.'); }
    if (!o.rebuild) throw new Error('This file is too damaged to repair structurally.');
    const doc = await openPdf(data).catch(() => { throw new Error(`This file is too damaged to read at all. (${why.slice(0, 120)})`); });
    const out = await PDFDocument.create();
    for (let i = 1; i <= doc.numPages; i++) {
      ctx.progress(i / doc.numPages, `Rebuilding page ${i}`);
      const c = await renderPage(doc, i, 2);
      const img = await out.embedJpg(new Uint8Array(await (await canvasBlob(c, 'image/jpeg', 0.9)).arrayBuffer()));
      const p = out.addPage([c.width / 2, c.height / 2]);
      p.drawImage(img, { x: 0, y: 0, width: c.width / 2, height: c.height / 2 });
    }
    return [pdfOut(name, await out.save())];
  },
};

type Level = { q: number; scale: number };
const LEVELS: Record<string, Level> = { low: { q: 0.85, scale: 1 }, rec: { q: 0.65, scale: 0.8 }, high: { q: 0.45, scale: 0.55 } };

async function shrinkImages(doc: PDFDocument, lv: Level) {
  const ctx = doc.context;
  for (const [ref, obj] of ctx.enumerateIndirectObjects()) {
    if (!(obj instanceof PDFRawStream)) continue;
    const d = obj.dict;
    if (d.get(PDFName.of('Subtype')) !== PDFName.of('Image')) continue;
    let f = d.get(PDFName.of('Filter'));
    if (f instanceof PDFArray && f.size() === 1) f = f.get(0);
    if (f !== PDFName.of('DCTDecode')) continue;
    if (d.get(PDFName.of('ColorSpace')) instanceof PDFArray) continue;
    const cs = d.get(PDFName.of('ColorSpace'));
    if (cs !== PDFName.of('DeviceRGB') && cs !== PDFName.of('DeviceGray')) continue;
    if (d.has(PDFName.of('Decode'))) continue;
    const w = (d.get(PDFName.of('Width')) as PDFNumber).asNumber(), h = (d.get(PDFName.of('Height')) as PDFNumber).asNumber();
    try {
      const bmp = await createImageBitmap(new Blob([obj.contents as BlobPart], { type: 'image/jpeg' }), { imageOrientation: 'none' });
      const nw = Math.max(1, Math.round(w * lv.scale)), nh = Math.max(1, Math.round(h * lv.scale));
      const c = document.createElement('canvas');
      c.width = nw; c.height = nh;
      const g = c.getContext('2d')!;
      g.fillStyle = '#fff'; g.fillRect(0, 0, nw, nh);
      g.drawImage(bmp, 0, 0, nw, nh);
      const out = new Uint8Array(await (await canvasBlob(c, 'image/jpeg', lv.q)).arrayBuffer());
      if (out.length >= obj.contents.length) continue;
      const nd = d.clone();
      nd.set(PDFName.of('Width'), PDFNumber.of(nw));
      nd.set(PDFName.of('Height'), PDFNumber.of(nh));
      nd.set(PDFName.of('Length'), PDFNumber.of(out.length));
      nd.set(PDFName.of('ColorSpace'), c.getContext('2d') && cs === PDFName.of('DeviceGray') ? PDFName.of('DeviceRGB') : cs as PDFName);
      ctx.assign(ref as PDFRef, PDFRawStream.of(nd as PDFDict, out));
    } catch { /* keep the original image */ }
  }
}

export const compress: Tool = {
  id: 'compress', name: 'Compress PDF', cat: 'optimize', perFile: true, multi: true, accept: '.pdf,application/pdf', step: true,
  desc: 'Reduce file size while optimizing for maximal PDF quality.',
  glyph: '<path d="M8 7l4 4 4-4M8 17l4-4 4 4"/>',
  partial: 'Compresses embedded JPEG pictures and repacks the file. Vector graphics and fonts are kept as they are. "Smallest" can flatten pages into pictures, which makes text unselectable.',
  opts: [
    { id: 'level', label: 'Compression level', type: 'select', def: 'rec', choices: [['low', 'Less compression, high quality'], ['rec', 'Recommended'], ['high', 'Extreme, lower quality'], ['flat', 'Smallest, flatten pages to pictures']] },
  ],
  run: async (files, o, ctx) => {
    const data = await bytesOf(files[0]);
    const name = `${baseName(files[0].name)}-compressed.pdf`;
    let out: Uint8Array;
    if (o.level === 'flat') {
      const doc = await openPdf(data);
      const d = await PDFDocument.create();
      for (let i = 1; i <= doc.numPages; i++) {
        ctx.progress(i / doc.numPages, `Page ${i} of ${doc.numPages}`);
        const c = await renderPage(doc, i, 1.4);
        const img = await d.embedJpg(new Uint8Array(await (await canvasBlob(c, 'image/jpeg', 0.5)).arrayBuffer()));
        const p = d.addPage([c.width / 1.4, c.height / 1.4]);
        p.drawImage(img, { x: 0, y: 0, width: c.width / 1.4, height: c.height / 1.4 });
      }
      out = await d.save();
    } else {
      const d = await loadLib(data);
      ctx.progress(0.2, 'Shrinking pictures');
      await shrinkImages(d, LEVELS[str(o.level, 'rec')]);
      d.setProducer('MeePDF'); d.setCreator('MeePDF');
      out = await d.save({ useObjectStreams: true });
      try { out = await qpdf(out, ['--recompress-flate', '--compression-level=9', '--object-streams=generate']); } catch { /* pdf-lib output is already valid */ }
    }
    if (out.length >= data.length) {
      return [{ ...pdfOut(name, data), name: `${baseName(files[0].name)}-compressed.pdf` }]; // already as small as it gets
    }
    ctx.progress(1, `${fmtSize(data.length)} to ${fmtSize(out.length)}`);
    return [pdfOut(name, out)];
  },
};

export const pdfa: Tool = {
  id: 'pdfa', name: 'PDF to PDF/A', cat: 'from', perFile: true, multi: true, accept: '.pdf,application/pdf', step: true,
  desc: 'Transform your PDF to PDF/A for long-term archiving.',
  glyph: '<path d="M9 16l3-8 3 8M10 14h4"/>',
  partial: 'Best effort. It flattens the file, sets the PDF/A identification and metadata, but it does not embed every font or color profile, so a strict validator can still reject the result.',
  opts: [{ id: 'part', label: 'Standard', type: 'select', def: '2', choices: [['1', 'PDF/A-1b'], ['2', 'PDF/A-2b'], ['3', 'PDF/A-3b']] }],
  run: async (files, o) => {
    const d = await loadLib(await bytesOf(files[0]));
    const title = d.getTitle() || baseName(files[0].name);
    d.setTitle(title); d.setProducer('MeePDF'); d.setCreator('MeePDF');
    const now = new Date().toISOString();
    const xmp = `<?xpacket begin="\uFEFF" id="W5M0MpCehiHzreSzNTczkc9d"?><x:xmpmeta xmlns:x="adobe:ns:meta/"><rdf:RDF xmlns:rdf="http://www.w3.org/1999/02/22-rdf-syntax-ns#"><rdf:Description rdf:about="" xmlns:pdfaid="http://www.aiim.org/pdfa/ns/id/" xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:xmp="http://ns.adobe.com/xap/1.0/" pdfaid:part="${num(o.part, 2)}" pdfaid:conformance="B"><dc:title><rdf:Alt><rdf:li xml:lang="x-default">${title.replace(/[<&>]/g, '')}</rdf:li></rdf:Alt></dc:title><xmp:CreateDate>${now}</xmp:CreateDate><xmp:ModifyDate>${now}</xmp:ModifyDate></rdf:Description></rdf:RDF></x:xmpmeta><?xpacket end="w"?>`;
    const ms = d.context.stream(new TextEncoder().encode(xmp), { Type: 'Metadata', Subtype: 'XML' });
    d.catalog.set(PDFName.of('Metadata'), d.context.register(ms));
    return [pdfOut(`${baseName(files[0].name)}-pdfa.pdf`, await d.save({ useObjectStreams: false }))];
  },
};
