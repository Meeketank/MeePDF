import { compress, pdfa, protect, repair, unlock } from './secure';
import { merge, removePages, extractPages, rotate, split } from './organize';
import { pageNumbers, watermark } from './pdfedit';
import { excelToPdf, htmlToPdfTool, jpgToPdf, pdfToExcel, pdfToJpg, pdfToMarkdown, pdfToPpt, pdfToWord, pptToPdf, wordToPdf } from './convert';
import { ocr, summarize, translate } from './intel';
import { compare, cropPdf, editPdf, formsPdf, organize, redactPdf, scan, signPdf, workflows } from './interactive';
import type { Cat, Tool } from './types';

export const CATS: { id: Cat | 'all'; name: string }[] = [
  { id: 'all', name: 'All' }, { id: 'organize', name: 'Organize' }, { id: 'optimize', name: 'Optimize' }, { id: 'to', name: 'Convert to PDF' },
  { id: 'from', name: 'Convert from PDF' }, { id: 'edit', name: 'Edit' }, { id: 'security', name: 'Security' }, { id: 'ai', name: 'Intelligence' },
];

/** Same order as the iLovePDF home page. */
export const TOOLS: Tool[] = [
  merge, split, compress, pdfToWord, pdfToPpt, pdfToExcel, wordToPdf, pptToPdf, excelToPdf, editPdf, pdfToJpg, jpgToPdf, signPdf, watermark, rotate,
  htmlToPdfTool, unlock, protect, organize, pdfa, repair, pageNumbers, scan, ocr, compare, redactPdf, cropPdf, formsPdf, summarize, translate, pdfToMarkdown,
  removePages, extractPages, workflows,
];
export const byId = (id: string) => TOOLS.find((t) => t.id === id);
