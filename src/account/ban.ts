export type BanProfile = { displayName?: string | null; phone?: string | null; banned?: boolean };

/** Same ban test as MeeBI, MeeForms and MeeSite: banned = true, the name "banned", or an all-zero phone number. */
export function isBanned(p: BanProfile | null | undefined) {
  if (!p) return false;
  if (p.banned === true) return true;
  if (typeof p.displayName === 'string' && p.displayName.trim().toLowerCase() === 'banned') return true;
  if (typeof p.phone === 'string') { const d = p.phone.trim().replace(/^\+\d{1,4}[\s-]+/, '').replace(/\D/g, ''); if (d.length >= 4 && /^0+$/.test(d)) return true; }
  return false;
}
