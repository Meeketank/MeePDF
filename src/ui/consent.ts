import { analyticsChoice, setAnalyticsChoice } from '../account/account';
import { h } from './dom';

/** A small notice that asks before any analytics code is loaded. Shown until the person answers, and again from the footer. */
export function showConsent(force = false) {
  if (!force && analyticsChoice()) return;
  document.querySelector('.consent')?.remove();
  const done = (v: 'yes' | 'no') => { setAnalyticsChoice(v); box.classList.add('out'); setTimeout(() => box.remove(), 180); };
  const box = h('div.consent', { role: 'region', 'aria-label': 'Analytics choice' },
    h('p', 'MeePDF can count visits with Google Analytics to see which tools people use. It never sees your files. ', h('a', { href: '/privacy' }, 'Privacy Policy')),
    h('div.consentbtns', h('button.btn.ghost', { onclick: () => done('no') }, 'No thanks'), h('button.btn', { onclick: () => done('yes') }, 'Allow')));
  document.body.append(box);
}
