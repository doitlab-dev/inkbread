// 교정 도구: 한 문서에서 고칠 만한 곳을 찾는다. 찾아 주기만 하고 본문은 고치지 않는다.
// 맞춤법(사전)만 바깥에서 틀린 낱말을 받아 오고, 나머지는 여기서 규칙으로 찾는다.
import type { Node as PMNode } from '@tiptap/pm/model';
import { blockText, NOTE_CHAR, textIn } from './blockText.js';
import { findInDoc } from './findText.js';
import type { Term } from './schema.js';

export const PROOF_KINDS = ['spell', 'term', 'punct', 'repeat', 'long'] as const;
export type ProofKind = (typeof PROOF_KINDS)[number];

export interface Issue {
  from: number;
  to: number;
  text: string;
  before: string;
  after: string;
  /** 왜 짚었는지 */
  note: string;
  /** 이렇게 바꾸면 됨. 없으면 작가가 고친다 */
  fix?: string;
}

/** 이보다 긴 문장을 짚는다 (공백 포함) */
export const LONG_SENTENCE = 100;
/** 이 글자 수 안에 같은 말이 세 번 나오면 짚는다 */
const REPEAT_WINDOW = 200;

interface Block {
  /** 첫 글자의 문서 위치 */
  start: number;
  text: string;
}

function blocksOf(doc: PMNode): Block[] {
  const out: Block[] = [];
  doc.descendants((node, pos) => {
    if (!node.isTextblock) return;
    // 줄바꿈 노드도 한 자리라서 글자 위치가 그대로 문서 위치가 된다
    out.push({ start: pos + 1, text: blockText(node) });
    return false;
  });
  return out;
}

const issue = (b: Block, i: number, end: number, note: string, fix?: string): Issue => ({
  from: b.start + i,
  to: b.start + end,
  text: b.text.slice(i, end),
  before: b.text.slice(Math.max(0, i - 12), i).replace(/\n/g, ' '),
  after: b.text.slice(end, end + 40).replace(/\n/g, ' '),
  note,
  ...(fix === undefined ? {} : { fix }),
});

export interface Word {
  from: number;
  to: number;
  text: string;
}

/** 맞춤법을 볼 낱말. 숫자·영문·낱자(ㅋㅋ)에 붙은 글자는 낱말이 온전하지 않아 뺀다 */
export function wordsOf(doc: PMNode): Word[] {
  return blocksOf(doc).flatMap((b) => Array.from(b.text.matchAll(/(?<![\p{L}\p{N}])[가-힣]+(?![\p{L}\p{N}])/gu), (m) => ({ from: b.start + m.index, to: b.start + m.index + m[0].length, text: m[0] })));
}

/** 사전에 넣은 말이거나, 그 말에 조사가 붙은 것 (서연 → 서연이가) */
export const isKnown = (word: string, known: string[]) => known.some((k) => word.startsWith(k) && AFTER_NAME.test(word.slice(k.length)));
const AFTER_NAME = new RegExp(
  '^(?:님|씨|들|네)?(?:께서|에게서|한테서|에게|한테|에서|으로|까지|부터|처럼|보다|마저|조차|밖에|이랑|하고|만큼|대로|이나|이든|이가|이는|이를|이의|이도|이와|이만|이에게|은|는|이|가|을|를|의|에|도|로|와|과|랑|만|께|나|든){0,3}' +
    '(?:이?었?다|였다|이었다|입니다|였습니다|이었습니다|이에요|예요|이라고|라고|이라는|라는|이란|란|이라|라|이야|야|아|여|이여|인|일|인지|이었던|였던|이며|며|이고|고|이지만|지만)?$',
);

/** 문장으로 나눈다 (긴 문장 찾기, 소리 내어 읽기). 닫는 따옴표까지 한 문장이다 */
export function sentencesOf(doc: PMNode): Word[] {
  return blocksOf(doc).flatMap((b) =>
    // 말줄임표는 '…다/요/까/죠' 뒤에서만 문장 끝으로 본다 (나는… 정말). 숫자 뒤 마침표(12. 22.)는 끝이 아니다
    Array.from(b.text.matchAll(/[^\n]+?(?:(?:(?<!\d)(?<!\.)\.(?!\.)|[!?。]|(?<=[다요까죠])(?:…|\.{2,}))[.!?…。]*["'”’」』)\]\ufffc]*(?=\s|$)|(?=\n|$))/g), (m) => {
      const lead = m[0].length - m[0].trimStart().length;
      return { from: b.start + m.index + lead, to: b.start + m.index + m[0].trimEnd().length, text: m[0].trim() };
    }).filter((s) => s.text),
  );
}

export type Ellipsis = 'char' | 'dots';

/** 말줄임표를 어떻게 썼는지 센다 (… / ...) */
export function countEllipsis(doc: PMNode): Record<Ellipsis, number> {
  const text = blocksOf(doc).map((b) => b.text).join('\n');
  return { char: text.match(/…+/g)?.length ?? 0, dots: text.match(/\.{3,}/g)?.length ?? 0 };
}

const PAIRS: Record<string, string> = { '“': '”', '‘': '’', '(': ')', '[': ']', '「': '」', '『': '』', '〈': '〉', '《': '》', '【': '】' };
const CLOSERS = new Set(Object.values(PAIRS));

/** ellipsis는 원고 전체에서 더 많이 쓴 쪽 */
export function checkPunct(doc: PMNode, ellipsis: Ellipsis): Issue[] {
  return blocksOf(doc).flatMap((b) => {
    const out: Issue[] = [];
    const open: { ch: string; i: number }[] = [];
    const straight: number[] = [];
    for (let i = 0; i < b.text.length; i++) {
      const ch = b.text[i];
      if (ch === '"') straight.push(i);
      else if (PAIRS[ch]) open.push({ ch, i });
      else if (CLOSERS.has(ch)) {
        const at = open.map((o) => PAIRS[o.ch]).lastIndexOf(ch);
        if (at >= 0) for (const o of open.splice(at).slice(1)) out.push(issue(b, o.i, o.i + 1, '닫는 짝이 없습니다'));
        // ’는 줄임표(’90년대)로도, )와 ]는 번호(1))로도 쓴다
        else if (ch !== '’' && !(ch === ')' && /(^|\s)(\p{N}{1,2}|\p{L})$/u.test(b.text.slice(0, i)))) out.push(issue(b, i, i + 1, '여는 짝이 없습니다'));
      }
    }
    for (const o of open) out.push(issue(b, o.i, o.i + 1, '닫는 짝이 없습니다'));
    if (straight.length % 2) out.push(issue(b, straight.at(-1)!, straight.at(-1)! + 1, '따옴표 짝이 맞지 않습니다'));
    for (const m of b.text.matchAll(ellipsis === 'char' ? /\.{2,}/g : /…+|(?<!\.)\.\.(?!\.)/g)) {
      const n = m[0].length;
      // 점 네 개는 말줄임표 + 마침표
      const fix = ellipsis === 'char' ? (n % 3 === 1 ? '…'.repeat((n - 1) / 3) + '.' : '…'.repeat(Math.max(1, Math.round(n / 3)))) : m[0] === '..' ? '...' : '...'.repeat(n);
      out.push(issue(b, m.index, m.index + m[0].length, ellipsis === 'char' ? '다른 곳에서는 …로 썼습니다' : '다른 곳에서는 ...로 썼습니다', fix));
    }
    return out.sort((x, y) => x.from - y.from);
  });
}

/** 표기 통일: 등록한 틀린 표기를 찾는다 */
export function checkTerms(doc: PMNode, terms: Term[]): Issue[] {
  const blocks = blocksOf(doc);
  const out: Issue[] = [];
  for (const { wrong, right } of terms) {
    const inners = [...right].flatMap((_, i) => (right.startsWith(wrong, i) ? [i] : []));
    for (const m of findInDoc(doc, { query: wrong, matchCase: true })) {
      // 맞는 표기 안에 틀린 표기가 들어 있으면(지우 → 지우개) 이미 맞게 쓴 곳은 뺀다
      const b = blocks.filter((x) => x.start <= m.from).at(-1)!;
      const at = m.from - b.start;
      if (inners.some((i) => at >= i && b.text.startsWith(right, at - i))) continue;
      out.push(issue(b, at, m.to - b.start, `${right}(으)로 쓰기로 했습니다`, right));
    }
  }
  return out.sort((a, b) => a.from - b.from);
}

const JOSA = /(?:에서는|에서도|으로는|에게서|까지|부터|처럼|보다|에서|에게|으로|이나|은|는|이|가|을|를|의|에|도|로|와|과|만)$/;
const COMMON = new Set(['그녀', '그것', '이것', '우리', '자신', '있었다', '없었다', '있다', '없다', '있는', '없는', '했다', '하는', '하고', '않았다', '않는', '것이다', '그리고', '하지만', '그러나', '그런', '이런', '어떤', '같은', '때문']);
const stem = (word: string) => {
  const s = word.replace(JOSA, '');
  return s.length >= 2 ? s : word;
};

/** 가까이에서 되풀이한 말. 한 무리에 한 번만, 처음 나온 곳을 짚는다 */
export function checkRepeats(doc: PMNode): Issue[] {
  const blocks = blocksOf(doc);
  const seen = new Map<string, { b: Block; i: number; end: number; at: number }[]>();
  const out: Issue[] = [];
  let offset = 0; // 문단 사이의 문서 위치는 글자 수와 다르므로 글자 수로 따로 센다
  for (const b of blocks) {
    let last = { word: '', end: 0 };
    for (const m of b.text.matchAll(/[가-힣]+/g)) {
      const end = m.index + m[0].length;
      // 바로 잇달아 쓴 같은 말 (한 글자 반복은 '더 더'처럼 일부러 쓰는 일이 많아 뺀다)
      if (last.word === m[0] && m[0].length >= 2 && b.text.slice(last.end, m.index) === ' ') out.push(issue(b, m.index, end, '같은 말을 잇달아 썼습니다'));
      last = { word: m[0], end };
      const key = stem(m[0]);
      if (key.length < 2 || COMMON.has(key) || COMMON.has(m[0])) continue;
      const list = seen.get(key) ?? [];
      list.push({ b, i: m.index, end, at: offset + m.index });
      seen.set(key, list);
    }
    offset += b.text.length;
  }
  for (const [key, list] of seen) {
    for (let i = 0; i + 2 < list.length; ) {
      if (list[i + 2].at - list[i].at > REPEAT_WINDOW) {
        i++;
        continue;
      }
      let j = i + 2;
      while (j + 1 < list.length && list[j + 1].at - list[j - 1].at <= REPEAT_WINDOW) j++;
      out.push(issue(list[i].b, list[i].i, list[i].end, `'${key}' 가까이에서 ${j - i + 1}번`));
      i = j + 1;
    }
  }
  return out.sort((a, b) => a.from - b.from);
}

export function checkLong(doc: PMNode): Issue[] {
  const length = (s: Word) => s.text.replaceAll(NOTE_CHAR, '').length;
  return sentencesOf(doc)
    .filter((s) => length(s) > LONG_SENTENCE)
    .map((s) => ({ ...s, before: '', after: '', note: `${length(s)}자` }));
}

export function checkSpell(doc: PMNode, wrong: ReadonlySet<string>): Issue[] {
  if (!wrong.size) return [];
  return blocksOf(doc).flatMap((b) => Array.from(b.text.matchAll(/(?<![\p{L}\p{N}])[가-힣]+(?![\p{L}\p{N}])/gu)).filter((m) => wrong.has(m[0])).map((m) => issue(b, m.index, m.index + m[0].length, '사전에 없는 말')));
}

/**
 * 고칠 자리: 앞뒤 글까지 찾았을 때 그대로인 곳. 위치가 밀렸으면 그런 곳이 하나뿐일 때만 돌려준다.
 * 확실하지 않으면 null: 비슷한 다른 문장을 고치지 않는다
 */
export function locateToFix(doc: PMNode, target: Issue): { from: number; to: number } | null {
  const same: Issue[] = [];
  for (const b of blocksOf(doc)) {
    for (let i = b.text.indexOf(target.text); i >= 0; i = b.text.indexOf(target.text, i + 1)) {
      const at = issue(b, i, i + target.text.length, '');
      if (at.before === target.before && at.after === target.after) same.push(at);
    }
  }
  return same.find((s) => s.from === target.from) ?? (same.length === 1 ? same[0] : null);
}

/** 보러 갈 자리 (고칠 때는 locateToFix). 찾은 뒤 글이 조금 바뀌었어도 다시 찾는다: 그대로면 그 자리, 아니면 같은 글 중 가장 가까운 곳 */
export function locateText(doc: PMNode, { from, to, text }: Pick<Issue, 'from' | 'to' | 'text'>): { from: number; to: number } | null {
  if (to <= doc.content.size && textIn(doc, from, to) === text) return { from, to };
  let best: { from: number; to: number } | null = null;
  for (const m of findInDoc(doc, { query: text, matchCase: true })) if (!best || Math.abs(m.from - from) < Math.abs(best.from - from)) best = { from: m.from, to: m.to };
  return best;
}
