import { PDFDocument, degrees } from 'pdf-lib';
import { baseName, bytesOf, loadLib, parseRanges, pdfOut } from '../core/pdf';
import { num, str, type Tool } from './types';

const copyAll = async (dst: PDFDocument, src: PDFDocument, idx: number[]) => {
  for (const p of await dst.copyPages(src, idx)) dst.addPage(p);
};

export const merge: Tool = {
  id: 'merge', name: 'Merge PDF', cat: 'organize', multi: true, minFiles: 2, sortFiles: true, accept: '.pdf,application/pdf', step: true,
  desc: 'Combine PDFs in the order you want with the easiest PDF merger available.',
  glyph: '<path d="M8 4v6l4 4 4-4V4M12 14v6"/>',
  run: async (files, _o, ctx) => {
    const out = await PDFDocument.create();
    for (let i = 0; i < files.length; i++) {
      ctx.progress(i / files.length, `Adding ${files[i].name}`);
      const src = await loadLib(await bytesOf(files[i])).catch((e) => { throw new Error(`${files[i].name}: ${e.message}`); });
      await copyAll(out, src, src.getPageIndices());
    }
    return [pdfOut('merged.pdf', await out.save())];
  },
};

export const split: Tool = {
  id: 'split', name: 'Split PDF', cat: 'organize', perFile: true, accept: '.pdf,application/pdf', step: true,
  desc: 'Separate one page or a whole set for easy conversion into independent PDF files.',
  glyph: '<path d="M12 4v6M12 14v6M5 12h4M15 12h4"/>',
  opts: [
    { id: 'mode', label: 'Split by', type: 'select', def: 'ranges', choices: [['ranges', 'Page ranges'], ['every', 'Every N pages'], ['pages', 'Every page']] },
    { id: 'ranges', label: 'Ranges (each range becomes its own file)', type: 'text', def: '1-2, 3-', hint: 'Example: 1-3, 5, 7-9. Use "end" for the last page.', showIf: (o) => o.mode === 'ranges' },
    { id: 'join', label: 'Put all selected ranges into one file', type: 'check', def: false, showIf: (o) => o.mode === 'ranges' },
    { id: 'n', label: 'Pages per file', type: 'number', def: 2, min: 1, showIf: (o) => o.mode === 'every' },
  ],
  run: async (files, o) => {
    const src = await loadLib(await bytesOf(files[0]));
    const total = src.getPageCount();
    const name = baseName(files[0].name);
    let groups: number[][] = [];
    if (o.mode === 'pages') groups = src.getPageIndices().map((i) => [i]);
    else if (o.mode === 'every') {
      const n = Math.floor(num(o.n, NaN));
      if (!(n >= 1)) throw new Error('Enter how many pages go in each file, a whole number of 1 or more.');
      for (let i = 0; i < total; i += n) groups.push(src.getPageIndices().slice(i, i + n));
    } else {
      const parts = str(o.ranges).split(',').map((s) => s.trim()).filter(Boolean);
      if (!parts.length) throw new Error('Enter at least one page range.');
      groups = parts.map((p) => parseRanges(p, total));
      if (o.join) groups = [groups.flat()];
    }
    const outs = [];
    for (let g = 0; g < groups.length; g++) {
      const d = await PDFDocument.create();
      await copyAll(d, src, groups[g]);
      outs.push(pdfOut(groups.length === 1 ? `${name}-split.pdf` : `${name}-${g + 1}.pdf`, await d.save()));
    }
    return outs;
  },
};

const pick = (keep: boolean): Tool['run'] => async (files, o) => {
  const src = await loadLib(await bytesOf(files[0]));
  const total = src.getPageCount();
  const sel = new Set(parseRanges(str(o.pages), total));
  if (!sel.size) throw new Error('Enter the pages you mean.');
  const idx = src.getPageIndices().filter((i) => sel.has(i) === keep);
  if (!idx.length) throw new Error('That would leave a PDF with no pages.');
  const d = await PDFDocument.create();
  await copyAll(d, src, keep ? parseRanges(str(o.pages), total) : idx);
  return [pdfOut(`${baseName(files[0].name)}-${keep ? 'extracted' : 'removed'}.pdf`, await d.save())];
};

export const removePages: Tool = {
  id: 'remove', name: 'Remove pages', cat: 'organize', perFile: true, accept: '.pdf,application/pdf', step: true,
  desc: 'Delete the pages you do not need and keep the rest.', glyph: '<path d="M9 9l6 6M15 9l-6 6"/>',
  opts: [{ id: 'pages', label: 'Pages to remove', type: 'text', def: '', hint: 'Example: 2, 4-6' }],
  run: pick(false),
};
export const extractPages: Tool = {
  id: 'extract', name: 'Extract pages', cat: 'organize', perFile: true, accept: '.pdf,application/pdf', step: true,
  desc: 'Pull the pages you pick out into a new PDF.', glyph: '<path d="M12 15V8M9 11l3-3 3 3"/>',
  opts: [{ id: 'pages', label: 'Pages to extract', type: 'text', def: '', hint: 'Example: 1, 3-5. Order is kept as typed.' }],
  run: pick(true),
};

export const rotate: Tool = {
  id: 'rotate', name: 'Rotate PDF', cat: 'edit', perFile: true, multi: true, accept: '.pdf,application/pdf', step: true,
  desc: 'Rotate your PDFs the way you need them. You can even rotate multiple PDFs at once.',
  glyph: '<path d="M16 8a5 5 0 1 0 1.5 4M16 4v4h-4"/>',
  opts: [
    { id: 'angle', label: 'Rotate', type: 'select', def: '90', choices: [['90', '90° right'], ['180', '180°'], ['270', '90° left']] },
    { id: 'which', label: 'Pages', type: 'select', def: 'all', choices: [['all', 'All pages'], ['odd', 'Odd pages'], ['even', 'Even pages'], ['custom', 'Custom range']] },
    { id: 'range', label: 'Range', type: 'text', def: '1-2', showIf: (o) => o.which === 'custom' },
  ],
  run: async (files, o) => {
    const d = await loadLib(await bytesOf(files[0]));
    const total = d.getPageCount();
    if (o.which === 'custom' && !str(o.range).trim()) throw new Error('Enter the pages to rotate, for example 1-3, 5.');
    const sel = o.which === 'custom' ? new Set(parseRanges(str(o.range), total)) : null;
    d.getPages().forEach((p, i) => {
      const ok = o.which === 'odd' ? i % 2 === 0 : o.which === 'even' ? i % 2 === 1 : sel ? sel.has(i) : true;
      if (ok) p.setRotation(degrees((p.getRotation().angle + num(o.angle, 90)) % 360));
    });
    return [pdfOut(`${baseName(files[0].name)}-rotated.pdf`, await d.save())];
  },
};

