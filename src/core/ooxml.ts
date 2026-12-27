import JSZip from 'jszip';

const esc = (s: string) => s.replace(/[<>&"]/g, (c) => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', '"': '&quot;' })[c]!).replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, '');
const XML = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>';
const EMU = 12700; // per point
const tableXml = (rows: string[][], widthTw: number) => {
  const cols = Math.max(1, ...rows.map((r) => r.length)), cw = Math.floor(widthTw / cols);
  return `<w:tbl><w:tblPr><w:tblW w:w="${cw * cols}" w:type="dxa"/><w:tblLayout w:type="fixed"/><w:tblBorders>${['top', 'left', 'bottom', 'right', 'insideH', 'insideV'].map((b) => `<w:${b} w:val="single" w:sz="4" w:space="0" w:color="A0A7B4"/>`).join('')}</w:tblBorders></w:tblPr><w:tblGrid>${Array.from({ length: cols }, () => `<w:gridCol w:w="${cw}"/>`).join('')}</w:tblGrid>${rows.map((r) => `<w:tr>${r.map((c) => `<w:tc><w:tcPr><w:tcW w:w="${cw}" w:type="dxa"/></w:tcPr><w:p><w:r><w:t xml:space="preserve">${esc(c)}</w:t></w:r></w:p></w:tc>`).join('')}</w:tr>`).join('')}</w:tbl>`;
};

/* ------------------------------ writers ------------------------------ */

export type DocPara = { table?: string[][]; text: string; size?: number; bold?: boolean; italic?: boolean; align?: 'left' | 'center'; pageBreak?: boolean; image?: { data: Uint8Array; w: number; h: number } };

export async function writeDocx(paras: DocPara[]): Promise<Uint8Array> {
  const z = new JSZip();
  let imgN = 0;
  const rels: string[] = [];
  const body = paras.map((p) => {
    if (p.table) return tableXml(p.table, 9638) + '<w:p/>';
    const pPr = `<w:pPr>${p.align === 'center' ? '<w:jc w:val="center"/>' : ''}${p.pageBreak ? '<w:pageBreakBefore/>' : ''}<w:spacing w:after="120"/></w:pPr>`;
    if (p.image) {
      const id = ++imgN;
      z.file(`word/media/image${id}.jpg`, p.image.data);
      rels.push(`<Relationship Id="rImg${id}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="media/image${id}.jpg"/>`);
      const cx = Math.round(p.image.w * EMU), cy = Math.round(p.image.h * EMU);
      return `<w:p>${pPr}<w:r><w:drawing><wp:inline distT="0" distB="0" distL="0" distR="0"><wp:extent cx="${cx}" cy="${cy}"/><wp:docPr id="${id}" name="Picture ${id}"/><a:graphic xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main"><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/picture"><pic:pic xmlns:pic="http://schemas.openxmlformats.org/drawingml/2006/picture"><pic:nvPicPr><pic:cNvPr id="${id}" name="image${id}.jpg"/><pic:cNvPicPr/></pic:nvPicPr><pic:blipFill><a:blip r:embed="rImg${id}"/><a:stretch><a:fillRect/></a:stretch></pic:blipFill><pic:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="${cx}" cy="${cy}"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></pic:spPr></pic:pic></a:graphicData></a:graphic></wp:inline></w:drawing></w:r></w:p>`;
    }
    const rPr = `<w:rPr>${p.bold ? '<w:b/>' : ''}${p.italic ? '<w:i/>' : ''}${p.size ? `<w:sz w:val="${Math.round(p.size * 2)}"/>` : ''}</w:rPr>`;
    return `<w:p>${pPr}<w:r>${rPr}<w:t xml:space="preserve">${esc(p.text)}</w:t></w:r></w:p>`;
  }).join('');
  z.file('[Content_Types].xml', `${XML}<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Default Extension="jpg" ContentType="image/jpeg"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>`);
  z.file('_rels/.rels', `${XML}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>`);
  z.file('word/_rels/document.xml.rels', `${XML}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${rels.join('')}</Relationships>`);
  z.file('word/document.xml', `${XML}<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" xmlns:wp="http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing"><w:body>${body}<w:sectPr><w:pgSz w:w="11906" w:h="16838"/><w:pgMar w:top="1134" w:right="1134" w:bottom="1134" w:left="1134" w:header="708" w:footer="708" w:gutter="0"/></w:sectPr></w:body></w:document>`);
  return z.generateAsync({ type: 'uint8array', compression: 'DEFLATE' });
}

export type SlideBox = { x: number; y: number; w: number; h: number; text?: string; size?: number; bold?: boolean; italic?: boolean; color?: string; face?: string; image?: { data: Uint8Array; ext: 'jpg' | 'png' } };
export type SlideSpec = { w: number; h: number; boxes: SlideBox[]; bg?: string }; // points

const THEME = `${XML}<a:theme xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" name="MeePDF"><a:themeElements><a:clrScheme name="MeePDF"><a:dk1><a:srgbClr val="000000"/></a:dk1><a:lt1><a:srgbClr val="FFFFFF"/></a:lt1><a:dk2><a:srgbClr val="1F2937"/></a:dk2><a:lt2><a:srgbClr val="F3F4F6"/></a:lt2><a:accent1><a:srgbClr val="2F5FA7"/></a:accent1><a:accent2><a:srgbClr val="5B8FD6"/></a:accent2><a:accent3><a:srgbClr val="6B7280"/></a:accent3><a:accent4><a:srgbClr val="9CA3AF"/></a:accent4><a:accent5><a:srgbClr val="4B5563"/></a:accent5><a:accent6><a:srgbClr val="374151"/></a:accent6><a:hlink><a:srgbClr val="2F5FA7"/></a:hlink><a:folHlink><a:srgbClr val="6B7280"/></a:folHlink></a:clrScheme><a:fontScheme name="MeePDF"><a:majorFont><a:latin typeface="Calibri"/><a:ea typeface=""/><a:cs typeface=""/></a:majorFont><a:minorFont><a:latin typeface="Calibri"/><a:ea typeface=""/><a:cs typeface=""/></a:minorFont></a:fontScheme><a:fmtScheme name="MeePDF"><a:fillStyleLst><a:solidFill><a:schemeClr val="phClr"/></a:solidFill><a:solidFill><a:schemeClr val="phClr"/></a:solidFill><a:solidFill><a:schemeClr val="phClr"/></a:solidFill></a:fillStyleLst><a:lnStyleLst><a:ln w="6350"><a:solidFill><a:schemeClr val="phClr"/></a:solidFill></a:ln><a:ln w="12700"><a:solidFill><a:schemeClr val="phClr"/></a:solidFill></a:ln><a:ln w="19050"><a:solidFill><a:schemeClr val="phClr"/></a:solidFill></a:ln></a:lnStyleLst><a:effectStyleLst><a:effectStyle><a:effectLst/></a:effectStyle><a:effectStyle><a:effectLst/></a:effectStyle><a:effectStyle><a:effectLst/></a:effectStyle></a:effectStyleLst><a:bgFillStyleLst><a:solidFill><a:schemeClr val="phClr"/></a:solidFill><a:solidFill><a:schemeClr val="phClr"/></a:solidFill><a:solidFill><a:schemeClr val="phClr"/></a:solidFill></a:bgFillStyleLst></a:fmtScheme></a:themeElements></a:theme>`;

export async function writePptx(slides: SlideSpec[]): Promise<Uint8Array> {
  const z = new JSZip();
  const R = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
  const P = 'xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main"';
  const sw = slides[0]?.w ?? 720, sh = slides[0]?.h ?? 405;
  z.file('[Content_Types].xml', `${XML}<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Default Extension="jpg" ContentType="image/jpeg"/><Default Extension="png" ContentType="image/png"/><Override PartName="/ppt/presentation.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.presentation.main+xml"/><Override PartName="/ppt/slideMasters/slideMaster1.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.slideMaster+xml"/><Override PartName="/ppt/slideLayouts/slideLayout1.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.slideLayout+xml"/><Override PartName="/ppt/theme/theme1.xml" ContentType="application/vnd.openxmlformats-officedocument.theme+xml"/>${slides.map((_, i) => `<Override PartName="/ppt/slides/slide${i + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.slide+xml"/>`).join('')}</Types>`);
  z.file('_rels/.rels', `${XML}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="${R}/officeDocument" Target="ppt/presentation.xml"/></Relationships>`);
  z.file('ppt/presentation.xml', `${XML}<p:presentation ${P}><p:sldMasterIdLst><p:sldMasterId id="2147483648" r:id="rId1"/></p:sldMasterIdLst><p:sldIdLst>${slides.map((_, i) => `<p:sldId id="${256 + i}" r:id="rId${i + 3}"/>`).join('')}</p:sldIdLst><p:sldSz cx="${Math.round(sw * EMU)}" cy="${Math.round(sh * EMU)}"/><p:notesSz cx="6858000" cy="9144000"/></p:presentation>`);
  z.file('ppt/_rels/presentation.xml.rels', `${XML}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="${R}/slideMaster" Target="slideMasters/slideMaster1.xml"/><Relationship Id="rId2" Type="${R}/theme" Target="theme/theme1.xml"/>${slides.map((_, i) => `<Relationship Id="rId${i + 3}" Type="${R}/slide" Target="slides/slide${i + 1}.xml"/>`).join('')}</Relationships>`);
  z.file('ppt/theme/theme1.xml', THEME);
  z.file('ppt/slideMasters/slideMaster1.xml', `${XML}<p:sldMaster ${P}><p:cSld><p:bg><p:bgPr><a:solidFill><a:srgbClr val="FFFFFF"/></a:solidFill><a:effectLst/></p:bgPr></p:bg><p:spTree><p:nvGrpSpPr><p:cNvPr id="1" name=""/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr><p:grpSpPr/></p:spTree></p:cSld><p:clrMap bg1="lt1" tx1="dk1" bg2="lt2" tx2="dk2" accent1="accent1" accent2="accent2" accent3="accent3" accent4="accent4" accent5="accent5" accent6="accent6" hlink="hlink" folHlink="folHlink"/><p:sldLayoutIdLst><p:sldLayoutId id="2147483649" r:id="rId1"/></p:sldLayoutIdLst></p:sldMaster>`);
  z.file('ppt/slideMasters/_rels/slideMaster1.xml.rels', `${XML}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="${R}/slideLayout" Target="../slideLayouts/slideLayout1.xml"/><Relationship Id="rId2" Type="${R}/theme" Target="../theme/theme1.xml"/></Relationships>`);
  z.file('ppt/slideLayouts/slideLayout1.xml', `${XML}<p:sldLayout ${P} type="blank"><p:cSld name="Blank"><p:spTree><p:nvGrpSpPr><p:cNvPr id="1" name=""/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr><p:grpSpPr/></p:spTree></p:cSld><p:clrMapOvr><a:masterClrMapping/></p:clrMapOvr></p:sldLayout>`);
  z.file('ppt/slideLayouts/_rels/slideLayout1.xml.rels', `${XML}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="${R}/slideMaster" Target="../slideMasters/slideMaster1.xml"/></Relationships>`);
  let media = 0;
  slides.forEach((s, i) => {
    const rels = [`<Relationship Id="rId1" Type="${R}/slideLayout" Target="../slideLayouts/slideLayout1.xml"/>`];
    let id = 2;
    const shapes = s.boxes.map((b) => {
      const off = `<a:off x="${Math.round(b.x * EMU)}" y="${Math.round(b.y * EMU)}"/><a:ext cx="${Math.round(b.w * EMU)}" cy="${Math.round(b.h * EMU)}"/>`;
      if (b.image) {
        const m = ++media;
        z.file(`ppt/media/image${m}.${b.image.ext}`, b.image.data);
        const rid = `rId${rels.length + 1}`;
        rels.push(`<Relationship Id="${rid}" Type="${R}/image" Target="../media/image${m}.${b.image.ext}"/>`);
        return `<p:pic><p:nvPicPr><p:cNvPr id="${id++}" name="Picture ${m}"/><p:cNvPicPr/><p:nvPr/></p:nvPicPr><p:blipFill><a:blip r:embed="${rid}"/><a:stretch><a:fillRect/></a:stretch></p:blipFill><p:spPr><a:xfrm>${off}</a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></p:spPr></p:pic>`;
      }
      const sz = Math.round((b.size ?? 12) * 100);
      return `<p:sp><p:nvSpPr><p:cNvPr id="${id++}" name="Text ${id}"/><p:cNvSpPr txBox="1"/><p:nvPr/></p:nvSpPr><p:spPr><a:xfrm>${off}</a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom><a:noFill/></p:spPr><p:txBody><a:bodyPr wrap="square" lIns="0" tIns="0" rIns="0" bIns="0"><a:noAutofit/></a:bodyPr><a:lstStyle/><a:p><a:r><a:rPr lang="en-US" sz="${sz}" b="${b.bold ? 1 : 0}" i="${b.italic ? 1 : 0}"><a:solidFill><a:srgbClr val="${b.color ?? '000000'}"/></a:solidFill>${b.face ? `<a:latin typeface="${esc(b.face)}"/>` : ''}</a:rPr><a:t>${esc(b.text ?? '')}</a:t></a:r></a:p></p:txBody></p:sp>`;
    }).join('');
    z.file(`ppt/slides/slide${i + 1}.xml`, `${XML}<p:sld ${P}><p:cSld>${slides[i].bg ? `<p:bg><p:bgPr><a:solidFill><a:srgbClr val="${slides[i].bg}"/></a:solidFill><a:effectLst/></p:bgPr></p:bg>` : ''}<p:spTree><p:nvGrpSpPr><p:cNvPr id="1" name=""/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr><p:grpSpPr/>${shapes}</p:spTree></p:cSld><p:clrMapOvr><a:masterClrMapping/></p:clrMapOvr></p:sld>`);
    z.file(`ppt/slides/_rels/slide${i + 1}.xml.rels`, `${XML}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${rels.join('')}</Relationships>`);
  });
  return z.generateAsync({ type: 'uint8array', compression: 'DEFLATE' });
}

export type CellStyle = { b?: boolean; i?: boolean; sz?: number; color?: string; face?: string; fill?: string; bd?: [boolean, boolean, boolean, boolean]; h?: 'left' | 'center' | 'right'; wrap?: boolean; fmt?: string };
export type ChartSpec = { kind: 'bar' | 'col' | 'line' | 'pie' | 'area'; stacked: boolean; title?: string; cats: string[]; series: { name: string; vals: number[]; color?: string }[] };
export type Anchor = { c0: number; r0: number; dc0: number; dr0: number; c1?: number; r1?: number; dc1?: number; dr1?: number; w?: number; h?: number; image?: { data: Uint8Array; ext: string }; chart?: ChartSpec };
export type Sheet = { anchors?: Anchor[]; name: string; rows: (string | number | null)[][]; styles?: Map<number, CellStyle>; colW?: number[]; defColW?: number; rowH?: Map<number, number>; defRowH?: number; merges?: [number, number, number, number][] };
const colName = (i: number) => { let s = ''; for (i++; i > 0; i = Math.floor((i - 1) / 26)) s = String.fromCharCode(65 + ((i - 1) % 26)) + s; return s; };

export async function writeXlsx(sheets: Sheet[]): Promise<Uint8Array> {
  const z = new JSZip();
  const R = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
  z.file('[Content_Types].xml', `${XML}<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>${sheets.map((_, i) => `<Override PartName="/xl/worksheets/sheet${i + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`).join('')}</Types>`);
  z.file('_rels/.rels', `${XML}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="${R}/officeDocument" Target="xl/workbook.xml"/></Relationships>`);
  const names = sheets.map((s, i) => esc((s.name || `Sheet${i + 1}`).replace(/[\\/?*[\]:]/g, ' ').slice(0, 31)));
  z.file('xl/workbook.xml', `${XML}<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="${R}"><sheets>${names.map((n, i) => `<sheet name="${n}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`).join('')}</sheets></workbook>`);
  z.file('xl/_rels/workbook.xml.rels', `${XML}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${sheets.map((_, i) => `<Relationship Id="rId${i + 1}" Type="${R}/worksheet" Target="worksheets/sheet${i + 1}.xml"/>`).join('')}<Relationship Id="rId${sheets.length + 1}" Type="${R}/styles" Target="styles.xml"/></Relationships>`);
  z.file('xl/styles.xml', `${XML}<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><fonts count="1"><font><sz val="11"/><name val="Calibri"/></font></fonts><fills count="2"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill></fills><borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders><cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs><cellXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/></cellXfs></styleSheet>`);
  sheets.forEach((s, i) => {
    const widths: number[] = [];
    const rows = s.rows.map((r, ri) => `<row r="${ri + 1}">${r.map((v, ci) => {
      if (v === null || v === '') return '';
      widths[ci] = Math.min(60, Math.max(widths[ci] ?? 8, String(v).length + 2));
      const ref = `${colName(ci)}${ri + 1}`;
      return typeof v === 'number' ? `<c r="${ref}"><v>${v}</v></c>` : `<c r="${ref}" t="inlineStr"><is><t xml:space="preserve">${esc(v)}</t></is></c>`;
    }).join('')}</row>`).join('');
    const cols = widths.length ? `<cols>${widths.map((w, ci) => `<col min="${ci + 1}" max="${ci + 1}" width="${w ?? 8}" customWidth="1"/>`).join('')}</cols>` : '';
    z.file(`xl/worksheets/sheet${i + 1}.xml`, `${XML}<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">${cols}<sheetData>${rows}</sheetData></worksheet>`);
  });
  return z.generateAsync({ type: 'uint8array', compression: 'DEFLATE' });
}

/* ------------------------------ readers ------------------------------ */

const parse = (s: string) => new DOMParser().parseFromString(s, 'application/xml');
const kids = (e: Element, name: string) => Array.from(e.children).filter((c) => c.localName === name);
const all = (e: Document | Element, name: string) => Array.from(e.getElementsByTagNameNS('*', name));
const attr = (e: Element | null | undefined, n: string) => e?.getAttribute(n) ?? null;
const relTarget = (base: string, t: string) => {
  if (t.startsWith('/')) return t.slice(1);
  const parts = base.split('/').slice(0, -1);
  for (const seg of t.split('/')) { if (seg === '..') parts.pop(); else if (seg !== '.') parts.push(seg); }
  return parts.join('/');
};
async function readRels(z: JSZip, part: string) {
  const f = z.file(part.replace(/([^/]+)$/, '_rels/$1.rels'));
  const m = new Map<string, string>();
  if (!f) return m;
  for (const r of all(parse(await f.async('string')), 'Relationship')) m.set(r.getAttribute('Id')!, relTarget(part, r.getAttribute('Target')!));
  return m;
}

const BUILTIN_DATE = new Set([14, 15, 16, 17, 18, 19, 20, 21, 22, 45, 46, 47]);
const serialToIso = (n: number) => {
  const d = new Date(Math.round((n - 25569) * 86400000));
  const iso = d.toISOString();
  return n % 1 === 0 ? iso.slice(0, 10) : iso.slice(0, 16).replace('T', ' ');
};

const chartOf = (cx: Document, look: (f: string) => (string | number | null)[] | null): ChartSpec | null => {
  const plot = all(cx, 'plotArea')[0]; if (!plot) return null;
  const ct = Array.from(plot.children).find((c) => /^(bar|line|pie|area|doughnut)(3D)?Chart$/.test(c.localName));
  if (!ct) return null;
  const n = ct.localName.replace('3D', '');
  const kind = n === 'barChart' ? (attr(kids(ct, 'barDir')[0], 'val') === 'bar' ? 'bar' : 'col') : n === 'lineChart' ? 'line' : n === 'areaChart' ? 'area' : 'pie';
  const strs = (e: Element | undefined): string[] => { if (!e) return []; const f = all(e, 'f')[0]?.textContent; if (!all(e, 'pt').length && f) { const v = look(f); if (v) return v.map((x) => (x == null ? '' : String(x))); } return strs0(e); };
  const strs0 = (e: Element | undefined) => e ? all(e, 'pt').sort((a, b) => +attr(a, 'idx')! - +attr(b, 'idx')!).map((p) => kids(p, 'v')[0]?.textContent ?? '') : [];
  const series = kids(ct, 'ser').map((sr) => {
    const clr = kids(kids(sr, 'spPr')[0] as Element, 'solidFill')[0], rgbE = clr && all(clr, 'srgbClr')[0];
    return { name: strs(kids(sr, 'tx')[0])[0] ?? '', vals: strs(kids(sr, 'val')[0]).map((v) => +v || 0), color: rgbE?.getAttribute('val') ?? undefined, cats: strs(kids(sr, 'cat')[0]) };
  });
  const t = all(cx, 'title')[0];
  const grouping = attr(kids(ct, 'grouping')[0], 'val');
  return { kind, stacked: grouping === 'stacked' || grouping === 'percentStacked', title: t ? all(t, 't').map((x) => x.textContent).join('') : undefined, cats: series[0]?.cats ?? [], series: series.map(({ cats: _c, ...r }) => r) };
};

export async function readXlsx(data: Uint8Array): Promise<Sheet[]> {
  const z = await JSZip.loadAsync(data);
  const wbf = z.file('xl/workbook.xml');
  if (!wbf) throw new Error('This does not look like an .xlsx workbook.');
  const wb = parse(await wbf.async('string'));
  const rels = await readRels(z, 'xl/workbook.xml');
  const shared: string[] = [];
  const ssf = z.file('xl/sharedStrings.xml');
  if (ssf) for (const si of all(parse(await ssf.async('string')), 'si')) shared.push(all(si, 't').map((t) => t.textContent ?? '').join(''));
  const dateXf = new Set<number>();
  const xfStyle: CellStyle[] = [];
  const stf = z.file('xl/styles.xml');
  if (stf) {
    const st = parse(await stf.async('string'));
    const customDate = new Set<number>();
    for (const nf of all(st, 'numFmt')) if (/[ymd]/i.test((attr(nf, 'formatCode') ?? '').replace(/"[^"]*"|\[[^\]]*\]|\\./g, ''))) customDate.add(+attr(nf, 'numFmtId')!);
    const xfs = all(st, 'cellXfs')[0];
    const themeF = z.file('xl/theme/theme1.xml');
    const th = themeF ? parse(await themeF.async('string')) : null;
    const tcol = (i: number) => { const names = ['lt1', 'dk1', 'lt2', 'dk2', 'accent1', 'accent2', 'accent3', 'accent4', 'accent5', 'accent6']; const e = th && all(th, names[i] ?? 'dk1')[0]; return (e && (all(e, 'srgbClr')[0]?.getAttribute('val') ?? all(e, 'sysClr')[0]?.getAttribute('lastClr'))) || undefined; };
    const tint = (hex: string, t: number) => { const n = parseInt(hex, 16); const f = (c: number) => Math.max(0, Math.min(255, Math.round(t > 0 ? c + (255 - c) * t : c * (1 + t)))); return [(n >> 16) & 255, (n >> 8) & 255, n & 255].map((c) => f(c).toString(16).padStart(2, '0')).join('').toUpperCase(); };
    const colEl = (e: Element | undefined) => { if (!e) return undefined; const rgbv = attr(e, 'rgb'); let c = rgbv ? rgbv.slice(-6) : attr(e, 'theme') ? tcol(+attr(e, 'theme')!) : undefined; if (c && attr(e, 'tint')) c = tint(c, +attr(e, 'tint')!); return c; };
    const fontsEl = all(st, 'fonts')[0], fillsEl = all(st, 'fills')[0], bordersEl = all(st, 'borders')[0];
    const fonts = fontsEl ? kids(fontsEl, 'font') : [], fills = fillsEl ? kids(fillsEl, 'fill') : [], borders = bordersEl ? kids(bordersEl, 'border') : [];
    const fmts = new Map<number, string>(); for (const nf of all(st, 'numFmt')) fmts.set(+attr(nf, 'numFmtId')!, attr(nf, 'formatCode') ?? '');
    const BUILTIN_FMT: Record<number, string> = { 1: '0', 2: '0.00', 3: '#,##0', 4: '#,##0.00', 9: '0%', 10: '0.00%' };
    if (xfs) kids(xfs, 'xf').forEach((xf, i) => {
      const f = fonts[+(attr(xf, 'fontId') ?? 0)], fl = fills[+(attr(xf, 'fillId') ?? 0)], bd = borders[+(attr(xf, 'borderId') ?? 0)], al = kids(xf, 'alignment')[0];
      const pf = fl && kids(fl, 'patternFill')[0];
      const side = (n: string) => { const e = bd && kids(bd, n)[0]; return !!e && !!attr(e, 'style'); };
      const id = +(attr(xf, 'numFmtId') ?? 0);
      const h = al ? attr(al, 'horizontal') : null;
      xfStyle[i] = {
        b: !!(f && kids(f, 'b')[0] && attr(kids(f, 'b')[0], 'val') !== '0'), i: !!(f && kids(f, 'i')[0] && attr(kids(f, 'i')[0], 'val') !== '0'),
        sz: f && kids(f, 'sz')[0] ? +attr(kids(f, 'sz')[0], 'val')! : undefined, color: colEl(f && kids(f, 'color')[0]), face: f && kids(f, 'name')[0] ? attr(kids(f, 'name')[0], 'val') ?? undefined : undefined,
        fill: pf && attr(pf, 'patternType') === 'solid' ? colEl(kids(pf, 'fgColor')[0]) : undefined, bd: bd ? [side('left'), side('right'), side('top'), side('bottom')] : undefined,
        h: h === 'center' || h === 'right' || h === 'left' ? h : undefined, wrap: !!al && attr(al, 'wrapText') === '1', fmt: fmts.get(id) ?? BUILTIN_FMT[id],
      };
    });
    if (xfs) kids(xfs, 'xf').forEach((xf, i) => { const id = +(attr(xf, 'numFmtId') ?? 0); if (BUILTIN_DATE.has(id) || customDate.has(id)) dateXf.add(i); });
  }
  const sheets: Sheet[] = [];
  const chartDocs = new Map<Anchor, Document>();
  for (const s of all(wb, 'sheet')) {
    const path = rels.get(s.getAttributeNS('http://schemas.openxmlformats.org/officeDocument/2006/relationships', 'id') ?? '');
    const f = path && z.file(path);
    if (!f) continue;
    const ws = parse(await f.async('string'));
    const anchors: Anchor[] = [];
    try {
      const wr = await readRels(z, path);
      const dEl = all(ws, 'drawing')[0];
      const dPath = dEl && wr.get(dEl.getAttributeNS('http://schemas.openxmlformats.org/officeDocument/2006/relationships', 'id') ?? '');
      const df = dPath && z.file(dPath);
      if (df) {
        const dx = parse(await df.async('string')), dr = await readRels(z, dPath);
        const RNS = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
        const mk = (e: Element | undefined) => ({ c: +(e && kids(e, 'col')[0]?.textContent || 0), r: +(e && kids(e, 'row')[0]?.textContent || 0), dc: +(e && kids(e, 'colOff')[0]?.textContent || 0) / EMU, dr: +(e && kids(e, 'rowOff')[0]?.textContent || 0) / EMU });
        for (const an of Array.from(dx.documentElement.children)) {
          const f = mk(kids(an, 'from')[0]), t = kids(an, 'to')[0] ? mk(kids(an, 'to')[0]) : null, ex = kids(an, 'ext')[0];
          const a: Anchor = { c0: f.c, r0: f.r, dc0: f.dc, dr0: f.dr, ...(t ? { c1: t.c, r1: t.r, dc1: t.dc, dr1: t.dr } : {}), ...(ex ? { w: +attr(ex, 'cx')! / EMU, h: +attr(ex, 'cy')! / EMU } : {}) };
          const blip = all(an, 'blip')[0], rid = blip?.getAttributeNS(RNS, 'embed');
          const ch = all(an, 'chart')[0], cid = ch?.getAttributeNS(RNS, 'id');
          if (rid && dr.get(rid) && z.file(dr.get(rid)!)) a.image = { data: await z.file(dr.get(rid)!)!.async('uint8array'), ext: dr.get(rid)!.split('.').pop()!.toLowerCase() };
          else if (cid && dr.get(cid) && z.file(dr.get(cid)!)) { chartDocs.set(a, parse(await z.file(dr.get(cid)!)!.async('string'))); a.chart = { kind: 'col', stacked: false, cats: [], series: [] }; }
          if (a.image || a.chart) anchors.push(a);
        }
      }
    } catch { /* a broken drawing part should not stop the sheet */ }
    const rows: (string | number | null)[][] = [];
    const styles = new Map<number, CellStyle>(), rowH = new Map<number, number>();
    const colW: number[] = [];
    for (const c of all(ws, 'col')) for (let k = +attr(c, 'min')!; k <= Math.min(+attr(c, 'max')!, 200); k++) colW[k - 1] = +attr(c, 'width')!;
    const fp = all(ws, 'sheetFormatPr')[0];
    const merges = all(ws, 'mergeCell').map((m) => { const mm = /^([A-Z]+)(\d+):([A-Z]+)(\d+)$/.exec(attr(m, 'ref') ?? ''); const cn = (x: string) => [...x].reduce((a, ch) => a * 26 + ch.charCodeAt(0) - 64, 0) - 1; return mm ? [+mm[2] - 1, cn(mm[1]), +mm[4] - 1, cn(mm[3])] as [number, number, number, number] : null; }).filter((m): m is [number, number, number, number] => !!m);
    for (const row of all(ws, 'row')) {
      const ri = +(attr(row, 'r') ?? rows.length + 1) - 1;
      if (attr(row, 'ht')) rowH.set(ri, +attr(row, 'ht')!);
      const cells: (string | number | null)[] = [];
      for (const c of kids(row, 'c')) {
        const ref = attr(c, 'r') ?? '';
        const m = /^([A-Z]+)/.exec(ref);
        let ci = cells.length;
        if (m) ci = [...m[1]].reduce((a, ch) => a * 26 + ch.charCodeAt(0) - 64, 0) - 1;
        const t = attr(c, 't');
        const v = kids(c, 'v')[0]?.textContent ?? null;
        let val: string | number | null = null;
        if (t === 's' && v !== null) val = shared[+v] ?? '';
        else if (t === 'inlineStr') val = all(c, 't').map((x) => x.textContent ?? '').join('');
        else if (t === 'b') val = v === '1' ? 'TRUE' : 'FALSE';
        else if (t === 'str' || t === 'e') val = v;
        else if (v !== null && v !== '') {
          val = +v;
          if (dateXf.has(+(attr(c, 's') ?? -1))) val = serialToIso(+v);
        }
        cells[ci] = val;
        const sx = xfStyle[+(attr(c, 's') ?? 0)]; if (sx) styles.set(ri * 1000 + ci, sx);
      }
      while (rows.length < ri) rows.push([]);
      rows[ri] = Array.from(cells, (x) => x ?? null);
    }
    sheets.push({ anchors, name: attr(s, 'name') ?? `Sheet${sheets.length + 1}`, rows: rows.map((r) => r ?? []), styles, colW, rowH, merges, defColW: fp && attr(fp, 'defaultColWidth') ? +attr(fp, 'defaultColWidth')! : 8.43, defRowH: fp && attr(fp, 'defaultRowHeight') ? +attr(fp, 'defaultRowHeight')! : 15 });
  }
  const cn = (x: string) => [...x].reduce((a, ch) => a * 26 + ch.charCodeAt(0) - 64, 0) - 1;
  const look = (f: string) => {
    const m = /^'?(.*?)'?!\$?([A-Z]+)\$?(\d+)(?::\$?([A-Z]+)\$?(\d+))?$/.exec(f.replace(/^\(|\)$/g, ''));
    const sh = m && sheets.find((q) => q.name === m[1]); if (!m || !sh) return null;
    const c0 = cn(m[2]), r0 = +m[3] - 1, c1 = m[4] ? cn(m[4]) : c0, r1 = m[5] ? +m[5] - 1 : r0, out: (string | number | null)[] = [];
    for (let r = r0; r <= r1; r++) for (let c = c0; c <= c1; c++) out.push(sh.rows[r]?.[c] ?? null);
    return out;
  };
  for (const sh of sheets) for (const a of sh.anchors ?? []) { const dd = chartDocs.get(a); if (dd) a.chart = chartOf(dd, look) ?? undefined; }
  sheets.forEach((sh) => { sh.anchors = (sh.anchors ?? []).filter((a) => a.image || a.chart); });
  return sheets;
}

export type PptShape = { x: number; y: number; w: number; h: number; paras: { text: string; size: number; bold: boolean; italic?: boolean; color?: string; face?: string; align?: 'l' | 'ctr' | 'r' | 'just' }[]; fill?: string; image?: { data: Uint8Array; ext: string } };
export type PptSlide = { w: number; h: number; shapes: PptShape[]; bg?: string };

export async function readPptx(data: Uint8Array): Promise<PptSlide[]> {
  const z = await JSZip.loadAsync(data);
  const pf = z.file('ppt/presentation.xml');
  if (!pf) throw new Error('This does not look like a .pptx presentation.');
  const pres = parse(await pf.async('string'));
  const sz = all(pres, 'sldSz')[0];
  const W = +(attr(sz, 'cx') ?? 9144000) / EMU, H = +(attr(sz, 'cy') ?? 5143500) / EMU;
  const rels = await readRels(z, 'ppt/presentation.xml');
  const slides: PptSlide[] = [];
  for (const id of all(pres, 'sldId')) {
    const path = rels.get(id.getAttributeNS('http://schemas.openxmlformats.org/officeDocument/2006/relationships', 'id') ?? '');
    const f = path && z.file(path);
    if (!f) continue;
    const sx = parse(await f.async('string'));
    const srels = await readRels(z, path);
    const shapes: PptShape[] = [];
    const xfrm = (e: Element) => {
      const x = all(e, 'xfrm')[0];
      const off = x && all(x, 'off')[0], ext = x && all(x, 'ext')[0];
      return off && ext ? { x: +attr(off, 'x')! / EMU, y: +attr(off, 'y')! / EMU, w: +attr(ext, 'cx')! / EMU, h: +attr(ext, 'cy')! / EMU } : null;
    };
    // placeholders have no position of their own: take it from the slide layout, then the master
    const layoutPath = [...srels.values()].find((t) => /slideLayouts\//.test(t));
    const layoutX = layoutPath && z.file(layoutPath) ? parse(await z.file(layoutPath)!.async('string')) : null;
    const lrels = layoutPath ? await readRels(z, layoutPath) : new Map<string, string>();
    const masterPath = [...lrels.values()].find((t) => /slideMasters\//.test(t));
    const masterX = masterPath && z.file(masterPath) ? parse(await z.file(masterPath)!.async('string')) : null;
    const themeF = z.file('ppt/theme/theme1.xml');
    const theme = themeF ? parse(await themeF.async('string')) : null;
    const themeColor = (name: string) => { const t = theme && all(theme, name)[0]; const c = t && (all(t, 'srgbClr')[0]?.getAttribute('val') ?? all(t, 'sysClr')[0]?.getAttribute('lastClr')); return c || undefined; };
    const SCHEME: Record<string, string> = { tx1: 'dk1', bg1: 'lt1', tx2: 'dk2', bg2: 'lt2' };
    const colorOf = (holder: Element | null | undefined) => {
      if (!holder) return undefined;
      const rgbEl = all(holder, 'srgbClr')[0]; if (rgbEl) return rgbEl.getAttribute('val') ?? undefined;
      const sc = all(holder, 'schemeClr')[0]; if (sc) { const v = sc.getAttribute('val') ?? ''; return themeColor(SCHEME[v] ?? v); }
      return undefined;
    };
    const themeFont = (k: string) => { const t = theme && all(theme, k)[0]; return (t && all(t, 'latin')[0]?.getAttribute('typeface')) || undefined; };
    const phOf = (sp: Element) => { const ph = all(sp, 'ph')[0]; return ph ? { type: ph.getAttribute('type') ?? 'body', idx: ph.getAttribute('idx') } : null; };
    const inherit = (sp: Element) => {
      const ph = phOf(sp); if (!ph) return null;
      for (const doc2 of [layoutX, masterX]) {
        if (!doc2) continue;
        const m = all(doc2, 'sp').find((q) => { const p2 = phOf(q); return p2 && (ph.idx ? p2.idx === ph.idx : p2.type === ph.type) && xfrm(q); }) ?? all(doc2, 'sp').find((q) => { const p2 = phOf(q); return p2 && p2.type === ph.type && xfrm(q); });
        if (m) return xfrm(m);
      }
      return null;
    };
    let stack = 0;
    for (const sp of all(sx, 'sp')) {
      const box = xfrm(sp) ?? inherit(sp);
      const paras = all(sp, 'p').map((p) => {
        const runs = all(p, 'r');
        const rp = runs[0] && all(runs[0], 'rPr')[0];
        const algn = all(p, 'pPr')[0]?.getAttribute('algn') as 'l' | 'ctr' | 'r' | 'just' | null;
        let face = rp && all(rp, 'latin')[0]?.getAttribute('typeface') || undefined;
        if (face && /^\+mj/.test(face)) face = themeFont('majorFont'); else if (face && /^\+mn/.test(face)) face = themeFont('minorFont');
        const color = (rp && colorOf(kids(rp, 'solidFill')[0])) || undefined;
        return { align: algn ?? undefined, face: face ?? themeFont(/title/i.test(phOf(sp)?.type ?? '') ? 'majorFont' : 'minorFont'), color, italic: rp?.getAttribute('i') === '1', text: runs.map((r) => all(r, 't').map((t) => t.textContent ?? '').join('')).join('') || all(p, 't').map((t) => t.textContent ?? '').join(''), size: rp?.getAttribute('sz') ? +rp.getAttribute('sz')! / 100 : /title/i.test(phOf(sp)?.type ?? '') ? 36 : 18, bold: rp?.getAttribute('b') === '1' };
      }).filter((p) => p.text.trim());
      const spPr = kids(sp, 'spPr')[0];
      const fillEl = spPr && kids(spPr, 'solidFill')[0];
      const styleFill = !fillEl && !(spPr && kids(spPr, 'noFill')[0]) ? colorOf(all(sp, 'fillRef')[0]) : undefined;
      const fill = (fillEl ? colorOf(fillEl) : styleFill) || undefined;
      if (!paras.length && !fill) continue;
      shapes.push({ ...(box ?? { x: 36, y: 36 + stack++ * 90, w: W - 72, h: 80 }), paras, fill: fill ?? undefined });
    }
    for (const pic of all(sx, 'pic')) {
      const box = xfrm(pic);
      const blip = all(pic, 'blip')[0];
      const rid = blip?.getAttributeNS('http://schemas.openxmlformats.org/officeDocument/2006/relationships', 'embed');
      const target = rid && srels.get(rid);
      const mf = target && z.file(target);
      if (!box || !mf) continue;
      shapes.push({ ...box, paras: [], image: { data: await mf.async('uint8array'), ext: target.split('.').pop()!.toLowerCase() } });
    }
    let bg: string | undefined;
    for (const doc2 of [sx, layoutX, masterX]) {
      const b = doc2 && all(doc2, 'bg')[0]; if (!b) continue;
      bg = colorOf(all(b, 'bgPr')[0] ? kids(all(b, 'bgPr')[0], 'solidFill')[0] : all(b, 'bgRef')[0]);
      if (bg) break;
    }
    slides.push({ w: W, h: H, shapes, bg });
  }
  return slides;
}

/* ------------- page-faithful Word writer (used by PDF to Word) ------------- */
export type LRun = { sp?: number; color?: string; face?: string; text: string; b?: boolean; i?: boolean; size?: number; font?: 'r' | 's' | 'm' };
export type HF = { before: string; after: string; hasPage: boolean; align: 'left' | 'center' | 'right'; size: number; font: 'r' | 's' | 'm'; b?: boolean; i?: boolean; sp?: number; color?: string; face?: string };
export type LCell = { runs: LRun[]; align?: 'left' | 'center' | 'right'; fill?: string; ind?: number };
export type LPara = {
  /** A table with styled cells: column widths and row heights in points, as measured on the PDF page. */
  cells?: LCell[][]; colw?: number[]; rowh?: number[];
  runs?: LRun[]; table?: string[][]; image?: { data: Uint8Array; ext: 'jpg' | 'png'; w: number; h: number };
  align?: 'left' | 'center' | 'right' | 'both'; left?: number; first?: number; before?: number; line?: number; pageBreak?: boolean;
  sectEnd?: { header: boolean; footer: boolean; start?: number; cont?: boolean };
  /** 2 when the paragraph sits in a two column block; cgeom is that block's column widths and gap (points); colBreak starts the second column. */
  after?: number; cols?: 1 | 2; cgeom?: { w1: number; gap: number; w2: number }; colBreak?: boolean; colBreakAfter?: boolean;
};
export type LDoc = { w: number; h: number; top: number; bottom: number; left: number; right: number; hdr: number; ftr: number; header?: HF; footer?: HF; last?: { header: boolean; footer: boolean; start?: number }; getFont?: (face: string, b: boolean, i: boolean) => Promise<Uint8Array | null> };
const FONT = { r: 'Times New Roman', s: 'Arial', m: 'Courier New' } as const;
const tw = (pt: number) => Math.round(pt * 20);

export async function writeDocxLayout(paras: LPara[], d: LDoc): Promise<Uint8Array> {
  const z = new JSZip();
  const rels: string[] = [];
  let imgN = 0;
  const used = new Set<string>();
  const rPr = (r: { b?: boolean; i?: boolean; size?: number; sp?: number; font?: 'r' | 's' | 'm'; color?: string; face?: string }) => { const fn = esc(r.face ?? FONT[r.font ?? 'r']); if (r.face) used.add(`${r.face}|${r.b ? 1 : 0}${r.i ? 1 : 0}`); return `<w:rPr><w:rFonts w:ascii="${fn}" w:hAnsi="${fn}" w:cs="${fn}"/>${r.b ? '<w:b/>' : ''}${r.i ? '<w:i/>' : ''}${r.color ? `<w:color w:val="${r.color}"/>` : ''}${r.sp ? `<w:spacing w:val="${tw(r.sp)}"/>` : ''}${r.size ? `<w:sz w:val="${Math.max(2, Math.round(r.size * 2))}"/><w:szCs w:val="${Math.max(2, Math.round(r.size * 2))}"/>` : ''}</w:rPr>`; };
  const sect = (hdr: boolean, ftr: boolean, start?: number, sec?: { cols?: number; geom?: { w1: number; gap: number; w2: number }; cont?: boolean }) => `<w:sectPr>${d.header ? `<w:headerReference w:type="default" r:id="${hdr ? 'rHdr' : 'rHdr0'}"/>` : ''}${d.footer ? `<w:footerReference w:type="default" r:id="${ftr ? 'rFtr' : 'rFtr0'}"/>` : ''}${sec?.cont ? '<w:type w:val="continuous"/>' : ''}<w:pgSz w:w="${tw(d.w)}" w:h="${tw(d.h)}"/><w:pgMar w:top="${tw(d.top)}" w:right="${tw(d.right)}" w:bottom="${tw(d.bottom)}" w:left="${tw(d.left)}" w:header="${tw(d.hdr)}" w:footer="${tw(d.ftr)}" w:gutter="0"/>${start != null ? `<w:pgNumType w:start="${start}"/>` : ''}${sec?.cols === 2 && sec.geom ? `<w:cols w:num="2" w:equalWidth="0"><w:col w:w="${tw(sec.geom.w1)}" w:space="${tw(sec.geom.gap)}"/><w:col w:w="${tw(sec.geom.w2)}"/></w:cols>` : ''}</w:sectPr>`;
  const anyCols = paras.some((q) => q.cols === 2);
  // a new section starts wherever the column count changes
  const ps = paras.map((q, i) => ((q.cols ?? 1) !== (paras[i + 1]?.cols ?? 1) && !q.sectEnd && paras[i + 1] ? { ...q, sectEnd: { header: !!d.header, footer: !!d.footer, cont: true } } : q));
  const secOf = (q: LPara) => ({ cols: q.cols, geom: q.cgeom, cont: anyCols });
  const cellTable = (p: LPara) => {
    const cw = p.colw!;
    const grid = `<w:tblGrid>${cw.map((w) => `<w:gridCol w:w="${tw(w)}"/>`).join('')}</w:tblGrid>`;
    const b = '<w:top w:val="single" w:sz="4" w:space="0" w:color="595959"/><w:left w:val="single" w:sz="4" w:space="0" w:color="595959"/><w:bottom w:val="single" w:sz="4" w:space="0" w:color="595959"/><w:right w:val="single" w:sz="4" w:space="0" w:color="595959"/><w:insideH w:val="single" w:sz="4" w:space="0" w:color="595959"/><w:insideV w:val="single" w:sz="4" w:space="0" w:color="595959"/>';
    const rows = p.cells!.map((r, ri) => `<w:tr><w:trPr><w:cantSplit/>${p.rowh?.[ri] ? `<w:trHeight w:val="${tw(p.rowh[ri])}" w:hRule="atLeast"/>` : ''}</w:trPr>${r.map((c, ci) => `<w:tc><w:tcPr><w:tcW w:w="${tw(cw[ci])}" w:type="dxa"/>${c.fill ? `<w:shd w:val="clear" w:color="auto" w:fill="${c.fill}"/>` : ''}<w:vAlign w:val="center"/></w:tcPr><w:p><w:pPr><w:spacing w:before="0" w:after="0"/>${c.ind && c.ind > 0.5 ? `<w:ind w:left="${tw(c.ind)}"/>` : ''}${c.align && c.align !== 'left' ? `<w:jc w:val="${c.align}"/>` : ''}</w:pPr>${c.runs.map((x) => `<w:r>${rPr(x)}<w:t xml:space="preserve">${esc(x.text)}</w:t></w:r>`).join('')}</w:p></w:tc>`).join('')}</w:tr>`).join('');
    const spacer = (p.before ?? 0) > 1 ? `<w:p><w:pPr><w:spacing w:before="0" w:after="0" w:line="${tw(p.before!)}" w:lineRule="exact"/><w:rPr><w:sz w:val="2"/></w:rPr></w:pPr></w:p>` : '';
    return `${spacer}<w:tbl><w:tblPr><w:tblW w:w="${tw(cw.reduce((a, c) => a + c, 0))}" w:type="dxa"/><w:tblLayout w:type="fixed"/><w:tblBorders>${b}</w:tblBorders><w:tblCellMar><w:left w:w="80" w:type="dxa"/><w:right w:w="80" w:type="dxa"/></w:tblCellMar></w:tblPr>${grid}${rows}</w:tbl>`;
  };
  const body = ps.map((p) => {
    if (p.cells && p.colw) return cellTable(p) + (p.sectEnd ? `<w:p><w:pPr><w:spacing w:before="0" w:after="0" w:line="20" w:lineRule="exact"/>${sect(p.sectEnd.header, p.sectEnd.footer, p.sectEnd.start, secOf(p))}</w:pPr></w:p>` : '<w:p><w:pPr><w:spacing w:before="0" w:after="0" w:line="20" w:lineRule="exact"/></w:pPr></w:p>');
    if (p.table) {
      return tableXml(p.table, tw(d.w - d.left - d.right)) + (p.sectEnd ? `<w:p><w:pPr><w:spacing w:before="0" w:after="0" w:line="20" w:lineRule="exact"/>${sect(p.sectEnd.header, p.sectEnd.footer, p.sectEnd.start, secOf(p))}</w:pPr></w:p>` : '<w:p><w:pPr><w:spacing w:before="0" w:after="0" w:line="20" w:lineRule="exact"/></w:pPr></w:p>');
    }
    const pPr = `<w:pPr>${p.pageBreak ? '<w:pageBreakBefore/>' : ''}<w:spacing w:before="${tw(p.before ?? 0)}" w:after="${tw(p.after ?? 0)}"${p.line ? ` w:line="${tw(p.line)}" w:lineRule="exact"` : ''}/>${p.left || p.first ? `<w:ind w:left="${tw(p.left ?? 0)}"${p.first && p.first < 0 ? ` w:hanging="${tw(-p.first)}"` : p.first ? ` w:firstLine="${tw(p.first)}"` : ''}/>` : ''}${p.align && p.align !== 'left' ? `<w:jc w:val="${p.align}"/>` : ''}${p.sectEnd ? sect(p.sectEnd.header, p.sectEnd.footer, p.sectEnd.start, secOf(p)) : ''}</w:pPr>`;
    if (p.image) {
      const id = ++imgN;
      z.file(`word/media/image${id}.${p.image.ext}`, p.image.data);
      rels.push(`<Relationship Id="rImg${id}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="media/image${id}.${p.image.ext}"/>`);
      const cx = Math.round(p.image.w * EMU), cy = Math.round(p.image.h * EMU);
      return `<w:p>${pPr}<w:r><w:drawing><wp:inline distT="0" distB="0" distL="0" distR="0"><wp:extent cx="${cx}" cy="${cy}"/><wp:docPr id="${id}" name="Picture ${id}"/><a:graphic xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main"><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/picture"><pic:pic xmlns:pic="http://schemas.openxmlformats.org/drawingml/2006/picture"><pic:nvPicPr><pic:cNvPr id="${id}" name="image${id}.${p.image.ext}"/><pic:cNvPicPr/></pic:nvPicPr><pic:blipFill><a:blip r:embed="rImg${id}"/><a:stretch><a:fillRect/></a:stretch></pic:blipFill><pic:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="${cx}" cy="${cy}"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></pic:spPr></pic:pic></a:graphicData></a:graphic></wp:inline></w:drawing></w:r></w:p>`;
    }
    const runs = (p.colBreak ? '<w:r><w:br w:type="column"/></w:r>' : '') + (p.runs ?? []).map((r) => `<w:r>${rPr(r)}<w:t xml:space="preserve">${esc(r.text)}</w:t></w:r>`).join('') + (p.colBreakAfter ? '<w:r><w:br w:type="column"/></w:r>' : '');
    return `<w:p>${pPr}${runs}</w:p>`;
  }).join('');

  const NSW = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"';
  const hfXml = (tag: 'hdr' | 'ftr', h?: HF) => {
    const run = (t: string) => (t ? `<w:r>${rPr(h!)}<w:t xml:space="preserve">${esc(t)}</w:t></w:r>` : '');
    const fld = h?.hasPage ? `<w:r>${rPr(h)}<w:fldChar w:fldCharType="begin"/></w:r><w:r>${rPr(h)}<w:instrText xml:space="preserve"> PAGE </w:instrText></w:r><w:r>${rPr(h)}<w:fldChar w:fldCharType="separate"/></w:r><w:r>${rPr(h)}<w:t>1</w:t></w:r><w:r>${rPr(h)}<w:fldChar w:fldCharType="end"/></w:r>` : '';
    const inner = h ? `<w:p><w:pPr><w:spacing w:before="0" w:after="0"/><w:jc w:val="${h.align}"/></w:pPr>${run(h.before)}${fld}${run(h.after)}</w:p>` : '<w:p/>';
    return `${XML}<w:${tag} ${NSW}>${inner}</w:${tag}>`;
  };
  const types: string[] = [];
  if (d.header) { z.file('word/header1.xml', hfXml('hdr', d.header)); z.file('word/header0.xml', hfXml('hdr')); rels.push('<Relationship Id="rHdr" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/header" Target="header1.xml"/><Relationship Id="rHdr0" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/header" Target="header0.xml"/>'); types.push('<Override PartName="/word/header1.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.header+xml"/><Override PartName="/word/header0.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.header+xml"/>'); }
  if (d.footer) { z.file('word/footer1.xml', hfXml('ftr', d.footer)); z.file('word/footer0.xml', hfXml('ftr')); rels.push('<Relationship Id="rFtr" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/footer" Target="footer1.xml"/><Relationship Id="rFtr0" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/footer" Target="footer0.xml"/>'); types.push('<Override PartName="/word/footer1.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.footer+xml"/><Override PartName="/word/footer0.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.footer+xml"/>'); }
  // carry the real fonts inside the file (obfuscated .odttf, as Word does) so it opens the same where they are not installed
  if (d.getFont && used.size) {
    const fams = new Map<string, string[]>(); let fk = 0, any = false;
    const frels: string[] = [];
    for (const u of used) {
      const [face, f] = u.split('|'); const b = f[0] === '1', i = f[1] === '1';
      const data = await d.getFont(face, b, i); if (!data) continue;
      const hex = Array.from(crypto.getRandomValues(new Uint8Array(16)), (x) => x.toString(16).padStart(2, '0')).join('').toUpperCase();
      const key = new Uint8Array(16); for (let k = 0; k < 16; k++) key[k] = parseInt(hex.slice(30 - k * 2, 32 - k * 2), 16);
      const od = data.slice(); for (let k = 0; k < 32 && k < od.length; k++) od[k] ^= key[k % 16];
      fk++; z.file(`word/fonts/font${fk}.odttf`, od); any = true;
      frels.push(`<Relationship Id="rF${fk}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/font" Target="fonts/font${fk}.odttf"/>`);
      const g = `{${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}}`;
      const tag = `${b ? 'Bold' : 'Regular'}`.replace('Regular', i ? 'Italic' : 'Regular').replace('Bold', i ? 'BoldItalic' : 'Bold');
      (fams.get(face) ?? fams.set(face, []).get(face)!).push(`<w:embed${tag} r:id="rF${fk}" w:fontKey="${g}"/>`);
    }
    if (any) {
      z.file('word/fontTable.xml', `${XML}<w:fonts ${NSW}>${[...fams].map(([n, e]) => `<w:font w:name="${esc(n)}"><w:charset w:val="00"/><w:family w:val="auto"/><w:pitch w:val="variable"/>${e.sort().join('')}</w:font>`).join('')}</w:fonts>`);
      z.file('word/_rels/fontTable.xml.rels', `${XML}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${frels.join('')}</Relationships>`);
      z.file('word/settings.xml', `${XML}<w:settings ${NSW}><w:embedTrueTypeFonts/><w:saveSubsetFonts/></w:settings>`);
      rels.push('<Relationship Id="rFT" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/fontTable" Target="fontTable.xml"/><Relationship Id="rST" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/settings" Target="settings.xml"/>');
      types.push('<Default Extension="odttf" ContentType="application/vnd.openxmlformats-officedocument.obfuscatedFont"/><Override PartName="/word/fontTable.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.fontTable+xml"/><Override PartName="/word/settings.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.settings+xml"/>');
    }
  }
  z.file('[Content_Types].xml', `${XML}<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Default Extension="jpg" ContentType="image/jpeg"/><Default Extension="png" ContentType="image/png"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/>${types.join('')}</Types>`);
  z.file('_rels/.rels', `${XML}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>`);
  z.file('word/_rels/document.xml.rels', `${XML}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${rels.join('')}</Relationships>`);
  z.file('word/document.xml', `${XML}<w:document ${NSW} xmlns:wp="http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing"><w:body>${body}${sect(d.last?.header ?? !!d.header, d.last?.footer ?? !!d.footer, d.last?.start, secOf(paras[paras.length - 1] ?? {}))}</w:body></w:document>`);
  return z.generateAsync({ type: 'uint8array', compression: 'DEFLATE' });
}
