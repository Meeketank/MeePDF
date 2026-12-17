import fontkit from '@pdf-lib/fontkit';
import type { PDFDocument, PDFFont } from 'pdf-lib';

/** Document font name to the bundled open font that looks (and measures) the same or closest. */
const PKG: [RegExp, string][] = [
  [/calibri|carlito/i, 'carlito'], [/cambria|caladea/i, 'caladea'], [/arial|helvetica|arimo|liberation sans/i, 'arimo'],
  [/times|tinos|liberation serif/i, 'tinos'], [/courier|cousine|liberation mono/i, 'cousine'], [/crimson/i, 'crimson-text'],
  [/^inter\b|\binter\b/i, 'inter'], [/open sans/i, 'open-sans'], [/roboto/i, 'roboto'], [/lato/i, 'lato'], [/lora/i, 'lora'],
  [/merriweather/i, 'merriweather'], [/playfair/i, 'playfair-display'], [/montserrat/i, 'montserrat'], [/poppins/i, 'poppins'],
  [/source sans/i, 'source-sans-3'], [/nunito/i, 'nunito'],
  // close stand-ins for fonts that are not free to ship
  [/georgia|garamond|palatino|book antiqua|baskerville|minion|constantia|sylfaen/i, 'lora'],
  [/verdana|tahoma|segoe|trebuchet|gill sans|futura/i, 'open-sans'],
];
export const pkgFor = (name?: string) => { if (!name) return null; for (const [re, p] of PKG) if (re.test(name)) return p; return null; };

const bytes = new Map<string, Promise<Uint8Array | null>>();
const fetchFont = (file: string) => {
  let p = bytes.get(file);
  if (!p) { p = fetch(`${import.meta.env.BASE_URL}vendor/fonts/${file}.woff`).then(async (r) => (r.ok && /font|octet/.test(r.headers.get('content-type') ?? 'font') ? new Uint8Array(await r.arrayBuffer()) : null)).catch(() => null); bytes.set(file, p); }
  return p;
};

const done = new WeakSet<PDFDocument>();
export const customSets = new WeakMap<PDFFont, Set<number>>();
export const metrics = new WeakMap<PDFFont, { lh: number; ds: number }>();

/** Embeds the bundled font for a document font name, or returns null when there is none. */
export async function embedOpenFont(doc: PDFDocument, name: string | undefined, bold: boolean, italic: boolean): Promise<PDFFont | null> {
  const pkg = pkgFor(name);
  if (!pkg) return null;
  const w = bold ? 700 : 400;
  const data = (await fetchFont(`${pkg}-${w}-${italic ? 'italic' : 'normal'}`)) ?? (await fetchFont(`${pkg}-${w}-normal`)) ?? (await fetchFont(`${pkg}-400-normal`));
  if (!data) return null;
  if (!done.has(doc)) { doc.registerFontkit(fontkit); done.add(doc); }
  const f = await doc.embedFont(data, { subset: true });
  const k = (f as unknown as { embedder: { font: { characterSet: number[]; ascent: number; descent: number; lineGap: number; unitsPerEm: number } } }).embedder.font;
  customSets.set(f, new Set(k.characterSet));
  metrics.set(f, { lh: (k.ascent - k.descent + k.lineGap) / k.unitsPerEm, ds: -k.descent / k.unitsPerEm });
  return f;
}

const OWN = new Set(['crimson-text', 'inter', 'open-sans', 'roboto', 'lato', 'lora', 'merriweather', 'playfair-display', 'montserrat', 'poppins', 'source-sans-3', 'nunito']);
const inflate = async (d: Uint8Array) => new Uint8Array(await new Response(new Blob([d as unknown as BlobPart]).stream().pipeThrough(new DecompressionStream('deflate'))).arrayBuffer());

/** TrueType bytes of a bundled open font (unwrapped from WOFF) so a Word file can carry the real font. Null when it is not one of ours. */
export async function ttfFor(face: string, bold: boolean, italic: boolean): Promise<Uint8Array | null> {
  const pkg = pkgFor(face);
  if (!pkg || !OWN.has(pkg)) return null;
  const woff = (await fetchFont(`${pkg}-${bold ? 700 : 400}-${italic ? 'italic' : 'normal'}`)) ?? (await fetchFont(`${pkg}-${bold ? 700 : 400}-normal`));
  if (!woff) return null;
  const dv = new DataView(woff.buffer, woff.byteOffset, woff.byteLength);
  if (dv.getUint32(0) !== 0x774f4646) return null;
  const n = dv.getUint16(12), parts: { tag: number; sum: number; data: Uint8Array }[] = [];
  for (let k = 0; k < n; k++) {
    const o = 44 + k * 20, off = dv.getUint32(o + 4), cl = dv.getUint32(o + 8), ol = dv.getUint32(o + 12);
    const raw = woff.subarray(off, off + cl);
    parts.push({ tag: dv.getUint32(o), sum: dv.getUint32(o + 16), data: cl < ol ? await inflate(raw) : raw });
  }
  const head = 12 + 16 * n;
  let size = head; for (const t of parts) size += (t.data.length + 3) & ~3;
  const out = new Uint8Array(size), ov = new DataView(out.buffer);
  ov.setUint32(0, dv.getUint32(4)); ov.setUint16(4, n);
  const pw = 2 ** Math.floor(Math.log2(n)); ov.setUint16(6, pw * 16); ov.setUint16(8, Math.log2(pw)); ov.setUint16(10, n * 16 - pw * 16);
  let pos = head;
  parts.forEach((t, k) => { const o = 12 + k * 16; ov.setUint32(o, t.tag); ov.setUint32(o + 4, t.sum); ov.setUint32(o + 8, pos); ov.setUint32(o + 12, t.data.length); out.set(t.data, pos); pos += (t.data.length + 3) & ~3; });
  return out;
}
