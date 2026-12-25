# MeePDF

Free PDF tools that run entirely in the browser. No uploads, no sign-in, no watermark. Part of the MeeApps family (MeeBI, MeeForms, MeeSite, MeeVI, MeePDF, MeeBG).

34 tools: merge, split, remove and extract pages, organize, scan to PDF, compress, repair, OCR, JPG/Word/Excel/PowerPoint/HTML to PDF, PDF to JPG/Word/PowerPoint/Excel/Markdown/PDF/A, rotate, page numbers, watermark, crop, edit, forms, protect, unlock, sign, redact, compare, summarizer, translate, workflows.

## Run

```
npm ci
npm run dev        # copies wasm, workers and OCR data into public/vendor first
npm test           # unit tests
npm run build      # typecheck + production build into dist/
node tests/e2e.mjs && node tests/interactive.mjs   # headless Chromium runs (needs playwright and python3 tests/gen_fixtures.py)
```

## Deploy (Vercel)

Import the repo. Framework preset "Other", build `npm run build`, output `dist` (already in vercel.json). Routing is hash based, so no rewrites are needed. The app works offline after first load, English OCR data is bundled.

## Notes

Dependencies are pinned to exact versions with a committed lockfile. Honest limits of each tool are shown on its page.
