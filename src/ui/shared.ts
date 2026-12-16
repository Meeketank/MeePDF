import { download, fmtSize, zipOuts, type Out } from '../core/pdf';
import { h, svgIcon } from './dom';

/** Files passed from one tool to the next ("Continue with"). */
export const handoff: { files: File[] } = { files: [] };
export const outToFile = (o: Out) => new File([o.data as BlobPart], o.name, { type: o.mime });

export function dropzone(opts: { accept?: string; multi?: boolean; label?: string; onFiles: (f: File[]) => void; compact?: boolean }) {
  const input = h('input', { type: 'file', accept: opts.accept, multiple: !!opts.multi, hidden: true, onchange: () => { const f = Array.from(input.files ?? []); input.value = ''; if (f.length) opts.onFiles(f); } });
  const el = h('div.drop' + (opts.compact ? '.compact' : ''), { tabIndex: 0, role: 'button', 'aria-label': 'Choose files', onclick: () => input.click(), onkeydown: (e: KeyboardEvent) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); input.click(); } } },
    svgIcon('<path d="M12 16V6M8 10l4-4 4 4M5 18h14"/>', 30),
    h('div.dl', opts.label ?? (opts.multi ? 'Choose files' : 'Choose a file')),
    h('div.dh', 'or drop here' + (opts.multi ? '' : '')),
    input);
  ['dragenter', 'dragover'].forEach((t) => el.addEventListener(t, (e) => { e.preventDefault(); el.classList.add('over'); }));
  ['dragleave', 'drop'].forEach((t) => el.addEventListener(t, (e) => { e.preventDefault(); el.classList.remove('over'); }));
  el.addEventListener('drop', (e) => {
    const fs = Array.from((e as DragEvent).dataTransfer?.files ?? []);
    const ok = opts.accept ? fs.filter((f) => matches(f, opts.accept!)) : fs;
    if (ok.length) opts.onFiles(opts.multi ? ok : ok.slice(0, 1));
    else if (fs.length) import('./dom').then((m) => m.toast('That file type is not supported here.', 'err'));
  });
  return el;
}

export function matches(f: File, accept: string) {
  return accept.split(',').some((a) => {
    a = a.trim().toLowerCase();
    if (a.startsWith('.')) return f.name.toLowerCase().endsWith(a);
    if (a.endsWith('/*')) return f.type.startsWith(a.slice(0, -1));
    return f.type === a;
  });
}

export function progressBar() {
  const fill = h('div.fill');
  const label = h('div.plabel');
  const el = h('div.progress', { role: 'progressbar' }, h('div.track', fill), label);
  return { el, set(p: number, msg?: string) { fill.style.width = `${Math.round(Math.min(1, Math.max(0, p)) * 100)}%`; if (msg !== undefined) label.textContent = msg; } };
}

export function resultCard(outs: Out[], opts: { before?: number; next?: { id: string; name: string }[]; onNext?: (id: string, files: File[]) => void; note?: string } = {}) {
  const card = h('div.result');
  card.append(h('div.rhead', svgIcon('<path d="M5 12l4 4 10-10"/>', 22), h('h3', outs.length === 1 ? 'Your file is ready' : `${outs.length} files are ready`)));
  if (opts.note) card.append(h('p.rnote', opts.note));
  const list = h('div.rlist');
  for (const o of outs.slice(0, 60)) {
    const size = o.data instanceof Blob ? o.data.size : o.data.length;
    const row = h('div.rrow', h('div.rname', o.name), h('div.rsize', fmtSize(size)), h('button.btn.sm', { onclick: () => download(o) }, 'Download'));
    list.append(row);
    if (o.mime.startsWith('text/') && !(o.data instanceof Blob)) {
      const txt = new TextDecoder().decode(o.data as Uint8Array);
      list.append(h('pre.rprev', txt.slice(0, 6000) + (txt.length > 6000 ? '\n...' : '')));
    }
  }
  if (outs.length > 60) list.append(h('div.rsize', `and ${outs.length - 60} more in the zip`));
  card.append(list);
  if (outs.length === 1 && opts.before && outs[0].mime === 'application/pdf') {
    const after = outs[0].data instanceof Blob ? outs[0].data.size : outs[0].data.length;
    const pct = Math.round((1 - after / opts.before) * 100);
    card.append(h('p.rnote', `${fmtSize(opts.before)} to ${fmtSize(after)}` + (pct > 0 ? `, ${pct}% smaller` : after === opts.before ? ', this file was already as small as it gets' : '')));
  }
  const actions = h('div.ractions');
  if (outs.length > 1) actions.append(h('button.btn', { onclick: async () => download(await zipOuts(outs)) }, 'Download all as ZIP'));
  else actions.append(h('button.btn', { onclick: () => download(outs[0]) }, 'Download'));
  card.append(actions);
  const pdfs = outs.filter((o) => o.mime === 'application/pdf');
  if (pdfs.length && opts.next?.length) {
    card.append(h('div.cont', h('span', 'Keep going with this file'), ...opts.next.map((n) => h('button.chip', { onclick: () => opts.onNext?.(n.id, pdfs.map(outToFile)) }, n.name))));
  }
  return card;
}
