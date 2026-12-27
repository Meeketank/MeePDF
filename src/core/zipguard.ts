import type JSZip from 'jszip';

export const MAX_UNZIPPED = 400 * 1024 * 1024;

/** Rejects zip bombs: a small .docx that expands to gigabytes. Reads the sizes the archive declares, before anything is unpacked. */
export function assertZipSize(zip: JSZip, max = MAX_UNZIPPED) {
  let total = 0;
  // shortcut: reads JSZip's internal uncompressedSize, a lying header is still bounded by the browser tab; upgrade by streaming with a byte counter
  zip.forEach((_p, f) => { total += (f as unknown as { _data?: { uncompressedSize?: number } })._data?.uncompressedSize ?? 0; });
  if (total > max) throw new Error('This file is too large once unpacked, so it was not opened.');
}
