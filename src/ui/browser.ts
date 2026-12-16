import { CATS, TOOLS } from '../tools/registry';
import type { Cat, Tool } from '../tools/types';
import { h, svgIcon } from './dom';

export const toolCard = (t: Tool) => h('a.card', { href: `#/tool/${t.id}` },
  h('div.ico', svgIcon(`<path d="M8 3h6l4 4v13a1 1 0 0 1-1 1H8a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1z" opacity=".35"/>${t.glyph}`, 28)),
  h('div.ct', h('h3', t.name), h('p', t.desc)),
  t.partial ? h('span.badge', { title: t.partial }, 'Limits') : null);

let cat: Cat | 'all' = 'all';
let query = '';

/** Search box, category tabs and the grid of every tool. Shared by the home page and the tools page. */
export function toolBrowser(initial?: string): HTMLElement {
  if (initial && CATS.some((x) => x.id === initial)) cat = initial as Cat;
  const q = h('input.search', { type: 'search', placeholder: 'Search 34 tools, for example "merge", "word" or "sign"', 'aria-label': 'Search tools', value: query, oninput: (e: Event) => { query = (e.target as HTMLInputElement).value; draw(); } });
  const tabs = h('div.tabs.cats', { role: 'tablist' });
  const grid = h('div.grid');
  const count = h('p.tcount');
  const draw = () => {
    tabs.innerHTML = '';
    for (const c of CATS) {
      const n = c.id === 'all' ? TOOLS.length : TOOLS.filter((t) => t.cat === c.id).length;
      tabs.append(h('button.tab' + (cat === c.id ? '.on' : ''), { role: 'tab', 'aria-selected': cat === c.id, onclick: () => { cat = c.id; draw(); } }, c.name, h('span.n', String(n))));
    }
    grid.innerHTML = '';
    const ql = query.trim().toLowerCase();
    const list = TOOLS.filter((t) => (cat === 'all' || t.cat === cat) && (!ql || `${t.name} ${t.desc}`.toLowerCase().includes(ql)));
    list.forEach((t, i) => { const c = toolCard(t); c.style.setProperty('--i', String(Math.min(i, 14))); grid.append(c); });
    if (!list.length) grid.append(h('p.muted', 'No tool matches that. Try another word.'));
    count.textContent = `${list.length} tool${list.length === 1 ? '' : 's'}`;
  };
  draw();
  return h('div.browser', h('div.bsearch', q), tabs, count, grid);
}
