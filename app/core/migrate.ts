// 이전 형식의 project.json을 지금 형식으로 올린다.
// 형식을 바꿀 때: FORMAT_VERSION을 올리고, STEPS[이전 버전]에 한 단계 올리는 함수를 더하고, 이전 형식 예제 파일로 테스트를 더한다.
import { emptyBook, emptyReferences, FORMAT_VERSION, ProjectFormatError, validateProject, type ProjectFile } from './schema.js';

type Step = (raw: Record<string, unknown>) => Record<string, unknown>;

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);

/** STEPS[n]: 버전 n을 n+1로 올린다. 잘못된 값은 그대로 넘겨 뒤의 검증이 걸러 내게 한다. */
const STEPS: Record<number, Step> = {
  // 목표 분량에 단위가 생김: 글자 수(숫자) → { value, unit }. 전체 원고 목표가 새로 생김
  1: (raw) => ({
    ...raw,
    target: null,
    docs: isObj(raw.docs)
      ? Object.fromEntries(
          Object.entries(raw.docs).map(([id, d]) => [id, isObj(d) && typeof d.target === 'number' ? { ...d, target: d.target === 0 ? null : { value: d.target, unit: 'chars' } } : d]),
        )
      : raw.docs,
  }),
  // 교정 도구: 표기 통일 사전과 맞춤법 예외 낱말이 새로 생김
  2: (raw) => ({ ...raw, terms: [], words: [] }),
  // 내보내기: 책 정보가 새로 생김
  3: (raw) => ({ ...raw, book: emptyBook() }),
  // 각주·참고문헌: 출처 목록이 새로 생김. 본문에도 각주 문법(^[글], [@출처])이 생겨, 옛 앱이 글자로 읽고 저장하지 않게 형식을 올린다
  4: (raw) => ({ ...raw, references: emptyReferences() }),
};

export class NewerFormatError extends Error {
  constructor(public version: number) {
    super(`이 프로젝트는 더 새 버전의 InkBread로 저장됐습니다 (형식 ${version}). 앱을 업데이트한 뒤 여세요.`);
    this.name = 'NewerFormatError';
  }
}

/** 읽은 JSON을 지금 형식으로 올리고 검증한다. migrated가 true면 저장 전에 원본을 남겨 둬야 한다. */
export function migrate(raw: unknown): { project: ProjectFile; migrated: boolean; from: number } {
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) throw new ProjectFormatError(['최상위가 객체가 아닙니다']);
  let data = raw as Record<string, unknown>;
  const from = data.formatVersion;
  if (typeof from !== 'number' || !Number.isInteger(from) || from < 1) throw new ProjectFormatError(['formatVersion이 없습니다']);
  if (from > FORMAT_VERSION) throw new NewerFormatError(from);
  for (let v = from; v < FORMAT_VERSION; v++) {
    const step = STEPS[v];
    if (!step) throw new ProjectFormatError([`형식 ${v}을 올리는 단계가 없습니다`]);
    data = { ...step(data), formatVersion: v + 1 };
  }
  return { project: validateProject(data), migrated: from !== FORMAT_VERSION, from };
}
