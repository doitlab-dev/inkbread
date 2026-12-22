// 전자책(EPUB 3). 새 쪽에서 시작하는 제목마다 파일을 나누고, 제목으로 차례를 만든다. 옛 전자책 앱용 차례(ncx)도 넣는다.
import { strToU8, zipSync, type Zippable } from 'fflate';
import { partsOf, textOf, type Block, type Book } from './blocks.js';
import type { ExportFormat } from './exportFormat.js';
import { blocksToHtml, formatCss, newNotes, notesHtml } from './exportHtml.js';
import { cleanIsbn } from './isbn.js';
import { ProjectError } from './project.js';
import { esc } from './xml.js';

export interface Cover {
  type: 'jpg' | 'png';
  data: Uint8Array;
}

interface TocItem {
  text: string;
  href: string;
  children: TocItem[];
}

const HEAD = '<?xml version="1.0" encoding="UTF-8"?>\n';
const page = (title: string, body: string) =>
  `${HEAD}<!DOCTYPE html>\n<html xmlns="http://www.w3.org/1999/xhtml" xmlns:epub="http://www.idpf.org/2007/ops" lang="ko" xml:lang="ko"><head><title>${esc(title)}</title><link rel="stylesheet" type="text/css" href="style.css"/></head><body>\n${body}\n</body></html>`;

export function bookToEpub(book: Book, f: ExportFormat, cover: Cover | null, now = new Date()): Uint8Array {
  const parts = partsOf(book.blocks);

  // 차례: 제목 깊이대로 겹친다. 단계를 건너뛰어도(1 → 3) 바로 위 제목 아래에 들어간다
  const toc: TocItem[] = [];
  const stack: { level: number; children: TocItem[] }[] = [{ level: 0, children: toc }];
  const ids = new Map<Block, string>();
  const names = parts.map((_, i) => `part${String(i + 1).padStart(4, '0')}.xhtml`);
  const titles = parts.map((blocks, i) => {
    let first = '';
    for (const b of blocks) {
      if (b.kind !== 'heading') continue;
      const id = `h${ids.size + 1}`;
      ids.set(b, id);
      const text = textOf(b.inlines).trim();
      first ||= text;
      while (stack.at(-1)!.level >= b.level) stack.pop();
      const item: TocItem = { text, href: `${names[i]}#${id}`, children: [] };
      stack.at(-1)!.children.push(item);
      stack.push({ level: b.level, children: item.children });
    }
    return first || book.title;
  });
  // 차례는 비울 수 없다
  if (!toc.length) toc.push({ text: book.title, href: names[Math.max(0, parts.findIndex((b) => b[0].kind !== 'bookTitle'))], children: [] });

  const isbn = cleanIsbn(book.info.isbn);
  if (book.info.isbn && !isbn) throw new ProjectError('책 정보의 ISBN이 맞지 않습니다. 숫자를 확인하거나 비워 두세요.');
  const uid = isbn ? `urn:isbn:${isbn}` : `urn:inkbread:${book.id}`;
  const ol = (items: TocItem[]): string => `<ol>${items.map((t) => `<li><a href="${t.href}">${esc(t.text)}</a>${t.children.length ? ol(t.children) : ''}</li>`).join('')}</ol>`;
  const nav = page('차례', `<nav epub:type="toc" id="toc"><h1>차례</h1>${ol(toc)}</nav>`);

  let order = 0;
  const points = (items: TocItem[]): string =>
    items
      .map((t) => {
        const n = ++order;
        return `<navPoint id="n${n}" playOrder="${n}"><navLabel><text>${esc(t.text)}</text></navLabel><content src="${t.href}"/>${points(t.children)}</navPoint>`;
      })
      .join('');
  const depth = (items: TocItem[]): number => (items.length ? 1 + Math.max(...items.map((t) => depth(t.children))) : 0);
  const ncx = `${HEAD}<ncx xmlns="http://www.daisy.org/z3986/2005/ncx/" version="2005-1" xml:lang="ko"><head><meta name="dtb:uid" content="${esc(uid)}"/><meta name="dtb:depth" content="${depth(toc)}"/><meta name="dtb:totalPageCount" content="0"/><meta name="dtb:maxPageNumber" content="0"/></head><docTitle><text>${esc(book.title)}</text></docTitle><navMap>${points(toc)}</navMap></ncx>`;

  const coverFile = cover && `cover.${cover.type}`;
  const { author, publisher, description } = book.info;
  const opt = (tag: string, v: string, attrs = '') => (v.trim() ? `<dc:${tag}${attrs}>${esc(v.trim())}</dc:${tag}>` : '');
  const opf =
    `${HEAD}<package xmlns="http://www.idpf.org/2007/opf" version="3.0" unique-identifier="uid" xml:lang="ko"><metadata xmlns:dc="http://purl.org/dc/elements/1.1/">` +
    `<dc:identifier id="uid">${esc(uid)}</dc:identifier><dc:title>${esc(book.title)}</dc:title><dc:language>ko</dc:language>${opt('creator', author)}${opt('publisher', publisher)}${opt('description', description)}` +
    `<meta property="dcterms:modified">${now.toISOString().replace(/\.\d+Z$/, 'Z')}</meta>${cover ? '<meta name="cover" content="cover-image"/>' : ''}</metadata>` +
    `<manifest><item id="nav" href="nav.xhtml" media-type="application/xhtml+xml" properties="nav"/><item id="ncx" href="toc.ncx" media-type="application/x-dtbncx+xml"/><item id="css" href="style.css" media-type="text/css"/>` +
    (cover ? `<item id="cover-image" href="${coverFile}" media-type="image/${cover.type === 'jpg' ? 'jpeg' : 'png'}" properties="cover-image"/><item id="cover" href="cover.xhtml" media-type="application/xhtml+xml"/>` : '') +
    names.map((n, i) => `<item id="p${i + 1}" href="${n}" media-type="application/xhtml+xml"/>`).join('') +
    `</manifest><spine toc="ncx">${cover ? '<itemref idref="cover"/>' : ''}${names.map((_, i) => `<itemref idref="p${i + 1}"/>`).join('')}</spine></package>`;

  const css = `${formatCss(f, { serif: 'serif', sans: 'sans-serif' }, 'body')}\n.cover { margin: 0; text-align: center; text-indent: 0; }\n.cover img { max-width: 100%; max-height: 100%; }\n`;
  const files: Zippable = {
    // 형식 표시는 맨 앞에, 압축하지 않고 (EPUB 규격)
    mimetype: [strToU8('application/epub+zip'), { level: 0 }],
    'META-INF/container.xml': strToU8(`${HEAD}<container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container"><rootfiles><rootfile full-path="OEBPS/content.opf" media-type="application/oebps-package+xml"/></rootfiles></container>`),
    'OEBPS/content.opf': strToU8(opf),
    'OEBPS/nav.xhtml': strToU8(nav),
    'OEBPS/toc.ncx': strToU8(ncx),
    'OEBPS/style.css': strToU8(css),
  };
  if (cover) {
    files[`OEBPS/${coverFile}`] = [cover.data, { level: 0 }];
    files['OEBPS/cover.xhtml'] = strToU8(page(book.title, `<div class="cover"><img src="${coverFile}" alt="표지"/></div>`));
  }
  const notes = newNotes(true);
  parts.forEach((blocks, i) => (files[`OEBPS/${names[i]}`] = strToU8(page(titles[i], blocksToHtml(blocks, f, notes, (b) => ids.get(b)) + notesHtml(notes)))));
  return zipSync(files);
}
