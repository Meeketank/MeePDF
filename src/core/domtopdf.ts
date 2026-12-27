import { PDFDocument, setCharacterSpacing, StandardFonts, rgb, pushGraphicsState, popGraphicsState, rectangle, clip, endPath, type PDFFont, type PDFPage } from 'pdf-lib';
import { customSets, embedOpenFont, metrics, pkgFor } from './fonts';
import { canEncode, textImage } from './text';

const ALIASES: [string, string][] = [['Arial', 'arimo'], ['Helvetica', 'arimo'], ['Times New Roman', 'tinos'], ['Courier New', 'cousine'], ['Calibri', 'carlito'], ['Cambria', 'caladea'],
  ['Inter', 'inter'], ['Open Sans', 'open-sans'], ['Roboto', 'roboto'], ['Lato', 'lato'], ['Lora', 'lora'], ['Merriweather', 'merriweather'], ['Playfair Display', 'playfair-display'], ['Montserrat', 'montserrat'], ['Poppins', 'poppins'], ['Source Sans 3', 'source-sans-3'], ['Nunito', 'nunito'], ['Crimson Text', 'crimson-text'],
  ['Georgia', 'lora'], ['Garamond', 'lora'], ['Palatino', 'lora'], ['Book Antiqua', 'lora'], ['Baskerville', 'lora'], ['Verdana', 'open-sans'], ['Tahoma', 'open-sans'], ['Segoe UI', 'open-sans'], ['Trebuchet MS', 'open-sans'], ['Gill Sans', 'open-sans']];
// Untrusted HTML may not fetch anything from the network: only data:/blob: pictures and our own fonts load.
const lock = () => `<meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src data: blob:; style-src 'unsafe-inline'; font-src ${location.origin}">`;
const fontCss = () => {
  const base = `${location.origin}${import.meta.env.BASE_URL}vendor/fonts/`;
  return ALIASES.flatMap(([n, p]) => [400, 700].flatMap((w) => ['normal', 'italic'].map((st) => `@font-face{font-family:"${n}";font-weight:${w};font-style:${st};src:url(${base}${p}-${w}-${st}.woff)}`))).join('');
};

const rgbOf = (c: string) => { const m = /rgba?\(([^)]+)\)/.exec(c); if (!m) return null; const p = m[1].split(/[ ,/]+/).map(Number); return { r: p[0] / 255, g: p[1] / 255, b: p[2] / 255, a: p[3] ?? 1 }; };
const col = (c: string) => { const v = rgbOf(c); return v && v.a > 0.02 ? rgb(v.r, v.g, v.b) : null; };

export type DomPdfOpts = { w: number; h: number; margin: number };

/** Lays the HTML out with the browser itself (real CSS), then paints every box, border, picture and word into a PDF. */
export async function domToPdf(html: string, o: DomPdfOpts): Promise<Uint8Array> {
  const fr = document.createElement('iframe');
  fr.setAttribute('sandbox', 'allow-same-origin');
  const wpx = Math.round((o.w - 2 * o.margin) / 0.75);
  fr.style.cssText = `position:fixed;left:-99999px;top:0;width:${wpx}px;height:800px;border:0`;
  document.body.appendChild(fr);
  try {
    await new Promise<void>((res) => { fr.onload = () => res(); fr.srcdoc = html.replace(/<head([^>]*)>/i, `<head$1>${lock()}<style>${fontCss()}</style>`).replace(/^(?![\s\S]*<head)/i, `${lock()}<style>${fontCss()}</style>`); });
    const win = fr.contentWindow!, doc = fr.contentDocument!;
    await Promise.race([doc.fonts.ready, new Promise((r) => setTimeout(r, 4000))]);
    await Promise.all([...doc.images].map((im) => (im.complete ? 0 : new Promise((r) => { im.onload = im.onerror = () => r(0); setTimeout(r, 4000); }))));
    const root = doc.documentElement;
    fr.style.height = `${Math.max(root.scrollHeight, 800)}px`;
    const total = Math.max(root.scrollHeight, doc.body.scrollHeight);

    const pdf = await PDFDocument.create();
    const std = { s: await pdf.embedFont(StandardFonts.Helvetica), sb: await pdf.embedFont(StandardFonts.HelveticaBold), si: await pdf.embedFont(StandardFonts.HelveticaOblique), sbi: await pdf.embedFont(StandardFonts.HelveticaBoldOblique), r: await pdf.embedFont(StandardFonts.TimesRoman), rb: await pdf.embedFont(StandardFonts.TimesRomanBold), ri: await pdf.embedFont(StandardFonts.TimesRomanItalic), rbi: await pdf.embedFont(StandardFonts.TimesRomanBoldItalic), m: await pdf.embedFont(StandardFonts.Courier), mb: await pdf.embedFont(StandardFonts.CourierBold), mi: await pdf.embedFont(StandardFonts.CourierOblique), mbi: await pdf.embedFont(StandardFonts.CourierBoldOblique) };
    const cache = new Map<string, PDFFont>();
    const fontFor = async (family: string, b: boolean, i: boolean) => {
      const key = `${family}|${b}|${i}`; const hit = cache.get(key); if (hit) return hit;
      const names = family.split(',').map((x) => x.trim().replace(/^["']|["']$/g, ''));
      let f: PDFFont | null = null;
      for (const n of names) if (pkgFor(n)) { f = await embedOpenFont(pdf, n, b, i).catch(() => null); if (f) break; }
      if (!f) { const kind = names.some((n) => /mono|courier|consolas/i.test(n)) ? 'm' : names.some((n) => /sans|arial|helvetica|verdana|tahoma/i.test(n)) ? 's' : names.some((n) => /serif|times|georgia|garamond|palatino/i.test(n)) ? 'r' : 'r'; f = std[`${kind}${b ? 'b' : ''}${i ? 'i' : ''}` as keyof typeof std]; }
      cache.set(key, f); return f;
    };
    const fits = (f: PDFFont, t: string) => { const set = customSets.get(f); return set ? [...t].every((c) => set.has(c.codePointAt(0)!)) : canEncode(f, t); };

    // ---- gather paint items in document coordinates (px) ----
    type Item = { top: number; bottom: number; paint: (page: PDFPage, oy: number) => Promise<void> | void };
    const items: Item[] = [];
    const K = 0.75, X0 = o.margin;
    const px = (v: number) => v * K;
    const rectItem = (x: number, y: number, w: number, h: number, color: ReturnType<typeof rgb>) => items.push({ top: y, bottom: y + h, paint: (pg, oy) => pg.drawRectangle({ x: X0 + px(x), y: o.h - o.margin - px(y - oy + h), width: px(w), height: px(h), color }) });
    let pageBg: ReturnType<typeof rgb> | null = null;
    const straddle: { top: number; bottom: number }[] = [];
    const rootBg = col(win.getComputedStyle(root).backgroundColor) ?? col(win.getComputedStyle(doc.body).backgroundColor);
    pageBg = rootBg;

    for (const el of [...doc.body.querySelectorAll('*')] as HTMLElement[]) {
      const cs = win.getComputedStyle(el);
      if (cs.display === 'none' || cs.visibility === 'hidden' || /^(SCRIPT|STYLE|HEAD|TITLE|META|LINK)$/.test(el.tagName)) continue;
      const r = el.getBoundingClientRect();
      if (r.width < 0.5 && r.height < 0.5) continue;
      const bg = col(cs.backgroundColor);
      if (bg) rectItem(r.left, r.top, r.width, r.height, bg);
      const sides: [string, number, number, number, number, number, string][] = [
        ['Top', r.left, r.top, r.width, parseFloat(cs.borderTopWidth), 0, cs.borderTopColor], ['Bottom', r.left, r.bottom - parseFloat(cs.borderBottomWidth), r.width, parseFloat(cs.borderBottomWidth), 0, cs.borderBottomColor],
        ['Left', r.left, r.top, parseFloat(cs.borderLeftWidth), r.height, 0, cs.borderLeftColor], ['Right', r.right - parseFloat(cs.borderRightWidth), r.top, parseFloat(cs.borderRightWidth), r.height, 0, cs.borderRightColor],
      ];
      for (const [side, x, y, w, h, , c] of sides) { const st = (cs as unknown as Record<string, string>)[`border${side}Style`]; const cc = col(c); if (cc && st !== 'none' && st !== 'hidden' && w > 0 && h > 0) rectItem(x, y, w, h, cc); }
      if (el.tagName === 'IMG') {
        const im = el as HTMLImageElement;
        try {
          const c = document.createElement('canvas'); c.width = im.naturalWidth || 1; c.height = im.naturalHeight || 1;
          c.getContext('2d')!.drawImage(im, 0, 0);
          const blob = await new Promise<Blob | null>((res) => c.toBlob(res, 'image/png'));
          if (blob && im.naturalWidth) {
            const emb = await pdf.embedPng(new Uint8Array(await blob.arrayBuffer()));
            items.push({ top: r.top, bottom: r.bottom, paint: (pg, oy) => pg.drawImage(emb, { x: X0 + px(r.left), y: o.h - o.margin - px(r.bottom - oy), width: px(r.width), height: px(r.height) }) });
            straddle.push({ top: r.top, bottom: r.bottom });
          }
        } catch { /* cross-origin pictures cannot be read by the browser */ }
      }
    }

    // text, word by word, at the exact position the browser gave it
    const marked = new Set<Element>();
    const tw = doc.createTreeWalker(doc.body, NodeFilter.SHOW_TEXT);
    for (let n = tw.nextNode() as Text | null; n; n = tw.nextNode() as Text | null) {
      const el = n.parentElement!; const cs = win.getComputedStyle(el);
      if (cs.display === 'none' || cs.visibility === 'hidden' || /^(SCRIPT|STYLE|TITLE|NOSCRIPT)$/.test(el.tagName)) continue;
      const size = parseFloat(cs.fontSize), b = parseInt(cs.fontWeight) >= 600 || cs.fontWeight === 'bold', it = /italic|oblique/.test(cs.fontStyle);
      const font = await fontFor(cs.fontFamily, b, it), color = col(cs.color) ?? rgb(0, 0, 0);
      const deco = cs.textDecorationLine, tt = cs.textTransform, ds = metrics.get(font)?.ds ?? 0.2;
      const re = /\S+/g; let m: RegExpExecArray | null;
      const rng = doc.createRange();
      while ((m = re.exec(n.data))) {
        rng.setStart(n, m.index); rng.setEnd(n, m.index + m[0].length);
        const r = rng.getBoundingClientRect(); if (!r.width && !r.height) continue;
        let t = m[0]; if (tt === 'uppercase') t = t.toUpperCase(); else if (tt === 'lowercase') t = t.toLowerCase(); else if (tt === 'capitalize') t = t[0].toUpperCase() + t.slice(1);
        const li = el.closest('li');
        const marker = li && !marked.has(li) && win.getComputedStyle(li).display === 'list-item' ? (marked.add(li), li) : null;
        const sz = px(size);
        straddle.push({ top: r.top, bottom: r.bottom });
        items.push({ top: r.top, bottom: r.bottom, paint: async (pg, oy) => {
          const base = o.h - o.margin - px(r.bottom - oy) + sz * ds * (font === std.s ? 1.05 : 1);
          const x = X0 + px(r.left);
          if (fits(font, t)) {
            const gap = t.length > 1 ? Math.max(-1.5, Math.min(1.5, (px(r.width) - font.widthOfTextAtSize(t, sz)) / t.length)) : 0;
            if (Math.abs(gap) > 0.02) pg.pushOperators(setCharacterSpacing(gap));
            pg.drawText(t, { x, y: base, size: sz, font, color });
            if (Math.abs(gap) > 0.02) pg.pushOperators(setCharacterSpacing(0));
          } else { const im = await textImage(t, sz, '#' + (rgbOf(cs.color) ? [rgbOf(cs.color)!.r, rgbOf(cs.color)!.g, rgbOf(cs.color)!.b].map((v) => Math.round(v * 255).toString(16).padStart(2, '0')).join('') : '000000'), b, it); pg.drawImage(await pdf.embedPng(im.png), { x, y: base - sz * 0.25, width: im.w, height: im.h }); }
          if (/underline/.test(deco)) pg.drawLine({ start: { x, y: base - sz * 0.12 }, end: { x: x + px(r.width), y: base - sz * 0.12 }, thickness: Math.max(0.4, sz / 18), color });
          if (/line-through/.test(deco)) pg.drawLine({ start: { x, y: base + sz * 0.3 }, end: { x: x + px(r.width), y: base + sz * 0.3 }, thickness: Math.max(0.4, sz / 18), color });
          if (marker) {
            const ol = marker.parentElement?.tagName === 'OL', type = win.getComputedStyle(marker).listStyleType;
            if (type !== 'none') {
              const idx = ol ? [...marker.parentElement!.children].indexOf(marker) + (parseInt(marker.parentElement!.getAttribute('start') ?? '1') || 1) : 0;
              const label = ol ? `${idx}.` : '•';
              if (fits(font, label)) pg.drawText(label, { x: x - font.widthOfTextAtSize(label, sz) - sz * 0.4, y: base, size: sz, font, color });
            }
          }
        } });
      }
    }

    // ---- paginate at line boundaries ----
    const Hpx = (o.h - 2 * o.margin) / K;
    const pages: { start: number; end: number }[] = [];
    let start = 0;
    while (start < total - 1) {
      let limit = start + Hpx;
      if (limit >= total) { pages.push({ start, end: total }); break; }
      for (const s of straddle) if (s.top < limit && s.bottom > limit + 0.5 && s.top > start + 20 && s.bottom - s.top < Hpx) limit = Math.min(limit, s.top);
      pages.push({ start, end: limit }); start = limit;
    }
    if (!pages.length) pages.push({ start: 0, end: Hpx });
    const rank = items.map((it, i) => [it, i] as const).sort((a, b) => a[0].top - b[0].top || a[1] - b[1]);
    for (const { start: s0, end: s1 } of pages) {
      const pg = pdf.addPage([o.w, o.h]);
      if (pageBg) pg.drawRectangle({ x: 0, y: 0, width: o.w, height: o.h, color: pageBg });
      pg.pushOperators(pushGraphicsState(), rectangle(0, o.margin, o.w, o.h - 2 * o.margin), clip(), endPath());
      for (const [it] of rank) if (it.bottom > s0 && it.top < s1) await it.paint(pg, s0);
      pg.pushOperators(popGraphicsState());
    }
    return pdf.save();
  } finally { fr.remove(); }
}
