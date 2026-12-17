// Copies runtime assets (wasm, workers, fonts, OCR data) from node_modules so the app works fully offline.
import { cpSync, mkdirSync, existsSync, readdirSync } from 'node:fs';
const v = 'public/vendor';
mkdirSync(`${v}/tess`, { recursive: true });
mkdirSync(`${v}/pdfjs`, { recursive: true });
const nm = 'node_modules';
const pairs = [
  [`${nm}/tesseract.js/dist/worker.min.js`, `${v}/tess/worker.min.js`],
  [`${nm}/@tesseract.js-data/eng/4.0.0_best_int/eng.traineddata.gz`, `${v}/tess/lang/eng.traineddata.gz`],
  [`${nm}/pdfjs-dist/standard_fonts`, `${v}/pdfjs/standard_fonts`],
  [`${nm}/pdfjs-dist/cmaps`, `${v}/pdfjs/cmaps`],
  [`${nm}/pdfjs-dist/wasm`, `${v}/pdfjs/wasm`],
  [`${nm}/@neslinesli93/qpdf-wasm/dist/qpdf.wasm`, `${v}/qpdf.wasm`],
];
mkdirSync(`${v}/tess/core`, { recursive: true });
for (const f of readdirSync(`${nm}/tesseract.js-core`)) if (/lstm/.test(f) && !/\.wasm$/.test(f)) cpSync(`${nm}/tesseract.js-core/${f}`, `${v}/tess/core/${f}`);
for (const [a, b] of pairs) {
  if (!existsSync(a)) { console.warn('missing', a); continue; }
  mkdirSync(b.replace(/\/[^/]+$/, ''), { recursive: true });
  cpSync(a, b, { recursive: true });
}

// Open fonts used to keep the look of Word files (metric twins of Arial, Times, Calibri, Cambria, Courier plus common web fonts).
const FONT_PKGS = ['carlito', 'caladea', 'arimo', 'tinos', 'cousine', 'crimson-text', 'inter', 'open-sans', 'roboto', 'lato', 'lora', 'merriweather', 'playfair-display', 'montserrat', 'poppins', 'source-sans-3', 'nunito'];
mkdirSync(`${v}/fonts`, { recursive: true });
for (const pkg of FONT_PKGS) for (const w of [400, 700]) for (const st of ['normal', 'italic']) {
  const f = `${nm}/@fontsource/${pkg}/files/${pkg}-latin-${w}-${st}.woff`;
  if (existsSync(f)) cpSync(f, `${v}/fonts/${pkg}-${w}-${st}.woff`);
}
