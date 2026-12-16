import { describe, expect, it } from 'vitest';
import { parseRanges } from './ranges';

describe('parseRanges', () => {
  it('reads single pages and ranges in written order', () => { expect(parseRanges('3, 1-2', 5)).toEqual([2, 0, 1]); });
  it('supports open ends and "end"', () => { expect(parseRanges('4-', 6)).toEqual([3, 4, 5]); expect(parseRanges('end', 6)).toEqual([5]); expect(parseRanges('-2', 6)).toEqual([0, 1]); });
  it('reverses a backwards range', () => { expect(parseRanges('3-1', 5)).toEqual([2, 1, 0]); });
  it('rejects pages outside the document and junk', () => {
    expect(() => parseRanges('9', 5)).toThrow(/outside/);
    expect(() => parseRanges('abc', 5)).toThrow(/not a valid/);
  });
});
