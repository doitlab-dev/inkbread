// 워드(DOCX)·한글(HWPX) 파일을 원고로 읽는다. 원고 서식에 있는 것(굵게·기울임·제목·인용·장면 구분·줄바꿈·각주)만 남긴다.
// 못 가져오는 것(그림 등)은 세어 두었다가 화면이 알린다. 원래 파일은 읽기만 한다.
import { rm } from 'node:fs/promises';
import path from 'node:path';
import { unzipSync } from 'fflate';
import { Mark, type Node as PMNode } from '@tiptap/pm/model';
import { atomicWrite } from './atomicWrite.js';
import { editorSchema } from './editorSchema.js';
import { docToMarkdown } from './markdown.js';
import { BINDER_LOCK, DOCS_DIR, hashOf, ProjectError, saveProject, withLock, type Project } from './project.js';
import { newDocMeta, newId, type BinderNode, type DocMeta } from './schema.js';
import { child, descendants, elements, parseXml, type XmlNode } from './xmlRead.js';

type Inline = { text: string; bold: boolean; italic: boolean } | 'br' | { note: string };
interface Para {
  inlines: Inline[];
  /** 제목 단계 1~. 제목이 아니면 null */
  level: number | null;
  quote: boolean;
  /** 표·글상자 안의 글. 여기서는 문서를 나누지 않는다 */
  nested?: boolean;
}

/** 가져오지 못하거나 모양이 바뀌는 것 */
export interface Lost {
  images: number;
  tables: number;
  /** 자동으로 매긴 번호·글머리표 */
  numbering: boolean;
  /** 차례 */
  toc: boolean;
  /** 워드 문서에 통째로 끼워 넣은 다른 문서 */
  embedded: boolean;
}

export interface Imported {
  /** 확장자를 뺀 파일 이름 */
  name: string;
  paras: Para[];
  lost: Lost;
}

export interface NewDoc {
  title: string;
  /** 긴 원고는 바꾸는 데 몇 초 걸리므로, 넣기로 정한 뒤 문서마다 부른다 */
  markdown(): string;
  children: NewDoc[];
}

/** 압축을 푼 XML을 모두 더한 크기. 300화 원고도 20MB 안팎이다 */
const MAX_XML = 100 * 1024 * 1024;
const QUOTE_STYLE = /quote|인용/i;
/** '제목 1'·'heading 1'·'개요 1' 스타일의 번호 */
const headingNumber = (style = '') => {
  const n = /^(?:heading|제목|개요)\s*([1-9])$/i.exec(style)?.[1];
  return n ? Number(n) : undefined;
};
const TOC_STYLE = /^(toc|차례|목차)\s*(\d|heading|제목)/i;

export function readManuscript(fileName: string, data: Uint8Array): Imported {
  const ext = path.extname(fileName).toLowerCase();
  const name = path.basename(fileName, path.extname(fileName)).trim() || '가져온 글';
  if (ext === '.hwp') throw new ProjectError('HWP 파일은 바로 읽지 못합니다. 한글에서 열어 ‘다른 이름으로 저장하기’로 파일 형식을 HWPX로 골라 저장한 뒤, 그 파일을 가져오세요.');
  if (ext === '.doc') throw new ProjectError('옛 워드 파일(.doc)은 읽지 못합니다. 워드에서 열어 ‘다른 이름으로 저장’으로 DOCX로 저장한 뒤, 그 파일을 가져오세요.');
  // 암호를 건 워드 파일은 zip이 아니라 옛 형식의 틀에 담긴다
  if (data[0] === 0xd0 && data[1] === 0xcf) throw new ProjectError('암호가 걸렸거나 옛 형식인 파일입니다. 암호를 풀고 DOCX나 HWPX로 다시 저장한 뒤 가져오세요.');
  let files: Record<string, Uint8Array>;
  let total = 0;
  try {
    files = unzipSync(data, {
      filter: (f) => {
        if (!/\.(xml|rels)$/.test(f.name)) return false;
        if ((total += f.originalSize) > MAX_XML) throw new ProjectError('파일이 너무 큽니다');
        return true;
      },
    });
  } catch (e) {
    throw e instanceof ProjectError ? e : new ProjectError('읽을 수 없는 파일입니다. 손상되었거나 DOCX·HWPX가 아닙니다.');
  }
  const hwpx = Object.keys(files).some((f) => /^Contents\/section\d+\.xml$/.test(f));
  if (files['META-INF/manifest.xml'] && descendants(parse(files['META-INF/manifest.xml']), 'encryption-data').length) throw new ProjectError('암호가 걸린 파일입니다. 한글에서 암호를 풀고 다시 저장한 뒤 가져오세요.');
  let read: Pick<Imported, 'paras' | 'lost'>;
  try {
    read = hwpx ? readHwpx(files) : readDocx(files);
  } catch (e) {
    // 표 안의 표가 끝없이 겹친 파일 (재귀 호출 넘침)
    throw e instanceof RangeError ? new ProjectError('파일의 구조가 너무 깊어 읽지 못했습니다') : e;
  }
  if (read.paras.every(blank)) throw new ProjectError('이 파일에서 글을 찾지 못했습니다');
  return { name, ...read };
}

function parse(bytes: Uint8Array): XmlNode {
  try {
    return parseXml(bytes);
  } catch {
    throw new ProjectError('파일 속 내용이 손상되어 읽지 못했습니다');
  }
}

const EMPTY: XmlNode = { name: '', attrs: new Map(), kids: [] };
const nest = (out: Para[], from: number) => out.slice(from).forEach((p) => (p.nested = true));
const noLost = (): Lost => ({ images: 0, tables: 0, numbering: false, toc: false, embedded: false });
/** 글자 사이의 줄바꿈은 뜻이 없는 공백이다. U+FFFC는 원고에서 각주 자리를 세는 글자라 뺀다 */
const clean = (s: string) => s.replace(/[\r\n]+/g, ' ').replace(/\ufffc/g, '');
/** 글자도 각주도 없는 문단 */
const blank = (p: Para) => !p.inlines.some((i) => i !== 'br' && (!('text' in i) || i.text.trim()));
const lineText = (inlines: Inline[]) => inlines.map((i) => (i === 'br' ? ' ' : 'text' in i ? i.text : '')).join('');
/** 각주 글: 문단은 줄바꿈으로 잇고 서식은 뺀다 */
const noteText = (paras: Para[]) => paras.map((p) => p.inlines.map((i) => (i === 'br' ? '\n' : 'text' in i ? i.text : '')).join('')).join('\n').trim();

/** 문단 하나를 적어 나간다. 표나 글상자가 끼면 글의 차례를 지키며 문단을 가른다 */
function lineWriter(out: Para[], kind: Pick<Para, 'level' | 'quote'>) {
  const start = () => {
    const p: Para = { inlines: [], ...kind };
    out.push(p);
    return p;
  };
  let para: Para | null = start();
  const split = () => {
    if (para?.inlines.length) para = null; // 뒤에 글이 더 있을 때만 새 문단이 된다
  };
  return {
    add: (i: Inline) => void (para ??= start()).inlines.push(i),
    split,
    /** 글자처럼 놓인 것이면 그 자리에서 문단을 가르고, 떠 있는 것이면 문장이 끊기지 않게 문단 뒤에 둔다 */
    object(isInline: boolean, write: () => void) {
      const from = out.length;
      write();
      nest(out, from);
      if (isInline && out.length > from) para = null;
    },
  };
}

// ---- 워드 ----

const on = (n: XmlNode | undefined) => (n ? !['0', 'false', 'off'].includes(n.attrs.get('val') ?? '') : undefined);
const val = (n: XmlNode | undefined) => n?.attrs.get('val');

function readDocx(files: Record<string, Uint8Array>): Pick<Imported, 'paras' | 'lost'> {
  const lost = noLost();
  /** 관계 파일에 적힌 그 종류의 파일. 이름은 만든 프로그램마다 다를 수 있다 */
  const related = (from: string, type: string): string | undefined => {
    const rels = files[path.posix.join(path.posix.dirname(from), '_rels', `${path.posix.basename(from)}.rels`)];
    const hit = rels && elements(child(parse(rels), 'Relationships')).find((r) => r.attrs.get('Type')?.endsWith(`/${type}`));
    const target = hit && hit.attrs.get('Target');
    return target && (target.startsWith('/') ? target.slice(1) : path.posix.join(path.posix.dirname(from), target));
  };
  const main = related('', 'officeDocument') ?? 'word/document.xml';
  if (!files[main]) throw new ProjectError('DOCX나 HWPX 파일이 아닙니다');
  const part = (type: string) => {
    const file = related(main, type);
    return file && files[file] ? parse(files[file]) : undefined;
  };

  const styles = new Map(descendants(part('styles'), 'style').map((s) => [s.attrs.get('styleId') ?? '', s]));
  const defaultStyle = [...styles].find(([, s]) => s.attrs.get('type') === 'paragraph' && ['1', 'true'].includes(s.attrs.get('default') ?? ''))?.[0];
  /** 스타일과 그 바탕 스타일들에서 처음 나오는 값 */
  const inherit = <T,>(id: string | undefined, pick: (s: XmlNode) => T | undefined): T | undefined => {
    const seen = new Set<string>();
    for (let at = id; at !== undefined && !seen.has(at); ) {
      seen.add(at);
      const s = styles.get(at);
      if (!s) return undefined;
      const v = pick(s);
      if (v !== undefined) return v;
      at = val(child(s, 'basedOn'));
    }
    return undefined;
  };
  const styleName = (id: string | undefined) => (id === undefined ? '' : (val(child(styles.get(id), 'name')) ?? id));
  const outline = (pPr: XmlNode | undefined) => {
    const v = val(child(pPr, 'outlineLvl'));
    return v === undefined ? undefined : Number(v);
  };

  const notes = { footnoteReference: new Map<string, XmlNode>(), endnoteReference: new Map<string, XmlNode>() };
  for (const [ref, type, tag] of [['footnoteReference', 'footnotes', 'footnote'], ['endnoteReference', 'endnotes', 'endnote']] as const)
    for (const n of descendants(part(type), tag)) notes[ref].set(n.attrs.get('id') ?? '', n);

  /** 같은 내용을 새 방식(Choice)과 옛 방식(Fallback)으로 두 번 적어 둔 것에서 하나만 */
  const choose = (n: XmlNode) => child(n, 'Choice') ?? child(n, 'Fallback') ?? EMPTY;
  /** 그림 틀 안의 글상자. 글상자 속 글상자는 그 글을 읽을 때 찾는다 */
  const boxesIn = (n: XmlNode): XmlNode[] => elements(n.name === 'AlternateContent' ? choose(n) : n).flatMap((k) => (k.name === 'txbxContent' ? [k] : boxesIn(k)));
  let inNote = false; // 각주 안의 각주 표시는 보지 않는다 (서로 가리키면 끝나지 않는다)

  const blocks = (node: XmlNode, out: Para[]): Para[] => {
    for (const k of elements(node)) {
      if (k.name === 'p') paragraph(k, out);
      else if (k.name === 'AlternateContent') blocks(choose(k), out);
      else if (k.name === 'altChunk') lost.embedded = true;
      else if (k.name === 'sdt' && val(descendants(child(k, 'sdtPr'), 'docPartGallery')[0]) === 'Table of Contents') lost.toc = true;
      else if (['tbl', 'tr', 'tc', 'sdt', 'sdtContent', 'customXml', 'ins', 'moveTo'].includes(k.name)) {
        const from = out.length;
        blocks(k, out);
        if (k.name === 'tbl') lost.tables++, nest(out, from);
      }
    }
    return out;
  };

  const paragraph = (p: XmlNode, out: Para[]) => {
    const pPr = child(p, 'pPr');
    const style = val(child(pPr, 'pStyle')) ?? defaultStyle;
    if (TOC_STYLE.test(styleName(style))) return void (lost.toc = true);
    const numId = val(child(child(pPr, 'numPr'), 'numId')) ?? inherit(style, (s) => val(child(child(child(s, 'pPr'), 'numPr'), 'numId')));
    if (numId !== undefined && numId !== '0') lost.numbering = true;
    // 문단에 적힌 개요 수준보다 제목 스타일의 번호를 먼저 본다 (InkBread가 내보낸 파일은 둘이 다르다: 수준은 차례의 깊이). 수준 9는 본문
    const named = inherit(style, (s) => headingNumber(val(child(s, 'name'))));
    const lvl = named ?? (outline(pPr) ?? inherit(style, (s) => outline(child(s, 'pPr'))) ?? 9) + 1;
    const line = lineWriter(out, { level: lvl <= 9 ? lvl : null, quote: inherit(style, (s) => QUOTE_STYLE.test(val(child(s, 'name')) ?? '') || undefined) ?? false });
    const flag = (rPr: XmlNode | undefined, tag: string) =>
      on(child(rPr, tag)) ?? inherit(val(child(rPr, 'rStyle')), (s) => on(child(child(s, 'rPr'), tag))) ?? inherit(style, (s) => on(child(child(s, 'rPr'), tag))) ?? false;
    const inline = (n: XmlNode, fmt: { bold: boolean; italic: boolean }) => {
      const text = (t: string) => t && line.add({ text: t, ...fmt });
      for (const k of elements(n)) {
        if (k.name === 'r') inline(k, { bold: flag(child(k, 'rPr'), 'b'), italic: flag(child(k, 'rPr'), 'i') });
        else if (k.name === 't') text(clean(k.kids.filter((x) => typeof x === 'string').join('')));
        else if (k.name === 'tab' || k.name === 'ptab') text('\t');
        else if (k.name === 'noBreakHyphen') text('-');
        else if (k.name === 'br' && ['page', 'column'].includes(k.attrs.get('type') ?? '')) line.split();
        else if (k.name === 'cr' || k.name === 'br') line.add('br');
        else if (k.name === 'footnoteReference' || k.name === 'endnoteReference') {
          const body = notes[k.name].get(k.attrs.get('id') ?? '');
          if (!body || inNote) continue;
          inNote = true;
          const t = noteText(blocks(body, []));
          inNote = false;
          if (t) line.add({ note: t });
        } else if (k.name === 'drawing' || k.name === 'pict' || k.name === 'object') {
          const boxes = boxesIn(k);
          if (boxes.length) line.object(elements(k).some((x) => x.name === 'inline'), () => boxes.forEach((b) => blocks(b, out)));
          else lost.images++;
        } else if (k.name === 'AlternateContent') inline(choose(k), fmt);
        else if (k.name === 'ruby') {
          inline(child(k, 'rubyBase') ?? EMPTY, fmt);
          const rt = descendants(child(k, 'rt'), 't').flatMap((t) => t.kids.filter((x) => typeof x === 'string')).join('');
          if (rt) text(`(${clean(rt)})`);
        }
        // 변경 추적에서 지운 글(del, moveFrom)과 문단·글자 속성은 읽지 않는다
        else if (!['del', 'moveFrom', 'pPr', 'rPr', 'delText', 'instrText', 'sdtPr', 'rubyPr'].includes(k.name)) inline(k, fmt);
      }
    };
    inline(p, { bold: false, italic: false });
  };
  return { paras: blocks(child(child(parse(files[main]), 'document'), 'body') ?? EMPTY, []), lost };
}

// ---- 한글 ----

function readHwpx(files: Record<string, Uint8Array>): Pick<Imported, 'paras' | 'lost'> {
  const lost = noLost();
  const header = files['Contents/header.xml'] ? parse(files['Contents/header.xml']) : undefined;
  const byId = (name: string) => new Map(descendants(header, name).map((n) => [n.attrs.get('id') ?? '', n]));
  const chars = byId('charPr');
  const paraShapes = byId('paraPr');
  const styles = byId('style');
  // 변경 내용 추적에서 지운 글은 두 표시 사이에 그대로 남아 있다 (문단을 넘기도 한다).
  // 끝 표시가 없는 것은 무시한다: 그대로 믿으면 그 뒤의 글이 모두 사라진다
  let deleted = false;
  let ends = new Set<string>();
  let inNote = false;

  const blocks = (node: XmlNode, out: Para[]): Para[] => {
    for (const k of elements(node)) if (k.name === 'p') paragraph(k, out);
    return out;
  };
  /** 표·글상자처럼 문단을 담은 것 안의 글 */
  const inside = (node: XmlNode, out: Para[]) => {
    // switch는 같은 내용을 한글 버전에 따라 두 번 적어 둔 것이다
    for (const k of node.name === 'switch' ? [child(node, 'case') ?? child(node, 'default') ?? EMPTY] : elements(node)) {
      if (k.name === 'subList') {
        const before = deleted;
        blocks(k, out);
        deleted = before;
      } else inside(k, out);
    }
  };

  const paragraph = (p: XmlNode, out: Para[]) => {
    const style = styles.get(p.attrs.get('styleIDRef') ?? '');
    const names = [style?.attrs.get('name') ?? '', style?.attrs.get('engName') ?? ''];
    const from = out.length;
    const heading = child(paraShapes.get(p.attrs.get('paraPrIDRef') ?? ''), 'heading');
    const type = heading?.attrs.get('type');
    if (type === 'NUMBER' || type === 'BULLET') lost.numbering = true;
    const line = lineWriter(out, { level: type === 'OUTLINE' ? (headingNumber(names[0]) ?? Number(heading!.attrs.get('level') ?? 0) + 1) : null, quote: names.some((n) => QUOTE_STYLE.test(n)) });
    for (const run of elements(p).filter((k) => k.name === 'run')) {
      const shape = chars.get(run.attrs.get('charPrIDRef') ?? '');
      const fmt = { bold: !!child(shape, 'bold'), italic: !!child(shape, 'italic') };
      const text = (t: string) => t && !deleted && line.add({ text: t, ...fmt });
      const inText = (t: XmlNode) => {
        for (const k of t.kids) {
          if (typeof k === 'string') text(clean(k));
          else if (k.name === 'deleteBegin') deleted ||= ends.has(k.attrs.get('Id') ?? '');
          else if (k.name === 'deleteEnd') deleted = false;
          else if (k.name === 'lineBreak') deleted || line.add('br');
          else if (k.name === 'tab') text('\t');
          else if (k.name === 'nbSpace') text('\u00a0');
          else if (k.name === 'fwSpace') text('\u3000');
          else if (k.name === 'hyphen') text('-');
        }
      };
      for (const k of elements(run)) {
        if (k.name === 't') inText(k);
        else if (k.name === 'ctrl') {
          for (const c of elements(k).filter((c) => c.name === 'footNote' || c.name === 'endNote')) {
            if (inNote || deleted) continue;
            const body: Para[] = [];
            inNote = true;
            inside(c, body);
            inNote = false;
            const t = noteText(body);
            if (t) line.add({ note: t });
          }
        } else if (k.name === 'dutmal') {
          const of = (name: string) => clean((child(k, name)?.kids ?? []).filter((x) => typeof x === 'string').join(''));
          text(of('mainText') + (of('subText') ? `(${of('subText')})` : ''));
        } else if (k.name === 'compose') text(clean(k.attrs.get('composeText') ?? '')); // 글자 겹치기
        else if (k.name !== 'secPr' && !deleted) {
          // 표와 그리기 개체(글상자 등). 글이 없는 개체는 그림으로 센다
          const before = out.length;
          line.object(child(k, 'pos')?.attrs.get('treatAsChar') === '1', () => inside(k, out));
          if (k.name === 'tbl') lost.tables++;
          else if (k.name === 'pic' || descendants(k, 'pic').length || out.length === before) lost.images++;
        }
      }
    }
    // 차례는 다 읽은 뒤에 뺀다: 지운 글의 끝 표시가 여기 있을 수 있다
    if (names.some((n) => TOC_STYLE.test(n))) (lost.toc = true), (out.length = from);
  };
  const sections = Object.keys(files)
    .map((f) => /^Contents\/section(\d+)\.xml$/.exec(f))
    .filter((m) => m !== null)
    .sort((a, b) => Number(a[1]) - Number(b[1]));
  const paras = sections.flatMap(([file]) => {
    const sec = child(parse(files[file]), 'sec') ?? EMPTY;
    deleted = false;
    ends = new Set(descendants(sec, 'deleteEnd').map((n) => n.attrs.get('Id') ?? ''));
    return blocks(sec, []);
  });
  return { paras, lost };
}

// ---- 원고로 ----

const SCENE = /^(?:[*＊](?:\s*[*＊]){2,}|⁂|-{3,})$/;

function toMarkdown(paras: Para[], headingLevel: (level: number) => 1 | 2): string {
  const { nodes } = editorSchema;
  let [from, to] = [0, paras.length];
  while (from < to && blank(paras[from])) from++;
  while (to > from && blank(paras[to - 1])) to--;
  const out: PMNode[] = [];
  let quote: PMNode[] = []; // 이어지는 인용 문단은 한 인용문으로
  const endQuote = () => {
    if (quote.length) out.push(nodes.blockquote.create(null, quote));
    quote = [];
  };
  for (const p of paras.slice(from, to)) {
    const isHeading = p.level !== null && !blank(p);
    const inlines = p.inlines.map((i) => {
      if (i === 'br') return nodes.hardBreak.create();
      if ('note' in i) return nodes.note.create({ text: i.note, ref: '', pages: '' });
      // 제목은 제목 서식이 굵기를 정한다
      const marks = isHeading ? [] : [...(i.bold ? [editorSchema.marks.bold.create()] : []), ...(i.italic ? [editorSchema.marks.italic.create()] : [])];
      return editorSchema.text(i.text, Mark.setFrom(marks));
    });
    const node = SCENE.test(lineText(p.inlines).trim()) && p.inlines.every((i) => i !== 'br' && 'text' in i)
      ? nodes.horizontalRule.create()
      : isHeading
        ? nodes.heading.create({ level: headingLevel(p.level!) }, inlines)
        : nodes.paragraph.create(null, inlines);
    if (p.quote) quote.push(node);
    else endQuote(), out.push(node);
  }
  endQuote();
  return out.length ? docToMarkdown(nodes.doc.create(null, out)) : '';
}

/** 나누지 않고 문서 하나로 */
export const wholeDoc = (file: Imported): NewDoc => ({ title: file.name, markdown: () => toMarkdown(file.paras, (l) => (l === 1 ? 1 : 2)), children: [] });

const MAX_TITLE = 100;
const MARKS = String.raw`[\s<〈《\[【「『#=*■□◆◇●○★☆▶\-–—]*`;
const CHAPTER = new RegExp(String.raw`^${MARKS}(?:(?:제\s*)?\d{1,4}|제\s*[일이삼사오육칠팔구십백]{1,5})\s*(부|권|화|장|회|편|막)(?![가-힣])(.*)$`);
const NAMED_CHAPTER = new RegExp(String.raw`^${MARKS}(?:프롤로그|에필로그|외전|서장|종장|작가의 말|prologue|epilogue|chapter\s*\d+)(?![가-힣a-z])(.*)$`, 'i');

const firstLine = (inlines: Inline[]) => (inlines.includes('br') ? inlines.slice(0, inlines.indexOf('br')) : inlines);
/** 제목 스타일을 쓰지 않은 원고에서 '1화 …', '제1장 …', '프롤로그' 같은 줄을 알아본다. 부·권은 화·장보다 윗단 */
function chapterLevel(p: Para): number | null {
  const t = lineText(firstLine(p.inlines)).trim();
  if (t.length > 40 || p.nested || p.quote) return null;
  const chapter = CHAPTER.exec(t);
  const rest = (chapter?.[2] ?? NAMED_CHAPTER.exec(t)?.[1])?.trimEnd();
  if (rest === undefined) return null;
  // '1화. 나는 죽었다.'는 제목이고 '1장 분량의 편지를 썼다.'·'3장 남았어?'는 본문이다. '12화 넌 누구야?'는 회차 제목에 흔하다
  if (/^\s/.test(rest) && (chapter?.[1] === '화' ? /[.,]$/ : /[.,?!…"”’]$/).test(rest)) return null;
  return chapter && '부권'.includes(chapter[1]) ? 1 : 2;
}

/** 제목마다 나눈 문서들. 나눌 곳이 둘보다 적으면 null */
export function splitDocs(file: Imported): NewDoc[] | null {
  const titled = (p: Para) => {
    const t = lineText(p.inlines).trim();
    return t !== '' && t.length <= MAX_TITLE;
  };
  const enough = (levels: (number | null)[]) => levels.filter((l) => l !== null).length >= 2;
  let levels = file.paras.map((p) => (p.level !== null && p.level <= 3 && !p.nested && titled(p) ? p.level : null));
  // 제목 스타일을 안 썼거나 부·권에만 썼으면 줄의 모양으로 찾는다
  const byLine = !enough(levels) || file.paras.every((p, i) => levels[i] === null || chapterLevel(p) === 1);
  if (byLine) levels = file.paras.map(chapterLevel);
  if (!enough(levels)) return null;

  const root: NewDoc[] = [];
  const open: { level: number; doc: NewDoc }[] = [];
  const starts = levels.flatMap((l, i) => (l === null ? [] : [i]));
  const markdown = (paras: Para[]) => () => toMarkdown(paras, (l) => (l <= 4 ? 1 : 2));
  const before = file.paras.slice(0, starts[0]);
  if (!before.every(blank)) root.push({ title: '시작 부분', markdown: markdown(before), children: [] });
  starts.forEach((at, i) => {
    const level = levels[at]!;
    const { inlines } = file.paras[at];
    // 줄의 모양으로 찾았으면 첫 줄만 제목이다 ('1화' 뒤에 Shift+Enter로 본문을 이어 쓴 원고)
    const name = byLine ? firstLine(inlines) : inlines;
    // 제목에 단 각주는 문서 이름에 둘 수 없으므로 본문 첫 줄로 옮긴다
    const rest = [...name.filter((x) => x !== 'br' && 'note' in x), ...inlines.slice(name.length + 1)];
    const paras = [...(rest.length ? [{ inlines: rest, level: null, quote: false }] : []), ...file.paras.slice(at + 1, starts[i + 1] ?? file.paras.length)];
    const doc: NewDoc = { title: lineText(name).replace(/\s+/g, ' ').trim(), markdown: markdown(paras), children: [] };
    while (open.length && open[open.length - 1].level >= level) open.pop();
    (open.length ? open[open.length - 1].doc.children : root).push(doc);
    open.push({ level, doc });
  });
  return root;
}

const OWN_EPISODE = /^\s*(?:[<〈《\[【「『]\s*(?:제\s*)?\d{1,4}\s*[화회]\s*[>〉》\]】」』]|(?:제\s*)?\d{1,4}\s*[화회](?![가-힣]))\s*[.:\-–—]?\s*/;

/**
 * 원고 구역 끝에 넣는다. 처음 글 문서의 ID를 돌려준다.
 * createDoc과 같은 순서: 본문 파일을 다 쓴 뒤 project.json을 한 번 쓴다. 실패하면 아무것도 들어가지 않는다.
 */
export function addImported(project: Project, docs: NewDoc[]): Promise<string> {
  return withLock(project, BINDER_LOCK, async () => {
    const metas: Record<string, DocMeta> = {};
    let first: string | null = null;
    const add = async (doc: NewDoc): Promise<BinderNode> => {
      const id = newId();
      const kind = doc.children.length ? 'folder' : 'text';
      // 웹소설은 앱이 바인더 순서대로 '1화'를 붙이므로 제목에 적힌 번호는 뗀다
      metas[id] = newDocMeta(project.data.template === 'webnovel' && kind === 'text' ? doc.title.replace(OWN_EPISODE, '') || '제목 없음' : doc.title, kind);
      const markdown = doc.markdown();
      await atomicWrite(path.join(project.dir, DOCS_DIR, `${id}.md`), markdown);
      project.known.set(id, hashOf(markdown));
      if (kind === 'text') first ??= id;
      const children: BinderNode[] = [];
      for (const c of doc.children) children.push(await add(c));
      return { id, children };
    };
    const { body } = project.data.binder;
    const at = body.length;
    try {
      const nodes: BinderNode[] = [];
      for (const d of docs) nodes.push(await add(d));
      Object.assign(project.data.docs, metas);
      body.push(...nodes);
      await saveProject(project);
    } catch (e) {
      body.length = at;
      for (const id of Object.keys(metas)) {
        delete project.data.docs[id];
        project.known.delete(id);
        await rm(path.join(project.dir, DOCS_DIR, `${id}.md`), { force: true }).catch(() => {});
      }
      throw e;
    }
    return first!;
  });
}
