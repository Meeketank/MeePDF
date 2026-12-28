// Runs after vite build: writes one static, crawlable HTML page per tool plus sitemap.xml.
import fs from 'node:fs';
import path from 'node:path';
const dist = path.resolve(process.argv[2] ?? 'dist');
const SITE = 'https://meepdf.meeket.in';
const seo = JSON.parse(fs.readFileSync('src/seo-data.json', 'utf8'));
const names = {};
for (const f of ['organize', 'pdfedit', 'secure', 'convert', 'intel', 'interactive']) {
  const t = fs.readFileSync(`src/tools/${f}.ts`, 'utf8');
  for (const m of t.matchAll(/\bid: '([\w]+)', name: '([^']+)'/g)) names[m[1]] = m[2];
}
const nm = (id) => names[id] ?? id;
const esc = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const base = fs.readFileSync(path.join(dist, 'index.html'), 'utf8');
const ld = (o) => `<script type="application/ld+json">${JSON.stringify(o).replace(/</g, '\\u003c')}</script>`;
const app = (name, desc, url) => ({ '@type': 'WebApplication', name, description: desc, url, applicationCategory: 'UtilitiesApplication', operatingSystem: 'Any', browserRequirements: 'Requires a modern browser', offers: { '@type': 'Offer', price: '0', priceCurrency: 'USD' }, publisher: { '@type': 'Organization', name: 'MeePDF', url: SITE } });

function page(file, title, desc, url, bodyHtml, jsonld) {
  let h = base
    .replace(/<title>.*?<\/title>/, `<title>${esc(title)}</title>`)
    .replace(/(<meta name="description" content=")[^"]*/, `$1${esc(desc)}`)
    .replace(/(<link rel="canonical" href=")[^"]*/, `$1${url}`)
    .replace(/(<meta property="og:title" content=")[^"]*/, `$1${esc(title)}`)
    .replace(/(<meta property="og:description" content=")[^"]*/, `$1${esc(desc)}`)
    .replace(/(<meta property="og:url" content=")[^"]*/, `$1${url}`)
    .replace('</head>', `  <meta name="twitter:title" content="${esc(title)}" />\n  <meta name="twitter:description" content="${esc(desc)}" />\n  <meta name="twitter:image" content="${SITE}/og-image.png" />\n  ${jsonld.map(ld).join('\n  ')}\n</head>`)
    .replace('<div id="app"></div>', `<div id="app"><main>${bodyHtml}${FAMILY}</main></div>`);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, h);
}
const FAMILY = `<footer><p>More free MeeBuilds applications by Meeket Tank: <a href="https://meebi.meeket.in/">MeeBI</a> · <a href="https://meeforms.meeket.in/">MeeForms</a> · <a href="https://meesite.meeket.in/">MeeSite</a> · <a href="https://meecut.meeket.in/">MeeCut</a> · <a href="https://meebg.meeket.in/">MeeBG</a> · <a href="https://meedwell.meeket.in/">MeeDwell</a> · <a href="https://meedraw.meeket.in/">MeeDraw</a> · <a href="https://meepic.meeket.in/">MeePic</a> · <a href="https://meeslide.meeket.in/">MeeSlide</a> · <a href="https://meedoc.meeket.in/">MeeDoc</a> · <a href="https://meebuilds.meeket.in/">MeeBuilds</a> (all apps, one account)</p></footer>`;
const links = seo.map((s) => `<li><a href="/${s.slug}">${esc(nm(s.id))}</a></li>`).join('');
const urls = [{ loc: '/', p: '1.0' }, { loc: '/tools', p: '0.8' }];

page(path.join(dist, 'index.html'), 'MeePDF: Free PDF Tools Online, Private and No Upload',
  'Merge, split, compress, convert, edit, sign and OCR PDF files for free. Everything runs in your browser, so your files never leave your device.', `${SITE}/`,
  `<h1>Free PDF tools that run in your browser</h1><p>Merge, split, compress, convert, edit, sign and OCR PDF files. No upload, no sign-in, no watermark.</p><ul>${links}</ul>`,
  [{ '@context': 'https://schema.org', '@graph': [app('MeePDF', 'Free PDF tools that run in your browser.', `${SITE}/`), { '@type': 'WebSite', name: 'MeePDF', url: `${SITE}/` }, { '@type': 'ItemList', itemListElement: seo.map((s, i) => ({ '@type': 'ListItem', position: i + 1, url: `${SITE}/${s.slug}`, name: nm(s.id) })) }] }]);
page(path.join(dist, 'tools', 'index.html'), 'All PDF tools: merge, split, compress, convert, edit | MeePDF',
  'Every MeePDF tool in one place: merge, split, compress, convert, edit, sign and OCR PDF files free in your browser.', `${SITE}/tools`,
  `<h1>All PDF tools</h1><ul>${links}</ul>`, [{ '@context': 'https://schema.org', '@type': 'BreadcrumbList', itemListElement: [{ '@type': 'ListItem', position: 1, name: 'MeePDF', item: `${SITE}/` }, { '@type': 'ListItem', position: 2, name: 'All tools', item: `${SITE}/tools` }] }]);

for (const s of seo) {
  const url = `${SITE}/${s.slug}`;
  const title = `${s.title} | MeePDF`;
  const body = `<nav><a href="/">MeePDF</a> / <a href="/tools">All tools</a></nav><h1>${esc(nm(s.id))}</h1><p>${esc(s.desc)}</p>
<h2>How to use ${esc(nm(s.id))}</h2><ol>${s.steps.map((x) => `<li>${esc(x)}</li>`).join('')}</ol>
<h2>Questions people ask</h2>${s.faq.map(([q, a]) => `<details><summary>${esc(q)}</summary><p>${esc(a)}</p></details>`).join('')}
<h2>Related tools</h2><p>${s.rel.map((r) => `<a href="/${seo.find((x) => x.id === r).slug}">${esc(nm(r))}</a>`).join(' ')}</p>
<h2>All tools</h2><ul>${links}</ul>`;
  page(path.join(dist, s.slug, 'index.html'), title, s.desc, url, body, [{
    '@context': 'https://schema.org', '@graph': [
      { ...app(nm(s.id), s.desc, url), keywords: s.kw },
      { '@type': 'HowTo', name: `How to use ${nm(s.id)}`, step: s.steps.map((t, i) => ({ '@type': 'HowToStep', position: i + 1, text: t })) },
      { '@type': 'FAQPage', mainEntity: s.faq.map(([q, a]) => ({ '@type': 'Question', name: q, acceptedAnswer: { '@type': 'Answer', text: a } })) },
      { '@type': 'BreadcrumbList', itemListElement: [{ '@type': 'ListItem', position: 1, name: 'MeePDF', item: `${SITE}/` }, { '@type': 'ListItem', position: 2, name: nm(s.id), item: url }] }] }]);
  urls.push({ loc: `/${s.slug}`, p: '0.9' });
}
const legal = JSON.parse(fs.readFileSync('src/legal.json', 'utf8'));
for (const [key, d] of Object.entries(legal)) {
  const url = `${SITE}/${key}`;
  const body = `<nav><a href="/">MeePDF</a></nav><h1>${esc(d.title)}</h1><p>Last updated ${esc(d.updated)}</p>${d.sections.map(([hd, ps]) => `<h2>${esc(hd)}</h2>${ps.map((t) => `<p>${esc(t)}</p>`).join('')}`).join('')}`;
  page(path.join(dist, key, 'index.html'), `${d.title} | MeePDF by Meeket Tank`, d.desc, url, body, [{ '@context': 'https://schema.org', '@type': 'WebPage', name: d.title, url, dateModified: '2026-12-26', isPartOf: { '@type': 'WebSite', name: 'MeePDF', url: `${SITE}/` } }]);
  urls.push({ loc: `/${key}`, p: '0.3' });
}
fs.writeFileSync(path.join(dist, 'sitemap.xml'), `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls.map((u) => `<url><loc>${SITE}${u.loc}</loc><priority>${u.p}</priority></url>`).join('\n')}\n</urlset>\n`);
console.log('seo pages:', urls.length);
