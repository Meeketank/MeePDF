import { pathOf } from '../seo';
import { CATS, TOOLS } from '../tools/registry';
import type { Cat, Tool } from '../tools/types';
import { h, svgIcon } from './dom';

export const toolCard = (t: Tool) => h('a.card', { href: pathOf(t.id) },
  h('div.ico', svgIcon(`<path d="M8 3h6l4 4v13a1 1 0 0 1-1 1H8a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1z" opacity=".35"/>${t.glyph}`, 28)),
  h('div.ct', h('h3', t.name), h('p', t.desc)),
  t.partial ? h('span.badge', { title: t.partial }, 'Limits') : null);

/** Rows shown as swipe sliders on phones. */
const SLIDERS: [string, string, string[]][] = [
  ['Popular', 'The ones most people reach for', ['merge', 'split', 'compress', 'pdf2word', 'word2pdf', 'pdf2jpg', 'jpg2pdf', 'edit', 'sign']],
  ['Image related', 'Pictures, photos and scans', ['jpg2pdf', 'pdf2jpg', 'scan', 'ocr', 'watermark', 'edit']],
  ['Document related', 'Word, Excel, PowerPoint, web and text', ['word2pdf', 'pdf2word', 'excel2pdf', 'pdf2excel', 'ppt2pdf', 'pdf2ppt', 'html2pdf', 'pdf2md', 'pdfa']],
  ['Organize pages', 'Order, cut and combine', ['merge', 'split', 'organize', 'remove', 'extract', 'rotate', 'crop', 'pagenumbers']],
  ['Edit and sign', 'Change, fill and approve', ['edit', 'sign', 'forms', 'watermark', 'redact', 'compare']],
  ['Security', 'Protect, unlock and hide', ['protect', 'unlock', 'redact', 'sign']],
  ['Optimize and read', 'Smaller files and readable scans', ['compress', 'repair', 'ocr', 'summarize', 'translate', 'workflows']],
];
const phone = matchMedia('(max-width: 700px)');

let cat: Cat | 'all' = 'all';
let query = '';

/** Search box, category tabs and the grid of every tool. Shared by the home page and the tools page. */
export function toolBrowser(initial?: string): HTMLElement {
  if (initial && CATS.some((x) => x.id === initial)) cat = initial as Cat;
  const q = h('input.search', { type: 'search', placeholder: 'Search 34 tools, for example "merge", "word" or "sign"', 'aria-label': 'Search tools', value: query, oninput: (e: Event) => { query = (e.target as HTMLInputElement).value; draw(); } });
  const tabs = h('div.tabs.cats', { role: 'tablist' });
  const grid = h('div.grid');
  const count = h('p.tcount');
  const sliders = h('div.sliders');
  phone.addEventListener('change', () => draw());
  const draw = () => {
    tabs.innerHTML = '';
    for (const c of CATS) {
      const n = c.id === 'all' ? TOOLS.length : TOOLS.filter((t) => t.cat === c.id).length;
      tabs.append(h('button.tab' + (cat === c.id ? '.on' : ''), { role: 'tab', 'aria-selected': cat === c.id, onclick: () => { cat = c.id; draw(); } }, c.name, h('span.n', String(n))));
    }
    grid.innerHTML = '';
    sliders.innerHTML = '';
    const ql = query.trim().toLowerCase();
    const list = TOOLS.filter((t) => (cat === 'all' || t.cat === cat) && (!ql || `${t.name} ${t.desc}`.toLowerCase().includes(ql)));
    const useSliders = phone.matches && cat === 'all' && !ql;
    grid.hidden = useSliders; sliders.hidden = !useSliders;
    if (useSliders) for (const [title, sub, ids] of SLIDERS) {
      const tools = ids.map((id) => TOOLS.find((t) => t.id === id)!).filter(Boolean);
      sliders.append(h('section.slider', h('div.shead', h('h3', title), h('span', sub)), h('div.strack', ...tools.map((t) => h('div.sitem', toolCard(t))))));
    }
    list.forEach((t, i) => { const c = toolCard(t); c.style.setProperty('--i', String(Math.min(i, 14))); grid.append(c); });
    if (!list.length) grid.append(h('p.muted', 'No tool matches that. Try another word.'));
    count.textContent = `${list.length} tool${list.length === 1 ? '' : 's'}`;
  };
  draw();
  return h('div.browser', h('div.bsearch', q), tabs, count, sliders, grid);
}
