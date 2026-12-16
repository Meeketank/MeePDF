import { CATS, TOOLS, byId } from '../tools/registry';
import { h, svgIcon } from './dom';

const POPULAR = ['merge', 'split', 'compress', 'pdf2word', 'word2pdf', 'pdf2jpg', 'jpg2pdf', 'edit', 'sign', 'ocr', 'protect', 'organize'];

const hero = () => h('section.lhero', h('div.wrap.lgrid',
  h('div.ltext',
    h('span.eyebrow', 'Free. Private. No sign-up.'),
    h('h1', 'PDF tools that stay on your device'),
    h('p', 'Merge, split, compress, convert, edit, sign and scan. MeePDF does the work inside your browser, so your documents are never uploaded anywhere.'),
    h('div.cta', h('a.btn.big.inline', { href: '#/tools' }, 'Browse all tools'), h('a.btn.ghost.big.inline', { href: '#/tool/merge' }, 'Merge PDF')),
    h('ul.trust', ...['No uploads', 'No watermark', 'No file limits', 'Works offline'].map((t) => h('li', svgIcon('<path d="M5 12l4 4 10-10"/>', 16), t)))),
  h('div.lart', art())));

function art() {
  const wrap = h('div.artbox');
  wrap.innerHTML = `<svg viewBox="0 0 480 400" role="img" aria-label="Illustration of PDF pages being merged"><defs><linearGradient id="ag" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="var(--acc-soft)"/><stop offset="1" stop-color="var(--surface2)"/></linearGradient></defs>
  <rect x="10" y="10" width="460" height="380" rx="22" fill="url(#ag)"/>
  <g transform="rotate(-8 140 200)"><rect x="70" y="90" width="150" height="200" rx="8" fill="var(--surface)" stroke="var(--border)"/><rect x="88" y="112" width="70" height="9" rx="4" fill="var(--acc)" opacity=".8"/><rect x="88" y="136" width="112" height="6" rx="3" fill="var(--border)"/><rect x="88" y="152" width="100" height="6" rx="3" fill="var(--border)"/><rect x="88" y="168" width="108" height="6" rx="3" fill="var(--border)"/><rect x="88" y="196" width="112" height="60" rx="6" fill="var(--acc-soft)"/></g>
  <g transform="rotate(7 330 210)"><rect x="255" y="100" width="150" height="200" rx="8" fill="var(--surface)" stroke="var(--border)"/><rect x="273" y="122" width="60" height="9" rx="4" fill="var(--acc)" opacity=".8"/><rect x="273" y="146" width="112" height="6" rx="3" fill="var(--border)"/><rect x="273" y="162" width="96" height="6" rx="3" fill="var(--border)"/><rect x="273" y="178" width="104" height="6" rx="3" fill="var(--border)"/><circle cx="330" cy="250" r="22" fill="var(--acc-soft)"/><path d="M320 250l7 7 13-14" fill="none" stroke="var(--acc)" stroke-width="4" stroke-linecap="round" stroke-linejoin="round"/></g>
  <rect x="150" y="300" width="180" height="52" rx="26" fill="var(--acc)"/><text x="240" y="332" text-anchor="middle" font-family="Inter,system-ui,sans-serif" font-size="18" font-weight="600" fill="var(--acc-text)">merged.pdf</text>
  <path d="M240 262v28M230 280l10 10 10-10" fill="none" stroke="var(--acc)" stroke-width="4" stroke-linecap="round" stroke-linejoin="round"/></svg>`;
  return wrap;
}

const toolCard = (id: string) => {
  const t = byId(id)!;
  return h('a.pop', { href: `#/tool/${t.id}` }, h('div.ico', svgIcon(`<path d="M8 3h6l4 4v13a1 1 0 0 1-1 1H8a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1z" opacity=".35"/>${t.glyph}`, 26)), h('span', t.name));
};

export function landing(): HTMLElement {
  const cats = CATS.filter((c) => c.id !== 'all');
  const feats: [string, string, string][] = [
    ['<rect x="7" y="11" width="10" height="7" rx="1.5"/><path d="M9 11V9a3 3 0 0 1 6 0v2"/>', 'Private by design', 'Files are processed by your own browser. Nothing is sent to a server, so confidential contracts and IDs stay with you.'],
    ['<path d="M12 4v10M8 10l4 4 4-4M5 19h14"/>', 'No limits, no watermark', 'No sign-up, no daily quota, no logo stamped on your output. Use it as often as you like.'],
    ['<circle cx="12" cy="12" r="8"/><path d="M12 8v4l3 2"/>', 'Fast on any device', 'Nothing to upload or wait for. It works on phones, tablets and computers, and keeps working offline once loaded.'],
    ['<path d="M5 8h14M5 12h14M5 16h9"/>', 'A complete toolbox', `${TOOLS.length} tools in one place, from merge and compress to OCR, redaction, forms and Office conversion.`],
  ];
  const faq: [string, string][] = [
    ['Is MeePDF really free?', 'Yes. There are no accounts, no paid tiers, no watermarks and no daily limits.'],
    ['Are my files uploaded?', 'No. Every tool runs inside your browser on your device. You can turn off the internet after the page loads and most tools keep working.'],
    ['How big can a file be?', 'The limit is your device memory. A few hundred pages is fine on a phone or laptop. Very large scans can be slow.'],
    ['What is different from cloud PDF sites?', 'Cloud sites use servers for heavy jobs, for example exact Word layout and AI. MeePDF trades some of that for privacy. Each tool page states plainly where results are simpler, for example PDF to Word keeps text, headings, lists and tables but not exact layout.'],
    ['Can I use it on my phone?', 'Yes. The layout adapts to phones and tablets, and you can take pictures with the camera in Scan to PDF.'],
  ];
  return h('div.landing',
    hero(),
    h('section.wrap.lsec', h('div.lhead', h('h2', 'Most used tools'), h('a', { href: '#/tools' }, 'See all')), h('div.popgrid', ...POPULAR.map(toolCard))),
    h('section.lband', h('div.wrap', h('h2.center', 'Why people use MeePDF'), h('div.feats', ...feats.map(([g, t, p]) => h('div.feat', h('div.ico', svgIcon(g, 24)), h('h3', t), h('p', p)))))),
    h('section.wrap.lsec', h('h2.center', 'Everything, sorted'), h('div.catgrid', ...cats.map((c) => {
      const ts = TOOLS.filter((t) => t.cat === c.id);
      return h('a.catcard', { href: `#/tools/${c.id}` }, h('h3', c.name), h('p', ts.slice(0, 4).map((t) => t.name).join(', ') + (ts.length > 4 ? ` and ${ts.length - 4} more` : '')), h('span.count', `${ts.length} tools`));
    }))),
    h('section.lband', h('div.wrap', h('h2.center', 'How it works'), h('ol.steps',
      h('li', h('b', 'Choose a tool'), h('p', 'Pick what you need, such as Merge, Compress or Sign.')),
      h('li', h('b', 'Add your files'), h('p', 'Drop them in or pick from your phone. They stay on your device.')),
      h('li', h('b', 'Download the result'), h('p', 'Save the new file, or keep going and chain it into another tool.'))))),
    h('section.wrap.lsec.narrow', h('h2.center', 'Questions'), ...faq.map(([q, a]) => h('details.faq', h('summary', q), h('p', a)))),
    h('section.wrap.lsec', h('div.ctaband', h('h2', 'Ready when you are'), h('p', 'Open any tool and get it done in a few seconds.'), h('a.btn.big.inline', { href: '#/tools' }, 'Browse all tools'))));
}
