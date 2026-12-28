import './handoff';
import '@fontsource-variable/inter';
import './style.css';
import { MAKER, MEE_APPS } from './apps';
import { byId, TOOLS } from './tools/registry';
import type { Tool } from './tools/types';
import { h, svgIcon, toast } from './ui/dom';
import { handoff } from './ui/shared';
import * as core from './core/pdf';
import { mountToolPage } from './ui/toolpage';
import { landing } from './ui/landing';
import { toolBrowser } from './ui/browser';
import { accountButton } from './account/ui';
import { startAnalytics } from './account/account';
import { showConsent } from './ui/consent';
import { installContextMenu } from './ui/ctxmenu';
import LEGAL from './legal.json';
import { idOf, pathOf, seoSection, SEO } from './seo';

const app = document.getElementById('app')!;
const root = h('main', { id: 'main', tabindex: '-1' });
let cleanup: unknown;
const SITE = 'https://meepdf.meeket.in';

const theme = localStorage.getItem('meepdf.theme') ?? (matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light');
const MOON = '<path d="M20 14.5A8 8 0 1 1 9.5 4a6.5 6.5 0 0 0 10.5 10.5z"/>';
const SUN = '<circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/>';
const themeBtn = h('button.ib.themebtn', { onclick: () => setTheme(document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark') });
// The icon shows the theme you would switch to: a sun in dark mode, a moon in light mode.
function setTheme(t: string, save = true) {
  document.documentElement.dataset.theme = t;
  if (save) localStorage.setItem('meepdf.theme', t);
  themeBtn.setAttribute('aria-label', t === 'dark' ? 'Switch to light mode' : 'Switch to dark mode');
  themeBtn.replaceChildren(svgIcon(t === 'dark' ? SUN : MOON, 20));
}
setTheme(theme, false);
// Until someone picks a theme with the button, follow the device's light or dark setting live.
matchMedia('(prefers-color-scheme: dark)').addEventListener('change', (e) => { if (!localStorage.getItem('meepdf.theme')) setTheme(e.matches ? 'dark' : 'light', false); });

const logo = () => h('a.logo', { href: '/', 'aria-label': 'MeePDF home' }, h('img', { src: '/logo.svg', alt: '', width: 32, height: 32 }), h('span', 'MeePDF'));
const header = h('header.top', h('div.wrap.bar', logo(), h('span.sp'),
  h('a.navlink', { href: '/tools' }, 'All tools'),
  h('a.navlink', { href: '/pdf-workflows' }, 'Workflows'),
  accountButton(),
  themeBtn));
const footer = h('footer.foot', h('div.wrap',
  h('div.foothead',
    h('div', h('div.footbrand', h('img', { src: '/logo.svg', alt: '', width: 22, height: 22 }), 'MeePDF'),
      h('p', 'Works inside your browser. Your files are never uploaded. Signing in is optional. No watermarks, no limits.')),
    h('nav.footapps', { 'aria-label': 'MeeBuilds Applications' }, ...MEE_APPS.map((a) => {
      const inner = [h('span', a.name, a.id === 'meepdf' ? h('em', 'you are here') : a.live ? null : h('em', 'soon')), h('small', a.blurb)];
      return a.live ? h('a', { href: a.url, target: a.id === 'meepdf' ? undefined : '_blank', rel: 'noopener', title: a.name }, ...inner) : h('span.soonapp', { title: `${a.name}, coming soon` }, ...inner);
    }))),
  h('p.footfine', h('a', { href: '/privacy' }, 'Privacy Policy'), ' \u00b7 ', h('a', { href: '/terms' }, 'Terms and Conditions'), ' \u00b7 ', h('button.linkbtn', { onclick: () => showConsent(true) }, 'Analytics choice'), ' \u00b7 Developed by ', h('a', { href: MAKER.url, target: '_blank', rel: 'noopener' }, MAKER.name), ` \u00b7 \u00a9 ${new Date().getFullYear()} \u00b7 MeePDF is a MeeBuilds Application`)));
app.replaceChildren(h('a.skip', { href: '#main', onclick: (e: Event) => { e.preventDefault(); root.focus(); } }, 'Skip to content'), header, root, footer);

export function goto(id: string, files?: File[]) {
  if (files) handoff.files = files;
  navigate(pathOf(id));
}

function navigate(path: string) {
  if (location.pathname + location.search !== path) history.pushState(null, '', path);
  route();
}

const metaSet = (sel: string, attr: string, v: string) => document.head.querySelector(sel)?.setAttribute(attr, v);
function seoHead(title: string, desc: string, path: string) {
  document.title = title;
  metaSet('meta[name=description]', 'content', desc);
  metaSet('link[rel=canonical]', 'href', SITE + path);
  metaSet('meta[property="og:title"]', 'content', title);
  metaSet('meta[property="og:description"]', 'content', desc);
  metaSet('meta[property="og:url"]', 'content', SITE + path);
}

function toolsHome(c?: string) {
  root.innerHTML = '';
  root.append(h('section.hero', h('div.wrap', h('h1', 'All PDF tools'), h('p', 'Pick a tool. Everything runs on your device.'))), h('section.wrap.toolsec', toolBrowser(c)));
  seoHead('All PDF tools: merge, split, compress, convert, edit | MeePDF', 'Every MeePDF tool in one place: merge, split, compress, convert, edit, sign and OCR PDF files free in your browser.', '/tools');
}

function home() {
  root.innerHTML = '';
  root.append(landing());
  seoHead('MeePDF: Free PDF Tools Online, Private and No Upload', 'Merge, split, compress, convert, edit, sign and OCR PDF files for free. Everything runs in your browser, so your files never leave your device.', '/');
}

function legalPage(key: 'privacy' | 'terms') {
  const d = LEGAL[key];
  root.innerHTML = '';
  root.append(h('section.wrap.legal', h('a.back', { href: '/' }, svgIcon('<path d="M14 7l-5 5 5 5"/>', 18), 'MeePDF'), h('h1', d.title), h('p.muted', `Last updated ${d.updated}`),
    ...d.sections.flatMap(([hd, ps]) => [h('h2', hd as string), ...(ps as string[]).map((t) => h('p', t))]),
    h('p.muted', 'See also: ', h('a', { href: key === 'privacy' ? '/terms' : '/privacy' }, key === 'privacy' ? 'Terms and Conditions' : 'Privacy Policy'))));
  seoHead(`${d.title} | MeePDF by Meeket Tank`, d.desc, `/${key}`);
  window.scrollTo(0, 0);
}

function toolPage(t: Tool) {
  root.innerHTML = '';
  const body = h('div.tbody');
  root.append(h('section.wrap.tool',
    h('a.back', { href: '/tools' }, svgIcon('<path d="M14 7l-5 5 5 5"/>', 18), 'All tools'),
    h('div.thead', h('div.ico.lg', svgIcon(`<path d="M8 3h6l4 4v13a1 1 0 0 1-1 1H8a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1z" opacity=".35"/>${t.glyph}`, 34)), h('div', h('h1', t.name), h('p', t.desc))),
    body));
  const sd = SEO.find((x) => x.id === t.id);
  if (sd) { seoHead(`${sd.title} | MeePDF`, sd.desc, pathOf(t.id)); body.after(seoSection(t.id, (i) => byId(i)?.name ?? i)!); } else document.title = `${t.name} | MeePDF`;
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
  const legacy = location.hash.match(/^#\/tool\/([\w-]+)/);
  if (legacy) history.replaceState(null, '', pathOf(legacy[1]));
  else if (location.hash.startsWith('#/tools')) history.replaceState(null, '', '/tools');
  else if (location.hash === '#/') history.replaceState(null, '', '/');
  const slug = location.pathname.replace(/^\/|\/$/g, '');
  const id = idOf(slug);
  const t = id ? byId(id) : undefined;
  if (t) toolPage(t); else if (slug === 'privacy' || slug === 'terms') legalPage(slug); else if (slug === 'tools') toolsHome(new URLSearchParams(location.search).get('cat') ?? undefined); else home();
}
window.addEventListener('popstate', route);
window.addEventListener('hashchange', route);
document.addEventListener('click', (e) => {
  const a = (e.target as Element).closest('a');
  if (!a || e.defaultPrevented || e.button || e.metaKey || e.ctrlKey || e.shiftKey || a.target || a.hasAttribute('download') || a.protocol !== location.protocol || a.origin !== location.origin || a.pathname.includes('.')) return;
  e.preventDefault();
  navigate(a.pathname + a.search);
});
window.addEventListener('unhandledrejection', (e) => { toast(String((e.reason as Error)?.message ?? e.reason).slice(0, 160), 'err'); });
route();
startAnalytics();
installContextMenu(() => [
  { label: 'All tools', run: () => goto('') },
  { label: document.documentElement.dataset.theme === 'dark' ? 'Light mode' : 'Dark mode', run: () => themeBtn.click() },
  { label: 'Privacy Policy', run: () => navigate('/privacy') },
  { label: 'Terms and Conditions', run: () => navigate('/terms') },
]);
setTimeout(() => showConsent(), 1200);
(window as unknown as { __meepdf: unknown }).__meepdf = { TOOLS, goto, core };
