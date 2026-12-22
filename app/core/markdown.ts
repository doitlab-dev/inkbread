// 원고 문서 ↔ 마크다운 (저장 포맷, SPEC 5장)
// 앱 없이 메모장으로 열어도 읽히는 평범한 마크다운으로 쓰고, 다시 읽었을 때 글자 하나 잃지 않는 것이 목표다.
//
// 규칙
// - 문단 사이는 빈 줄, 줄바꿈(Shift+Enter)은 줄 끝 역슬래시
// - 장면 구분은 `* * *`, 제목은 `#`·`##`, 인용문은 줄마다 `> `
// - 빈 문단(Enter 두 번으로 띄운 줄)은 마크다운에서 사라지므로 줄바꿈 없는 공백(U+00A0) 한 글자로 남긴다
// - 마크다운 규칙 때문에 바뀌거나 사라질 글자는 그 글자만 숫자 엔티티(`&#32;`, `&#51060;`)로 적는다.
//   그래서 엔티티를 해석하고, 글자로 쓴 `&`는 `\&`로 적어 `&amp;` 같은 글자가 바뀌지 않게 한다.
//   · 문단 앞뒤·줄바꿈 앞뒤의 공백과 탭
//   · 굵게·기울임 기호 바로 옆 글자: `**"안녕!"**이라고`는 표준 규칙상 굵게가 닫히지 않는다(문장부호 뒤 닫는 기호 + 글자).
//     공백을 끼워 넣지 않고 `**"안녕!"**&#51060;라고`처럼 옆 글자를 엔티티로 적어 규칙을 맞춘다
//   · 줄 첫 글자가 `#`·`*`·`-`·`_`(제목·구분선으로 읽힘), 제목 끝 `#`(닫는 표시로 지워짐)
//   · 내부 표시용으로 쓰는 사용자 영역 글자(U+E000~E01F)
// - 문단 끝 줄바꿈은 역슬래시 뒤에 줄이 없으면 글자 `\`로 읽히므로 뒤에 표시 `&#xE00F;`를 붙이고, 읽을 때 지운다
// - 제목은 한 줄이라 제목 안 줄바꿈은 `&#10;`로 적고, 읽을 때 줄바꿈으로 되돌린다
// - 문서 링크는 `[글자](doc:문서ID)`. 다른 링크 문법은 원고 서식이 아니라서 글자로 읽는다.
//   굵게·기울임은 링크 경계에서 닫았다 다시 연다: 기호 바깥쪽이 늘 괄호라 표준 규칙에 맞는다
// - 각주는 `^[글]`(Pandoc과 같음), 인용은 `[@출처ID, 쪽]`, 글을 덧붙인 인용은 `^[[@출처ID, 쪽] 글]`. 글 안의 `\\ [ ] &`는 역슬래시로, 줄바꿈은 `&#10;`로 적는다
// - 앱 밖에서 고친 파일에 목록·코드·표·HTML이 있어도 오류 없이 평범한 글자로 읽는다
import MarkdownIt from 'markdown-it';
import { MarkdownParser, MarkdownSerializer } from 'prosemirror-markdown';
import { Fragment, Mark, type Node as PMNode } from '@tiptap/pm/model';
import { editorSchema, refIdOf, type NoteAttrs } from './editorSchema.js';

const EMPTY_PARAGRAPH = '\u00a0';
// 문단 끝 줄바꿈 뒤에 붙이는 표시. 사용자의 실제 U+E00F는 10진 엔티티로 적히므로 이 16진 표기와 섞이지 않는다
const TRAILING_BREAK_MARK = '&#xE00F;';

// 직렬화하는 동안 '이 글자는 엔티티로 적어라'를 사용자 영역 글자로 감싸 표시해 둔다: 시작 + 16진 숫자들 + 끝
const ENC_OPEN = '\ue001';
const ENC_CLOSE = '\ue002';
// 읽을 때 지워지는 표시(TRAILING_BREAK_MARK)를 적을 자리. 닫는 기호와 여는 기호가 붙어 한 묶음이 되지 않게 사이에 둔다
const NOTHING = '\ue003';
const ENC_DIGIT = 0xe010; // 0~F → U+E010~E01F
// 내부 표시용 글자, 그리고 첫 글자면 BOM으로 지워지는 U+FEFF
const RESERVED = /[\ue000-\ue01f\ufeff]/u;
const ENCODED = /\ue001([\ue010-\ue01f]+)\ue002/g;
const encodeChar = (ch: string) =>
  ENC_OPEN +
  ch
    .codePointAt(0)!
    .toString(16)
    .split('')
    .map((d) => String.fromCharCode(ENC_DIGIT + parseInt(d, 16)))
    .join('') +
  ENC_CLOSE;
const decodeMarks = (out: string) =>
  out.replaceAll(NOTHING, TRAILING_BREAK_MARK).replace(ENCODED, (_m, digits: string) => `&#${parseInt([...digits].map((c) => (c.charCodeAt(0) - ENC_DIGIT).toString(16)).join(''), 16)};`);

// 원고 서식에 없는 문법은 꺼서 글자 그대로 남긴다
const md = new MarkdownIt('commonmark', { html: false, linkify: false });
// 기본 한도(20단)를 넘게 겹친 인용문의 글이 사라지지 않게
md.set({ maxNesting: 1000 });
md.disable(['code', 'fence', 'list', 'reference', 'html_block', 'lheading', 'table'], true);
md.disable(['backticks', 'link', 'image', 'autolink', 'html_inline', 'strikethrough'], true);
// 각주·인용. 안의 글은 마크다운으로 읽지 않는다
const NOTE_TEXT = String.raw`(?:\\[\\[\]&]|&#\d+;|&(?!#\d+;)|[^\\[\]&\n])*`;
const CITE = String.raw`\[@([a-z0-9]{12})(?:, (${NOTE_TEXT}))?\]`;
const NOTE = new RegExp(String.raw`\^\[(?:${CITE} ?)?(${NOTE_TEXT})\]|${CITE}`, 'y');
// eslint-disable-next-line no-control-regex
const encodeNote = (s: string) => s.replace(/[\\[\]&]/g, '\\$&').replace(/[\u0000-\u001f\u007f\ue000-\ue01f\ufeff]/g, (c) => `&#${c.charCodeAt(0)};`);
const decodeNote = (s = '') => s.replace(/\\([\\[\]&])|&#(\d+);/g, (_m, ch: string | undefined, code: string) => ch ?? String.fromCodePoint(Math.min(Number(code), 0x10ffff)));
function noteMarkdown({ text, ref: raw, pages }: NoteAttrs): string {
  const ref = refIdOf(raw);
  if (!ref) return `^[${encodeNote(text)}]`;
  const cite = `[@${ref}${pages ? `, ${encodeNote(pages)}` : ''}]`;
  return text ? `^[${cite} ${encodeNote(text)}]` : cite;
}
const DOC_LINK_TAIL = /^\(doc:[a-z0-9]{12}\)/;
md.inline.ruler.push('note', (state, silent) => {
  NOTE.lastIndex = state.pos;
  const m = NOTE.exec(state.src);
  if (!m || NOTE.lastIndex > state.posMax) return false;
  // 형식 4까지의 원고에서 `^` 바로 뒤에 문서 링크가 있으면 `^[글](doc:…)`로 적혀 있다. 링크로 읽는다 (각주 뒤에 친 괄호는 저장할 때 엔티티로 적는다)
  if (DOC_LINK_TAIL.test(state.src.slice(NOTE.lastIndex, NOTE.lastIndex + 18))) return false;
  if (!silent) {
    const attrs: NoteAttrs = { text: decodeNote(m[3]), ref: m[1] ?? m[4] ?? '', pages: decodeNote(m[2] ?? m[5]) };
    state.push('note', '', 0).meta = attrs;
  }
  state.pos = NOTE.lastIndex;
  return true;
});
const DOC_LINK_END = /\]\(doc:([a-z0-9]{12})\)/y;
md.inline.ruler.push('doc_link', (state, silent) => {
  if (state.src[state.pos] !== '[' || state.linkLevel > 0) return false;
  const start = state.pos;
  const labelEnd = state.md.helpers.parseLinkLabel(state, start, true);
  if (labelEnd < 0) return false;
  DOC_LINK_END.lastIndex = labelEnd;
  const m = DOC_LINK_END.exec(state.src);
  if (!m) return false;
  if (!silent) {
    const max = state.posMax;
    state.pos = start + 1;
    state.posMax = labelEnd;
    state.push('doc_link_open', 'span', 1).attrs = [['id', m[1]]];
    state.linkLevel++;
    state.md.inline.tokenize(state);
    state.linkLevel--;
    state.push('doc_link_close', 'span', -1);
    state.posMax = max;
  }
  state.pos = labelEnd + m[0].length;
  return true;
});
// 엔티티가 일반 글자와 합쳐지기 전에(text_join) 표시를 처리한다
md.core.ruler.before('text_join', 'inkbread_marks', (state) => {
  for (const tok of state.tokens) {
    if (tok.type !== 'inline' || !tok.children) continue;
    // 문단 끝 줄바꿈 표시는 지운다
    tok.children = tok.children.filter((c) => !(c.type === 'text_special' && c.markup === TRAILING_BREAK_MARK));
    // 글자로 적힌 NBSP 한 글자 문단 = 빈 문단 (엔티티 &#160;으로 적힌 것은 진짜 NBSP 문단)
    if (tok.children.length === 1 && tok.children[0].type === 'text' && tok.children[0].content === EMPTY_PARAGRAPH) tok.children = [];
  }
});

const isWs = (code: number) => md.utils.isWhiteSpace(code);
const isPunct = (code: number) => (code < 128 ? md.utils.isMdAsciiPunct(code) : md.utils.isPunctChar(String.fromCodePoint(code)));

const parser = new MarkdownParser(editorSchema, md, {
  paragraph: { block: 'paragraph' },
  // 제목 3~6은 원고 서식에 없으므로 제목 2로 읽는다
  heading: { block: 'heading', getAttrs: (tok) => ({ level: Math.min(2, Number(tok.tag.slice(1))) }) },
  blockquote: { block: 'blockquote' },
  hr: { node: 'horizontalRule' },
  hardbreak: { node: 'hardBreak' },
  note: { node: 'note', getAttrs: (tok) => tok.meta as NoteAttrs },
  em: { mark: 'italic' },
  strong: { mark: 'bold' },
  doc_link: { mark: 'docLink', getAttrs: (tok) => ({ id: tok.attrGet('id') }) },
});

const serializer = new MarkdownSerializer(
  {
    paragraph(state, node) {
      if (node.childCount === 0) state.write(EMPTY_PARAGRAPH);
      else state.renderInline(node);
      state.closeBlock(node);
    },
    heading(state, node) {
      state.write('#'.repeat(node.attrs.level) + ' ');
      state.renderInline(node, false);
      state.closeBlock(node);
    },
    blockquote(state, node) {
      state.wrapBlock('> ', null, node, () => state.renderContent(node));
    },
    horizontalRule(state, node) {
      state.write('* * *');
      state.closeBlock(node);
    },
    hardBreak(state, _node, parent, index) {
      if (parent.type.name === 'heading') return void state.write('&#10;');
      state.write('\\\n');
      let last = true;
      for (let i = index + 1; i < parent.childCount; i++) if (parent.child(i).type.name !== 'hardBreak') last = false;
      if (last && index === parent.childCount - 1) state.write(TRAILING_BREAK_MARK);
    },
    note(state, node) {
      state.write(noteMarkdown(node.attrs as NoteAttrs));
    },
    text(state, node) {
      // `&`는 마크다운 이스케이프가 건드리지 않으므로 직접 `\&`로 적는다
      node.text!.split('&').forEach((part, i) => {
        if (i > 0) state.write('\\&');
        if (part) state.text(part);
      });
    },
  },
  {
    // 기호 옆 공백·문장부호 처리는 prepareInline이 한다 (라이브러리는 공백을 끼워 넣어 원고를 바꾼다)
    italic: { open: '*', close: '*', mixable: true },
    bold: { open: '**', close: '**', mixable: true },
    docLink: { open: '[', close: (_state, mark) => `](doc:${mark.attrs.id})` },
  },
);

export function markdownToDoc(markdown: string): PMNode {
  const doc = parser.parse(markdown.replace(/^\ufeff/, '').replace(/\r\n?/g, '\n'));
  const fixed = mapTextblocks(doc, (block) => (block.type.name === 'heading' ? restoreHeadingBreaks(block) : block));
  return fixed.childCount ? fixed : editorSchema.nodes.doc.create(null, editorSchema.nodes.paragraph.create());
}

/** 인용문 안까지 모든 문단·제목을 바꾼다. 내용 없는 인용문(`>`만 있는 줄)은 빈 문단을 넣는다 */
function mapTextblocks(node: PMNode, fn: (block: PMNode) => PMNode): PMNode {
  const kids: PMNode[] = [];
  node.forEach((c) => kids.push(c.isTextblock ? fn(c) : c.isLeaf ? c : mapTextblocks(c, fn)));
  if (node.type.name === 'blockquote' && kids.length === 0) kids.push(editorSchema.nodes.paragraph.create());
  return node.copy(Fragment.from(kids));
}

// 제목 안의 `&#10;`(줄바꿈 글자)을 줄바꿈 노드로
function restoreHeadingBreaks(block: PMNode): PMNode {
  if (!block.textContent.includes('\n')) return block;
  const kids: PMNode[] = [];
  block.forEach((n) => {
    if (!n.isText) return void kids.push(n);
    n.text!.split('\n').forEach((part, i) => {
      if (i > 0) kids.push(editorSchema.nodes.hardBreak.create());
      if (part) kids.push(editorSchema.text(part, n.marks));
    });
  });
  return block.copy(Fragment.from(kids));
}

type Item = { ch: string; marks: readonly Mark[]; enc: boolean; nothing?: boolean } | { node: PMNode };
const EMPHASIS = new Set(['bold', 'italic']);
const LINE_START_SYNTAX = /^[#*\-_+>=~`|]$/;

/**
 * 한 문단(제목) 안의 글자들을 마크다운으로 적기 전에 손본다.
 * - 줄바꿈 노드의 굵게·기울임은 뗀다(보이지 않는 표시라 의미 없고, 기호 위치만 꼬인다)
 * - 줄 가운데에서 굵게·기울임 범위 양끝의 공백은 범위 밖으로 뺀다 (글자는 그대로)
 * - 엔티티로 적어야 할 글자에 표시를 단다 (맨 위 설명)
 */
function prepareInline(block: PMNode): PMNode {
  const items: Item[] = [];
  block.forEach((n) => {
    if (n.isText) for (const ch of n.text!) items.push({ ch, marks: n.marks, enc: RESERVED.test(ch) });
    // 보이지 않거나 글자가 아닌 것의 굵게·기울임은 뗀다
    else items.push({ node: n.mark([]) });
  });
  const isChar = (it: Item | undefined): it is Extract<Item, { ch: string }> => !!it && 'ch' in it;
  const isNote = (it: Item | undefined) => !!it && 'node' in it && it.node.type.name === 'note';
  const emph = (it: Item | undefined) => (isChar(it) ? it.marks.filter((m) => EMPHASIS.has(m.type.name)) : []);
  const has = (it: Item | undefined, name: string) => emph(it).some((m) => m.type.name === name);
  const linkOf = (it: Item | undefined) => (isChar(it) ? (it.marks.find((m) => m.type.name === 'docLink')?.attrs.id as string | undefined) : undefined);
  /** 이 자리에서 링크가 열리거나 닫힌다. 굵게·기울임은 모두 닫혔다가 다시 열린다 */
  const linkEdge = (k: number) => linkOf(items[k - 1]) !== linkOf(items[k]);
  const isSpaceCh = (it: Item | undefined) => isChar(it) && /^[ \t]$/.test(it.ch);

  // 1) 줄 앞뒤 공백, 줄 첫 글자, 제목 끝 # (줄 = 문단 처음·줄바꿈 사이)
  for (let start = 0; start < items.length; ) {
    let end = start;
    while (end < items.length && (isChar(items[end]) || isNote(items[end]))) end++;
    // [start, end)가 한 줄
    for (let i = start; i < end && isSpaceCh(items[i]); i++) (items[i] as { enc: boolean }).enc = true;
    for (let i = end - 1; i >= start && isSpaceCh(items[i]); i--) (items[i] as { enc: boolean }).enc = true;
    const first = items[start];
    if (start < end && isChar(first) && LINE_START_SYNTAX.test(first.ch)) first.enc = true;
    // `1.`·`1)`로 시작하면 번호 목록 표시로 보고 바꿔 적으므로(탭→공백) 점·괄호를 엔티티로
    let d = start;
    const chAt = (i: number) => (items[i] as { ch?: string }).ch ?? '';
    while (d < end && /^[0-9]$/.test(chAt(d))) d++;
    if (d > start && d < end && /^[.)]$/.test(chAt(d))) (items[d] as { enc: boolean }).enc = true;
    start = end + 1;
  }
  // `^` 바로 뒤가 링크·인용의 `[`면 각주로 읽힌다
  items.forEach((it, i) => {
    if (isChar(it) && it.ch === '^' && (isNote(items[i + 1]) || (linkEdge(i + 1) && linkOf(items[i + 1])))) it.enc = true;
    if (isChar(it) && it.ch === '(' && isNote(items[i - 1])) it.enc = true;
  });
  const lastItem = items[items.length - 1];
  if (block.type.name === 'heading' && isChar(lastItem) && lastItem.ch === '#') lastItem.enc = true;
  // NBSP 한 글자 문단은 빈 문단 표시와 구별되게
  if (items.length === 1 && isChar(lastItem) && lastItem.ch === EMPTY_PARAGRAPH) lastItem.enc = true;

  // 3) 굵게·기울임이 엇갈려 겹치면(가[굵게] 나[굵게+기울임] 다[기울임]) 한 자리에서 닫고 여는 기호가 붙어
  //    `****` 같은 묶음이 되고, 표준의 '3의 배수' 규칙에 걸려 짝이 안 맞는다. 사이에 지워지는 표시를 넣어 떼어 놓는다
  for (let k = items.length - 1; k > 0; k--) {
    if (linkEdge(k)) continue; // 사이에 괄호가 있어 기호가 붙지 않는다
    const left = emph(items[k - 1]);
    const right = emph(items[k]);
    const closing = left.some((m) => !right.some((n) => n.type === m.type));
    const opening = right.some((m) => !left.some((n) => n.type === m.type));
    // 닫으면서 다른 서식이 계속되면, 나중에 연 서식을 닫았다 다시 여느라 기호가 붙을 수 있다. 표시는 굵게·기울임 없이 둬서
    // 그 앞에서 다 닫고 뒤에서 다시 열게 한다 (불필요한 곳에 들어가도 읽을 때 지워질 뿐이다)
    // 링크 안에서는 서식이 이어져도 라이브러리가 늘 다 닫았다 다시 열므로, 서식이 바뀌는 자리마다 떼어 놓는다
    const reopens = linkOf(items[k]) !== undefined && left.length > 0 && right.length > 0 && (closing || opening);
    if (reopens || (closing && (opening || right.length > 0))) {
      const plain = (items[k] as { marks: readonly Mark[] }).marks.filter((m) => !EMPHASIS.has(m.type.name));
      items.splice(k, 0, { ch: NOTHING, marks: plain, enc: false, nothing: true });
    }
  }

  // 4) 굵게·기울임 기호가 표준 규칙대로 열리고 닫히게
  const effLeft = (i: number): number => {
    const it = items[i];
    if (i < 0 || !it) return 32; // 줄 처음
    if (!isChar(it)) return isNote(it) ? 93 /* ] */ : 10; // 줄바꿈 뒤
    return it.enc || it.nothing ? 59 /* ; */ : it.ch.codePointAt(0)!;
  };
  const effRight = (i: number): number => {
    const it = items[i];
    if (!it) return 32;
    if (!isChar(it)) return isNote(it) ? 94 /* ^ */ : 92; // 줄바꿈의 역슬래시
    return it.enc || it.nothing ? 38 /* & */ : it.ch.codePointAt(0)!;
  };
  const sameSet = (a: Mark[], b: Mark[]) => a.length === b.length && a.every((m) => b.some((n) => n.type === m.type));
  for (let pass = 0; pass < 3; pass++) {
    for (let k = 0; k <= items.length; k++) {
      const left = emph(items[k - 1]);
      const right = emph(items[k]);
      if (linkEdge(k)) {
        // 기호 바깥쪽은 괄호이므로 안쪽 글자가 공백만 아니면 된다
        const [l, r] = [items[k - 1], items[k]];
        if (left.length && isWs(effLeft(k - 1)) && isChar(l)) l.enc = true;
        if (right.length && isWs(effRight(k)) && isChar(r)) r.enc = true;
        continue;
      }
      if (sameSet(left, right)) continue;
      const closing = left.some((m) => !right.some((n) => n.type === m.type));
      const opening = right.some((m) => !left.some((n) => n.type === m.type));
      const encLeft = () => isChar(items[k - 1]) && ((items[k - 1] as { enc: boolean }).enc = true);
      const encRight = () => isChar(items[k]) && ((items[k] as { enc: boolean }).enc = true);
      // 같은 자리에서 닫고 여는 기호는 붙어서 하나의 기호 묶음이 되므로 바깥 글자로 판정한다
      const before = effLeft(k - 1);
      const after = effRight(k);
      if (closing) {
        if (isWs(before)) encLeft();
        else if (isPunct(before) && !isWs(after) && !isPunct(after)) encRight();
      }
      if (opening) {
        const b = effLeft(k - 1), a = effRight(k);
        if (isWs(a)) encRight();
        else if (isPunct(a) && !isWs(b) && !isPunct(b)) encLeft();
      }
    }
  }

  // 다시 노드로: 표시 달린 글자는 표시 글자열로 바꾸고, 같은 서식끼리 묶는다
  const kids: PMNode[] = [];
  let buf = '';
  let bufMarks: readonly Mark[] | null = null;
  const flushBuf = () => {
    if (buf) kids.push(editorSchema.text(buf, bufMarks!));
    buf = '';
    bufMarks = null;
  };
  for (const it of items) {
    if (!isChar(it)) {
      flushBuf();
      kids.push(it.node);
      continue;
    }
    if (bufMarks && !Mark.sameSet(bufMarks, it.marks)) flushBuf();
    bufMarks = it.marks;
    buf += it.nothing ? NOTHING : it.enc ? encodeChar(it.ch) : it.ch;
  }
  flushBuf();
  return block.copy(Fragment.from(kids));
}

export function docToMarkdown(doc: PMNode): string {
  // 빈 문서는 빈 파일로
  if (doc.childCount === 1 && doc.firstChild!.type.name === 'paragraph' && doc.firstChild!.childCount === 0) return '';
  return decodeMarks(serializer.serialize(mapTextblocks(doc, (block) => (block.childCount > 0 ? prepareInline(block) : block)))) + '\n';
}

/** 화면 에디터의 JSON(editor.getJSON())을 바로 마크다운으로 */
export function jsonToMarkdown(json: unknown): string {
  return docToMarkdown(editorSchema.nodeFromJSON(json));
}

export function markdownToJson(markdown: string): Record<string, unknown> {
  return markdownToDoc(markdown).toJSON();
}
