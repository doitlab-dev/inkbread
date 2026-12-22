// 템플릿 10종 (SPEC 3장). 엔진은 하나이고, 템플릿마다 다른 것은 여기 적은 초기 뼈대·상태·라벨 이름뿐이다.
// 화면(고르기)과 메인(만들기)이 같이 쓴다.
import { newDocMeta, newId, type BinderNode, type DocKind, type NamedItem, type ProjectFile, type Section } from './schema.js';

/** 이름만 적으면 글 문서, 아래 문서를 적으면 폴더. 빈 폴더는 [이름, []] */
type Entry = string | [name: string, children: Entry[]];

export interface Template {
  id: string;
  name: string;
  description: string;
  binder: Partial<Record<Exclude<Section, 'trash'>, Entry[]>>;
  /** 없으면 초안·수정 중·완료 */
  statuses?: NamedItem[];
  labels?: [name: string, color: string][];
}

// 비축분은 이 ID로 센다 (episodes.ts). 이름은 작가가 바꿔도 된다
const SERIAL = (done: string): NamedItem[] => [
  { id: 'draft', name: '초안' },
  { id: 'revising', name: '수정 중' },
  { id: 'done', name: done },
  { id: 'published', name: '연재됨' },
];

const POV: Template['labels'] = [
  ['주인공 시점', '#3f6f86'],
  ['상대 시점', '#b4533c'],
];

export const TEMPLATES: Template[] = [
  {
    id: 'novel',
    name: '장편 소설',
    description: '앞부분·부·장·뒷부분과 인물·세계관 폴더',
    binder: {
      front: ['헌사', '프롤로그'],
      body: [
        ['1부', [['1장', ['1절', '2절']], ['2장', ['1절']]]],
        ['2부', [['3장', ['1절']]]],
      ],
      back: ['에필로그', '작가의 말'],
      research: [['인물', ['주인공']], ['세계관', ['배경']], ['참고자료', []]],
    },
    labels: POV,
  },
  {
    id: 'webnovel',
    name: '웹소설',
    description: '권과 회차(자동 번호), 설정집, 비축분',
    binder: { body: [['1권', ['제목 없음', '제목 없음', '제목 없음']]], research: [['설정집', ['주인공', '세계관', '용어']], ['줄거리', ['전체 줄거리']]] },
    statuses: SERIAL('완료'),
    labels: POV,
  },
  {
    id: 'nonfiction',
    name: '논픽션',
    description: '에세이·자기계발. 출판기획서와 목차, 장과 꼭지',
    binder: {
      front: ['머리말'],
      body: [['1장', ['첫째 꼭지', '둘째 꼭지']], ['2장', ['첫째 꼭지']]],
      back: ['맺음말'],
      research: ['출판기획서', '목차 구상', ['참고자료', ['인용 출처']]],
    },
  },
  { id: 'blank', name: '빈 프로젝트', description: '빈 문서 하나로 시작', binder: { body: ['제목 없음'] } },
  { id: 'short', name: '단편 소설', description: '본문 하나와 인물·자료 폴더', binder: { body: ['본문'], research: [['인물', ['주인공']], ['자료', []]] }, labels: POV },
  { id: 'poetry', name: '시집', description: '부와 시', binder: { front: ['시인의 말'], body: [['1부', ['첫 번째 시', '두 번째 시']], ['2부', ['첫 번째 시']]], research: ['시작 메모'] } },
  {
    id: 'lecture',
    name: '강의안·교재',
    description: '차시와 항목, 참고자료',
    binder: { front: ['강의 소개'], body: [['1차시', ['학습 목표', '내용', '정리']], ['2차시', ['학습 목표', '내용', '정리']]], research: [['참고자료', []]] },
  },
  {
    id: 'screenplay',
    name: '시나리오·드라마 대본',
    description: '회와 씬(S# 자동 번호), 대사·지문 자동 서식',
    binder: { body: [['1회', ['제목 없음', '제목 없음', '제목 없음']]], research: ['기획 의도', '줄거리', ['인물', ['주인공']], ['장소', []]] },
  },
  {
    id: 'webtoon',
    name: '웹툰 스토리·콘티',
    description: '화와 컷',
    binder: { body: [['1화', ['컷 1', '컷 2', '컷 3']]], research: ['줄거리', ['인물', ['주인공']], ['배경', []]] },
    statuses: SERIAL('콘티 완료'),
  },
  {
    id: 'thesis',
    name: '논문',
    description: '서론·이론·방법·결과·결론, 참고문헌',
    binder: {
      front: ['초록'],
      body: [
        ['서론', ['연구 배경', '연구 목적']],
        ['이론적 배경', ['선행 연구']],
        ['연구 방법', ['연구 대상', '분석 방법']],
        ['연구 결과', ['분석 결과']],
        ['결론', ['요약', '한계와 제언']],
      ],
      back: ['참고문헌', '부록'],
      research: [['선행 연구 자료', []]],
    },
  },
];

export const DEFAULT_TEMPLATE = 'novel';

/** 쓰던 프로젝트의 템플릿을 바꾼다. 문서와 뼈대는 그대로 두고, 새 템플릿이 쓰는 상태(연재됨 등)가 없으면 더한다 */
export function switchTemplate(data: ProjectFile, template: Template): void {
  data.template = template.id;
  for (const s of template.statuses ?? []) if (!data.statuses.some((x) => x.id === s.id)) data.statuses.push({ ...s });
}

/** 빈 프로젝트 정보에 템플릿의 뼈대와 이름을 채운다 */
export function applyTemplate(data: ProjectFile, template: Template): void {
  const created = new Date(data.created);
  const add = (entry: Entry): BinderNode => {
    const [title, children, kind]: [string, Entry[], DocKind] = typeof entry === 'string' ? [entry, [], 'text'] : [entry[0], entry[1], 'folder'];
    const id = newId();
    data.docs[id] = newDocMeta(title, kind, created);
    return { id, children: children.map(add) };
  };
  for (const [section, entries] of Object.entries(template.binder)) data.binder[section as Section] = entries.map(add);
  if (template.statuses) data.statuses = structuredClone(template.statuses);
  if (template.labels) data.labels = template.labels.map(([name, color]) => ({ id: newId(), name, color }));
}
