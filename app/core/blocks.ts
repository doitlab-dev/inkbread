// 내보낼 원고의 공통 모양. 파일을 다루지 않아 화면(서식 미리보기)에서도 쓴다. 모으는 것은 book.ts.
import type { NoteAttrs } from './editorSchema.js';
import type { Run } from './refs.js';
import type { BookInfo } from './schema.js';

/** 'br'은 문단 안 줄바꿈, note는 각주 */
export type Inline = Run | 'br' | { note: Run[]; attrs?: NoteAttrs };
export const isRun = (i: Inline): i is Run => i !== 'br' && 'text' in i;

interface Base {
  /** 새 쪽에서 시작 */
  pageBreak: boolean;
  /** 인용문 안이면 몇 겹인지 */
  quote: number;
}
export type Block = Base &
  (
    | {
        kind: 'heading';
        inlines: Inline[];
        /** 0~2: 문서 제목(서식의 headings), 'sub1'·'sub2': 원고 안 제목 */
        style: 0 | 1 | 2 | 'sub1' | 'sub2';
        /** 차례에서의 깊이 1~6 */
        level: number;
      }
    /** inlines가 비면 작가가 띄운 빈 줄 */
    | {
        kind: 'para';
        inlines: Inline[];
        /** 참고문헌 항목: 둘째 줄부터 들여쓴다 */
        hanging?: boolean;
        /** 대본: 씬 제목, 대사 (이름 + 탭 + 말. 말의 왼쪽 끝을 맞춘다) */
        script?: 'scene' | 'speech';
      }
    | { kind: 'scene' }
    | { kind: 'bookTitle' | 'bookAuthor'; text: string }
  );

export interface Book {
  /** 프로젝트 ID */
  id: string;
  title: string;
  info: BookInfo;
  blocks: Block[];
}

export const textOf = (inlines: Inline[]) => inlines.map((i) => (i === 'br' ? ' ' : isRun(i) ? i.text : '')).join('');

/** 새 쪽에서 시작하는 곳마다 나눈다 */
export function partsOf(blocks: Block[]): Block[][] {
  const parts: Block[][] = [];
  for (const b of blocks) {
    if (b.pageBreak || !parts.length) parts.push([]);
    parts.at(-1)!.push(b);
  }
  return parts;
}

/** 글 안의 \n을 줄바꿈으로 */
export const splitLines = (runs: Run[]): Inline[] => runs.flatMap((r) => r.text.split('\n').flatMap((text, i): Inline[] => [...(i ? ['br' as const] : []), ...(text ? [{ ...r, text }] : [])]));
