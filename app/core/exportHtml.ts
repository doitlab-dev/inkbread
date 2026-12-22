// 블록 목록 → HTML. PDF, EPUB, 서식 미리보기가 같이 쓴다. 파일을 다루지 않아 화면에서도 쓴다.
import { isRun, partsOf, splitLines, type Block, type Inline } from './blocks.js';
import { HANGING, noteSize, PAGES, QUOTE_INDENT, SPEAKER, subHeading, type ExportFormat, type HeadingStyle } from './exportFormat.js';
import type { Run } from './refs.js';
import { esc } from './xml.js';

const fontOf = (font: string, serif: string, sans: string) => (font === '@serif' ? serif : font === '@sans' ? sans : `"${font}", ${serif}`);
const r = (n: number) => Math.round(n * 1000) / 1000;

export interface CssFonts {
  serif: string;
  sans: string;
}

/**
 * 본문 크기를 1em으로 본 상대 크기만 쓴다. 바탕 글자 크기는 쓰는 쪽이 정한다 (전자책은 읽는 사람이 정한다).
 * scope는 규칙을 가둘 선택자 (미리보기가 앱 화면에 번지지 않게)
 */
export function formatCss(f: ExportFormat, fonts: CssFonts, scope: string): string {
  const line = f.lineHeight; // 본문 한 줄 = lineHeight em
  const heading = (cls: string, h: HeadingStyle) => {
    const size = h.size / f.size;
    // 위 간격은 padding으로: margin은 쪽 맨 위에서 사라질 수 있다. em은 제목 크기 기준이라 나눠 준다
    return `${scope} .${cls} { font-size: ${r(size)}em; font-weight: ${h.bold ? 700 : 400}; text-align: ${h.align}; padding: ${r((h.before * line) / size)}em 0 ${r((h.after * line) / size)}em; }`;
  };
  return [
    `${scope} { font-family: ${fontOf(f.font, fonts.serif, fonts.sans)}; line-height: ${line}; color: #000; }`,
    // 띄어쓰기 여러 칸과 탭을 그대로 둔다
    `${scope} p { margin: 0; padding: 0; text-align: ${f.align}; text-indent: ${f.indent}em; white-space: pre-wrap; overflow-wrap: anywhere; }`,
    `${scope} .gap { margin-bottom: ${r(f.gap * line)}em; }`,
    `${scope} .h { font-family: ${fontOf(f.headingFont, fonts.serif, fonts.sans)}; margin: 0; line-height: 1.5; text-indent: 0; white-space: pre-wrap; break-after: avoid; page-break-after: avoid; }`,
    ...f.headings.map((h, i) => heading(`t${i}`, h)),
    heading('sub1', subHeading(f, 1)),
    heading('sub2', subHeading(f, 2)),
    `${scope} blockquote { margin: 0 0 0 ${QUOTE_INDENT}em; padding: 0; }`,
    `${scope} .scene { text-align: center; text-indent: 0; margin: ${f.scene ? `${line}em 0` : '0'}; }`,
    `${scope} .ref { padding-left: ${HANGING}em; text-indent: -${HANGING}em; }`,
    `${scope} .speech { padding-left: ${SPEAKER}em; text-indent: -${SPEAKER}em; }`,
    `${scope} .who { display: inline-block; min-width: ${SPEAKER}em; text-indent: 0; }`,
    `${scope} .slug { text-indent: 0; padding-top: ${line}em; break-after: avoid; page-break-after: avoid; }`,
    // 줄 높이를 밀지 않게
    `${scope} sup { font-size: 0.65em; line-height: 0; vertical-align: 0.5em; }`,
    `${scope} sup a, ${scope} .notes a { color: inherit; text-decoration: none; }`,
    `${scope} .notes { margin-top: ${2 * line}em; padding-top: 0.8em; border-top: 1px solid #999; font-size: ${r(noteSize(f) / f.size)}em; line-height: 1.5; }`,
    `${scope} .notes p { text-indent: 0; }`,
    `${scope} .book-title { font-family: ${fontOf(f.headingFont, fonts.serif, fonts.sans)}; font-size: 2.4em; font-weight: 700; text-align: center; text-indent: 0; padding-top: 4em; line-height: 1.4; }`,
    `${scope} .book-author { font-family: ${fontOf(f.headingFont, fonts.serif, fonts.sans)}; font-size: 1.2em; text-align: center; text-indent: 0; padding-top: 2em; }`,
  ].join('\n');
}

/**
 * 각주. 번호는 책 전체에서 이어 세고, 글은 부르는 쪽이 모아서 쪽(파일) 끝에 넣는다.
 * epub이면 전자책 앱이 눌러서 바로 띄울 수 있게 표시한다
 */
export interface Notes {
  count: number;
  pending: { n: number; runs: Run[] }[];
  epub: boolean;
}
export const newNotes = (epub: boolean): Notes => ({ count: 0, pending: [], epub });

/** 모아 둔 각주를 적고 비운다 */
export function notesHtml(notes: Notes): string {
  if (!notes.pending.length) return '';
  const item = ({ n, runs }: Notes['pending'][number]) => {
    const body = `<p><a href="#r${n}">${n})</a> ${inlineHtml(splitLines(runs))}</p>`;
    return notes.epub ? `<aside epub:type="footnote" id="n${n}">${body}</aside>` : `<div id="n${n}">${body}</div>`;
  };
  return `\n<div class="notes">${notes.pending.splice(0).map(item).join('\n')}</div>`;
}

const inlineHtml = (inlines: Inline[], notes?: Notes): string =>
  // 문단 끝 줄바꿈은 하나로는 빈 줄이 안 생긴다
  (inlines.at(-1) === 'br' ? [...inlines, 'br' as const] : inlines)
    .map((i) => {
      if (i === 'br') return '<br/>';
      if ('note' in i) {
        if (!notes) return '';
        const n = ++notes.count;
        notes.pending.push({ n, runs: i.note });
        return `<sup><a${notes.epub ? ' epub:type="noteref"' : ''} href="#n${n}" id="r${n}">${n})</a></sup>`;
      }
      let s = esc(i.text);
      if (i.italic) s = `<em>${s}</em>`;
      return i.bold ? `<strong>${s}</strong>` : s;
    })
    .join('');

const NBSP = '&#160;';

/** XHTML로도 맞는 HTML. idOf를 주면 제목에 붙일 id를 그 함수에서 받는다 (전자책 차례가 가리킨다) */
export function blocksToHtml(blocks: Block[], f: ExportFormat, notes?: Notes, idOf?: (b: Block) => string | undefined): string {
  const out: string[] = [];
  let quote = 0;
  blocks.forEach((b, i) => {
    while (quote > b.quote) {
      out.push('</blockquote>');
      quote--;
    }
    while (quote < b.quote) {
      out.push('<blockquote>');
      quote++;
    }
    const cls = (...names: string[]) => ` class="${[...names, ...(b.pageBreak ? ['new-page'] : [])].join(' ')}"`;
    if (b.kind === 'heading') {
      const id = idOf?.(b);
      const name = typeof b.style === 'number' ? `t${b.style}` : b.style;
      out.push(`<h${b.level}${cls('h', name)}${id ? ` id="${id}"` : ''}>${inlineHtml(b.inlines, notes)}</h${b.level}>`);
    } else if (b.kind === 'para') {
      // 문단 사이 간격은 이어진 문단 사이에만
      const gap = [...(blocks[i + 1]?.kind === 'para' ? ['gap'] : []), ...(b.hanging ? ['ref'] : []), ...(b.script ? [b.script === 'speech' ? 'speech' : 'slug'] : [])];
      // 대사: 이름 칸을 따로 두어 말의 왼쪽 끝을 맞춘다 (탭 글자는 전자책 앱마다 너비가 다르다)
      const tab = b.script === 'speech' ? b.inlines.findIndex((x) => isRun(x) && x.text === '\t') : -1;
      const body = tab >= 0 ? `<span class="who">${inlineHtml(b.inlines.slice(0, tab), notes)} </span>${inlineHtml(b.inlines.slice(tab + 1), notes)}` : inlineHtml(b.inlines, notes);
      out.push(`<p${gap.length || b.pageBreak ? cls(...gap) : ''}>${b.inlines.length ? body : NBSP}</p>`);
    } else if (b.kind === 'scene') out.push(`<p${cls('scene')}>${f.scene ? esc(f.scene) : NBSP}</p>`);
    else out.push(`<p${cls(b.kind === 'bookTitle' ? 'book-title' : 'book-author')}>${esc(b.text)}</p>`);
  });
  while (quote--) out.push('</blockquote>');
  return out.join('\n');
}

/** 인쇄(PDF)용 문서 전체. fontCss는 글꼴 CSS 파일의 주소들 */
export function printHtml(title: string, blocks: Block[], f: ExportFormat, fontCss: string[]): string {
  const { width, height } = PAGES[f.page];
  const m = f.margin;
  const fonts = { serif: "'Noto Serif KR Variable', serif", sans: "'Noto Sans KR Variable', sans-serif" };
  const number = f.pageNumber ? `@bottom-center { content: counter(page); font: 9pt ${fontOf(f.font, fonts.serif, fonts.sans)}; }` : '';
  // 브라우저 인쇄는 쪽 아래 각주를 못 만들어, 새 쪽에서 시작하는 단위(장)의 끝에 모은다
  const notes = newNotes(false);
  const body = partsOf(blocks).map((part, i) => {
    if (part[0].kind === 'bookTitle') return `<div class="title-page">${blocksToHtml(part, f)}</div>`;
    // 속표지가 이미 쪽을 넘겼다
    const rest = i === 1 && blocks[0].kind === 'bookTitle' ? [{ ...part[0], pageBreak: false }, ...part.slice(1)] : part;
    return blocksToHtml(rest, f, notes) + notesHtml(notes);
  });
  return `<!DOCTYPE html>
<html lang="ko"><head><meta charset="UTF-8"/><meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src file: 'unsafe-inline'; font-src file:"/><title>${esc(title)}</title>
${fontCss.map((href) => `<link rel="stylesheet" href="${esc(href)}"/>`).join('\n')}
<style>
@page { size: ${width}mm ${height}mm; margin: ${m.top}mm ${m.right}mm ${m.bottom}mm ${m.left}mm; ${number} }
@page title { @bottom-center { content: none; } }
body { margin: 0; font-size: ${f.size}pt; }
.new-page { break-before: page; }
.title-page { page: title; break-after: page; }
${formatCss(f, fonts, 'body')}
</style></head><body>
${body.join('\n')}
</body></html>`;
}
