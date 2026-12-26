import { pathOf } from '../seo';
import { TOOLS } from '../tools/registry';
import { toolBrowser } from './browser';
import { h, svgIcon } from './dom';

const INTENTS: [string, string, string, string][] = [
  ['merge', 'Combine several PDFs', 'Put files in order and join them into one.', '<path d="M8 4v6l4 4 4-4V4M12 14v6"/>'],
  ['compress', 'Make a PDF smaller', 'Shrink a file so it is easy to email or upload.', '<path d="M8 7l4 4 4-4M8 17l4-4 4 4"/>'],
  ['pdf2word', 'Turn a PDF into Word', 'Get editable text, headings, lists and tables.', '<path d="M8 9l1.5 6L12 10l2.5 5L16 9"/>'],
  ['word2pdf', 'Save Word as PDF', 'Make documents easy to read and share.', '<path d="M8 9l1.5 6L12 10l2.5 5L16 9"/>'],
  ['edit', 'Add text or pictures', 'Type on a page, draw, highlight or white out.', '<path d="M6 18l1-4 8-8 3 3-8 8-4 1z"/>'],
  ['sign', 'Sign a document', 'Draw, type or upload your signature and place it.', '<path d="M5 17c3 0 3-9 6-9s0 8 3 8 3-4 5-4M5 20h14"/>'],
  ['ocr', 'Read a scanned page', 'Make scans searchable and copyable with OCR.', '<path d="M5 9V6h3M16 6h3v3M19 15v3h-3M8 18H5v-3M8 12h8"/>'],
  ['protect', 'Lock with a password', 'Encrypt a PDF so only people with the password can open it.', '<rect x="7" y="11" width="10" height="7" rx="1.5"/><path d="M9 11V9a3 3 0 0 1 6 0v2"/>'],
];

const hero = () => h('section.lhero', h('div.wrap.lgrid',
  h('div.ltext',
    h('span.eyebrow', 'Free. Private. No sign-up.'),
    h('h1', 'PDF tools that stay on your device'),
    h('p', 'Merge, split, compress, convert, edit, sign and scan. MeePDF does the work inside your browser, so your documents are never uploaded anywhere.'),
    h('div.cta', h('button.btn.big.inline', { onclick: () => document.getElementById('all-tools')?.scrollIntoView({ behavior: 'smooth' }) }, 'Browse all tools'), h('a.btn.ghost.big.inline', { href: '/merge-pdf' }, 'Merge PDF')),
    h('ul.trust', ...['No uploads', 'No watermark', 'No file limits', 'No sign-up'].map((t) => h('li', svgIcon('<path d="M5 12l4 4 10-10"/>', 16), t)))),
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

export function landing(): HTMLElement {
  const feats: [string, string, string][] = [
    ['<rect x="7" y="11" width="10" height="7" rx="1.5"/><path d="M9 11V9a3 3 0 0 1 6 0v2"/>', 'Private by design', 'Files are processed by your own browser. Your files are never sent to a server, so confidential contracts and IDs stay with you.'],
    ['<path d="M12 4v10M8 10l4 4 4-4M5 19h14"/>', 'No limits, no watermark', 'No sign-up, no daily quota, no logo stamped on your output. Use it as often as you like.'],
    ['<circle cx="12" cy="12" r="8"/><path d="M12 8v4l3 2"/>', 'Fast on any device', 'Nothing to upload or wait for. It works on phones, tablets and computers, and keeps working offline once loaded.'],
    ['<path d="M5 8h14M5 12h14M5 16h9"/>', 'A complete toolbox', `${TOOLS.length} tools in one place, from merge and compress to OCR, redaction, forms and Office conversion.`],
  ];
  const faq: [string, string][] = [
    ['Is MeePDF really free?', 'Yes. No account is needed, and there are no paid tiers, no watermarks and no daily limits.'],
    ['Are my files uploaded?', 'No. Every tool runs inside your browser on your device. You can turn off the internet after the page loads and most tools keep working.'],
    ['How big can a file be?', 'The limit is your device memory. A few hundred pages is fine on a phone or laptop. Very large scans can be slow.'],
    ['What is different from cloud PDF sites?', 'Cloud sites use servers for heavy jobs, for example exact Word layout and AI. MeePDF trades some of that for privacy. Each tool page states plainly where results are simpler, for example PDF to Word keeps text, headings, lists and tables but not exact layout.'],
    ['Can I use it on my phone?', 'Yes. The layout adapts to phones and tablets, and you can take pictures with the camera in Scan to PDF.'],
  ];
  const stats: [string, string][] = [[String(TOOLS.length), 'tools in one place'], ['0', 'files uploaded'], ['0', 'accounts needed'], ['100%', 'free, no watermark']];
  const know: [string, string, string[]][] = [
    ['Works best for', 'check', ['Merging, splitting, rotating, cropping and reordering pages', 'Compressing pictures, protecting and unlocking files', 'Signing, filling forms, redacting and annotating', 'Turning images into PDF and PDF pages into pictures', 'Reading scans with OCR (English works offline)']],
    ['Simpler than the big cloud sites', 'info', ['PDF to Word, PowerPoint and Excel keep text, headings, lists and tables, not the exact page layout', 'Word, PowerPoint and Excel to PDF read .docx, .pptx and .xlsx, and skip charts, themes and headers', 'PDF to PDF/A sets the archive markers but is not validator certified']],
    ['Not part of MeePDF', 'x', ['Asking other people to sign through email, which needs a server', 'Cloud AI that rewrites or translates with a large model (translation uses your browser when it offers one)', 'Accounts, history and storage, because nothing is kept']],
  ];
  const mark = (k: string) => svgIcon(k === 'check' ? '<path d="M5 12l4 4 10-10"/>' : k === 'x' ? '<path d="M7 7l10 10M17 7L7 17"/>' : '<circle cx="12" cy="12" r="8"/><path d="M12 8v5M12 16v.5"/>', 18);
  return h('div.landing',
    hero(),
    h('section.stats', h('div.wrap.statgrid', ...stats.map(([n, l]) => h('div.stat', h('b', n), h('span', l))))),
    h('section.wrap.lsec', h('h2', 'What do you want to do?'), h('p.lsub', 'Start from the job, not the tool name. Each card opens the right tool.'),
      h('div.intents', ...INTENTS.map(([id, t, d, g]) => h('a.intent', { href: pathOf(id) }, h('div.ico', svgIcon(g, 24)), h('div', h('h3', t), h('p', d)))))),
    h('section.wrap.lsec', { id: 'all-tools' }, h('h2', `All ${TOOLS.length} tools`), h('p.lsub', 'Search by name or filter by group. Tools marked Limits explain on their page what is simpler than the cloud sites.'), toolBrowser()),
    h('section.lband', h('div.wrap', h('h2', 'Why people use MeePDF'), h('div.feats', ...feats.map(([g, t, p]) => h('div.feat', h('div.ico', svgIcon(g, 24)), h('h3', t), h('p', p)))))),
    h('section.wrap.lsec', h('h2', 'How it works'), h('ol.steps',
      h('li', h('b', 'Choose a tool'), h('p', 'Pick what you need, such as Merge, Compress or Sign.')),
      h('li', h('b', 'Add your files'), h('p', 'Drop them in or pick them from your phone. They stay on your device.')),
      h('li', h('b', 'Download the result'), h('p', 'Save the new file, or keep going and send it straight into another tool.')))),
    h('section.lband', h('div.wrap', h('h2', 'Good to know, said plainly'), h('p.lsub', 'MeePDF trades a little polish in a few conversions for complete privacy. Here is where.'),
      h('div.know', ...know.map(([t, k, items]) => h('div.kcard', h('h3', t), h('ul', ...items.map((i) => h('li.k-' + k, mark(k), h('span', i))))))))),
    h('section.wrap.lsec.narrow', h('h2', 'Questions'), ...faq.map(([q, a]) => h('details.faq', h('summary', q), h('p', a)))),
    h('section.wrap.lsec', h('div.ctaband', h('h2', 'Ready when you are'), h('p', 'Open any tool and get it done in a few seconds.'), h('button.btn.big.inline', { onclick: () => document.getElementById('all-tools')?.scrollIntoView({ behavior: 'smooth' }) }, 'Choose a tool'))));
}
