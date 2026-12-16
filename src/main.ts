import '@fontsource-variable/inter';
import './style.css';
import { MAKER, MEE_APPS } from './apps';
import { byId, CATS, TOOLS } from './tools/registry';
import type { Cat, Tool } from './tools/types';
import { h, svgIcon, toast } from './ui/dom';
import { handoff } from './ui/shared';
import * as core from './core/pdf';
import { mountToolPage } from './ui/toolpage';
import { landing } from './ui/landing';

const app = document.getElementById('app')!;
const root = h('main#main');
let cat: Cat | 'all' = 'all';
let query = '';
let cleanup: unknown;

const theme = localStorage.getItem('meepdf.theme') ?? (matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light');
document.documentElement.dataset.theme = theme;
const toggleTheme = () => {
  const next = document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark';
  document.documentElement.dataset.theme = next;
  localStorage.setItem('meepdf.theme', next);
};

const logo = () => h('a.logo', { href: '#/', 'aria-label': 'MeePDF home' }, h('img', { src: '/logo.svg', alt: '', width: 32, height: 32 }), h('span', 'MeePDF'));
const header = h('header.top', h('div.wrap.bar', logo(), h('span.sp'),
  h('a.navlink', { href: '#/tools' }, 'All tools'),
  h('a.navlink', { href: '#/tool/workflows' }, 'Workflows'),
  h('button.ib.themebtn', { 'aria-label': 'Switch light and dark theme', onclick: toggleTheme }, svgIcon('<path d="M20 14.5A8 8 0 1 1 9.5 4a6.5 6.5 0 0 0 10.5 10.5z"/>', 20))));
const footer = h('footer.foot', h('div.wrap',
  h('div.foothead',
    h('div', h('div.footbrand', h('img', { src: '/logo.svg', alt: '', width: 22, height: 22 }), 'MeePDF'),
      h('p', 'Works inside your browser. Your files are never uploaded. No accounts, no watermarks, no limits.')),
    h('nav.footapps', { 'aria-label': 'MeeApps' }, ...MEE_APPS.map((a) => h('a', { href: a.url, target: '_blank', rel: 'noopener', title: a.live ? a.name : `${a.name}, address to be confirmed` }, h('span', a.name, a.id === 'meepdf' ? h('em', 'you are here') : a.live ? null : h('em', 'soon')), h('small', a.blurb))))),
  h('p.footfine', `Developed by `, h('a', { href: MAKER.url, target: '_blank', rel: 'noopener' }, MAKER.name), ` \u00b7 \u00a9 ${new Date().getFullYear()} \u00b7 MeePDF is part of the MeeApps family`)));
app.append(header, root, footer);

export function goto(id: string, files?: File[]) {
  if (files) handoff.files = files;
  location.hash = id ? `#/tool/${id}` : '#/';
}

function toolsHome(c?: string) {
  root.innerHTML = '';
  if (c && CATS.some((x) => x.id === c)) cat = c as Cat;
  const q = h('input.search', { type: 'search', placeholder: 'Search tools, for example "merge" or "word"', 'aria-label': 'Search tools', value: query, oninput: (e: Event) => { query = (e.target as HTMLInputElement).value; draw(); } });
  const tabs = h('div.tabs.cats', { role: 'tablist' });
  const grid = h('div.grid');
  const draw = () => {
    tabs.innerHTML = '';
    for (const c of CATS) tabs.append(h('button.tab' + (cat === c.id ? '.on' : ''), { role: 'tab', 'aria-selected': cat === c.id, onclick: () => { cat = c.id; draw(); } }, c.name));
    grid.innerHTML = '';
    const ql = query.trim().toLowerCase();
    const list = TOOLS.filter((t) => (cat === 'all' || t.cat === cat) && (!ql || `${t.name} ${t.desc}`.toLowerCase().includes(ql)));
    list.forEach((t, i) => { const c = card(t); c.style.setProperty('--i', String(Math.min(i, 14))); grid.append(c); });
    if (!list.length) grid.append(h('p.muted', 'No tool matches that. Try another word.'));
  };
  root.append(h('section.hero', h('div.wrap',
    h('h1', 'All PDF tools'),
    h('p', 'Pick a tool. Everything runs on your device.'),
    q)),
    h('section.wrap.toolsec', tabs, grid));
  draw();
  document.title = 'All tools | MeePDF';
}

function home() {
  root.innerHTML = '';
  root.append(landing());
  const io = new IntersectionObserver((es) => es.forEach((e) => { if (e.isIntersecting) { e.target.classList.add('in'); io.unobserve(e.target); } }), { threshold: 0.12 });
  root.querySelectorAll('.lsec, .lband').forEach((n) => { n.classList.add('rv'); io.observe(n); });
  document.title = 'MeePDF, free PDF tools that stay on your device';
}

const card = (t: Tool) => h('a.card', { href: `#/tool/${t.id}` },
  h('div.ico', svgIcon(t.glyph.includes('<rect x="5"') && t.id === 'x' ? '' : `<path d="M8 3h6l4 4v13a1 1 0 0 1-1 1H8a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1z" opacity=".35"/>${t.glyph}`, 28)),
  h('div.ct', h('h3', t.name), h('p', t.desc)),
  t.partial ? h('span.badge', { title: t.partial }, 'Limits') : null);

function toolPage(t: Tool) {
  root.innerHTML = '';
  const body = h('div.tbody');
  root.append(h('section.wrap.tool',
    h('a.back', { href: '#/tools' }, svgIcon('<path d="M14 7l-5 5 5 5"/>', 18), 'All tools'),
    h('div.thead', h('div.ico.lg', svgIcon(`<path d="M8 3h6l4 4v13a1 1 0 0 1-1 1H8a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1z" opacity=".35"/>${t.glyph}`, 34)), h('div', h('h1', t.name), h('p', t.desc))),
    body));
  document.title = `${t.name} | MeePDF`;
  if (t.mount) {
    if (t.partial) body.append(h('div.partial', svgIcon('<circle cx="12" cy="12" r="8"/><path d="M12 8v5M12 16v.5"/>', 18), h('span', t.partial)));
    const inner = h('div.interactive');
    body.append(inner);
    cleanup = t.mount(inner, goto);
  } else mountToolPage(t, body, goto);
  window.scrollTo(0, 0);
}

function route() {
  try { if (typeof cleanup === 'function') cleanup(); } catch { /* ignore */ }
  cleanup = undefined;
  const m = location.hash.match(/^#\/tool\/([\w-]+)/);
  const t = m && byId(m[1]);
  const tl = location.hash.match(/^#\/tools(?:\/([\w]+))?/);
  if (t) toolPage(t); else if (tl) toolsHome(tl[1]); else home();
}
window.addEventListener('hashchange', route);
window.addEventListener('unhandledrejection', (e) => { toast(String((e.reason as Error)?.message ?? e.reason).slice(0, 160), 'err'); });
route();
(window as unknown as { __meepdf: unknown }).__meepdf = { TOOLS, goto, core };
