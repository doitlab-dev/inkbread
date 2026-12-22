// 워드 문서(DOCX, Office Open XML). 제목은 워드의 제목 스타일로 넣어 탐색 창·차례가 그대로 된다.
import { zipSync, strToU8 } from 'fflate';
import { splitLines, type Block, type Book, type Inline } from './blocks.js';
import type { Run } from './refs.js';
import { HANGING, noteSize, PAGES, QUOTE_INDENT, SPEAKER, subHeading, type ExportFormat, type HeadingStyle } from './exportFormat.js';
import { esc, XML_HEAD } from './xml.js';

const NS = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"';
/** pt → twip(1/20pt), mm → twip */
const tw = (pt: number) => Math.round(pt * 20);
const mm = (v: number) => Math.round((v / 25.4) * 1440);

const FONT: Record<string, string> = { '@serif': '바탕', '@sans': '맑은 고딕' };
const fonts = (font: string) => {
  const name = esc(FONT[font] ?? font);
  return `<w:rFonts w:ascii="${name}" w:hAnsi="${name}" w:eastAsia="${name}" w:cs="${name}"/>`;
};
const size = (pt: number) => `<w:sz w:val="${Math.round(pt * 2)}"/><w:szCs w:val="${Math.round(pt * 2)}"/>`;

const STYLE_ID = { 0: 'Heading1', 1: 'Heading2', 2: 'Heading3', sub1: 'Heading4', sub2: 'Heading5' } as const;

function textXml(text: string): string {
  // 탭은 글자가 아니라 따로 적는다
  return text
    .split('\t')
    .map((t) => (t ? `<w:t xml:space="preserve">${esc(t)}</w:t>` : ''))
    .join('<w:tab/>');
}
const runs = (inlines: Inline[], notes: Run[][] = []) =>
  inlines
    .map((i) => {
      if (i === 'br') return '<w:r><w:br/></w:r>';
      if ('note' in i) return `<w:r><w:rPr><w:rStyle w:val="FootnoteReference"/></w:rPr><w:footnoteReference w:id="${notes.push(i.note)}"/></w:r>`;
      const pr = (i.bold ? '<w:b/><w:bCs/>' : '') + (i.italic ? '<w:i/><w:iCs/>' : '');
      return `<w:r>${pr ? `<w:rPr>${pr}</w:rPr>` : ''}${textXml(i.text)}</w:r>`;
    })
    .join('');

/** 각주 글. 각주 안 줄바꿈도 줄바꿈으로 */
const noteRuns = (n: Run[]) => runs(splitLines(n));

function blockXml(b: Block, next: Block | undefined, f: ExportFormat, notes: Run[][]): string {
  const line = f.size * f.lineHeight;
  // 순서가 정해져 있다: pStyle, pageBreakBefore, spacing, ind, jc, outlineLvl
  const breakBefore = b.pageBreak ? '<w:pageBreakBefore/>' : '';
  const left = tw(b.quote * QUOTE_INDENT * f.size);
  const p = (pr: string, content: string) => `<w:p>${pr ? `<w:pPr>${pr}</w:pPr>` : ''}${content}</w:p>`;
  if (b.kind === 'heading') {
    return p(`<w:pStyle w:val="${STYLE_ID[b.style]}"/>${breakBefore}${left ? `<w:ind w:left="${left}"/>` : ''}<w:outlineLvl w:val="${b.level - 1}"/>`, runs(b.inlines, notes));
  }
  if (b.kind === 'para') {
    const before = b.script === 'scene' ? ` w:before="${tw(line)}"` : '';
    const after = next?.kind === 'para' && f.gap ? ` w:after="${tw(f.gap * line)}"` : '';
    const gap = before || after ? `<w:spacing${before}${after}/>` : '';
    const ind = b.script === 'speech' ? `<w:ind w:left="${left + tw(SPEAKER * f.size)}" w:hanging="${tw(SPEAKER * f.size)}"/>` : b.script ? `<w:ind w:left="${left}" w:firstLine="0"/>` : b.hanging ? `<w:ind w:left="${left + tw(HANGING * f.size)}" w:hanging="${tw(HANGING * f.size)}"/>` : left ? `<w:ind w:left="${left}"${f.indent ? ` w:firstLine="${tw(f.indent * f.size)}"` : ''}/>` : '';
    return p(breakBefore + gap + ind, runs(b.inlines, notes));
  }
  if (b.kind === 'scene') return p(`<w:pStyle w:val="Scene"/>${breakBefore}${left ? `<w:ind w:left="${left}" w:firstLine="0"/>` : ''}`, f.scene ? `<w:r>${textXml(f.scene)}</w:r>` : '');
  return p(`<w:pStyle w:val="${b.kind === 'bookTitle' ? 'Title' : 'Subtitle'}"/>${breakBefore}`, `<w:r>${textXml(b.text)}</w:r>`);
}

function stylesXml(f: ExportFormat): string {
  const line = f.size * f.lineHeight;
  const heading = (id: string, name: string, h: HeadingStyle, level: number) =>
    `<w:style w:type="paragraph" w:styleId="${id}"><w:name w:val="${name}"/><w:basedOn w:val="Normal"/><w:next w:val="Normal"/><w:uiPriority w:val="9"/><w:qFormat/>` +
    `<w:pPr><w:keepNext/><w:spacing w:before="${tw(h.before * line)}" w:after="${tw(h.after * line)}" w:line="${tw(h.size * 1.5)}" w:lineRule="atLeast"/><w:ind w:firstLine="0"/><w:jc w:val="${h.align}"/><w:outlineLvl w:val="${level}"/></w:pPr>` +
    `<w:rPr>${fonts(f.headingFont)}${h.bold ? '<w:b/><w:bCs/>' : ''}${size(h.size)}</w:rPr></w:style>`;
  const centered = (id: string, name: string, before: number, pt: number, bold: boolean) =>
    `<w:style w:type="paragraph" w:styleId="${id}"><w:name w:val="${name}"/><w:basedOn w:val="Normal"/><w:next w:val="Normal"/><w:qFormat/>` +
    `<w:pPr><w:spacing w:before="${tw(before)}" w:line="${tw(pt * 1.4)}" w:lineRule="atLeast"/><w:ind w:firstLine="0"/><w:jc w:val="center"/></w:pPr>` +
    `<w:rPr>${fonts(f.headingFont)}${bold ? '<w:b/><w:bCs/>' : ''}${size(pt)}</w:rPr></w:style>`;
  return (
    `<w:styles ${NS}><w:docDefaults><w:rPrDefault><w:rPr>${fonts(f.font)}${size(f.size)}<w:lang w:val="en-US" w:eastAsia="ko-KR" w:bidi="ar-SA"/></w:rPr></w:rPrDefault><w:pPrDefault/></w:docDefaults>` +
    // 줄 끝에서 낱말을 나누는 한국 책의 방식(wordWrap 0), 한글과 영문·숫자 사이에 간격을 넣지 않음
    `<w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/><w:qFormat/><w:pPr><w:widowControl w:val="0"/><w:wordWrap w:val="0"/><w:autoSpaceDE w:val="0"/><w:autoSpaceDN w:val="0"/>` +
    `<w:spacing w:before="0" w:after="0" w:line="${tw(line)}" w:lineRule="atLeast"/><w:ind w:firstLine="${tw(f.indent * f.size)}"/><w:jc w:val="${f.align === 'justify' ? 'both' : 'left'}"/></w:pPr></w:style>` +
    f.headings.map((h, i) => heading(`Heading${i + 1}`, `heading ${i + 1}`, h, i)).join('') +
    heading('Heading4', 'heading 4', subHeading(f, 1), 3) +
    heading('Heading5', 'heading 5', subHeading(f, 2), 4) +
    `<w:style w:type="paragraph" w:customStyle="1" w:styleId="Scene"><w:name w:val="장면 구분"/><w:basedOn w:val="Normal"/><w:next w:val="Normal"/><w:qFormat/><w:pPr>${f.scene ? `<w:spacing w:before="${tw(line)}" w:after="${tw(line)}"/>` : ''}<w:ind w:firstLine="0"/><w:jc w:val="center"/></w:pPr></w:style>` +
    `<w:style w:type="paragraph" w:styleId="FootnoteText"><w:name w:val="footnote text"/><w:basedOn w:val="Normal"/><w:pPr><w:spacing w:line="${tw(noteSize(f) * 1.5)}" w:lineRule="atLeast"/><w:ind w:firstLine="0"/></w:pPr><w:rPr>${size(noteSize(f))}</w:rPr></w:style>` +
    `<w:style w:type="character" w:styleId="FootnoteReference"><w:name w:val="footnote reference"/><w:rPr><w:vertAlign w:val="superscript"/></w:rPr></w:style>` +
    centered('Title', 'Title', f.size * 9.6, f.size * 2.4, true) +
    centered('Subtitle', 'Subtitle', f.size * 2.4, f.size * 1.2, false) +
    `</w:styles>`
  );
}

const REL = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
const PKG = 'http://schemas.openxmlformats.org/package/2006';
const CT = 'application/vnd.openxmlformats-officedocument.wordprocessingml';

export function bookToDocx(book: Book, f: ExportFormat, now = new Date()): Uint8Array {
  const { width, height } = PAGES[f.page];
  const m = f.margin;
  const footer = Math.round(mm(m.bottom) / 2);
  const notes: Run[][] = [];
  const body = book.blocks.map((b, i) => blockXml(b, book.blocks[i + 1], f, notes)).join('');
  // 속표지에는 쪽번호를 찍지 않는다 (titlePg: 첫 쪽 바닥글을 따로 두고 비운다)
  const sect =
    `<w:sectPr>${f.pageNumber ? '<w:footerReference w:type="default" r:id="rId3"/>' : ''}<w:pgSz w:w="${mm(width)}" w:h="${mm(height)}"/>` +
    `<w:pgMar w:top="${mm(m.top)}" w:right="${mm(m.right)}" w:bottom="${mm(m.bottom)}" w:left="${mm(m.left)}" w:header="${Math.round(mm(m.top) / 2)}" w:footer="${footer}" w:gutter="0"/>${f.titlePage ? '<w:titlePg/>' : ''}</w:sectPr>`;
  const stamp = now.toISOString().replace(/\.\d+Z$/, 'Z');
  const files: Record<string, string> = {
    '[Content_Types].xml':
      `<Types xmlns="${PKG}/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/>` +
      `<Override PartName="/word/document.xml" ContentType="${CT}.document.main+xml"/><Override PartName="/word/styles.xml" ContentType="${CT}.styles+xml"/><Override PartName="/word/settings.xml" ContentType="${CT}.settings+xml"/>` +
      (f.pageNumber ? `<Override PartName="/word/footer1.xml" ContentType="${CT}.footer+xml"/>` : '') +
      (notes.length ? `<Override PartName="/word/footnotes.xml" ContentType="${CT}.footnotes+xml"/>` : '') +
      `<Override PartName="/docProps/core.xml" ContentType="application/vnd.openxmlformats-package.core-properties+xml"/></Types>`,
    '_rels/.rels': `<Relationships xmlns="${PKG}/relationships"><Relationship Id="rId1" Type="${REL}/officeDocument" Target="word/document.xml"/><Relationship Id="rId2" Type="${PKG}/relationships/metadata/core-properties" Target="docProps/core.xml"/></Relationships>`,
    'docProps/core.xml':
      `<cp:coreProperties xmlns:cp="${PKG}/metadata/core-properties" xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:dcterms="http://purl.org/dc/terms/" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance">` +
      `<dc:title>${esc(book.title)}</dc:title><dc:creator>${esc(book.info.author)}</dc:creator><dcterms:created xsi:type="dcterms:W3CDTF">${stamp}</dcterms:created><dcterms:modified xsi:type="dcterms:W3CDTF">${stamp}</dcterms:modified></cp:coreProperties>`,
    'word/_rels/document.xml.rels':
      `<Relationships xmlns="${PKG}/relationships"><Relationship Id="rId1" Type="${REL}/styles" Target="styles.xml"/><Relationship Id="rId2" Type="${REL}/settings" Target="settings.xml"/>` +
      (f.pageNumber ? `<Relationship Id="rId3" Type="${REL}/footer" Target="footer1.xml"/>` : '') +
      (notes.length ? `<Relationship Id="rId4" Type="${REL}/footnotes" Target="footnotes.xml"/>` : '') +
      `</Relationships>`,
    // 이 값이 없으면 워드가 '호환 모드'로 연다
    'word/settings.xml': `<w:settings ${NS}>${notes.length ? '<w:footnotePr><w:footnote w:id="-1"/><w:footnote w:id="0"/></w:footnotePr>' : ''}<w:compat><w:compatSetting w:name="compatibilityMode" w:uri="http://schemas.microsoft.com/office/word" w:val="15"/></w:compat></w:settings>`,
    'word/styles.xml': stylesXml(f),
    'word/document.xml': `<w:document ${NS}><w:body>${body}${sect}</w:body></w:document>`,
  };
  if (notes.length) {
    // -1·0번은 워드가 정해 둔 구분선 자리
    const line = (id: number, type: string, tag: string) => `<w:footnote w:type="${type}" w:id="${id}"><w:p><w:pPr><w:ind w:firstLine="0"/></w:pPr><w:r><w:${tag}/></w:r></w:p></w:footnote>`;
    files['word/footnotes.xml'] =
      `<w:footnotes ${NS}>${line(-1, 'separator', 'separator')}${line(0, 'continuationSeparator', 'continuationSeparator')}` +
      notes.map((n, i) => `<w:footnote w:id="${i + 1}"><w:p><w:pPr><w:pStyle w:val="FootnoteText"/></w:pPr><w:r><w:rPr><w:rStyle w:val="FootnoteReference"/></w:rPr><w:footnoteRef/></w:r><w:r><w:t xml:space="preserve"> </w:t></w:r>${noteRuns(n)}</w:p></w:footnote>`).join('') +
      `</w:footnotes>`;
  }
  if (f.pageNumber) {
    files['word/footer1.xml'] =
      `<w:ftr ${NS}><w:p><w:pPr><w:ind w:firstLine="0"/><w:jc w:val="center"/></w:pPr><w:r><w:rPr>${size(9)}</w:rPr><w:fldChar w:fldCharType="begin"/></w:r><w:r><w:rPr>${size(9)}</w:rPr><w:instrText xml:space="preserve"> PAGE </w:instrText></w:r><w:r><w:rPr>${size(9)}</w:rPr><w:fldChar w:fldCharType="separate"/></w:r><w:r><w:rPr>${size(9)}</w:rPr><w:t>1</w:t></w:r><w:r><w:rPr>${size(9)}</w:rPr><w:fldChar w:fldCharType="end"/></w:r></w:p></w:ftr>`;
  }
  return zipSync(Object.fromEntries(Object.entries(files).map(([name, xml]) => [name, strToU8(XML_HEAD + xml)])));
}
