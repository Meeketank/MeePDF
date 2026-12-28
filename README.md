# MeePDF

Free PDF tools that run entirely in the browser. No uploads, no watermark. Signing in with a MeeBuilds account is optional. A MeeBuilds Application (MeeBI, MeeForms, MeeSite, MeeCut, MeePDF, MeeBG, MeeDwell, MeePic, MeeDoc, MeeSlide, MeeDraw).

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

Import the repo. Framework preset "Other", build `npm run build`, output `dist` (already in vercel.json). Routing uses path URLs (cleanUrls and the static pages written by scripts/seo.mjs). English OCR data is bundled.

## Sign-in

Optional MeeBuilds sign-in (Google, Firebase project `meeket-in`, src/account/). It reads and writes only `users/{uid}` (name, email, phone, organization, jobTitle). The domain meepdf.meeket.in must be in Firebase Authentication > Authorized domains, and in MeeForms' CORS list for account deletion. Privacy Policy and Terms text lives in src/legal.json.

## Notes

Dependencies are pinned to exact versions with a committed lockfile. Honest limits of each tool are shown on its page.
