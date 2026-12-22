// PDF 만들기: 화면에 안 보이는 창에 원고를 띄우고 인쇄한다. 판형·여백·쪽번호는 HTML의 @page가 정한다.
import { BrowserWindow } from 'electron';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import type { Book } from '../core/blocks.js';
import type { ExportFormat } from '../core/exportFormat.js';
import { printHtml } from '../core/exportHtml.js';

export async function bookToPdf(book: Book, format: ExportFormat, appRoot: string): Promise<Uint8Array> {
  const fontCss = ['noto-serif-kr', 'noto-sans-kr'].map((n) => pathToFileURL(path.join(appRoot, 'node_modules', '@fontsource-variable', n, 'index.css')).href);
  // 긴 원고는 주소(data:)에 다 들어가지 않아 임시 파일로 연다
  const dir = await mkdtemp(path.join(os.tmpdir(), 'inkbread-pdf-'));
  let win: BrowserWindow | undefined;
  // 창이 멈추면 앱을 끝낼 수도 없게 되므로 끝없이 기다리지 않는다
  let timer: NodeJS.Timeout | undefined;
  const tooLong = new Promise<never>((_, reject) => (timer = setTimeout(() => reject(new Error('PDF를 만드는 데 너무 오래 걸려 멈췄습니다')), 120_000)));
  const print = async () => {
    win = new BrowserWindow({ show: false, webPreferences: { sandbox: true, contextIsolation: true, nodeIntegration: false } });
    const file = path.join(dir, 'book.html');
    await writeFile(file, printHtml(book.title, book.blocks, format, fontCss), { mode: 0o600 });
    await win.loadFile(file);
    // 글꼴을 다 읽기 전에 찍으면 다른 글꼴로 나온다
    await win.webContents.executeJavaScript('document.fonts.ready.then(() => true)');
    return await win.webContents.printToPDF({ preferCSSPageSize: true, printBackground: true, generateTaggedPDF: true, generateDocumentOutline: true });
  };
  try {
    return await Promise.race([print(), tooLong]);
  } finally {
    clearTimeout(timer);
    win?.destroy();
    await rm(dir, { recursive: true, force: true }).catch(() => {});
  }
}
