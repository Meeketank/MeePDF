import { h } from './dom';

export type CtxItem = { label: string; hint?: string; run: () => void; disabled?: boolean } | 'sep';

let open: HTMLElement | null = null;
export const closeCtx = () => { open?.remove(); open = null; };

/** MeePDF's own right-click menu. It replaces the browser's menu everywhere in the app. */
export function showCtx(x: number, y: number, items: CtxItem[]) {
  closeCtx();
  const prev = document.activeElement as HTMLElement | null;
  const btns: HTMLButtonElement[] = [];
  const m = h('div.ctx', { role: 'menu' }, ...items.map((it) => {
    if (it === 'sep') return h('div.ctxsep', { role: 'separator' });
    const b = h('button.ctxi', { role: 'menuitem', disabled: !!it.disabled, onclick: () => { closeCtx(); prev?.focus?.({ preventScroll: true }); it.run(); } }, h('span', it.label), it.hint ? h('kbd', it.hint) : null);
    btns.push(b);
    return b;
  }));
  document.body.append(m);
  open = m;
  const r = m.getBoundingClientRect();
  m.style.left = `${Math.max(6, Math.min(x, innerWidth - r.width - 6))}px`;
  m.style.top = `${Math.max(6, Math.min(y, innerHeight - r.height - 6))}px`;
  const live = btns.filter((b) => !b.disabled);
  live[0]?.focus({ preventScroll: true });
  m.addEventListener('keydown', (e) => {
    const i = live.indexOf(document.activeElement as HTMLButtonElement);
    if (e.key === 'ArrowDown') { e.preventDefault(); live[(i + 1) % live.length]?.focus(); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); live[(i - 1 + live.length) % live.length]?.focus(); }
    else if (e.key === 'Escape' || e.key === 'Tab') { e.preventDefault(); closeCtx(); prev?.focus?.({ preventScroll: true }); }
  });
}

const isField = (t: EventTarget | null): t is HTMLInputElement | HTMLTextAreaElement | HTMLElement =>
  t instanceof HTMLElement && !!t.closest('input:not([type=checkbox]):not([type=radio]):not([type=file]):not([type=range]):not([type=color]),textarea,[contenteditable="true"]');

/** Items for text fields: only edit actions, all done by the app. */
function fieldItems(t: HTMLElement): CtxItem[] {
  const f = t.closest('input,textarea,[contenteditable="true"]') as HTMLElement;
  const has = !!getSelection()?.toString() || (f instanceof HTMLInputElement || f instanceof HTMLTextAreaElement ? f.selectionStart !== f.selectionEnd : false);
  const sel = () => (f instanceof HTMLInputElement || f instanceof HTMLTextAreaElement ? f.value.slice(f.selectionStart ?? 0, f.selectionEnd ?? 0) : getSelection()?.toString() ?? '');
  return [
    { label: 'Cut', hint: 'Ctrl+X', disabled: !has, run: () => { void navigator.clipboard?.writeText(sel()); f.focus(); document.execCommand('delete'); } },
    { label: 'Copy', hint: 'Ctrl+C', disabled: !has, run: () => { void navigator.clipboard?.writeText(sel()); } },
    { label: 'Paste', hint: 'Ctrl+V', run: () => { f.focus(); void navigator.clipboard?.readText().then((s) => document.execCommand('insertText', false, s)).catch(() => { /* clipboard blocked */ }); } },
    'sep',
    { label: 'Select all', hint: 'Ctrl+A', run: () => { f.focus(); if (f instanceof HTMLInputElement || f instanceof HTMLTextAreaElement) f.select(); else document.execCommand('selectAll'); } },
  ];
}

/** Call once. Anything inside an area that sets its own menu (it calls preventDefault first) keeps that menu. */
export function installContextMenu(generic: () => CtxItem[]) {
  document.addEventListener('contextmenu', (e) => {
    if (e.defaultPrevented) return;
    e.preventDefault();
    const t = e.target as HTMLElement;
    if (isField(t)) { showCtx(e.clientX, e.clientY, fieldItems(t)); return; }
    const picked = getSelection()?.toString().trim();
    const items: CtxItem[] = [];
    if (picked) items.push({ label: 'Copy', hint: 'Ctrl+C', run: () => { void navigator.clipboard?.writeText(picked); } }, 'sep');
    showCtx(e.clientX, e.clientY, [...items, ...generic()]);
  });
  document.addEventListener('pointerdown', (e) => { if (open && !open.contains(e.target as Node)) closeCtx(); }, true);
  addEventListener('blur', closeCtx);
  addEventListener('resize', closeCtx);
  document.addEventListener('scroll', closeCtx, true);
}
