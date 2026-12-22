// 두 글의 차이 (스냅샷 → 지금 글). 문단을 먼저 맞추고, 바뀐 문단은 낱말로 견준다.
import type { Node as PMNode } from '@tiptap/pm/model';

export interface DiffPart {
  op: 'same' | 'add' | 'del';
  text: string;
}
/** 문단 하나. 바뀌지 않은 문단은 same 조각 하나 */
export type DiffBlock = DiffPart[];

/** 이보다 많이 다르면 하나씩 맞추지 않고 통째로 바뀐 것으로 본다 (시간·메모리 한도) */
const MAX_EDITS = 1000;

/** Myers 비교. 같은 것은 같은 것끼리 순서대로 맞춘다 */
function diff(a: string[], b: string[]): DiffPart[] {
  let head = 0;
  while (head < a.length && head < b.length && a[head] === b[head]) head++;
  let tail = 0;
  while (tail < a.length - head && tail < b.length - head && a[a.length - 1 - tail] === b[b.length - 1 - tail]) tail++;
  const x = a.slice(head, a.length - tail);
  const y = b.slice(head, b.length - tail);
  const mk = (op: DiffPart['op']) => (text: string): DiffPart => ({ op, text });
  return [...a.slice(0, head).map(mk('same')), ...(middle(x, y) ?? [...x.map(mk('del')), ...y.map(mk('add'))]), ...a.slice(a.length - tail).map(mk('same'))];
}

function middle(a: string[], b: string[]): DiffPart[] | null {
  const max = Math.min(MAX_EDITS, a.length + b.length);
  const trace: Map<number, number>[] = [];
  let v = new Map([[1, 0]]);
  for (let d = 0; d <= max; d++) {
    trace.push(v);
    const next = new Map(v);
    for (let k = -d; k <= d; k += 2) {
      let x = k === -d || (k !== d && (v.get(k - 1) ?? -1) < (v.get(k + 1) ?? -1)) ? v.get(k + 1)! : v.get(k - 1)! + 1;
      while (x < a.length && x - k < b.length && a[x] === b[x - k]) x++;
      next.set(k, x);
      if (x >= a.length && x - k >= b.length) return back(a, b, trace, d);
    }
    v = next;
  }
  return null;
}

function back(a: string[], b: string[], trace: Map<number, number>[], last: number): DiffPart[] {
  const out: DiffPart[] = [];
  let x = a.length;
  let y = b.length;
  for (let d = last; d >= 0; d--) {
    const v = trace[d];
    const k = x - y;
    const down = k === -d || (k !== d && (v.get(k - 1) ?? -1) < (v.get(k + 1) ?? -1));
    const px = d === 0 ? 0 : v.get(down ? k + 1 : k - 1)!;
    const py = d === 0 ? 0 : px - (down ? k + 1 : k - 1);
    while (x > px && y > py) {
      out.push({ op: 'same', text: a[--x] });
      y--;
    }
    if (d === 0) break;
    if (down) out.push({ op: 'add', text: b[--y] });
    else out.push({ op: 'del', text: a[--x] });
  }
  return out.reverse();
}

/** 각주의 출처 ID를 보여 줄 이름으로 */
type RefName = (id: string) => string;
const paragraphs = (doc: PMNode, refName: RefName) => {
  const out: string[] = [];
  doc.descendants((n) => {
    if (n.type.name === 'horizontalRule') out.push('* * *');
    if (!n.isTextblock) return;
    // 각주는 글까지 견준다
    out.push(n.textBetween(0, n.content.size, '\n', (l) => (l.type.name === 'note' ? `[각주: ${[l.attrs.ref && refName(l.attrs.ref), l.attrs.pages, l.attrs.text].filter(Boolean).join(', ')}]` : '\n')));
    return false;
  });
  return out;
};

const words = (s: string) => s.match(/\s+|[^\s]+/g) ?? [];

function joinParts(parts: DiffPart[]): DiffPart[] {
  const out: DiffPart[] = [];
  for (const p of parts) {
    if (out.at(-1)?.op === p.op) out.at(-1)!.text += p.text;
    else out.push({ ...p });
  }
  return out;
}

export function diffDocs(before: PMNode, after: PMNode, refName: RefName = (id) => id): DiffBlock[] {
  const out: DiffBlock[] = [];
  let dels: string[] = [];
  let adds: string[] = [];
  const flush = () => {
    // 잇달아 빠지고 들어온 문단은 순서대로 짝지어 낱말로 견준다
    for (let i = 0; i < Math.max(dels.length, adds.length); i++) {
      if (dels[i] === undefined) out.push([{ op: 'add', text: adds[i] }]);
      else if (adds[i] === undefined) out.push([{ op: 'del', text: dels[i] }]);
      else out.push(joinParts(diff(words(dels[i]), words(adds[i]))));
    }
    dels = [];
    adds = [];
  };
  for (const p of diff(paragraphs(before, refName), paragraphs(after, refName))) {
    if (p.op === 'del') dels.push(p.text);
    else if (p.op === 'add') adds.push(p.text);
    else {
      flush();
      out.push([p]);
    }
  }
  flush();
  return out;
}
