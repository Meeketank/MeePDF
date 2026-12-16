import { createWorker, type Worker } from 'tesseract.js';

const base = import.meta.env.BASE_URL;
export const OCR_LANGS: [string, string][] = [
  ['eng', 'English'], ['hin', 'Hindi'], ['spa', 'Spanish'], ['fra', 'French'], ['deu', 'German'], ['por', 'Portuguese'], ['ita', 'Italian'],
  ['ara', 'Arabic'], ['rus', 'Russian'], ['ben', 'Bengali'], ['tam', 'Tamil'], ['tel', 'Telugu'], ['mar', 'Marathi'], ['guj', 'Gujarati'],
  ['chi_sim', 'Chinese (Simplified)'], ['jpn', 'Japanese'], ['kor', 'Korean'], ['tur', 'Turkish'], ['nld', 'Dutch'],
];

export type OcrWord = { text: string; x0: number; y0: number; x1: number; y1: number };
let cached: { lang: string; w: Worker } | null = null;

/** English ships inside the app. Other languages are downloaded once from the public tessdata mirror. */
export async function ocrWorker(lang: string, onProgress?: (p: number) => void) {
  if (cached?.lang === lang) return cached.w;
  await cached?.w.terminate();
  const local = lang === 'eng';
  const w = await createWorker(lang, 1, {
    workerPath: `${base}vendor/tess/worker.min.js`,
    corePath: `${base}vendor/tess/core`,
    langPath: local ? `${base}vendor/tess/lang` : 'https://cdn.jsdelivr.net/npm/@tesseract.js-data/' + lang + '/4.0.0_best_int',
    gzip: true,
    logger: (m: { status: string; progress: number }) => { if (m.status === 'recognizing text') onProgress?.(m.progress); },
  });
  cached = { lang, w };
  return w;
}

export async function ocrCanvas(c: HTMLCanvasElement, lang: string, onProgress?: (p: number) => void) {
  const w = await ocrWorker(lang, onProgress);
  const { data } = await w.recognize(c, {}, { blocks: true });
  const words: OcrWord[] = [];
  for (const b of data.blocks ?? []) for (const p of b.paragraphs) for (const l of p.lines) for (const wd of l.words) words.push({ text: wd.text, ...{ x0: wd.bbox.x0, y0: wd.bbox.y0, x1: wd.bbox.x1, y1: wd.bbox.y1 } });
  return { text: data.text, words };
}
export async function closeOcr() { await cached?.w.terminate(); cached = null; }
