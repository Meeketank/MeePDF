import { h, svgIcon, toast } from '../ui/dom';
import { BANNED_MESSAGE, deleteAccount, getState, restore, saveProfile, preload, signIn, signOut, subscribe, type Account } from './account';

const initial = (a: Account) => (a.name || a.email || '?').trim().charAt(0).toUpperCase();
const avatar = (a: Account, size = 30) => a.picture
  ? h('img.avatar', { src: a.picture, alt: '', width: size, height: size, referrerPolicy: 'no-referrer' })
  : h('span.avatar.ph', { style: { width: size + 'px', height: size + 'px' } }, initial(a));

function dialog(title: string, body: HTMLElement, head?: (close: () => void) => HTMLElement) {
  let closing = false;
  const opener = document.activeElement as HTMLElement | null;
  const close = () => {
    if (closing) return; closing = true;
    opener?.focus?.({ preventScroll: true });
    document.removeEventListener('keydown', esc);
    dlg.classList.add('out');
    setTimeout(() => dlg.remove(), matchMedia('(prefers-reduced-motion: reduce)').matches ? 0 : 160);
  };
  const esc = (e: KeyboardEvent) => {
    if (e.key === 'Escape') { close(); return; }
    if (e.key !== 'Tab') return;
    // keep Tab inside the window while it is open
    const f = [...dlg.querySelectorAll<HTMLElement>('a[href], button:not([disabled]), input:not([disabled]), summary')].filter((x) => x.offsetParent);
    if (!f.length) return;
    const first = f[0], last = f[f.length - 1];
    if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); } else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
  };
  const x = () => h('button.ib.xbtn', { 'aria-label': 'Close', onclick: close }, svgIcon('<path d="M6 6l12 12M18 6L6 18"/>', 18));
  const dlg = h('div.dlg', { role: 'dialog', 'aria-modal': 'true', 'aria-label': title, onclick: (e: Event) => { if (e.target === dlg) close(); } },
    h('div.dlgbox.acct', head ? head(close) : h('div.acthead', h('h3', title), x()), body));
  document.addEventListener('keydown', esc);
  document.body.append(dlg);
  dlg.querySelector<HTMLElement>('input:not([disabled]), button.gbtn')?.focus({ preventScroll: true });
  return close;
}

const field = (label: string, input: HTMLInputElement) => h('label.afield', h('span', label), input);

export function openAccount() {
  const s = getState();
  if (s.banned) { dialog('Account banned', h('div', h('p', BANNED_MESSAGE))); return; }
  if (!s.user) return openSignIn();
  const u = s.user;
  const name = h('input', { type: 'text', value: u.name, autocomplete: 'name', maxLength: 80 });
  const email = h('input', { type: 'email', value: u.email, disabled: true });
  const phone = h('input', { type: 'tel', value: u.phone, placeholder: '+91 98765 43210', autocomplete: 'tel', maxLength: 24 });
  const org = h('input', { type: 'text', value: u.organization, autocomplete: 'organization', maxLength: 80 });
  const job = h('input', { type: 'text', value: u.jobTitle, autocomplete: 'organization-title', maxLength: 80 });
  const msg = h('p.amsg', { role: 'status' });
  const save = h('button.btn', { onclick: async () => {
    const p = phone.value.trim();
    if (p && !/^\+?[\d\s()-]{6,24}$/.test(p)) { msg.textContent = 'Enter a phone number with digits only, for example +91 98765 43210.'; msg.className = 'amsg err'; return; }
    save.disabled = true; msg.textContent = 'Saving...'; msg.className = 'amsg';
    const err = await saveProfile({ name: name.value.trim(), phone: p, organization: org.value.trim(), jobTitle: job.value.trim() });
    save.disabled = false;
    if (err) { msg.textContent = err; msg.className = 'amsg err'; } else { msg.textContent = ''; save.classList.add('ok'); save.textContent = 'Saved'; toast('Your MeeBuilds profile is saved.'); setTimeout(close, matchMedia('(prefers-reduced-motion: reduce)').matches ? 0 : 650); }
  } }, 'Save');
  const head = (x: () => void) => h('div.ahead', avatar(u, 56), h('div.aident', h('small', s.needsProfile ? 'Welcome to MeeBuilds' : 'MeeBuilds account'), h('strong', u.name || u.email), h('span', u.email)),
    h('button.ib.xbtn', { 'aria-label': 'Close', onclick: x }, svgIcon('<path d="M6 6l12 12M18 6L6 18"/>', 18)));
  const close = dialog(s.needsProfile ? 'Welcome to MeeBuilds' : 'Your MeeBuilds account', h('div.abody',
    h('section.agroup', h('div.aprohead', h('strong', 'Profile'), h('span', s.needsProfile ? 'Add a few details now or later. They are shared with the other MeeBuilds Applications, so you only enter them once.' : 'Shared with MeeBI, MeeForms, MeeSite and the other MeeBuilds Applications.')),
      s.profileDown ? h('p.amsg.err', "Your saved details can't be reached right now. You are signed in, but changes may not save.") : null,
      h('div.afields', field('Name', name), field('Email', email), field('Phone (optional)', phone), field('Organisation (optional)', org), field('Role (optional)', job))),
    msg,
    h('div.dlgfoot', h('button.btn.ghost', { onclick: async () => { await signOut(); close(); toast('Signed out.'); } }, 'Sign out'), save),
    h('details.adanger', h('summary', 'Delete my MeeBuilds account'),
      h('p.muted', 'This deletes your account and profile in every MeeBuilds Application, not only MeePDF. Your PDF files are not stored anywhere, so there is nothing else to remove. This cannot be undone.'),
      (() => { const b = h('button.btn.danger', { onclick: async () => { if (!confirm(`Delete the MeeBuilds account ${u.email} everywhere? This cannot be undone.`)) return; b.disabled = true; const err = await deleteAccount(); b.disabled = false; if (err) toast(err, 'err'); else { close(); toast('Your MeeBuilds account was deleted.'); } } }, 'Delete account'); return b; })()),
    h('p.muted.small', 'See the ', h('a', { href: '/privacy' }, 'Privacy Policy'), ' and ', h('a', { href: '/terms' }, 'Terms'), '.')), head);
}

/** One tap: go straight to the Google popup; the explainer dialog only opens if something goes wrong. */
async function quickSignIn() {
  const e = await signIn();
  const st = getState();
  if (st.banned) toast(BANNED_MESSAGE, 'err');
  else if (e) { toast(e, 'err'); openSignIn(); }
  else if (st.needsProfile) openAccount();
}

export function openSignIn() {
  const err = h('p.amsg.err', { role: 'alert' });
  const btn = h('button.btn.big.gbtn', { onclick: async () => {
    btn.disabled = true; err.textContent = '';
    const e = await signIn(); btn.disabled = false;
    if (e) err.textContent = e; else { close(); const st = getState(); if (st.banned) toast(BANNED_MESSAGE, 'err'); else if (st.needsProfile) openAccount(); else toast('Signed in.'); }
  } }, svgIcon('<path d="M20 12a8 8 0 1 1-2.3-5.6M20 4v4h-4"/>', 18), 'Continue with Google');
  const close = dialog('Sign in to MeeBuilds', h('div',
    h('p', 'One account for MeePDF, MeeBI, MeeForms, MeeSite and the other MeeBuilds Applications. Signing in is optional: every PDF tool works without it.'),
    h('p.muted', 'Your PDF files are never uploaded or linked to your account. The account keeps only your name, email, picture and any details you add.'),
    btn, err,
    h('p.muted.small', 'By continuing you agree to the ', h('a', { href: '/terms' }, 'Terms'), ' and the ', h('a', { href: '/privacy' }, 'Privacy Policy'), '.')));
}

/** The header button: "Sign in", or the person's avatar once signed in. */
export function accountButton() {
  const host = h('span.acctslot');
  subscribe((s) => {
    host.replaceChildren(s.user
      ? h('button.acctbtn', { 'aria-label': `Your MeeBuilds account, ${s.user.name || s.user.email}`, title: s.user.email, onclick: openAccount }, avatar(s.user), h('span.acctname', (s.user.name || s.user.email).split(' ')[0]))
      : s.status === 'restoring' ? h('span.acctbtn.wait', 'Sign in')
      : h('button.acctbtn', { onpointerenter: preload, onfocus: preload, ontouchstart: preload, onclick: s.banned ? openAccount : quickSignIn }, svgIcon('<circle cx="12" cy="9" r="3.2"/><path d="M5.5 19a6.5 6.5 0 0 1 13 0"/>', 18), h('span.acctlabel', 'Sign in')));
  });
  restore();
  if (getState().banned) toast(BANNED_MESSAGE, 'err');
  return host;
}
