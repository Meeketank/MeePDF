// MeeGroup sign-in for MeePDF: one Google account shared by every MeeApp (same Firebase project as MeeBI,
// MeeForms and MeeSite). Signing in is optional; every PDF tool works without it. Firebase holds only the
// account (name, email, picture, and the phone, organisation and role the person chooses to add).
// PDF files are never sent anywhere. Firebase's code loads only when needed.
import type { Auth, User } from 'firebase/auth';
import type { FirebaseApp } from 'firebase/app';

// Public by design: these identify the Firebase project. Security comes from Firebase checking the signed-in user and the Firestore rules.
export const FIREBASE_CONFIG = {
  apiKey: 'AIzaSyAYeRywXAaFFZSoK5vzqCne5L1n3x6U-E0',
  authDomain: 'meeket-in.firebaseapp.com',
  databaseURL: 'https://meeket-in-default-rtdb.firebaseio.com',
  projectId: 'meeket-in',
  storageBucket: 'meeket-in.firebasestorage.app',
  messagingSenderId: '308875272962',
  appId: '1:308875272962:web:a8e14692a6c7135984d81b',
  measurementId: 'G-LYBFD6YNS0',
};
const MEEFORMS = 'https://meeforms.meeket.in';
const HINT = 'meepdf.meeketAccount';

export type Account = { uid: string; email: string; name: string; picture: string | null; phone: string; organization: string; jobTitle: string };
type Profile = { displayName?: string | null; email?: string | null; phone?: string | null; organization?: string | null; jobTitle?: string | null; banned?: boolean };
export type State = { status: 'off' | 'restoring' | 'signedIn'; user?: Account; needsProfile: boolean; banned: boolean; profileDown: boolean };

export const BANNED_MESSAGE = 'Your account has been banned from MeeBuilds due to a violation.';
/** Same ban test as MeeBI, MeeForms and MeeSite: banned = true, the name "banned", or an all-zero phone number. */
export function isBanned(p: Profile | null | undefined) {
  if (!p) return false;
  if (p.banned === true) return true;
  if (typeof p.displayName === 'string' && p.displayName.trim().toLowerCase() === 'banned') return true;
  if (typeof p.phone === 'string') { const d = p.phone.trim().replace(/^\+\d{1,4}[\s-]+/, '').replace(/\D/g, ''); if (d.length >= 4 && /^0+$/.test(d)) return true; }
  return false;
}

const ERRORS: Record<string, string> = {
  'auth/popup-blocked': 'Your browser blocked the Google sign-in window. Allow pop-ups for this site and try again.',
  'auth/unauthorized-domain': 'This website address is not allowed for MeeBuilds sign-in yet.',
  'auth/network-request-failed': "Couldn't reach Google. Check your connection and try again.",
  'auth/operation-not-allowed': 'Google sign-in is not turned on yet.',
  'auth/user-mismatch': 'Choose the same Google account you are signed in with.',
};
const quiet = (e: unknown) => ['auth/popup-closed-by-user', 'auth/cancelled-popup-request'].includes((e as { code?: string })?.code ?? '');
const say = (e: unknown) => ERRORS[(e as { code?: string })?.code ?? ''] ?? (e as Error)?.message ?? 'Google sign-in failed. Try again.';

let state: State = { status: localStorage.getItem(HINT) ? 'restoring' : 'off', needsProfile: false, banned: sessionStorage.getItem('meegroup.banned') === '1', profileDown: false };
const subs = new Set<(s: State) => void>();
const set = (p: Partial<State>) => { state = { ...state, ...p }; subs.forEach((f) => f(state)); };
export const getState = () => state;
export const subscribe = (f: (s: State) => void) => { subs.add(f); f(state); return () => subs.delete(f); };

let fb: Promise<{ app: FirebaseApp; auth: Auth; A: typeof import('firebase/auth') }> | null = null;
const load = () => fb ??= (async () => {
  const [{ initializeApp, getApps }, A] = await Promise.all([import('firebase/app'), import('firebase/auth')]);
  const app = getApps()[0] ?? initializeApp(FIREBASE_CONFIG);
  return { app, auth: A.getAuth(app), A };
})().catch((e) => { fb = null; throw e; });
const store = async () => { const [{ app }, F] = await Promise.all([load(), import('firebase/firestore')]); return { db: F.getFirestore(app), F }; };

const readProfile = async (uid: string): Promise<Profile | null> => { const { db, F } = await store(); const s = await F.getDoc(F.doc(db, 'users', uid)); return s.exists() ? (s.data() as Profile) : null; };
const merge = (u: User, p: Profile | null): Account => ({
  uid: u.uid, email: u.email || p?.email || '', picture: u.photoURL,
  name: p?.displayName?.trim() || u.displayName || (u.email ? u.email.split('@')[0] : ''),
  phone: p?.phone ?? '', organization: p?.organization ?? '', jobTitle: p?.jobTitle ?? '',
});

async function adopt(u: User) {
  let p: Profile | null = null, down = false;
  try { p = await readProfile(u.uid); } catch { down = true; }
  if (isBanned(p)) { sessionStorage.setItem('meegroup.banned', '1'); localStorage.removeItem(HINT); const { auth, A } = await load(); await A.signOut(auth); set({ status: 'off', user: undefined, banned: true, needsProfile: false }); return; }
  localStorage.setItem(HINT, '1');
  watch(u.uid);
  set({ status: 'signedIn', user: merge(u, p), needsProfile: !p && !down, profileDown: down, banned: false });
}

let unwatch: (() => void) | null = null;
/** Follows users/{uid} live so a ban made in another MeeBuilds Application takes effect here at once. */
function watch(uid: string) {
  unwatch?.();
  void store().then(({ db, F }) => { unwatch = F.onSnapshot(F.doc(db, 'users', uid), (snap) => {
    const p = snap.exists() ? (snap.data() as Profile) : null;
    if (isBanned(p)) { sessionStorage.setItem('meegroup.banned', '1'); localStorage.removeItem(HINT); void load().then(({ auth, A }) => A.signOut(auth)); set({ status: 'off', user: undefined, banned: true, needsProfile: false }); return; }
    // An edit made in any Mee app shows here at once.
    if (p && state.user && state.user.uid === uid) void load().then(({ auth }) => { if (auth.currentUser) set({ user: merge(auth.currentUser, p), needsProfile: false, profileDown: false }); });
  }, () => { /* rules or network: not a ban */ }); }).catch(() => undefined);
}

let started = false;
/** Restores a sign-in kept from an earlier visit. Does nothing (and loads nothing) for people who never signed in. */
export function restore() {
  if (started || !localStorage.getItem(HINT)) return;
  started = true;
  load().then(({ auth, A }) => A.onAuthStateChanged(auth, (u) => {
    if (!u) { if (state.status !== 'off') { localStorage.removeItem(HINT); set({ status: 'off', user: undefined }); } return; }
    void adopt(u);
    u.reload().catch((e: { code?: string }) => { if (['auth/user-not-found', 'auth/user-disabled', 'auth/user-token-expired'].includes(e?.code ?? '')) void A.signOut(auth); });
  })).catch(() => set({ status: 'off' }));
}

/** Loads Firebase ahead of the click so the Google popup opens inside the tap (Safari blocks late popups). */
export const preload = () => { void load().catch(() => undefined); };
export async function signIn(): Promise<string | null> {
  try {
    const { auth, A } = await load();
    const prov = new A.GoogleAuthProvider(); prov.setCustomParameters({ prompt: 'select_account' });
    const r = await A.signInWithPopup(auth, prov);
    sessionStorage.removeItem('meegroup.banned');
    await adopt(r.user);
    started = false; restore();
    return null;
  } catch (e) { return quiet(e) ? null : say(e); }
}
export async function signOut() { const { auth, A } = await load(); await A.signOut(auth); localStorage.removeItem(HINT); set({ status: 'off', user: undefined, needsProfile: false }); }

export async function saveProfile(d: { name: string; phone: string; organization: string; jobTitle: string }): Promise<string | null> {
  const u = state.user; if (!u) return 'Sign in first.';
  try {
    const { db, F } = await store(), { auth, A } = await load();
    await F.setDoc(F.doc(db, 'users', u.uid), { displayName: d.name, email: u.email, phone: d.phone, organization: d.organization, jobTitle: d.jobTitle, updatedBy: 'meepdf', updatedAt: F.serverTimestamp() }, { merge: true });
    if (auth.currentUser) await A.updateProfile(auth.currentUser, { displayName: d.name }).catch(() => undefined);
    set({ user: { ...u, name: d.name || u.name, phone: d.phone, organization: d.organization, jobTitle: d.jobTitle }, needsProfile: false, profileDown: false });
    return null;
  } catch { return "Couldn't save your details. Check your connection and try again."; }
}

/** Deletes the whole MeeGroup account (every MeeApp) through the MeeGroup server on MeeForms. */
export async function deleteAccount(): Promise<string | null> {
  const u = state.user; if (!u) return 'Sign in first.';
  try {
    const { auth, A } = await load();
    const prov = new A.GoogleAuthProvider(); prov.setCustomParameters({ prompt: 'select_account', login_hint: u.email });
    const r = auth.currentUser ? await A.reauthenticateWithPopup(auth.currentUser, prov) : await A.signInWithPopup(auth, prov);
    if ((r.user.email ?? '').toLowerCase() !== u.email.toLowerCase()) return `Choose ${u.email} in the Google window to confirm.`;
    const idToken = await r.user.getIdToken(true);
    let res: Response;
    try { res = await fetch(`${MEEFORMS}/api/meegroup/delete-account`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ idToken, confirmEmail: u.email }), credentials: 'omit' }); }
    catch { return "Couldn't reach MeeBuilds. Check your connection and try again. Nothing was deleted."; }
    const j = (await res.json().catch(() => ({}))) as { error?: string };
    if (!res.ok) return j.error || `MeeBuilds could not delete the account (error ${res.status}). Try again in a minute.`;
    await A.signOut(auth).catch(() => undefined); localStorage.removeItem(HINT);
    set({ status: 'off', user: undefined, needsProfile: false });
    return null;
  } catch (e) { return quiet(e) ? null : say(e); }
}

/** Counts page views with Firebase (Google) Analytics, after the page has settled. Never sees file names or contents. */
export function startAnalytics() {
  const go = async () => {
    try {
      const { initializeApp, getApps } = await import('firebase/app');
      const app = getApps()[0] ?? initializeApp(FIREBASE_CONFIG);
      const M = await import('firebase/analytics');
      if (await M.isSupported()) M.getAnalytics(app);
    } catch { /* blocked by the browser or an ad blocker: fine */ }
  };
  const ric = (window as unknown as { requestIdleCallback?: (f: () => void) => void }).requestIdleCallback;
  if (ric) ric(() => void go()); else setTimeout(() => void go(), 2500);
}
