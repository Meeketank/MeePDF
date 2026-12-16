import { describe, expect, it } from 'vitest';
import { extractiveSummary } from './summary';

const text = 'Solar power is growing fast across the world. Solar panels are cheaper every year and solar farms now supply many cities. The weather today is mild. Wind power also grows but solar power leads the market in new installations. Cats sleep a lot during the day.';
describe('extractiveSummary', () => {
  it('returns all sentences when asked for more than exist', () => { expect(extractiveSummary(text, 10).length).toBe(5); });
  it('keeps document order and favours the dominant topic', () => {
    const s = extractiveSummary(text, 2);
    expect(s).toHaveLength(2);
    expect(s.every((x) => /solar/i.test(x))).toBe(true);
    expect(text.indexOf(s[0])).toBeLessThan(text.indexOf(s[1]));
  });
});
