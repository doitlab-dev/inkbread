// 한글 문서(HWPX, KS X 6101). 구조는 한글 2022가 저장하는 파일을 따른다.
// 제목은 '개요' 스타일로 넣어 한글의 개요 보기·차례 만들기에 잡힌다.
import { strToU8, zipSync, type Zippable } from 'fflate';
import { isRun, splitLines, textOf, type Block, type Book, type Inline } from './blocks.js';
import type { Run } from './refs.js';
import { HANGING, noteSize, PAGES, QUOTE_INDENT, SPEAKER, subHeading, type ExportFormat, type HeadingStyle } from './exportFormat.js';
import { esc, XML_HEAD } from './xml.js';

const NS = [
  ['ha', 'http://www.hancom.co.kr/hwpml/2011/app'],
  ['hp', 'http://www.hancom.co.kr/hwpml/2011/paragraph'],
  ['hs', 'http://www.hancom.co.kr/hwpml/2011/section'],
  ['hc', 'http://www.hancom.co.kr/hwpml/2011/core'],
  ['hh', 'http://www.hancom.co.kr/hwpml/2011/head'],
  ['hpf', 'http://www.hancom.co.kr/schema/2011/hpf'],
  ['opf', 'http://www.idpf.org/2007/opf/'],
]
  .map(([k, v]) => `xmlns:${k}="${v}"`)
  .join(' ');

/** HWPUNIT = 1/7200인치 = 1/100pt */
const pt = (v: number) => Math.round(v * 100);
const mm = (v: number) => Math.round((v / 25.4) * 7200);

const FONT: Record<string, string> = { '@serif': '함초롬바탕', '@sans': '함초롬돋움' };
const LANGS = ['HANGUL', 'LATIN', 'HANJA', 'JAPANESE', 'OTHER', 'SYMBOL', 'USER'];
const langAttrs = (v: number) => LANGS.map((l) => `${l.toLowerCase()}="${v}"`).join(' ');

interface CharStyle {
  font: string;
  size: number;
  bold: boolean;
  italic: boolean;
}
interface ParaStyle {
  align: 'JUSTIFY' | 'LEFT' | 'CENTER';
  indent: number;
  left: number;
  before: number;
  after: number;
  /** 퍼센트 */
  line: number;
  /** 개요 수준 0~9. 개요가 아니면 null */
  outline: number | null;
  /** 1이면 내어쓰기 자리에 자동 탭 */
  tab?: 1;
}

/** 같은 모양을 한 번만 적고 번호로 가리키기 위한 목록 */
class Table<T> {
  items: T[] = [];
  private index = new Map<string, number>();
  add(item: T): number {
    const key = JSON.stringify(item);
    let i = this.index.get(key);
    if (i === undefined) {
      i = this.items.push(item) - 1;
      this.index.set(key, i);
    }
    return i;
  }
}

const listOf = (name: string, items: string[]) => `<hh:${name} itemCnt="${items.length}">${items.join('')}</hh:${name}>`;

function charXml(c: CharStyle, id: number, fontId: number): string {
  return (
    `<hh:charPr id="${id}" height="${pt(c.size)}" textColor="#000000" shadeColor="none" useFontSpace="0" useKerning="0" symMark="NONE" borderFillIDRef="2">` +
    `<hh:fontRef ${langAttrs(fontId)}/><hh:ratio ${langAttrs(100)}/><hh:spacing ${langAttrs(0)}/><hh:relSz ${langAttrs(100)}/><hh:offset ${langAttrs(0)}/>` +
    `${c.italic ? '<hh:italic/>' : ''}${c.bold ? '<hh:bold/>' : ''}<hh:underline type="NONE" shape="SOLID" color="#000000"/><hh:strikeout shape="NONE" color="#000000"/><hh:outline type="NONE"/><hh:shadow type="NONE" color="#C0C0C0" offsetX="10" offsetY="10"/></hh:charPr>`
  );
}

function paraXml(p: ParaStyle, id: number): string {
  // 한글은 앞의 것(case)을 그대로, 옛 버전용(default)은 두 배 단위로 적는다
  const margin = (k: 1 | 2) =>
    `<hh:margin>${(
      [
        ['intent', p.indent],
        ['left', p.left],
        ['right', 0],
        ['prev', p.before],
        ['next', p.after],
      ] as const
    )
      .map(([name, v]) => `<hc:${name} value="${pt(v) * k}" unit="HWPUNIT"/>`)
      .join('')}</hh:margin><hh:lineSpacing type="PERCENT" value="${p.line}" unit="HWPUNIT"/>`;
  const outline = p.outline !== null;
  // breakNonLatinWord는 이름과 반대다: KEEP_WORD라야 한국 책처럼 글자 단위로 줄을 나눈다 (한글 2022에서 확인)
  return (
    `<hh:paraPr id="${id}" tabPrIDRef="${p.tab ?? 0}" condense="0" fontLineHeight="0" snapToGrid="0" suppressLineNumbers="0" checked="0"><hh:align horizontal="${p.align}" vertical="BASELINE"/>` +
    `<hh:heading type="${outline ? 'OUTLINE' : 'NONE'}" idRef="0" level="${p.outline ?? 0}"/>` +
    `<hh:breakSetting breakLatinWord="KEEP_WORD" breakNonLatinWord="KEEP_WORD" widowOrphan="0" keepWithNext="${outline ? 1 : 0}" keepLines="0" pageBreakBefore="0" lineWrap="BREAK"/><hh:autoSpacing eAsianEng="0" eAsianNum="0"/>` +
    `<hp:switch><hp:case hp:required-namespace="http://www.hancom.co.kr/hwpml/2016/HwpUnitChar">${margin(1)}</hp:case><hp:default>${margin(2)}</hp:default></hp:switch>` +
    `<hh:border borderFillIDRef="2" offsetLeft="0" offsetRight="0" offsetTop="0" offsetBottom="0" connect="0" ignoreMargin="0"/></hh:paraPr>`
  );
}

const border = (id: number, fill: string) =>
  `<hh:borderFill id="${id}" threeD="0" shadow="0" centerLine="NONE" breakCellSeparateLine="0"><hh:slash type="NONE" Crooked="0" isCounter="0"/><hh:backSlash type="NONE" Crooked="0" isCounter="0"/>` +
  ['left', 'right', 'top', 'bottom'].map((s) => `<hh:${s}Border type="NONE" width="0.1 mm" color="#000000"/>`).join('') +
  `<hh:diagonal type="SOLID" width="0.1 mm" color="#000000"/>${fill}</hh:borderFill>`;

export function bookToHwpx(book: Book, f: ExportFormat, now = new Date()): Uint8Array {
  const line = f.size * f.lineHeight;
  const percent = Math.round(f.lineHeight * 100);
  const fontNames = [...new Set([f.font, f.headingFont].map((n) => FONT[n] ?? n))];
  const chars = new Table<CharStyle>();
  const paras = new Table<ParaStyle>();

  const bodyAlign = f.align === 'justify' ? ('JUSTIFY' as const) : ('LEFT' as const);
  const bodyPara: ParaStyle = { align: bodyAlign, indent: f.indent * f.size, left: 0, before: 0, after: 0, line: percent, outline: null };
  const center: ParaStyle = { ...bodyPara, align: 'CENTER', indent: 0 };
  const bodyChar: CharStyle = { font: f.font, size: f.size, bold: false, italic: false };
  const headChar = (h: HeadingStyle): CharStyle => ({ font: f.headingFont, size: h.size, bold: h.bold, italic: false });
  const headPara = (h: HeadingStyle, outline: number): ParaStyle => ({ align: h.align === 'center' ? 'CENTER' : 'LEFT', indent: 0, left: 0, before: h.before * line, after: h.after * line, line: 150, outline });

  // 스타일: 0 바탕글, 1~5 개요. 모양 번호 0은 바탕글이 쓰므로 먼저 넣는다
  const heads = [...f.headings, subHeading(f, 1), subHeading(f, 2)];
  const styles = [
    { name: '바탕글', eng: 'Normal', para: paras.add(bodyPara), char: chars.add(bodyChar) },
    ...heads.map((h, i) => ({ name: `개요 ${i + 1}`, eng: `Outline ${i + 1}`, para: paras.add(headPara(h, i)), char: chars.add(headChar(h)) })),
  ];

  const text = (s: string) => esc(s).replace(/\t/g, '<hp:tab width="4000" leader="0" type="1"/>');
  let notes = 0;
  // 각주: 본문 자리에 각주 문단을 통째로 넣는다. 번호는 한글이 다시 매긴다
  const noteXml = (n: Run[]): string => {
    const num = ++notes;
    const c: CharStyle = { font: f.font, size: noteSize(f), bold: false, italic: false };
    const id = chars.add(c);
    const para = paras.add({ ...bodyPara, indent: 0, line: 130 });
    const auto = `<hp:ctrl><hp:autoNum num="${num}" numType="FOOTNOTE"><hp:autoNumFormat type="DIGIT" userChar="" prefixChar="" suffixChar=")" supscript="0"/></hp:autoNum></hp:ctrl>`;
    return (
      `<hp:run charPrIDRef="0"><hp:ctrl><hp:footNote number="${num}" suffixChar="41" instId="${num}"><hp:subList id="" textDirection="HORIZONTAL" lineWrap="BREAK" vertAlign="TOP" linkListIDRef="0" linkListNextIDRef="0" textWidth="0" textHeight="0" hasTextRef="0" hasNumRef="0">` +
      `<hp:p id="0" paraPrIDRef="${para}" styleIDRef="0" pageBreak="0" columnBreak="0" merged="0"><hp:run charPrIDRef="${id}">${auto}<hp:t> </hp:t></hp:run>${runs(splitLines(n), c)}</hp:p></hp:subList></hp:footNote></hp:ctrl></hp:run>`
    );
  };
  const runs = (inlines: Inline[], base: CharStyle): string => {
    // 줄바꿈은 바로 앞 글자의 모양을 따른다
    let s = inlines.find(isRun);
    return inlines
      .map((i) => {
        if (i !== 'br' && 'note' in i) return noteXml(i.note);
        if (i !== 'br') s = i;
        const id = chars.add({ ...base, bold: base.bold || !!s?.bold, italic: base.italic || !!s?.italic });
        return `<hp:run charPrIDRef="${id}"><hp:t>${i === 'br' ? '<hp:lineBreak/>' : text(i.text)}</hp:t></hp:run>`;
      })
      .join('');
  };
  const plain = (s: string, c: CharStyle) => `<hp:run charPrIDRef="${chars.add(c)}"><hp:t>${text(s)}</hp:t></hp:run>`;

  const blockXml = (b: Block, i: number): string => {
    let style = 0;
    let para: ParaStyle;
    let content: string;
    if (b.kind === 'heading') {
      const n = typeof b.style === 'number' ? b.style : b.style === 'sub1' ? 3 : 4;
      style = n + 1;
      para = { ...headPara(heads[n], b.level - 1), left: b.quote * QUOTE_INDENT * f.size };
      content = runs(b.inlines, headChar(heads[n]));
    } else if (b.kind === 'para') {
      para = { ...bodyPara, ...(b.hanging ? { indent: -HANGING * f.size } : {}),
        // 대사: 내어쓰기 자리까지 자동 탭
        ...(b.script === 'speech' ? { indent: -SPEAKER * f.size, tab: 1 as const } : b.script ? { indent: 0, before: line } : {}), left: b.quote * QUOTE_INDENT * f.size, after: book.blocks[i + 1]?.kind === 'para' ? f.gap * line : 0 };
      content = runs(b.inlines, bodyChar);
    } else if (b.kind === 'scene') {
      para = { ...center, left: b.quote * QUOTE_INDENT * f.size, ...(f.scene ? { before: line, after: line } : {}) };
      content = f.scene ? plain(f.scene, bodyChar) : '';
    } else if (b.kind === 'bookTitle') {
      para = { ...center, before: f.size * 9.6, line: 140 };
      content = plain(b.text, { font: f.headingFont, size: f.size * 2.4, bold: true, italic: false });
    } else {
      para = { ...center, before: f.size * 2.4 };
      content = plain(b.text, { font: f.headingFont, size: f.size * 1.2, bold: false, italic: false });
    }
    const first = i === 0 ? `<hp:run charPrIDRef="0">${sectionXml(f)}</hp:run>` : '';
    return (
      `<hp:p id="${i}" paraPrIDRef="${paras.add(para)}" styleIDRef="${style}" pageBreak="${b.pageBreak ? 1 : 0}" columnBreak="0" merged="0">` +
      `${first}${content || '<hp:run charPrIDRef="0"><hp:t/></hp:run>'}</hp:p>`
    );
  };
  const section = `<hs:sec ${NS}>${book.blocks.map(blockXml).join('')}</hs:sec>`;

  // 개요 번호는 찍지 않는다: 원고 제목에 이미 '1장'이 들어 있다
  const numbering = `<hh:numbering id="1" start="0">${Array.from({ length: 10 }, (_, i) => `<hh:paraHead start="1" level="${i + 1}" align="LEFT" useInstWidth="0" autoIndent="0" widthAdjust="0" textOffsetType="PERCENT" textOffset="0" numFormat="DIGIT" charPrIDRef="4294967295" checkable="0"/>`).join('')}</hh:numbering>`;
  const header =
    `<hh:head ${NS} version="1.5" secCnt="1"><hh:beginNum page="1" footnote="1" endnote="1" pic="1" tbl="1" equation="1"/><hh:refList>` +
    listOf('fontfaces', LANGS.map((lang) => `<hh:fontface lang="${lang}" fontCnt="${fontNames.length}">${fontNames.map((n, i) => `<hh:font id="${i}" face="${esc(n)}" type="TTF" isEmbedded="0"/>`).join('')}</hh:fontface>`)) +
    listOf('borderFills', [border(1, ''), border(2, '<hc:fillBrush><hc:winBrush faceColor="none" hatchColor="#999999" alpha="0"/></hc:fillBrush>')]) +
    listOf('charProperties', chars.items.map((c, i) => charXml(c, i, fontNames.indexOf(FONT[c.font] ?? c.font)))) +
    listOf('tabProperties', ['<hh:tabPr id="0" autoTabLeft="0" autoTabRight="0"/>', '<hh:tabPr id="1" autoTabLeft="1" autoTabRight="0"/>']) +
    listOf('numberings', [numbering]) +
    listOf('paraProperties', paras.items.map(paraXml)) +
    listOf('styles', styles.map((s, i) => `<hh:style id="${i}" type="PARA" name="${s.name}" engName="${s.eng}" paraPrIDRef="${s.para}" charPrIDRef="${s.char}" nextStyleIDRef="0" langID="1042" lockForm="0"/>`)) +
    `</hh:refList><hh:compatibleDocument targetProgram="HWP201X"><hh:layoutCompatibility/></hh:compatibleDocument><hh:docOption><hh:linkinfo path="" pageInherit="0" footnoteInherit="0"/></hh:docOption></hh:head>`;

  const stamp = now.toISOString().replace(/\.\d+Z$/, 'Z');
  const meta = (name: string, v: string) => `<opf:meta name="${name}" content="text">${esc(v)}</opf:meta>`;
  const content =
    `<opf:package ${NS} version="" unique-identifier="" id=""><opf:metadata><opf:title>${esc(book.title)}</opf:title><opf:language>ko</opf:language>` +
    `${meta('creator', book.info.author)}${meta('CreatedDate', stamp)}${meta('ModifiedDate', stamp)}</opf:metadata>` +
    `<opf:manifest><opf:item id="header" href="Contents/header.xml" media-type="application/xml"/><opf:item id="section0" href="Contents/section0.xml" media-type="application/xml"/><opf:item id="settings" href="settings.xml" media-type="application/xml"/></opf:manifest>` +
    `<opf:spine><opf:itemref idref="header" linear="yes"/><opf:itemref idref="section0" linear="yes"/></opf:spine></opf:package>`;
  const preview = book.blocks
    .slice(0, 40)
    .map((b) => ('inlines' in b ? textOf(b.inlines) : 'text' in b ? b.text : f.scene))
    .join('\r\n')
    .slice(0, 1000);

  const xml = (s: string) => strToU8(XML_HEAD + s);
  const files: Zippable = {
    // 형식 표시는 맨 앞에, 압축하지 않고
    mimetype: [strToU8('application/hwp+zip'), { level: 0 }],
    'version.xml': xml('<hv:HCFVersion xmlns:hv="http://www.hancom.co.kr/hwpml/2011/version" tagetApplication="WORDPROCESSOR" major="5" minor="1" micro="1" buildNumber="0" os="10" xmlVersion="1.5" application="InkBread" appVersion="1"/>'),
    'Contents/header.xml': xml(header),
    'Contents/section0.xml': xml(section),
    'Preview/PrvText.txt': strToU8(preview),
    'settings.xml': xml('<ha:HWPApplicationSetting xmlns:ha="http://www.hancom.co.kr/hwpml/2011/app"><ha:CaretPosition listIDRef="0" paraIDRef="0" pos="0"/></ha:HWPApplicationSetting>'),
    'Contents/content.hpf': xml(content),
    'META-INF/container.xml': xml(
      '<ocf:container xmlns:ocf="urn:oasis:names:tc:opendocument:xmlns:container" xmlns:hpf="http://www.hancom.co.kr/schema/2011/hpf"><ocf:rootfiles><ocf:rootfile full-path="Contents/content.hpf" media-type="application/hwpml-package+xml"/><ocf:rootfile full-path="Preview/PrvText.txt" media-type="text/plain"/></ocf:rootfiles></ocf:container>',
    ),
    'META-INF/manifest.xml': xml('<odf:manifest xmlns:odf="urn:oasis:names:tc:opendocument:xmlns:manifest:1.0"/>'),
  };
  return zipSync(files);
}

/** 구역 정보: 판형·여백·쪽번호. 첫 문단에 넣는다 */
function sectionXml(f: ExportFormat): string {
  const { width, height } = PAGES[f.page];
  const m = f.margin;
  // 한글은 위 여백 = 머리말 여백 + 위쪽 여백, 아래 여백 = 꼬리말 여백 + 아래쪽 여백
  const head = Math.round(mm(m.top) / 3);
  const foot = Math.round(mm(m.bottom) / 2);
  const note = (name: string, place: string) =>
    `<hp:${name}><hp:autoNumFormat type="DIGIT" userChar="" prefixChar="" suffixChar=")" supscript="0"/><hp:noteLine length="-1" type="SOLID" width="0.12 mm" color="#000000"/><hp:noteSpacing betweenNotes="283" belowLine="567" aboveLine="850"/><hp:numbering type="CONTINUOUS" newNum="1"/><hp:placement place="${place}" beneathText="0"/></hp:${name}>`;
  const pageBorder = ['BOTH', 'EVEN', 'ODD']
    .map((t) => `<hp:pageBorderFill type="${t}" borderFillIDRef="1" textBorder="PAPER" headerInside="0" footerInside="0" fillArea="PAPER"><hp:offset left="1417" right="1417" top="1417" bottom="1417"/></hp:pageBorderFill>`)
    .join('');
  return (
    `<hp:secPr id="" textDirection="HORIZONTAL" spaceColumns="1134" tabStop="8000" tabStopVal="4000" tabStopUnit="HWPUNIT" outlineShapeIDRef="1" memoShapeIDRef="0" textVerticalWidthHead="0" masterPageCnt="0"><hp:grid lineGrid="0" charGrid="0" wonggojiFormat="0"/>` +
    `<hp:startNum pageStartsOn="BOTH" page="0" pic="0" tbl="0" equation="0"/><hp:visibility hideFirstHeader="0" hideFirstFooter="0" hideFirstMasterPage="0" border="SHOW_ALL" fill="SHOW_ALL" hideFirstPageNum="${f.titlePage ? 1 : 0}" hideFirstEmptyLine="0" showLineNumber="0"/><hp:lineNumberShape restartType="0" countBy="0" distance="0" startNumber="0"/>` +
    `<hp:pagePr landscape="WIDELY" width="${mm(width)}" height="${mm(height)}" gutterType="LEFT_ONLY"><hp:margin header="${head}" footer="${foot}" gutter="0" left="${mm(m.left)}" right="${mm(m.right)}" top="${mm(m.top) - head}" bottom="${mm(m.bottom) - foot}"/></hp:pagePr>` +
    `${note('footNotePr', 'EACH_COLUMN')}${note('endNotePr', 'END_OF_DOCUMENT')}${pageBorder}</hp:secPr>` +
    `<hp:ctrl><hp:colPr id="" type="NEWSPAPER" layout="LEFT" colCount="1" sameSz="1" sameGap="0"/></hp:ctrl>` +
    (f.pageNumber ? '<hp:ctrl><hp:pageNum pos="BOTTOM_CENTER" formatType="DIGIT" sideChar=""/></hp:ctrl>' : '')
  );
}
