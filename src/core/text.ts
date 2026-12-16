import type { PDFFont } from 'pdf-lib';

export const canEncode = (font: PDFFont, s: string) => {
  try { font.encodeText(s); return true; } catch { return false; }
};

/** Draws text with the browser's own fonts so any script (Hindi, Arabic, CJK) can still be placed in a PDF. */
export async function textImage(text: string, size: number, color: string, bold = false, italic = false, family = 'Helvetica, Arial, "Noto Sans", sans-serif') {
  const k = 3;
  const font = `${italic ? 'italic ' : ''}${bold ? 'bold ' : ''}${size * k}px ${family}`;
  const c = document.createElement('canvas');
  const g = c.getContext('2d')!;
  g.font = font;
  const w = Math.ceil(g.measureText(text).width) + 4;
  const h = Math.ceil(size * k * 1.4);
  c.width = w; c.height = h;
  const g2 = c.getContext('2d')!;
  g2.font = font; g2.fillStyle = color; g2.textBaseline = 'middle';
  g2.fillText(text, 2, h / 2);
  const blob: Blob = await new Promise((r) => c.toBlob((b) => r(b!), 'image/png'));
  return { png: new Uint8Array(await blob.arrayBuffer()), w: w / k, h: h / k };
}
