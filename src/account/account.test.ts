import { describe, expect, it } from 'vitest';
import legal from '../legal.json';
import { isBanned } from './ban';

describe('MeeBuilds account rules', () => {
  it('treats a banned profile the same way as the other apps', () => {
    expect(isBanned({ banned: true })).toBe(true);
    expect(isBanned({ displayName: 'Banned' })).toBe(true);
    expect(isBanned({ phone: '+91 0000000000' })).toBe(true);
    expect(isBanned({ displayName: 'Dana', phone: '+91 98765 43210' })).toBe(false);
    expect(isBanned(null)).toBe(false);
  });
  it('keeps dashes out of the legal text', () => {
    expect(JSON.stringify(legal)).not.toMatch(/[\u2013\u2014]/);
  });
  it('has the same sections a person would look for', () => {
    expect(legal.privacy.sections.map((s) => s[0]).join('|')).toMatch(/Analytics/);
    expect(legal.terms.sections.length).toBeGreaterThan(5);
  });
});
