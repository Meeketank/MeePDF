/** "1-3,5,8-" -> zero based unique page indexes in written order. */
export function parseRanges(spec: string, total: number): number[] {
  const out: number[] = [];
  for (const raw of spec.split(',')) {
    const part = raw.trim().toLowerCase();
    if (!part) continue;
    const m = part.match(/^(\d+|end|last)?\s*-\s*(\d+|end|last)?$/);
    const num = (s: string | undefined, d: number) => (!s ? d : s === 'end' || s === 'last' ? total : parseInt(s, 10));
    let a: number, b: number;
    if (m) { a = num(m[1], 1); b = num(m[2], total); }
    else if (/^\d+$/.test(part)) a = b = parseInt(part, 10);
    else if (part === 'end' || part === 'last') a = b = total;
    else throw new Error(`"${raw.trim()}" is not a valid page range`);
    if (a < 1 || b < 1 || a > total || b > total) throw new Error(`Page ${Math.max(a, b)} is outside this document (1 to ${total})`);
    if (a <= b) for (let i = a; i <= b; i++) out.push(i - 1);
    else for (let i = a; i >= b; i--) out.push(i - 1);
  }
  return out;
}

