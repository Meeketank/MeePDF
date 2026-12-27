import JSZip from 'jszip';
import { describe, expect, it } from 'vitest';
import { assertZipSize } from './zipguard';

describe('assertZipSize', () => {
  it('accepts small and rejects expanded archives', async () => {
    const z = new JSZip(); z.file('a.txt', 'x'.repeat(5000));
    const loaded = await JSZip.loadAsync(await z.generateAsync({ type: 'uint8array', compression: 'DEFLATE' }));
    expect(() => assertZipSize(loaded, 10000)).not.toThrow();
    expect(() => assertZipSize(loaded, 1000)).toThrow(/too large/);
  });
});
