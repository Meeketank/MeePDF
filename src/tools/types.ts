import type { Out } from '../core/pdf';

export type OptVal = string | number | boolean | File | undefined;
export type Opts = Record<string, OptVal>;
export type Opt = {
  id: string;
  label: string;
  type: 'select' | 'number' | 'text' | 'check' | 'color' | 'range' | 'file' | 'password' | 'area';
  def?: OptVal;
  choices?: [string, string][];
  min?: number;
  max?: number;
  step?: number;
  hint?: string;
  accept?: string;
  showIf?: (o: Opts) => boolean;
};
export type Cat = 'organize' | 'optimize' | 'to' | 'from' | 'edit' | 'security' | 'ai';
export type Ctx = { progress: (p: number, msg?: string) => void };

export interface Tool {
  id: string;
  name: string;
  desc: string;
  cat: Cat;
  glyph: string; // inner svg of a 24px icon
  accept?: string;
  multi?: boolean; // several input files allowed
  perFile?: boolean; // run once per input file
  minFiles?: number;
  opts?: Opt[];
  run?: (files: File[], o: Opts, ctx: Ctx) => Promise<Out[]>;
  /** interactive tools draw their own page */
  mount?: (el: HTMLElement, goto: (id: string, files?: File[]) => void) => void | (() => void) | Promise<void>;
  /** honest note shown on the tool page when the tool is not a full match */
  partial?: string;
  /** can be used as a workflow step */
  step?: boolean;
  sortFiles?: boolean; // show reorder handles
}

export const num = (v: OptVal, d = 0) => (typeof v === 'number' ? v : typeof v === 'string' && v !== '' && !isNaN(+v) ? +v : d);
export const str = (v: OptVal, d = '') => (typeof v === 'string' ? v : d);
export const hexRgb = (h: string): [number, number, number] => {
  const m = /^#?([0-9a-f]{6})$/i.exec(h);
  const n = m ? parseInt(m[1], 16) : 0;
  return [(n >> 16) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255];
};
