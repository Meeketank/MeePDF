import createModule from '@neslinesli93/qpdf-wasm';

const wasm = `${import.meta.env.BASE_URL}vendor/qpdf.wasm`;

/** Runs qpdf on one input and returns the output bytes. A fresh module per call keeps the virtual filesystem clean. */
export async function qpdf(input: Uint8Array, args: string[], outName = 'out.pdf'): Promise<Uint8Array> {
  const logs: string[] = [];
  // the wasm build prints through the console, so listen there to learn why it failed
  const ce = console.error, cl = console.log;
  console.error = (...a: unknown[]) => { logs.push(a.join(' ')); };
  console.log = (...a: unknown[]) => { logs.push(a.join(' ')); };
  let code: number;
  let m: Awaited<ReturnType<typeof createModule>>;
  try {
    m = await createModule({ locateFile: () => wasm, noInitialRun: true } as never);
    (m.FS as unknown as { writeFile: (p: string, d: Uint8Array) => void }).writeFile('/in.pdf', input);
    code = m.callMain(['/in.pdf', ...args, `/${outName}`]);
  } finally { console.error = ce; console.log = cl; }
  // exit code 3 means "finished with warnings", the output is still written
  if (code !== 0 && code !== 3) {
    const msg = logs.join(' ');
    if (/invalid password/i.test(msg)) throw new Error('That password is not correct.');
    if (/can't find PDF header|can't find startxref|not a PDF|EOF/i.test(msg) && !/password/i.test(msg)) throw new Error('This file could not be read as a PDF. Try Repair PDF first.');
    throw new Error(msg.slice(0, 200) || 'qpdf failed');
  }
  return m.FS.readFile(`/${outName}`);
}
