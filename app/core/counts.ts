// 분량 세기: 글자 수와 200자 원고지(20칸 × 10줄) 줄 수. 화면(쓰는 중)과 메인(전체 원고)이 같이 쓴다.
// 원고지 규칙:
//  - 문단 첫 칸은 비운다. 문단이 바뀌면 줄을 바꾼다. 빈 문단과 장면 구분은 한 줄이다.
//  - 한 글자·문장부호·공백이 한 칸. 숫자와 영문 소문자는 이어지면 한 칸에 두 자.
//  - 줄 첫 칸에 공백은 쓰지 않는다. 줄 첫 칸에 올 수 없는 문장부호는 윗줄 끝 칸에 같이 쓴다(세 개까지).
import type { Node as PMNode } from '@tiptap/pm/model';
import { blockText, NOTE_CHAR } from './blockText.js';
import type { Target } from './schema.js';

const CELLS = 20;
const LINES_PER_PAGE = 10;

export interface Counts {
  withSpaces: number;
  withoutSpaces: number;
  /** 원고지 줄 수. 매수는 toPages로 */
  lines: number;
}

export const ZERO: Counts = { withSpaces: 0, withoutSpaces: 0, lines: 0 };

export const addCounts = (a: Counts, b: Counts): Counts => ({
  withSpaces: a.withSpaces + b.withSpaces,
  withoutSpaces: a.withoutSpaces + b.withoutSpaces,
  lines: a.lines + b.lines,
});

/** 원고지 매수 (한 줄이 0.1매) */
export const toPages = (lines: number) => lines / LINES_PER_PAGE;

/** 목표 대비 진행률(%). 내림이라 100은 다 채웠을 때만 나온다. 매수는 소수 오차가 없게 줄 수로 센다 (한 줄 = 1매의 10%) */
export const progress = (c: Counts, target: Target) => Math.floor((target.unit === 'pages' ? c.lines * LINES_PER_PAGE : c.withSpaces * 100) / target.value);

const HALF = /^[a-z0-9]$/;
const NOT_AT_START = /[.,!?…:;)\]}>。、，．！？：；）］｝」』〉》】〕〗〙”’·~]/;
/** 윗줄 끝 칸에 같이 쓸 수 있는 문장부호 수 ('……”'까지) */
const MAX_HANG = 3;

// 보이는 한 글자가 코드 여러 개인 글자(이모지·옛한글·결합 부호)가 있을 때만 느린 Segmenter로 나눈다
const COMBINED = /[\p{M}\p{Extended_Pictographic}\p{Regional_Indicator}\u1100-\u11ff\ua960-\ua97f\ud7b0-\ud7ff\u200d]/u;
const segmenter = new Intl.Segmenter('ko', { granularity: 'grapheme' });
const letters = (text: string): Iterable<string> => (COMBINED.test(text) ? Array.from(segmenter.segment(text), (s) => s.segment) : text);

/** 문단 하나가 차지하는 줄 수. text 안의 \n은 문단 안 줄바꿈(첫 칸을 비우지 않음) */
export function paragraphLines(text: string): number {
  let lines = 0;
  text
    .normalize('NFC')
    .split('\n')
    .forEach((part, i) => {
      lines++;
      let used = i === 0 ? 1 : 0; // 지금 줄에서 쓴 칸
      let half = false; // 앞 칸에 숫자·소문자가 한 자만 들어 있음
      let hang = 0; // 지금 줄 끝 칸에 같이 쓴 문장부호 수
      for (const ch of letters(part)) {
        if (used === 0 && /\s/.test(ch)) continue;
        if (HALF.test(ch) && half) {
          half = false;
          continue;
        }
        if (used === CELLS) {
          if (/\s/.test(ch) || (NOT_AT_START.test(ch) && hang++ < MAX_HANG)) {
            half = false;
            continue;
          }
          lines++;
          used = 0;
          hang = 0;
        }
        used++;
        half = HALF.test(ch);
      }
    });
  return lines;
}

// ProseMirror 노드는 바뀌면 새로 만들어지므로, 문단별 결과를 기억해 두면 쓰는 중에는 고친 문단만 다시 센다
const cache = new WeakMap<PMNode, Counts>();

function countBlock(block: PMNode): Counts {
  const hit = cache.get(block);
  if (hit) return hit;
  if (!block.isTextblock && !block.isLeaf) {
    // 인용문: 안의 문단을 하나씩 센다
    let sum = ZERO;
    block.forEach((child) => (sum = addCounts(sum, countBlock(child))));
    cache.set(block, sum);
    return sum;
  }
  // 각주 표시는 분량에 넣지 않는다
  const text = blockText(block).replaceAll(NOTE_CHAR, '');
  const c: Counts = {
    withSpaces: text.replace(/\n/g, '').length,
    withoutSpaces: text.replace(/\s/g, '').length,
    lines: paragraphLines(text),
  };
  cache.set(block, c);
  return c;
}

export function countDoc(doc: PMNode): Counts {
  let sum = ZERO;
  let lines = 0; // 마지막으로 글(또는 장면 구분)이 있는 문단까지의 줄 수
  doc.forEach((block) => {
    const c = countBlock(block);
    sum = addCounts(sum, c);
    if (c.withoutSpaces > 0 || block.isLeaf) lines = sum.lines;
  });
  // 글 끝에 남은 빈 문단(커서만 있는 줄)은 세지 않는다. 빈 문단뿐인 문서는 0매
  return { ...sum, lines };
}
