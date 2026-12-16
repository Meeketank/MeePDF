import { h } from './dom';

const KEY = (i: boolean) => `meepdf.${i ? 'initials' : 'sigs'}`;
export const loadSigs = (initials: boolean): string[] => { try { return JSON.parse(localStorage.getItem(KEY(initials)) ?? '[]'); } catch { return []; } };
const saveSig = (initials: boolean, s: string) => { const l = [s, ...loadSigs(initials).filter((x) => x !== s)].slice(0, 5); try { localStorage.setItem(KEY(initials), JSON.stringify(l)); } catch { /* storage full or blocked */ } };

const SCRIPTS = ['"Segoe Script", "Snell Roundhand", "Brush Script MT", cursive', '"Lucida Handwriting", "Apple Chancery", cursive', '"Bradley Hand", "Comic Sans MS", cursive', 'Georgia, "Times New Roman", serif'];

function trim(c: HTMLCanvasElement) {
  const g = c.getContext('2d')!;
  const { width, height } = c;
  const d = g.getImageData(0, 0, width, height).data;
  let x0 = width, y0 = height, x1 = 0, y1 = 0;
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) if (d[(y * width + x) * 4 + 3] > 8) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); }
  if (x1 <= x0) return null;
  const pad = 6, o = document.createElement('canvas');
  o.width = x1 - x0 + 2 * pad; o.height = y1 - y0 + 2 * pad;
  o.getContext('2d')!.drawImage(c, x0 - pad, y0 - pad, o.width, o.height, 0, 0, o.width, o.height);
  return o.toDataURL('image/png');
}

export function openSignDialog(initials: boolean, saved: string[]): Promise<string | null> {
  return new Promise((resolve) => {
    let color = '#1d4ed8';
    let tab: 'draw' | 'type' | 'upload' = 'draw';
    const draw = h('canvas.sigpad', { width: 640, height: 240 });
    const g = draw.getContext('2d')!;
    let drawing = false, dirty = false;
    const pos = (e: PointerEvent) => { const r = draw.getBoundingClientRect(); return [(e.clientX - r.left) * draw.width / r.width, (e.clientY - r.top) * draw.height / r.height]; };
    draw.addEventListener('pointerdown', (e) => { drawing = true; dirty = true; draw.setPointerCapture(e.pointerId); const [x, y] = pos(e); g.strokeStyle = color; g.lineWidth = 5; g.lineCap = 'round'; g.lineJoin = 'round'; g.beginPath(); g.moveTo(x, y); g.lineTo(x + 0.1, y); g.stroke(); });
    draw.addEventListener('pointermove', (e) => { if (!drawing) return; const [x, y] = pos(e); g.lineTo(x, y); g.stroke(); });
    draw.addEventListener('pointerup', () => { drawing = false; });
    const typed = h('input', { type: 'text', placeholder: initials ? 'Your initials' : 'Your name', 'aria-label': 'Type your name' });
    let font = 0;
    const preview = h('div.sigprev');
    const upd = () => { preview.textContent = typed.value || (initials ? 'AB' : 'Your name'); preview.style.fontFamily = SCRIPTS[font]; preview.style.color = color; };
    typed.addEventListener('input', upd);
    const fontBtns = SCRIPTS.map((f, i) => h('button.tb', { style: { fontFamily: f }, onclick: () => { font = i; upd(); } }, 'Aa'));
    let upImg: string | null = null;
    const upIn = h('input', { type: 'file', accept: 'image/*', onchange: async () => {
      const f = upIn.files?.[0]; if (!f) return;
      const bmp = await createImageBitmap(f);
      const c = document.createElement('canvas'); const k = Math.min(1, 700 / bmp.width);
      c.width = bmp.width * k; c.height = bmp.height * k;
      const cg = c.getContext('2d')!; cg.drawImage(bmp, 0, 0, c.width, c.height);
      const im = cg.getImageData(0, 0, c.width, c.height);
      for (let i = 0; i < im.data.length; i += 4) { const lum = (im.data[i] + im.data[i + 1] + im.data[i + 2]) / 3; if (lum > 200) im.data[i + 3] = 0; else if (lum > 140) im.data[i + 3] = Math.round((200 - lum) / 60 * 255); }
      cg.putImageData(im, 0, 0);
      upImg = trim(c); upPrev.src = upImg ?? '';
    } });
    const upPrev = h('img.sigupprev', { alt: '' });
    const panes = { draw: h('div', draw, h('p.hint', 'Draw with your finger or mouse.'), h('button.tb', { onclick: () => { g.clearRect(0, 0, draw.width, draw.height); dirty = false; } }, 'Clear')), type: h('div', typed, h('div.fonts', ...fontBtns), preview), upload: h('div', upIn, h('p.hint', 'A photo of your signature on white paper works. The white is removed.'), upPrev) };
    const body = h('div.dlgbody');
    const colors = ['#1d4ed8', '#000000', '#7a1111'].map((c) => h('button.swatch', { 'aria-label': `Ink ${c}`, style: { background: c }, onclick: () => { color = c; upd(); } }));
    const show = () => { body.innerHTML = ''; body.append(panes[tab]); tabs.forEach((b, i) => b.classList.toggle('on', ['draw', 'type', 'upload'][i] === tab)); };
    const tabs = (['draw', 'type', 'upload'] as const).map((t) => h('button.tab', { onclick: () => { tab = t; show(); } }, t === 'draw' ? 'Draw' : t === 'type' ? 'Type' : 'Upload'));
    const done = (v: string | null) => { dlg.remove(); document.removeEventListener('keydown', esc); resolve(v); };
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') done(null); };
    document.addEventListener('keydown', esc);
    const apply = () => {
      let out: string | null = null;
      if (tab === 'draw') out = dirty ? trim(draw) : null;
      else if (tab === 'type') {
        if (!typed.value.trim()) return;
        const c = document.createElement('canvas'); const cg = c.getContext('2d')!; const px = 120;
        cg.font = `${px}px ${SCRIPTS[font]}`; c.width = Math.ceil(cg.measureText(typed.value).width) + 40; c.height = px * 2;
        cg.font = `${px}px ${SCRIPTS[font]}`; cg.fillStyle = color; cg.textBaseline = 'middle'; cg.fillText(typed.value, 20, px);
        out = trim(c);
      } else out = upImg;
      if (!out) return;
      saveSig(initials, out);
      done(out);
    };
    const dlg = h('div.dlg', { role: 'dialog', 'aria-modal': 'true', onclick: (e: Event) => { if (e.target === dlg) done(null); } },
      h('div.dlgbox',
        h('h3', initials ? 'Add initials' : 'Add your signature'),
        saved.length ? h('div.saved', h('span.hint', 'Saved on this device'), ...saved.map((s) => h('button.savedsig', { onclick: () => done(s), 'aria-label': 'Use saved' }, h('img', { src: s, alt: '' })))) : null,
        h('div.tabs', ...tabs, h('span.sp'), ...colors),
        body,
        h('div.dlgfoot', h('button.btn.ghost', { onclick: () => done(null) }, 'Cancel'), h('button.btn', { onclick: apply }, 'Use it')),
      ));
    document.body.append(dlg);
    show(); upd();
  });
}
