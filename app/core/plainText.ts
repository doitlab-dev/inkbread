// 연재처(웹 편집기)에 붙여 넣을 평문 만들기. 서식은 빼고 줄바꿈과 문단 간격만 맞춘다.
import type { Node as PMNode } from '@tiptap/pm/model';
import type { NoteAttrs } from './editorSchema.js';
import type { Cited } from './refs.js';

/**
 * minBlank는 문단 사이에 적어도 넣을 빈 줄 수. 작가가 일부러 더 띄운 줄은 그대로 둔다.
 * 글 앞뒤의 빈 줄과 줄 끝 공백은 뺀다. 각주는 1) 표시를 남기고 글 끝에 모은다 (cite가 넣을 글을 정한다).
 */
export function docToPlainText(doc: PMNode, minBlank: 0 | 1, cite?: (note: NoteAttrs) => Cited | null): string {
  const notes: string[] = [];
  const leaf = (n: PMNode) => {
    if (n.type.name !== 'note') return '\n';
    const c = cite?.(n.attrs as NoteAttrs);
    const text = c?.runs.map((r) => r.text).join('').replace(/\n/g, ' ') ?? '';
    if (!c || c.kind === 'inline') return text;
    return `${notes.push(text)})`;
  };
  const paragraphs: string[] = [];
  doc.descendants((node) => {
    if (node.type.name === 'horizontalRule') paragraphs.push('* * *');
    if (!node.isTextblock) return;
    paragraphs.push(node.textBetween(0, node.content.size, '\n', leaf).replace(/[^\S\n]+$/gm, ''));
    return false;
  });
  let out = '';
  let blank = 0; // 앞 문단 뒤로 이어진 빈 문단 수
  for (const text of paragraphs) {
    if (!text.trim()) {
      blank++;
      continue;
    }
    out += out ? '\n'.repeat(1 + Math.max(minBlank, blank)) + text : text;
    blank = 0;
  }
  return notes.length ? `${out}\n\n${notes.map((n, i) => `${i + 1}) ${n}`).join('\n')}` : out;
}
