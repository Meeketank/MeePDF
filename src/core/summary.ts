const STOP = new Set('a an and are as at be but by for from has have he her his i if in into is it its of on or our she so than that the their them then there these they this to was we were what when which who will with you your not no can do does did also more most other some such only own same too very just about after all any been before being between both each few how may might must now out over through under until up while'.split(' '));

export function extractiveSummary(text: string, n: number): string[] {
  const sents = text.replace(/\s+/g, ' ').match(/[^.!?]+[.!?]+(?=\s|$)|[^.!?]+$/g)?.map((s) => s.trim()).filter((s) => s.split(' ').length >= 5 && s.length < 400) ?? [];
  if (sents.length <= n) return sents;
  const tf = new Map<string, number>();
  const words = (s: string) => s.toLowerCase().match(/[a-z\u00c0-\u024f\u0900-\u097f]{3,}/g)?.filter((w) => !STOP.has(w)) ?? [];
  for (const s of sents) for (const w of words(s)) tf.set(w, (tf.get(w) ?? 0) + 1);
  const scored = sents.map((s, i) => {
    const ws = words(s);
    const sc = ws.reduce((a, w) => a + (tf.get(w) ?? 0), 0) / Math.sqrt(ws.length + 3);
    return { s, i, sc: sc * (i < sents.length * 0.15 ? 1.15 : 1) };
  });
  return scored.sort((a, b) => b.sc - a.sc).slice(0, n).sort((a, b) => a.i - b.i).map((x) => x.s);
}

