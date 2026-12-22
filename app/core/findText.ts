// 한 문서 안에서 찾기·바꾸기. 화면(찾은 자리로 가기)과 메인(프로젝트 전체)이 같이 쓴다.
// 마크다운 파일이 아니라 원고 문서에서 찾는다: 굵게가 끼어 있어도(`안**녕**`) 보이는 글자대로 찾고, 기호는 찾지 않는다.
import type { Mark, Node as PMNode } from '@tiptap/pm/model';
import { Transform } from '@tiptap/pm/transform';
import { blockText, NOTE_CHAR } from './blockText.js';

export interface FindOptions {
  query: string;
  matchCase: boolean;
}

export interface Match {
  from: number;
  to: number;
  /** 앞뒤 글 (목록 표시용) */
  before: string;
  text: string;
  after: string;
}

const BEFORE = 12;
const AFTER = 40;
const escape = (s: string) => s.replace(/[\\^$.*+?()[\]{}|/]/g, '\\$&');
// 이모지 가운데에서 잘린 반쪽 글자는 뺀다
const clean = (s: string) => s.replace(/^[\udc00-\udfff]|[\ud800-\udbff]$/g, '').replaceAll(NOTE_CHAR, '').replace(/\n/g, ' ');

function pattern({ query, matchCase }: FindOptions): RegExp {
  // 맥에서 온 글은 자모가 풀려 있을 수 있어(NFD) 글자마다 두 가지로 찾는다
  const letters = Array.from(query.normalize('NFC'), (c) => (c === c.normalize('NFD') ? escape(c) : `(?:${c}|${c.normalize('NFD')})`));
  // 뒤에 받침·결합 부호가 이어지면(가 → 각) 다른 글자다
  return new RegExp(`${letters.join('')}(?![\\p{M}\\u1160-\\u11ff\\u200d\\u{1f3fb}-\\u{1f3ff}])`, matchCase ? 'gu' : 'giu');
}

/** 문서에서 찾은 자리를 앞에서부터. 문단을 넘어가는 글은 찾지 않는다 */
export function findInDoc(doc: PMNode, options: FindOptions): Match[] {
  // 각주 자리 글자를 찾아 바꾸면 각주가 지워진다
  if (!options.query || /[\r\n\ufffc]/.test(options.query)) return [];
  const re = pattern(options);
  const out: Match[] = [];
  doc.descendants((block, pos) => {
    if (!block.isTextblock) return;
    // 줄바꿈 노드도 한 자리라서 글자 위치가 그대로 문서 위치가 된다
    const text = blockText(block);
    for (const m of text.matchAll(re)) {
      const end = m.index + m[0].length;
      out.push({
        from: pos + 1 + m.index,
        to: pos + 1 + end,
        before: clean(text.slice(Math.max(0, m.index - BEFORE), m.index)),
        text: m[0],
        after: clean(text.slice(end, end + AFTER)),
      });
    }
    return false;
  });
  return out;
}

/** 바꾼 글에 줄 서식: 첫 글자를 따르되, 문서 링크는 바뀌는 글 전체에 걸려 있을 때만 */
export function marksFor(doc: PMNode, from: number, to: number): readonly Mark[] {
  let marks = doc.nodeAt(from)!.marks;
  doc.nodesBetween(from, to, (n) => {
    if (n.isText) marks = marks.filter((k) => k.type.name !== 'docLink' || k.isInSet(n.marks));
  });
  return marks;
}

/** 찾은 곳을 모두 바꾼다. 바꾼 글은 원래 첫 글자의 서식(굵게·기울임)을 따르고, 문서 링크는 찾은 글 전체에 걸려 있을 때만 남긴다 */
export function replaceInDoc(doc: PMNode, options: FindOptions, replacement: string): { doc: PMNode; count: number } {
  const matches = findInDoc(doc, options).filter((m) => m.text !== replacement);
  const tr = new Transform(doc);
  // 뒤에서부터 바꿔야 앞의 위치가 밀리지 않는다
  for (const m of [...matches].reverse()) {
    if (replacement) tr.replaceWith(m.from, m.to, doc.type.schema.text(replacement, marksFor(doc, m.from, m.to)));
    else tr.delete(m.from, m.to);
  }
  return { doc: tr.doc, count: matches.length };
}
