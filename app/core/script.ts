// 대본 서식. 원고에는 글자만 두고, 글 모양으로 씬 제목·대사·지문을 가려 화면과 내보내기에서 서식을 입힌다.
//  - 씬 제목: `S#3. 카페 / 낮`처럼 S#으로 시작하는 줄
//  - 대사: `지우[탭]안녕` 또는 `지우: 안녕`
//  - 나머지는 지문
import type { Node as PMNode } from '@tiptap/pm/model';
import { blockText, NOTE_CHAR } from './blockText.js';
import type { ProjectFile } from './schema.js';

export type ScriptLine =
  | { kind: 'scene' }
  | {
      kind: 'speech';
      who: string;
      /** 이름이 끝나는 자리(탭·쌍점)와 말이 시작하는 자리 */
      end: number;
      at: number;
    };

export const isScript = (data: ProjectFile) => data.template === 'screenplay';

const SCENE = /^[^\S\n]*S[^\S\n]*#/i;
/** `장소: 카페`처럼 쌍점을 쓰지만 사람이 아닌 말 */
const NOT_NAME = new Set(
  '장소 시간 때 곳 배경 날짜 제목 주의 참고 비고 등장인물 인물 자막 음악 효과음 음향 소리 소품 의상 조명 카메라 화면 전환 타이틀 기획의도 줄거리 로그라인 회상 몽타주 bgm se cg insert 인서트 cut montage title http https'.split(' '),
);
const MAX_NAME = 30;

/** 쌍점 앞이 사람 이름인가. 괄호(V.O., 놀라며)와 끝의 숫자는 빼고 본다 */
function isName(name: string): boolean {
  const base = name.replace(/\([^()]*\)/g, '').trim();
  if (!/^[가-힣A-Za-z0-9·&, ]{1,12}$/.test(base) || !/[가-힣A-Za-z]/.test(base)) return false;
  if (/\d ?(?:시|분|초|년|월|일|회|화|막|장|부)$/.test(base)) return false;
  return !NOT_NAME.has(base.replace(/[\d ]+$/, '').replace(/ /g, '').toLowerCase());
}

/** 이름과 말은 한 줄에 있어야 한다. 쓸 때마다 모든 문단을 보므로 길이에 비례하는 일만 한다 */
export function scriptLine(text: string): ScriptLine | null {
  if (SCENE.test(text)) return { kind: 'scene' };
  const br = text.indexOf('\n');
  const line = br < 0 ? text : text.slice(0, br);
  const nameOf = (end: number) => line.slice(0, end).replaceAll(NOTE_CHAR, '').trim();
  const speech = (end: number): ScriptLine => {
    let at = end + 1;
    while (at < line.length && /\s/.test(line[at])) at++;
    return { kind: 'speech', who: nameOf(end), end, at };
  };
  const tab = line.slice(0, MAX_NAME * 2).indexOf('\t');
  if (tab >= 0) {
    const name = nameOf(tab);
    return name && name.length <= MAX_NAME && !/[.?!…]/.test(name.replace(/\([^()]*\)/g, '')) ? speech(tab) : null;
  }
  const colon = line.slice(0, MAX_NAME * 2).search(/[:：]/);
  if (colon < 0 || !line.slice(colon + 1).trim() || line[colon + 1] === '/') return null;
  if (/\d/.test(line[colon - 1] ?? '') && /\d/.test(line[colon + 1])) return null; // 3:20 같은 시각
  return isName(nameOf(colon)) ? speech(colon) : null;
}

/** 괄호 지문을 뺀 이름 */
export const speaker = (who: string) => who.replace(/\s*\(.*\)$/, '');

/** 다음 대사의 주인공 후보: 바로 앞 사람 말고 그 앞 사람부터 (둘이 주고받는 일이 많다) */
export function nextSpeakers(doc: PMNode, before: number): string[] {
  const names: string[] = [];
  doc.nodesBetween(0, before, (n, pos) => {
    if (!n.isTextblock) return true;
    const line = pos + n.nodeSize <= before ? scriptLine(blockText(n)) : null;
    if (line?.kind === 'speech') names.push(speaker(line.who));
    return false;
  });
  const recent = [...new Set(names.reverse())].filter(Boolean);
  return recent.length > 1 ? [...recent.slice(1), recent[0]] : recent;
}

/** 이 자리 앞까지 나온 씬 제목 수 */
export function scenesBefore(doc: PMNode, before: number): number {
  let n = 0;
  doc.nodesBetween(0, before, (b, pos) => {
    if (b.type.name === 'paragraph' && pos + b.nodeSize <= before && SCENE.test(blockText(b))) n++;
    return !b.isTextblock;
  });
  return n;
}
