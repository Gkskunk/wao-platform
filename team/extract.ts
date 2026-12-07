// Client-side text extraction: files never leave the browser as binaries; only their text is sent.
export const acceptedFiles = '.pdf,.docx,.txt,.md,.markdown,.csv,.tsv,.json,.html,.htm,.rtf,.xml,.yaml,.yml';
const MAX_BYTES = 25 * 1024 * 1024;
const MAX_CHARS = 150_000;

async function pdfText(file: File) {
  const pdfjs = await import('pdfjs-dist');
  const worker = (await import('pdfjs-dist/build/pdf.worker.min.mjs?url')).default;
  pdfjs.GlobalWorkerOptions.workerSrc = worker;
  const doc = await pdfjs.getDocument({ data: new Uint8Array(await file.arrayBuffer()), isEvalSupported: false }).promise;
  const pages: string[] = [];
  let total = 0;
  for (let n = 1; n <= Math.min(doc.numPages, 300) && total < MAX_CHARS; n++) {
    const content = await (await doc.getPage(n)).getTextContent();
    const text = content.items.map(item => ('str' in item ? item.str + (item.hasEOL ? '\n' : ' ') : '')).join('');
    pages.push(text);
    total += text.length;
  }
  await doc.destroy();
  return pages.join('\n\n');
}

async function docxText(file: File) {
  // @ts-expect-error browser bundle has no type declarations
  const mammoth = (await import('mammoth/mammoth.browser.js')).default;
  const result = await mammoth.extractRawText({ arrayBuffer: await file.arrayBuffer() });
  return result.value as string;
}

function htmlText(source: string) {
  const doc = new DOMParser().parseFromString(source, 'text/html');
  doc.querySelectorAll('script,style,noscript,svg,template').forEach(node => node.remove());
  return doc.body?.innerText || doc.body?.textContent || '';
}

export async function extractText(file: File): Promise<string> {
  if (file.size > MAX_BYTES) throw new Error(`${file.name} is larger than 25 MB.`);
  const name = file.name.toLowerCase();
  let text: string;
  if (name.endsWith('.pdf') || file.type === 'application/pdf') text = await pdfText(file);
  else if (name.endsWith('.docx')) text = await docxText(file);
  else if (name.endsWith('.doc')) throw new Error(`${file.name}: save it as .docx or PDF first.`);
  else if (/\.(html?|xml)$/.test(name)) text = htmlText(await file.text());
  else text = await file.text();
  text = text.replace(/\u0000/g, '').replace(/[ \t]+\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim();
  if (text.length < 20) throw new Error(`${file.name}: no readable text found (scanned PDFs need OCR first).`);
  return text.slice(0, MAX_CHARS);
}
