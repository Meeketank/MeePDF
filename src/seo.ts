import data from './seo-data.json';
import { h } from './ui/dom';

export type Seo = { id: string; slug: string; title: string; desc: string; kw: string; steps: string[]; faq: [string, string][]; rel: string[] };
export const SEO = data as unknown as Seo[];
export const slugOf = (id: string) => SEO.find((s) => s.id === id)?.slug ?? id;
export const idOf = (slug: string) => SEO.find((s) => s.slug === slug)?.id;
export const pathOf = (id: string) => (id ? `/${slugOf(id)}` : '/');

/** How-to, FAQ and related tools. The build script writes the same content as static HTML for crawlers. */
export function seoSection(id: string, nameOf: (id: string) => string) {
  const s = SEO.find((x) => x.id === id);
  if (!s) return null;
  return h('section.seo',
    h('h2', `How to use ${nameOf(id)}`),
    h('ol', ...s.steps.map((x) => h('li', x))),
    h('h2', 'Questions people ask'),
    ...s.faq.map(([q, a]) => h('details', h('summary', q), h('p', a))),
    h('h2', 'Related tools'),
    h('p.relt', ...s.rel.map((r) => h('a', { href: pathOf(r) }, nameOf(r)))));
}
