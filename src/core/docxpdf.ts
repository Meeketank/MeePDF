/**
 * Word (.docx) to PDF with a real page layout: page size and margins per section, paragraph
 * spacing and indents, alignment, headers and footers with page numbers, page breaks,
 * numbered lists, tables and pictures. Text is set in the built-in PDF fonts (Times, Helvetica,
 * Courier) because the document's own fonts are not shipped with it.
 * shortcut: no columns, floating pictures or text boxes (pictures are placed in the text flow).
 */
import { PDFDocument, PDFFont, PDFImage, PDFPage, StandardFonts, popGraphicsState, pushGraphicsState, rgb, setCharacterSpacing } from 'pdf-lib';
import JSZip from 'jszip';
import { assertZipSize } from './zipguard';
import { canEncode, textImage } from './text';
import { customSets, embedOpenFont, metrics } from './fonts';

const NS_W = 'http://schemas.openxmlformats.org/wordprocessingml/2006/main';
const NS_R = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
const NS_A = 'http://schemas.openxmlformats.org/drawingml/2006/main';
const NS_WP = 'http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing';

type El = Element;
const kids = (e: El | null | undefined, n: string): El[] => (e ? Array.from(e.children).filter((c) => c.localName === n) : []);
const kid = (e: El | null | undefined, n: string): El | undefined => kids(e, n)[0];
const wv = (e: El | null | undefined, n = 'val'): string | undefined => (e ? e.getAttributeNS(NS_W, n) ?? undefined : undefined);
const on = (e: El | undefined) => !!e && !['0', 'false', 'off'].includes(wv(e) ?? '1');
const num = (v: string | undefined) => (v == null || v === '' || isNaN(Number(v)) ? undefined : Number(v));

type RP = { font?: string; size?: number; b?: boolean; i?: boolean; caps?: boolean; small?: boolean; sp?: number; color?: string; u?: boolean; strike?: boolean; va?: 'sup' | 'sub'; hl?: string };
type Tab = { pos: number; kind: string; leader?: string };
type PP = { ctx?: boolean; jc?: string; before?: number; after?: number; line?: number; rule?: string; left?: number; right?: number; first?: number; keepNext?: boolean; keepLines?: boolean; pbb?: boolean; widow?: boolean; num?: [string, number]; shade?: string; tabs?: Tab[]; bdr?: Borders };

const defined = <T extends object>(o: T): T => { for (const k of Object.keys(o)) if ((o as Record<string, unknown>)[k] === undefined) delete (o as Record<string, unknown>)[k]; return o; };

const themeFont = (t?: string) => (t ? (/major/i.test(t) ? THEME.major : /minor/i.test(t) ? THEME.minor : undefined) : undefined);
let THEME: { major?: string; minor?: string } = {};
function rpOf(r?: El): RP {
  if (!r) return {};
  const f = kid(r, 'rFonts');
  const col = wv(kid(r, 'color'));
  const u = kid(r, 'u');
  const va = wv(kid(r, 'vertAlign'));
  const sz = num(wv(kid(r, 'sz')));
  const sp = num(wv(kid(r, 'spacing')));
  const hl = wv(kid(r, 'highlight'));
  return defined<RP>({
    font: wv(f, 'ascii') || wv(f, 'hAnsi') || wv(f, 'cs') || themeFont(wv(f, 'asciiTheme') || wv(f, 'hAnsiTheme')),
    size: sz == null ? undefined : sz / 2,
    b: kid(r, 'b') ? on(kid(r, 'b')) : undefined,
    i: kid(r, 'i') ? on(kid(r, 'i')) : undefined,
    caps: kid(r, 'caps') ? on(kid(r, 'caps')) : undefined,
    small: kid(r, 'smallCaps') ? on(kid(r, 'smallCaps')) : undefined,
    sp: sp == null ? undefined : sp / 20,
    color: col && col !== 'auto' && /^[0-9a-fA-F]{6}$/.test(col) ? col : undefined,
    u: u ? wv(u) !== 'none' : undefined,
    strike: kid(r, 'strike') ? on(kid(r, 'strike')) : undefined,
    va: va === 'superscript' ? 'sup' : va === 'subscript' ? 'sub' : undefined,
    hl: hl && hl !== 'none' ? hl : undefined,
  });
}

function ppOf(p?: El): PP {
  if (!p) return {};
  const o: PP = {};
  const jc = wv(kid(p, 'jc')); if (jc) o.jc = jc;
  if (kid(p, 'contextualSpacing')) o.ctx = on(kid(p, 'contextualSpacing'));
  const sp = kid(p, 'spacing');
  if (sp) {
    const t = (k: string) => { const v = num(wv(sp, k)); return v == null ? undefined : v / 20; };
    Object.assign(o, defined({ before: t('before'), after: t('after') }));
    const line = num(wv(sp, 'line'));
    if (line != null) { o.line = line; o.rule = wv(sp, 'lineRule') || 'auto'; }
  }
  const ind = kid(p, 'ind');
  if (ind) {
    const t = (...ks: string[]) => { for (const k of ks) { const v = num(wv(ind, k)); if (v != null) return v / 20; } return undefined; };
    Object.assign(o, defined({ left: t('left', 'start'), right: t('right', 'end') }));
    const fl = t('firstLine'), hg = t('hanging');
    if (hg != null) o.first = -hg; else if (fl != null) o.first = fl;
  }
  if (kid(p, 'keepNext')) o.keepNext = on(kid(p, 'keepNext'));
  if (kid(p, 'keepLines')) o.keepLines = on(kid(p, 'keepLines'));
  if (kid(p, 'pageBreakBefore')) o.pbb = on(kid(p, 'pageBreakBefore'));
  if (kid(p, 'widowControl')) o.widow = on(kid(p, 'widowControl'));
  const np = kid(p, 'numPr');
  if (np) { const id = wv(kid(np, 'numId')); if (id != null) o.num = [id, num(wv(kid(np, 'ilvl'))) ?? 0]; }
  const shd = wv(kid(p, 'shd'), 'fill'); if (shd && /^[0-9a-fA-F]{6}$/.test(shd)) o.shade = shd;
  const bd = kid(p, 'pBdr'); if (bd) o.bdr = bordersOf(bd);
  const tabs = kids(kid(p, 'tabs'), 'tab').map((t) => ({ pos: (num(wv(t, 'pos')) ?? 0) / 20, kind: wv(t) ?? 'left', leader: wv(t, 'leader') })).filter((t) => t.kind !== 'clear');
  if (tabs.length) o.tabs = tabs;
  return o;
}

type Sty = { type: string; based?: string; p: PP; r: RP; borders?: Borders };
type Borders = Partial<Record<'top' | 'bottom' | 'left' | 'right' | 'insideH' | 'insideV', { w: number; color: string }>>;
const bordersOf = (el?: El): Borders => {
  const o: Borders = {};
  if (!el) return o;
  for (const s of ['top', 'bottom', 'left', 'right', 'insideH', 'insideV'] as const) {
    const b = kid(el, s) ?? (s === 'left' ? kid(el, 'start') : s === 'right' ? kid(el, 'end') : undefined);
    if (!b) continue;
    const v = wv(b);
    if (!v || v === 'none' || v === 'nil') { o[s] = { w: 0, color: '000000' }; continue; }
    const c = wv(b, 'color');
    o[s] = { w: Math.max(0.25, (num(wv(b, 'sz')) ?? 4) / 8), color: c && /^[0-9a-fA-F]{6}$/.test(c) ? c : '000000' };
  }
  return o;
};

type Lvl = { fmt: string; text: string; start: number; left?: number; first?: number; rp: RP };

const roman = (n: number) => { const m: [number, string][] = [[1000, 'm'], [900, 'cm'], [500, 'd'], [400, 'cd'], [100, 'c'], [90, 'xc'], [50, 'l'], [40, 'xl'], [10, 'x'], [9, 'ix'], [5, 'v'], [4, 'iv'], [1, 'i']]; let s = ''; for (const [v, r] of m) while (n >= v) { s += r; n -= v; } return s; };
const alpha = (n: number) => { let s = ''; while (n > 0) { n--; s = String.fromCharCode(97 + (n % 26)) + s; n = Math.floor(n / 26); } return s; };
const fmtNum = (fmt: string, n: number) => fmt === 'lowerLetter' ? alpha(n) : fmt === 'upperLetter' ? alpha(n).toUpperCase() : fmt === 'lowerRoman' ? roman(n) : fmt === 'upperRoman' ? roman(n).toUpperCase() : fmt === 'decimalZero' ? String(n).padStart(2, '0') : String(n);

type Tok =
  | { k: 't'; parts: { s: string; size: number }[]; font: PDFFont; sp: number; color: string; u: boolean; strike: boolean; hl?: string; rise: number; w: number; size: number; space: boolean; lh: number; ds: number }
  | { k: 'i'; img?: PDFImage; w: number; h: number; drop: number; abs?: Abs }
  | { k: 'gap'; w: number; leader?: string; size: number }
  | { k: 'br'; page: boolean }
  | { k: 'tab' };
type Abs = { x: number; y: number; w: number; h: number; rh: string; rv: string; ah?: string; fill?: string; bd?: { w: number; color: string }; blocks?: Block[]; pad: number };
type Item = { tok: Tok; x: number };
type Line = { items: Item[]; h: number; base: number; extra: number; pageBreak: boolean };
type PB = { sid?: string; cs?: boolean; kind: 'p'; lines: Line[]; before: number; after: number; keepNext: boolean; keepLines: boolean; pbb: boolean; widow: boolean; shade?: string; bdr?: Borders; x: number; width: number };
type Cell = { x: number; w: number; blocks: Block[]; h: number; fill?: string; borders: Borders; skipTop: boolean };
type Row = { cells: Cell[]; h: number; header: boolean };
type TB = { kind: 't'; rows: Row[]; width: number; x: number };
type Block = PB | TB;

type Sec = { cols: number; gap: number; els: El[]; w: number; h: number; top: number; right: number; bottom: number; left: number; hdr: number; ftr: number; titlePg: boolean; start?: number; type: string; hrefs: Map<string, string>; frefs: Map<string, string> };

export type DocxPdfOpts = { page: 'doc' | 'a4' | 'letter'; landscape?: boolean; serif?: boolean };

export async function docxToPdf(data: Uint8Array, opt: DocxPdfOpts): Promise<Uint8Array> {
  const zip = await JSZip.loadAsync(data); assertZipSize(zip);
  const text = async (p: string) => { const f = zip.file(p); return f ? f.async('string') : null; };
  const parse = (s: string) => new DOMParser().parseFromString(s, 'application/xml');
  const docS = await text('word/document.xml');
  if (!docS) throw new Error('This file is not a Word .docx document.');
  const docX = parse(docS);
  if (docX.getElementsByTagName('parsererror').length) throw new Error('This Word file could not be read.');
  const body = docX.getElementsByTagNameNS(NS_W, 'body')[0];
  if (!body) throw new Error('This Word file has no body.');

  /* ---- styles ---- */
  const styles = new Map<string, Sty>();
  let defP: PP = {}, defR: RP = {}, defPara = 'Normal';
  const thS = await text('word/theme/theme1.xml');
  THEME = {};
  if (thS) { const tx = new DOMParser().parseFromString(thS, 'application/xml'); const lat = (k: string) => tx.getElementsByTagNameNS(NS_A, k)[0]?.getElementsByTagNameNS(NS_A, 'latin')[0]?.getAttribute('typeface') || undefined; THEME = { major: lat('majorFont'), minor: lat('minorFont') }; }
  const stS = await text('word/styles.xml');
  if (stS) {
    const sx = parse(stS);
    const dd = sx.getElementsByTagNameNS(NS_W, 'docDefaults')[0];
    defR = rpOf(kid(kid(dd, 'rPrDefault'), 'rPr'));
    defP = ppOf(kid(kid(dd, 'pPrDefault'), 'pPr'));
    for (const s of Array.from(sx.getElementsByTagNameNS(NS_W, 'style'))) {
      const id = s.getAttributeNS(NS_W, 'styleId'); if (!id) continue;
      const type = s.getAttributeNS(NS_W, 'type') ?? 'paragraph';
      if (type === 'paragraph' && s.getAttributeNS(NS_W, 'default') === '1') defPara = id;
      styles.set(id, { type, based: wv(kid(s, 'basedOn')), p: ppOf(kid(s, 'pPr')), r: rpOf(kid(s, 'rPr')), borders: bordersOf(kid(kid(s, 'tblPr'), 'tblBorders')) });
    }
  }
  const chain = (id: string | undefined): Sty[] => { const out: Sty[] = []; const seen = new Set<string>(); while (id && styles.has(id) && !seen.has(id)) { seen.add(id); const s = styles.get(id)!; out.unshift(s); id = s.based; } return out; };
  const styP = (id?: string): PP => Object.assign({}, ...chain(id ?? defPara).map((s) => s.p));
  const styR = (id?: string): RP => Object.assign({}, ...chain(id).map((s) => s.r));

  /* ---- numbering ---- */
  const numMap = new Map<string, string>();
  const absMap = new Map<string, Map<number, Lvl>>();
  const numS = await text('word/numbering.xml');
  if (numS) {
    const nx = parse(numS);
    for (const a of Array.from(nx.getElementsByTagNameNS(NS_W, 'abstractNum'))) {
      const lv = new Map<number, Lvl>();
      for (const l of kids(a, 'lvl')) {
        const pp = ppOf(kid(l, 'pPr'));
        lv.set(num(wv(l, 'ilvl')) ?? 0, { fmt: wv(kid(l, 'numFmt')) ?? 'decimal', text: wv(kid(l, 'lvlText')) ?? '', start: num(wv(kid(l, 'start'))) ?? 1, left: pp.left, first: pp.first, rp: rpOf(kid(l, 'rPr')) });
      }
      absMap.set(a.getAttributeNS(NS_W, 'abstractNumId') ?? '', lv);
    }
    for (const n of Array.from(nx.getElementsByTagNameNS(NS_W, 'num'))) numMap.set(n.getAttributeNS(NS_W, 'numId') ?? '', wv(kid(n, 'abstractNumId')) ?? '');
  }
  const counters = new Map<string, number[]>();
  const levelOf = (numId: string, il: number) => absMap.get(numMap.get(numId) ?? '')?.get(il);
  const nextLabel = (numId: string, il: number): string | null => {
    const lv = levelOf(numId, il); if (!lv) return null;
    const abs = numMap.get(numId) ?? numId;
    const c = counters.get(abs) ?? [];
    c[il] = (c[il] ?? lv.start - 1) + 1;
    for (let j = il + 1; j < c.length; j++) c[j] = undefined as unknown as number;
    counters.set(abs, c);
    if (lv.fmt === 'none') return '';
    if (lv.fmt === 'bullet') return /[\u0020-\u00ff\u2013-\u25ff]/.test(lv.text) && !/[\uf000-\uf0ff]/.test(lv.text) && lv.text ? lv.text : '\u2022';
    return lv.text.replace(/%(\d)/g, (_m, d: string) => { const j = Number(d) - 1; const l2 = levelOf(numId, j); return fmtNum(l2?.fmt ?? 'decimal', c[j] ?? l2?.start ?? 1); });
  };

  /* ---- relationships, images ---- */
  const relsOf = async (part: string) => {
    const m = new Map<string, string>();
    const s = await text(part.replace(/([^/]+)$/, '_rels/$1.rels'));
    if (s) for (const r of Array.from(parse(s).getElementsByTagName('Relationship'))) m.set(r.getAttribute('Id') ?? '', r.getAttribute('Target') ?? '');
    return m;
  };
  const docRels = await relsOf('word/document.xml');
  const settings = await text('word/settings.xml');
  const evenOdd = !!settings && /<w:evenAndOddHeaders\s*\/?>/.test(settings);

  const out = await PDFDocument.create();
  out.setProducer('MeePDF');
  out.setCreator('MeePDF');
  const fonts = new Map<string, PDFFont>();
  const fontFor = async (name: string | undefined, fam: 'r' | 's' | 'm', b: boolean, i: boolean) => {
    const key = `${name ?? ''}|${fam}${b ? 'b' : ''}${i ? 'i' : ''}`;
    let f = fonts.get(key);
    if (!f) f = (await embedOpenFont(out, name, b, i)) ?? undefined;
    if (!f) {
      const key0 = `${fam}${b ? 'b' : ''}${i ? 'i' : ''}`;
      f = fonts.get(key0);
      if (f) { fonts.set(key, f); return f; }
      const T = StandardFonts;
      const n = fam === 'r' ? (b ? (i ? T.TimesRomanBoldItalic : T.TimesRomanBold) : i ? T.TimesRomanItalic : T.TimesRoman)
        : fam === 's' ? (b ? (i ? T.HelveticaBoldOblique : T.HelveticaBold) : i ? T.HelveticaOblique : T.Helvetica)
          : (b ? (i ? T.CourierBoldOblique : T.CourierBold) : i ? T.CourierOblique : T.Courier);
      f = await out.embedFont(n); fonts.set(key0, f);
    }
    fonts.set(key, f);
    return f;
  };
  const famOf = (name?: string): 'r' | 's' | 'm' => {
    const n = (name ?? '').toLowerCase();
    if (/courier|consolas|mono|menlo|lucida console|typewriter/.test(n)) return 'm';
    if (/arial|helvet|calibri|verdana|tahoma|segoe|inter\b|roboto|sans|trebuchet|gill|futura|lato|montserrat|ubuntu|nunito/.test(n)) return 's';
    if (/times|serif|georgia|garamond|cambria|palatino|book|minion|crimson|baskerville|libre|merriweather|playfair|lora|cardo|charter|didot|caslon|goudy|sylfaen|constantia/.test(n)) return 'r';
    return opt.serif ? 'r' : 's';
  };
  const okCache = new Map<PDFFont, Map<string, boolean>>();
  const encodable = (f: PDFFont, ch: string) => { const cs = customSets.get(f); if (cs) return cs.has(ch.codePointAt(0)!); let m = okCache.get(f); if (!m) { m = new Map(); okCache.set(f, m); } let v = m.get(ch); if (v === undefined) { v = canEncode(f, ch); m.set(ch, v); } return v; };

  const imgCache = new Map<string, PDFImage | null>();
  const imageFor = async (part: string, rels: Map<string, string>, rid: string): Promise<PDFImage | null> => {
    const key = `${part}|${rid}`;
    if (imgCache.has(key)) return imgCache.get(key)!;
    let img: PDFImage | null = null;
    try {
      const tg = rels.get(rid);
      const f = tg && zip.file(tg.startsWith('/') ? tg.slice(1) : `word/${tg}`);
      if (f) {
        const b = await f.async('uint8array');
        if (b[0] === 0x89 && b[1] === 0x50) img = await out.embedPng(b);
        else if (b[0] === 0xff && b[1] === 0xd8) img = await out.embedJpg(b);
        else {
          const bmp = await createImageBitmap(new Blob([b as unknown as BlobPart]));
          const c = document.createElement('canvas'); c.width = bmp.width; c.height = bmp.height;
          c.getContext('2d')!.drawImage(bmp, 0, 0);
          const blob: Blob = await new Promise((r) => c.toBlob((x) => r(x!), 'image/png'));
          img = await out.embedPng(new Uint8Array(await blob.arrayBuffer()));
        }
      }
    } catch { img = null; }
    imgCache.set(key, img);
    return img;
  };

  /* ---- sections ---- */
  const secOf = (sp: El | undefined, els: El[]): Sec => {
    const sz = kid(sp, 'pgSz'), mg = kid(sp, 'pgMar');
    const t = (e: El | undefined, k: string, d: number) => (num(wv(e, k)) ?? d * 20) / 20;
    const hrefs = new Map<string, string>(), frefs = new Map<string, string>();
    for (const r of kids(sp, 'headerReference')) hrefs.set(wv(r, 'type') ?? 'default', r.getAttributeNS(NS_R, 'id') ?? '');
    for (const r of kids(sp, 'footerReference')) frefs.set(wv(r, 'type') ?? 'default', r.getAttributeNS(NS_R, 'id') ?? '');
    const cl = kid(sp, 'cols');
    return { cols: Math.max(1, Math.min(6, num(wv(cl, 'num')) ?? 1)), gap: (num(wv(cl, 'space')) ?? 720) / 20, els, w: t(sz, 'w', 595.3), h: t(sz, 'h', 841.9), top: t(mg, 'top', 72), right: t(mg, 'right', 72), bottom: t(mg, 'bottom', 72), left: t(mg, 'left', 72), hdr: t(mg, 'header', 36), ftr: t(mg, 'footer', 36), titlePg: !!kid(sp, 'titlePg'), start: num(wv(kid(sp, 'pgNumType'), 'start')), type: wv(kid(sp, 'type')) ?? 'nextPage', hrefs, frefs };
  };
  const secs: Sec[] = [];
  let acc: El[] = [];
  for (const ch of Array.from(body.children)) {
    if (ch.localName === 'sectPr') { secs.push(secOf(ch, acc)); acc = []; continue; }
    acc.push(ch);
    const sp = ch.localName === 'p' ? kid(kid(ch, 'pPr'), 'sectPr') : undefined;
    if (sp) { secs.push(secOf(sp, acc)); acc = []; }
  }
  if (acc.length) secs.push(secOf(undefined, acc));
  if (!secs.length) secs.push(secOf(undefined, []));

  const total = { n: 0, used: false };

  /* ---- paragraphs ---- */
  type Ctx = { part: string; rels: Map<string, string>; pageNo: number; pages: number };
  const LH = 1.15, DESC = 0.22;

  async function mkText(s: string, rp: RP, ctx: Ctx, glue: { first: boolean }): Promise<Tok[][]> {
    const fam = famOf(rp.font);
    const font = await fontFor(rp.font, fam, !!rp.b, !!rp.i);
    const base = rp.size ?? 12;
    const size = rp.va ? base * 0.65 : base;
    const rise = rp.va === 'sup' ? base * 0.33 : rp.va === 'sub' ? -base * 0.12 : 0;
    const units: Tok[][] = [];
    s = s.replace(/[\u2011\u2010]/g, '-').replace(/[\u2009\u200a\u2002\u2003\u202f]/g, ' ').replace(/[\u200b\u00ad\ufeff]/g, '').replace(/\u2212/g, '-');
    if (rp.caps) s = s.toUpperCase();
    const mk = (parts: { s: string; size: number }[], space: boolean): Tok => {
      let w = 0;
      for (const p of parts) w += font.widthOfTextAtSize(p.s, p.size) + (rp.sp ?? 0) * p.s.length;
      return { k: 't', parts, font, sp: rp.sp ?? 0, color: rp.color ?? '000000', u: !!rp.u, strike: !!rp.strike, hl: rp.hl, rise, w, size, space, lh: metrics.get(font)?.lh ?? 1.15, ds: metrics.get(font)?.ds ?? 0.22 };
    };
    for (const piece of s.split(/(\s+)/)) {
      if (!piece) continue;
      if (/^\s+$/.test(piece)) { units.push([mk([{ s: ' ', size }], true)]); continue; }
      const unit: Tok[] = [];
      let run = '', runOk = true;
      const flush = async () => {
        if (!run) return;
        if (runOk) {
          if (rp.small) {
            let cur = '', low = false;
            const parts: { s: string; size: number }[] = [];
            for (const ch of run) { const l = ch !== ch.toUpperCase(); if (cur && l !== low) { parts.push({ s: low ? cur.toUpperCase() : cur, size: low ? size * 0.8 : size }); cur = ''; } low = l; cur += ch; }
            if (cur) parts.push({ s: low ? cur.toUpperCase() : cur, size: low ? size * 0.8 : size });
            unit.push(mk(parts, false));
          } else unit.push(mk([{ s: run, size }], false));
        } else {
          const im = await textImage(run, size, `#${rp.color ?? '000000'}`, !!rp.b, !!rp.i, famOf(rp.font) === 'r' ? 'Georgia, "Times New Roman", "Noto Serif", serif' : undefined);
          const img = await out.embedPng(im.png);
          unit.push({ k: 'i', img, w: im.w, h: im.h, drop: size * 0.35 });
        }
        run = '';
      };
      for (const ch of piece) {
        const ok = encodable(font, ch);
        if (run && ok !== runOk) await flush();
        runOk = ok; run += ch;
      }
      await flush();
      if (unit.length) units.push(unit);
    }
    void glue; void ctx;
    return units;
  }

  async function buildPara(p: El, ctx: Ctx, avail: number): Promise<PB> {
    const direct = ppOf(kid(p, 'pPr'));
    const sid = wv(kid(kid(p, 'pPr'), 'pStyle'));
    const sp = styP(sid);
    const m1 = Object.assign({}, sp, direct);
    let lvl: Lvl | undefined;
    if (m1.num && m1.num[0] !== '0') lvl = levelOf(m1.num[0], m1.num[1]);
    const lvInd: PP = lvl ? defined<PP>({ left: lvl.left, first: lvl.first }) : {};
    const pp: PP = Object.assign({}, defP, tblP, sp, lvInd, direct);
    const baseR: RP = Object.assign({}, defR, tblR, styR(sid ?? defPara), rpOf(kid(kid(p, 'pPr'), 'rPr')));
    const markSize = baseR.size ?? 12;
    const left = pp.left ?? 0, right = pp.right ?? 0, first = pp.first ?? 0;
    const units: Tok[][] = [];
    const g = { first: true };

    if (lvl && m1.num) {
      const lab = nextLabel(m1.num[0], m1.num[1]);
      if (lab) {
        const rp: RP = Object.assign({}, baseR, lvl.rp);
        for (const u of await mkText(lab, rp, ctx, g)) units.push(u);
        units.push([{ k: 'gap', w: -1, size: markSize }]);
      }
    }

    const fields: { instr: string; result: boolean; page: boolean }[] = [];
    const skipping = () => fields.some((f) => f.result && f.page);
    const addDrawing = async (x: El, ctx2: Ctx, out: Tok[][], left2: number, right2: number, avail2: number) => {
      const ext = x.getElementsByTagNameNS(NS_WP, 'extent')[0];
      if (!ext) return;
      const anchor = x.getElementsByTagNameNS(NS_WP, 'anchor')[0];
      let w = (num(ext.getAttribute('cx') ?? undefined) ?? 0) / 12700, h = (num(ext.getAttribute('cy') ?? undefined) ?? 0) / 12700;
      if (!(w > 0 && h > 0)) return;
      const wrapNone = anchor && (anchor.getAttribute('behindDoc') === '1' || anchor.getElementsByTagNameNS(NS_WP, 'wrapNone').length > 0);
      let abs: Abs | undefined;
      if (anchor && wrapNone) {
        const pos = (n: string) => { const e = anchor.getElementsByTagNameNS(NS_WP, n)[0]; if (!e) return { rel: 'margin', off: 0, al: undefined as string | undefined }; const po = e.getElementsByTagNameNS(NS_WP, 'posOffset')[0], al = e.getElementsByTagNameNS(NS_WP, 'align')[0]; return { rel: e.getAttribute('relativeFrom') ?? 'margin', off: (num(po?.textContent ?? undefined) ?? 0) / 12700, al: al?.textContent ?? undefined }; };
        const H = pos('positionH'), V = pos('positionV');
        abs = { x: H.off, y: V.off, w, h, rh: H.rel, rv: V.rel, ah: H.al, pad: 0 };
      }
      const tx = x.getElementsByTagNameNS(NS_W, 'txbxContent')[0];
      if (tx) {
        if (!abs) abs = { x: 0, y: 0, w, h, rh: 'margin', rv: 'paragraph', pad: 0 };
        abs.pad = 5.4;
        const sp = Array.from(x.getElementsByTagNameNS('http://schemas.microsoft.com/office/word/2010/wordprocessingShape', 'spPr'))[0] ?? x.getElementsByTagNameNS('http://schemas.openxmlformats.org/drawingml/2006/picture', 'spPr')[0];
        const fl = sp && kid(sp, 'solidFill'), c = fl && kid(fl, 'srgbClr');
        if (c) abs.fill = c.getAttribute('val') ?? undefined;
        const ln = sp && kid(sp, 'ln'), lc = ln && kid(kid(ln, 'solidFill'), 'srgbClr');
        if (ln && lc && !kid(ln, 'noFill')) abs.bd = { w: (num(ln.getAttribute('w') ?? undefined) ?? 9525) / 12700, color: lc.getAttribute('val') ?? '000000' };
        abs.blocks = await buildBlocks(kids(tx, 'p').concat(kids(tx, 'tbl')), ctx2, Math.max(20, w - 2 * abs.pad));
        out.push([{ k: 'i', w: 0, h: 0, drop: 0, abs }]);
        return;
      }
      const blip = x.getElementsByTagNameNS(NS_A, 'blip')[0];
      const rid = blip?.getAttributeNS(NS_R, 'embed');
      if (!rid) return;
      const img = await imageFor(ctx2.part, ctx2.rels, rid);
      if (!img) return;
      if (abs) { out.push([{ k: 'i', img, w: 0, h: 0, drop: 0, abs }]); return; }
      const mx = Math.max(10, avail2 - left2 - right2);
      if (w > mx) { h = h * mx / w; w = mx; }
      out.push([{ k: 'i', img, w, h, drop: 0 }]);
    };
    const walk = async (node: El) => {
      for (const c of Array.from(node.children)) {
        const ln = c.localName;
        if (ln === 'r') {
          const rp: RP = Object.assign({}, baseR, styR(wv(kid(kid(c, 'rPr'), 'rStyle'))), rpOf(kid(c, 'rPr')));
          for (const x of Array.from(c.children)) {
            const xn = x.localName;
            if (xn === 'fldChar') {
              const t = wv(x, 'fldCharType');
              if (t === 'begin') fields.push({ instr: '', result: false, page: false });
              else if (t === 'separate') {
                const f = fields[fields.length - 1];
                if (f) {
                  f.result = true;
                  if (/\bPAGE\b/i.test(f.instr) && !/NUMPAGES|SECTIONPAGES/i.test(f.instr)) { f.page = true; for (const u of await mkText(String(ctx.pageNo), rp, ctx, g)) units.push(u); }
                  else if (/NUMPAGES/i.test(f.instr)) { f.page = true; total.used = true; for (const u of await mkText(String(ctx.pages || 1), rp, ctx, g)) units.push(u); }
                }
              } else if (t === 'end') fields.pop();
            } else if (xn === 'instrText') { const f = fields[fields.length - 1]; if (f && !f.result) f.instr += x.textContent ?? ''; }
            else if (skipping()) continue;
            else if (xn === 't') { for (const u of await mkText(x.textContent ?? '', rp, ctx, g)) units.push(u); }
            else if (xn === 'tab') units.push([{ k: 'tab' }]);
            else if (xn === 'br' || xn === 'cr') units.push([{ k: 'br', page: wv(x, 'type') === 'page' || wv(x, 'type') === 'column' }]);
            else if (xn === 'noBreakHyphen') { for (const u of await mkText('-', rp, ctx, g)) units.push(u); }
            else if (xn === 'drawing' || xn === 'AlternateContent') {
              const dr = xn === 'drawing' ? x : (kid(x, 'Choice') ? Array.from(kid(x, 'Choice')!.getElementsByTagNameNS(NS_W, 'drawing'))[0] : undefined);
              if (dr) await addDrawing(dr, ctx, units, left, right, avail);
            }
          }
        } else if (ln === 'fldSimple') {
          const instr = wv(c, 'instr') ?? '';
          if (/\bPAGE\b/i.test(instr) && !/NUMPAGES/i.test(instr)) { const rp: RP = Object.assign({}, baseR, rpOf(kid(kid(c, 'r'), 'rPr'))); for (const u of await mkText(String(ctx.pageNo), rp, ctx, g)) units.push(u); }
          else if (/NUMPAGES/i.test(instr)) { total.used = true; const rp: RP = Object.assign({}, baseR, rpOf(kid(kid(c, 'r'), 'rPr'))); for (const u of await mkText(String(ctx.pages || 1), rp, ctx, g)) units.push(u); }
          else await walk(c);
        } else if (['hyperlink', 'ins', 'smartTag', 'sdt', 'sdtContent', 'customXml', 'moveTo'].includes(ln)) await walk(c);
      }
    };
    await walk(p);

    const lines = layoutLines(units, pp, avail, left, right, first, markSize);
    return { sid: sid ?? defPara, cs: !!pp.ctx, kind: 'p', lines, before: pp.before ?? 0, after: pp.after ?? 0, keepNext: !!pp.keepNext, keepLines: !!pp.keepLines, pbb: !!pp.pbb, widow: pp.widow !== false, shade: pp.shade, bdr: pp.bdr, x: 0, width: avail };
  }

  const tokW = (t: Tok) => (t.k === 't' || t.k === 'i' || t.k === 'gap' ? t.w : 0);

  function layoutLines(units: Tok[][], pp: PP, avail: number, left: number, right: number, first: number, markSize: number): Line[] {
    const lines: Line[] = [];
    const jc = pp.jc === 'start' ? 'left' : pp.jc === 'end' ? 'right' : pp.jc;
    const rule = pp.rule ?? 'auto';
    const mult = pp.line ? pp.line / 240 : 1;
    const edge = avail - right;
    let items: Item[] = [];
    let x = left + first;
    const lineStart = () => (lines.length === 0 ? left + first : left);
    const hasContent = () => items.some((i) => !(i.tok.k === 't' && i.tok.space) && i.tok.k !== 'gap');
    const tabStops = (): Tab[] => [...(pp.tabs ?? [])].sort((a, b) => a.pos - b.pos);

    const finish = (end: 'soft' | 'br' | 'para', pageBreak = false) => {
      while (items.length && items[items.length - 1].tok.k === 't' && (items[items.length - 1].tok as { space: boolean }).space) items.pop();
      let maxSize = 0, imgH = 0, drop = 0, spaces = 0, maxLh = 0, maxDs = 0;
      for (const it of items) {
        if (it.tok.k === 't') { maxSize = Math.max(maxSize, it.tok.size); maxLh = Math.max(maxLh, it.tok.size * it.tok.lh); maxDs = Math.max(maxDs, it.tok.size * it.tok.ds); if (it.tok.space) spaces++; }
        else if (it.tok.k === 'i') { imgH = Math.max(imgH, it.tok.h + it.tok.drop); drop = Math.max(drop, it.tok.drop); }
        else if (it.tok.k === 'gap') maxSize = Math.max(maxSize, it.tok.size);
      }
      if (!maxSize) maxSize = markSize;
      const single = maxLh || maxSize * LH;
      const dsc = maxDs || maxSize * DESC;
      let h: number, base = single - dsc;
      if (rule === 'exact' && pp.line) { h = pp.line / 20; base = h - dsc; }
      else {
        h = rule === 'atLeast' && pp.line ? Math.max(single, pp.line / 20) : single * (rule === 'auto' ? mult : 1);
        if (imgH) { base = Math.max(base, imgH); h = Math.max(h, base + dsc); }
      }
      const last = items[items.length - 1];
      const lineW = last ? last.x + tokW(last.tok) - lineStart() : 0;
      const startX = lineStart();
      let shift = 0, extra = 0;
      if (jc === 'center') shift = (edge - startX - lineW) / 2;
      else if (jc === 'right') shift = edge - startX - lineW;
      else if ((jc === 'both' || jc === 'distribute') && end === 'soft' && spaces > 0) extra = Math.max(0, (edge - startX - lineW) / spaces);
      if (shift) for (const it of items) it.x += shift;
      lines.push({ items, h, base, extra, pageBreak });
      items = [];
      x = left;
    };

    for (let ui = 0; ui < units.length; ui++) {
      const u = units[ui];
      const t0 = u[0];
      if (t0.k === 'br') { finish('br', t0.page); continue; }
      if (t0.k === 'gap' && t0.w < 0) {
        const lab = items.length ? items[items.length - 1].x + tokW(items[items.length - 1].tok) : x;
        const gw = Math.max(4, left - lab);
        items.push({ tok: { k: 'gap', w: gw, size: t0.size }, x: lab }); x = lab + gw; continue;
      }
      if (t0.k === 'tab') {
        const stops = tabStops();
        let st = stops.find((s) => s.pos > x + 0.5);
        let target: number;
        if (st) {
          target = st.pos;
          if (st.kind === 'right' || st.kind === 'center') {
            let w = 0;
            for (let j = ui + 1; j < units.length && units[j][0].k !== 'tab' && units[j][0].k !== 'br'; j++) for (const t of units[j]) w += tokW(t);
            target = st.kind === 'right' ? st.pos - w : st.pos - w / 2;
            if (target < x) target = x + 4;
          }
        } else if (left > x + 0.5) target = left;
        else target = (Math.floor((x - 0) / 36) + 1) * 36;
        if (target > edge) target = Math.max(x, edge);
        const gw = Math.max(0, target - x);
        items.push({ tok: { k: 'gap', w: gw, leader: st?.leader, size: markSize }, x }); x += gw; st = undefined; continue;
      }
      const w = u.reduce((a, t) => a + tokW(t), 0);
      const isSpace = t0.k === 't' && t0.space;
      if (isSpace) { if (!hasContent()) continue; items.push({ tok: t0, x }); x += w; continue; }
      if (x + w > edge + 0.01 && hasContent()) finish('soft');
      if (x + w > edge + 0.01 && u.length === 1 && u[0].k === 't' && u[0].parts.length === 1) {
        // a single word wider than the line: split it by characters
        const t = u[0];
        let rest = t.parts[0].s;
        while (rest) {
          let n = 1;
          while (n < rest.length && t.font.widthOfTextAtSize(rest.slice(0, n + 1), t.parts[0].size) + t.sp * (n + 1) <= edge - x) n++;
          const piece = rest.slice(0, n);
          const pw = t.font.widthOfTextAtSize(piece, t.parts[0].size) + t.sp * piece.length;
          items.push({ tok: { ...t, parts: [{ s: piece, size: t.parts[0].size }], w: pw }, x }); x += pw;
          rest = rest.slice(n);
          if (rest) finish('soft');
        }
        continue;
      }
      for (const t of u) { items.push({ tok: t, x }); x += tokW(t); }
    }
    finish('para');
    // a page break that ends the paragraph leaves the paragraph mark on the next page
    if (lines.length && lines[lines.length - 1].pageBreak) { items = []; finish('para'); }
    return lines;
  }

  async function buildBlocks(els: El[], ctx: Ctx, width: number): Promise<Block[]> {
    const blocks: Block[] = [];
    for (const e of els) {
      if (e.localName === 'p') blocks.push(await buildPara(e, ctx, width));
      else if (e.localName === 'tbl') blocks.push(await buildTable(e, ctx, width));
      else if (e.localName === 'sdt') blocks.push(...await buildBlocks(kids(kid(e, 'sdtContent'), 'p').concat(kids(kid(e, 'sdtContent'), 'tbl')), ctx, width));
    }
    for (let i = 1; i < blocks.length; i++) { const a = blocks[i - 1], b = blocks[i]; if (a.kind === 'p' && b.kind === 'p' && a.cs && b.cs && a.sid === b.sid) { a.after = 0; b.before = 0; } }
    return blocks;
  }

  const blocksH = (bs: Block[]): number => {
    let h = 0, prevAfter = 0;
    for (const b of bs) {
      if (b.kind === 'p') { h += Math.max(b.before, prevAfter) - prevAfter + b.lines.reduce((a, l) => a + l.h, 0) + b.after; prevAfter = b.after; }
      else { h += b.rows.reduce((a, r) => a + r.h, 0); prevAfter = 0; }
    }
    return h;
  };

  let tblP: PP = {}, tblR: RP = {};
  async function buildTable(t: El, ctx: Ctx, width: number): Promise<TB> {
    const pr = kid(t, 'tblPr');
    const tsty = chain(wv(kid(pr, 'tblStyle')));
    const savedP = tblP, savedR = tblR;
    tblP = Object.assign({}, ...tsty.map((q) => q.p)); tblR = Object.assign({}, ...tsty.map((q) => q.r));
    try { return await buildTable0(t, ctx, width, pr, tsty); } finally { tblP = savedP; tblR = savedR; }
  }
  async function buildTable0(t: El, ctx: Ctx, width: number, pr: El | undefined, tsty: Sty[]): Promise<TB> {
    let tb: Borders = {};
    for (const s of tsty) tb = { ...tb, ...(s.borders ?? {}) };
    tb = { ...tb, ...bordersOf(kid(pr, 'tblBorders')) };
    let grid = kids(kid(t, 'tblGrid'), 'gridCol').map((g) => (num(wv(g, 'w')) ?? 0) / 20);
    const firstRow = kids(t, 'tr')[0];
    const ncols = Math.max(grid.length, ...kids(t, 'tr').map((r) => kids(r, 'tc').reduce((a, c) => a + (num(wv(kid(kid(c, 'tcPr'), 'gridSpan'))) ?? 1), 0)), 1);
    if (!grid.length || grid.every((g) => !g)) {
      const ws = firstRow ? kids(firstRow, 'tc').map((c) => (num(wv(kid(kid(c, 'tcPr'), 'tcW'), 'w')) ?? 0) / 20) : [];
      grid = ws.length === ncols && ws.every((w) => w > 0) ? ws : Array.from({ length: ncols }, () => width / ncols);
    }
    while (grid.length < ncols) grid.push(width / ncols);
    const tw = kid(pr, 'tblW');
    let sum = grid.reduce((a, b) => a + b, 0);
    if (wv(tw, 'type') === 'pct' && num(wv(tw, 'w'))) { const target = width * num(wv(tw, 'w'))! / 5000; grid = grid.map((g) => g * target / sum); sum = target; }
    if (sum > width) { grid = grid.map((g) => g * width / sum); sum = width; }
    const mar = kid(pr, 'tblCellMar');
    const pad = (s: string, d: number) => (num(wv(kid(mar, s), 'w')) ?? d * 20) / 20;
    const padL = pad('left', 5.4) || pad('start', 5.4), padR = pad('right', 5.4) || pad('end', 5.4), padT = pad('top', 0), padB = pad('bottom', 0);
    const rows: Row[] = [];
    const trs = kids(t, 'tr');
    for (let ri = 0; ri < trs.length; ri++) {
      const tr = trs[ri];
      const cells: Cell[] = [];
      let col = 0;
      for (const tc of kids(tr, 'tc')) {
        const tp = kid(tc, 'tcPr');
        const span = num(wv(kid(tp, 'gridSpan'))) ?? 1;
        const x = grid.slice(0, col).reduce((a, b) => a + b, 0);
        const w = grid.slice(col, col + span).reduce((a, b) => a + b, 0);
        col += span;
        const vm = kid(tp, 'vMerge');
        const cont = !!vm && (wv(vm) ?? 'continue') === 'continue';
        const els = kids(tc, 'p').concat(kids(tc, 'tbl')).sort((a, b) => (a.compareDocumentPosition(b) & 4 ? -1 : 1));
        const blocks = cont ? [] : await buildBlocks(els, ctx, Math.max(10, w - padL - padR));
        const fill = wv(kid(tp, 'shd'), 'fill');
        const own = bordersOf(kid(tp, 'tcBorders'));
        const b: Borders = {
          top: ri === 0 ? tb.top : tb.insideH, bottom: ri === trs.length - 1 ? tb.bottom : tb.insideH,
          left: x === 0 ? tb.left : tb.insideV, right: col >= ncols ? tb.right : tb.insideV, ...own,
        };
        cells.push({ x, w, blocks, h: blocksH(blocks) + padT + padB, fill: fill && /^[0-9a-fA-F]{6}$/.test(fill) ? fill : undefined, borders: b, skipTop: cont });
        void padL;
      }
      const hv = num(wv(kid(kid(tr, 'trPr'), 'trHeight'))); 
      rows.push({ cells, h: Math.max(hv ? hv / 20 : 0, ...cells.map((c) => c.h), 8), header: !!kid(kid(tr, 'trPr'), 'tblHeader') });
    }
    (rows as unknown as { pad: number[] }).pad = [padL, padT];
    return { kind: 't', rows, width: sum, x: 0 };
  }

  /* ---- painting ---- */
  const color = (hex: string) => rgb(parseInt(hex.slice(0, 2), 16) / 255, parseInt(hex.slice(2, 4), 16) / 255, parseInt(hex.slice(4, 6), 16) / 255);
  const HL: Record<string, string> = { yellow: 'ffff00', green: '00ff00', cyan: '00ffff', magenta: 'ff00ff', blue: '0000ff', red: 'ff0000', lightGray: 'd3d3d3', darkGray: 'a9a9a9' };

  const geo = { left: 0, top: 0, right: 0, w: 0 };
  function drawLines(page: PDFPage, pageH: number, ox: number, y: number, lines: Line[]) {
    for (const ln of lines) {
      const by = pageH - (y + ln.base);
      let shiftSp = 0;
      for (const it of ln.items) {
        const t = it.tok;
        const x = ox + it.x + shiftSp;
        if (t.k === 't') {
          if (t.space) { shiftSp += ln.extra; continue; }
          let cx = x;
          if (t.hl) { page.drawRectangle({ x, y: by - t.size * 0.22, width: t.w, height: t.size * 1.1, color: color(HL[t.hl] ?? 'ffff00') }); }
          for (const pt of t.parts) {
            if (t.sp) page.pushOperators(pushGraphicsState(), setCharacterSpacing(t.sp));
            page.drawText(pt.s, { x: cx, y: by + t.rise, size: pt.size, font: t.font, color: color(t.color) });
            if (t.sp) page.pushOperators(popGraphicsState());
            cx += t.font.widthOfTextAtSize(pt.s, pt.size) + t.sp * pt.s.length;
          }
          if (t.u) page.drawLine({ start: { x, y: by - t.size * 0.12 }, end: { x: x + t.w, y: by - t.size * 0.12 }, thickness: Math.max(0.4, t.size / 24), color: color(t.color) });
          if (t.strike) page.drawLine({ start: { x, y: by + t.size * 0.3 }, end: { x: x + t.w, y: by + t.size * 0.3 }, thickness: Math.max(0.4, t.size / 24), color: color(t.color) });
        } else if (t.k === 'i' && t.abs) {
          const a = t.abs, g = geo;
          const bx = a.rh === 'page' ? 0 : a.rh === 'character' ? x : g.left;
          const bw = a.rh === 'page' ? g.w : g.w - g.left - g.right;
          const ax = a.ah === 'center' ? bx + (bw - a.w) / 2 : a.ah === 'right' ? bx + bw - a.w : bx + a.x;
          const topPdf = a.rv === 'page' ? 0 : a.rv === 'margin' ? g.top : (pageH - by - ln.base);
          const ay = pageH - (topPdf + a.y) - a.h;
          if (a.fill) page.drawRectangle({ x: ax, y: ay, width: a.w, height: a.h, color: color(a.fill) });
          if (a.bd) page.drawRectangle({ x: ax, y: ay, width: a.w, height: a.h, borderColor: color(a.bd.color), borderWidth: a.bd.w });
          if (t.img) page.drawImage(t.img, { x: ax, y: ay, width: a.w, height: a.h });
          if (a.blocks) { let yy = pageH - (ay + a.h) + a.pad; for (const bk of a.blocks) if (bk.kind === 'p') { yy += bk.before; drawLines(page, pageH, ax + a.pad, yy, bk.lines); yy += bk.lines.reduce((q, l) => q + l.h, 0) + bk.after; } }
        } else if (t.k === 'i' && t.img) page.drawImage(t.img, { x, y: by - t.drop, width: t.w, height: t.h });
        else if (t.k === 'gap' && t.leader && t.leader !== 'none' && t.w > 6) {
          const ch = t.leader === 'underscore' ? '_' : t.leader === 'hyphen' ? '-' : '.';
          const f = fonts.get('s') ?? [...fonts.values()][0];
          if (f) { const cw = f.widthOfTextAtSize(ch, t.size) + 2.5; let gx = x + 2; while (gx + cw < x + t.w - 2) { page.drawText(ch, { x: gx, y: by, size: t.size, font: f, color: rgb(0.3, 0.3, 0.3) }); gx += cw; } }
        }
        if (t.k === 'gap' && false) shiftSp += 0;
      }
      y += ln.h;
    }
  }

  /* ---- pagination ---- */
  let sectionsOut = 0;
  const render = async (pagesTotal: number) => {
    sectionsOut++;
    const pdf = out;
    for (let i = pdf.getPageCount() - 1; i >= 0; i--) pdf.removePage(i);
    counters.clear();
    let page!: PDFPage;
    let pageH = 0, y = 0, bottom = 0, atTop = true, forced = true, pageNo = 0, secPageIdx = 0;
    let sec!: Sec, width = 0, colIdx = 0, colX = 0, colTop = 0;
    const inherit = { h: new Map<string, string>(), f: new Map<string, string>() };
    const partCache = new Map<string, { x: Document; rels: Map<string, string>; path: string } | null>();
    const partOf = async (rid: string, rels: Map<string, string>) => {
      const tg = rels.get(rid); if (!tg) return null;
      if (partCache.has(tg)) return partCache.get(tg)!;
      const path = tg.startsWith('/') ? tg.slice(1) : `word/${tg}`;
      const s = await text(path);
      const v = s ? { x: parse(s), rels: await relsOf(path), path } : null;
      partCache.set(tg, v); return v;
    };
    let tableHead: { rows: Row[]; tbl: TB } | null = null;

    const hf = async (which: 'h' | 'f') => {
      const refs = which === 'h' ? inherit.h : inherit.f;
      const kind = secPageIdx === 0 && sec.titlePg ? 'first' : evenOdd && pageNo % 2 === 0 ? 'even' : 'default';
      const rid = refs.get(kind);
      if (!rid) return { blocks: [] as Block[], h: 0 };
      const part = await partOf(rid, docRels);
      if (!part) return { blocks: [] as Block[], h: 0 };
      const root = part.x.documentElement;
      const bs = await buildBlocks(kids(root, 'p').concat(kids(root, 'tbl')), { part: part.path, rels: part.rels, pageNo, pages: pagesTotal }, sec.w - sec.left - sec.right);
      return { blocks: bs, h: blocksH(bs) };
    };

    const paintBlocks = (bs: Block[], x: number, top: number) => {
      let yy = top;
      for (const b of bs) {
        if (b.kind === 'p') { yy += b.before; drawLines(page, pageH, x, yy, b.lines); yy += b.lines.reduce((a, l) => a + l.h, 0) + b.after; }
      }
    };

    const newPage = async (isForced: boolean) => {
      if (!isForced && sec.cols > 1 && colIdx < sec.cols - 1) { colIdx++; colX = sec.left + colIdx * (width + sec.gap); y = colTop; atTop = true; forced = false; return; }
      colIdx = 0; colX = sec.left;
      page = pdf.addPage([sec.w, sec.h]); geo.left = sec.left; geo.top = sec.top; geo.right = sec.right; geo.w = sec.w;
      pageH = sec.h; pageNo++; secPageIdx = sec.start != null && secPageIdx === -1 ? 0 : secPageIdx;
      const hd = await hf('h'), ft = await hf('f');
      paintBlocks(hd.blocks, sec.left, sec.hdr);
      paintBlocks(ft.blocks, sec.left, sec.h - sec.ftr - ft.h);
      y = Math.max(sec.top, hd.blocks.length ? sec.hdr + hd.h + 2 : 0);
      bottom = sec.h - Math.max(sec.bottom, ft.blocks.length ? sec.ftr + ft.h + 2 : 0);
      colTop = y;
      atTop = true; forced = isForced;
      secPageIdx++;
      if (tableHead && !isForced) { for (const r of tableHead.rows) paintRow(tableHead.tbl, r); }
    };

    const paintRow = (tb: TB, row: Row) => {
      const padL = (tb.rows as unknown as { pad: number[] }).pad[0], padT = (tb.rows as unknown as { pad: number[] }).pad[1];
      for (const c of row.cells) {
        const x0 = colX + tb.x + c.x, top = pageH - y;
        if (c.fill) page.drawRectangle({ x: x0, y: top - row.h, width: c.w, height: row.h, color: color(c.fill) });
        let yy = y + padT;
        let prevAfter = 0;
        for (const b of c.blocks) {
          if (b.kind === 'p') { yy += Math.max(b.before, prevAfter) - prevAfter; drawLines(page, pageH, x0 + padL, yy, b.lines); yy += b.lines.reduce((a, l) => a + l.h, 0) + b.after; prevAfter = b.after; }
        }
        const ln = (s: 'top' | 'bottom' | 'left' | 'right', sx: number, sy: number, ex: number, ey: number) => {
          const b = c.borders[s]; if (!b || !b.w) return;
          page.drawLine({ start: { x: sx, y: sy }, end: { x: ex, y: ey }, thickness: b.w, color: color(b.color) });
        };
        if (!c.skipTop) ln('top', x0, top, x0 + c.w, top);
        ln('bottom', x0, top - row.h, x0 + c.w, top - row.h);
        ln('left', x0, top, x0, top - row.h);
        ln('right', x0 + c.w, top, x0 + c.w, top - row.h);
      }
      y += row.h;
    };

    let first = true;
    for (let si = 0; si < secs.length; si++) {
      sec = secs[si];
      if (sec.hrefs.size) for (const [k, v] of sec.hrefs) inherit.h.set(k, v);
      if (sec.frefs.size) for (const [k, v] of sec.frefs) inherit.f.set(k, v);
      // the page size or margins can be overridden by the options
      if (opt.page !== 'doc') { const [pw, ph] = opt.page === 'letter' ? [612, 792] : [595.28, 841.89]; const k = Math.min(1, pw / sec.w); sec = { ...sec, w: pw, h: ph, left: sec.left * k, right: sec.right * k, top: sec.top * k, bottom: sec.bottom * k }; }
      if (opt.landscape && sec.w < sec.h) sec = { ...sec, w: sec.h, h: sec.w };
      width = Math.max(50, (sec.w - sec.left - sec.right - (sec.cols - 1) * sec.gap) / sec.cols);
      const continuous = !first && sec.type === 'continuous' && page && pageH === sec.h;
      if (sec.start != null) pageNo = sec.start - 1 - (continuous ? 0 : 0);
      if (!continuous) { secPageIdx = 0; if (sec.start != null) pageNo = sec.start - 1; else if (first) pageNo = 0; }
      const blocks = await buildBlocks(sec.els, { part: 'word/document.xml', rels: docRels, pageNo: 0, pages: pagesTotal }, width);
      // page numbers inside the body are resolved while laying out, so rebuild with the right number as pages start
      void blocks;
      if (!continuous) { if (!first && page && sec.start == null) { /* pageNo continues */ } await newPage(true); }
      first = false;
      colIdx = 0; colX = sec.left; if (continuous) colTop = y;
      for (let bi = 0; bi < blocks.length; bi++) {
        const b = blocks[bi];
        if (b.kind === 'p') {
          const need = (pb: PB, dropBefore: boolean) => (dropBefore ? 0 : pb.before) + pb.lines.reduce((a, l) => a + l.h, 0) + pb.after;
          if (b.pbb && !atTop) await newPage(true);
          let drop = atTop && !forced;
          // keep with next: this block and the next one's opening lines must share a page
          if (b.keepNext && !atTop) {
            let h = need(b, drop), j = bi + 1, ok = true;
            while (j < blocks.length) {
              const nb = blocks[j];
              if (nb.kind !== 'p') { h += nb.rows[0]?.h ?? 0; break; }
              if (nb.pbb) { ok = false; break; }
              const take = nb.keepLines || nb.lines.length < 3 ? nb.lines.reduce((a, l) => a + l.h, 0) : nb.lines[0].h + nb.lines[1].h;
              h += nb.before + take;
              if (!nb.keepNext) break;
              h += nb.lines.reduce((a, l) => a + l.h, 0) - take + nb.after;
              j++;
            }
            if (ok && y + h > bottom) { await newPage(false); drop = true; }
          }
          let from = 0;
          let before = drop ? 0 : b.before;
          const total = b.lines.length;
          while (from < total) {
            const remain = bottom - y - before;
            let k = 0, hh = 0;
            while (from + k < total && hh + b.lines[from + k].h <= remain + 0.01) { hh += b.lines[from + k].h; k++; }
            // lines forced to end the page
            for (let q = 0; q < k; q++) if (b.lines[from + q].pageBreak) { k = q + 1; break; }
            const left = total - from;
            if (k < left && !b.lines[from + k - 1]?.pageBreak) {
              const mustMove = !atTop && (b.keepLines && from === 0 || (b.widow && k < 2 && from === 0 && total >= 2) || k === 0);
              if (mustMove) { await newPage(false); before = 0; continue; }
              if (b.widow && left - k < 2 && k > 2) k -= 1;
              if (k === 0) k = 1;
            }
            y += before; before = 0;
            const lines = b.lines.slice(from, from + k);
            if (b.shade) page.drawRectangle({ x: colX, y: pageH - y - lines.reduce((a, l) => a + l.h, 0), width, height: lines.reduce((a, l) => a + l.h, 0), color: color(b.shade) });
            drawLines(page, pageH, colX, y, lines);
            const lh = lines.reduce((a, l) => a + l.h, 0);
            const bl = (bd: { w: number; color: string } | undefined, yy: number) => { if (bd && bd.w) page.drawLine({ start: { x: colX, y: pageH - yy }, end: { x: colX + width, y: pageH - yy }, thickness: bd.w, color: color(bd.color) }); };
            if (from === 0) bl(b.bdr?.top, y);
            if (from + k >= total) bl(b.bdr?.bottom, y + lh + 1);
            y += lh;
            atTop = false;
            from += k;
            const brk = lines[lines.length - 1].pageBreak;
            if (from < total) { await newPage(!!brk); before = 0; }
            else if (brk) { /* paragraph ended exactly at the break */ }
          }
          y += b.after;
        } else {
          tableHead = null;
          const heads = b.rows.filter((r, i) => r.header && b.rows.slice(0, i).every((q) => q.header));
          for (const row of b.rows) {
            if (y + row.h > bottom + 0.01 && !atTop) { await newPage(false); }
            else if (y + row.h > bottom + 0.01 && atTop && row.h > bottom - y) { /* taller than a page: draw as is */ }
            if (!row.header && heads.length && atTop === false) tableHead = { rows: heads, tbl: b };
            const cp = page;
            paintRow(b, row);
            void cp;
            atTop = false;
            tableHead = heads.length ? { rows: heads, tbl: b } : null;
          }
          tableHead = null;
        }
      }
    }
    return pdf.getPageCount();
  };

  let pages = await render(0);
  if (total.used) pages = await render(pages);
  void sectionsOut; void pages;
  return out.save();
}
