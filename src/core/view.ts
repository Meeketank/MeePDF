import { concatTransformationMatrix, popGraphicsState, pushGraphicsState, type PDFPage } from 'pdf-lib';

/** What a viewer shows: the crop box, turned by the page rotation. */
export function viewOf(page: PDFPage) {
  const b = page.getCropBox();
  const r = (((page.getRotation().angle % 360) + 360) % 360) as 0 | 90 | 180 | 270;
  const swap = r === 90 || r === 270;
  return { box: b, rot: r, width: swap ? b.height : b.width, height: swap ? b.width : b.height };
}

/** Runs draw() with (0,0) at the bottom-left of the visible page, so upright drawing works on rotated and offset pages. */
export function inView<T>(page: PDFPage, draw: (w: number, h: number) => T): T {
  const { box: b, rot, width, height } = viewOf(page);
  const m = rot === 270 ? [0, -1, 1, 0, b.x, b.y + b.height] : rot === 180 ? [-1, 0, 0, -1, b.x + b.width, b.y + b.height] : rot === 90 ? [0, 1, -1, 0, b.x + b.width, b.y] : [1, 0, 0, 1, b.x, b.y];
  page.pushOperators(pushGraphicsState(), concatTransformationMatrix(m[0], m[1], m[2], m[3], m[4], m[5]));
  try { return draw(width, height); } finally { page.pushOperators(popGraphicsState()); }
}
