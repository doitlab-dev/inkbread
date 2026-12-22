// project.json 형식 (formatVersion 5)
// 원고 본문은 docs/<문서ID>.md에, 순서와 문서 정보는 여기에만 둔다.
// 형식을 바꿀 땐 formatVersion을 올리고 migrate.ts에 이전 형식을 올리는 단계를 더한다.

export const FORMAT_VERSION = 5;

export type DocKind = 'folder' | 'text';

/** 목표 분량. chars는 공백 포함 글자 수, pages는 200자 원고지 매수 */
export interface Target {
  value: number;
  unit: 'chars' | 'pages';
}

/** 바인더의 한 칸. 순서는 배열 순서 그대로다. */
export interface BinderNode {
  id: string;
  children: BinderNode[];
}

/** 바인더 맨 위 구역. 문서의 구역은 어느 구역 아래에 있는지로 정해진다. */
export const SECTIONS = ['front', 'body', 'back', 'research', 'trash'] as const;
export type Section = (typeof SECTIONS)[number];

export interface DocMeta {
  title: string;
  kind: DocKind;
  synopsis: string;
  /** statuses의 id. 없으면 null */
  status: string | null;
  /** labels의 id. 없으면 null */
  label: string | null;
  keywords: string[];
  notes: string;
  /** 이 문서의 목표 분량. 없으면 null */
  target: Target | null;
  /** 만든 시각 (ISO 8601) */
  created: string;
}

export interface NamedItem {
  id: string;
  name: string;
}

export interface Label extends NamedItem {
  color: string;
}

export interface Collection extends NamedItem {
  docIds: string[];
}

/** 표기 통일: wrong으로 쓴 곳을 right로 */
export interface Term {
  wrong: string;
  right: string;
}

/** 책 정보: 내보낼 때 속표지와 전자책 정보에 들어간다. 모르는 칸은 빈 문자열 */
export interface BookInfo {
  author: string;
  publisher: string;
  isbn: string;
  description: string;
  /** 프로젝트 폴더 안의 표지 그림 파일 이름. 없으면 null */
  cover: string | null;
}

/** 출처 하나. 모르는 칸은 빈 문자열 */
export interface Ref {
  id: string;
  type: 'book' | 'chapter' | 'article' | 'thesis' | 'web';
  /** 여럿이면 세미콜론으로. 서양 이름은 '성, 이름' */
  authors: string;
  translator: string;
  title: string;
  /** 학술지·책·사이트 이름. 학위논문이면 학위(박사학위논문) */
  container: string;
  /** 출판사. 학위논문이면 대학 */
  publisher: string;
  year: string;
  volume: string;
  issue: string;
  pages: string;
  url: string;
  /** 웹 문서를 본 날 */
  accessed: string;
  /** 가져온 곳 (zotero:항목키). 직접 넣었으면 null */
  source: string | null;
}
export const REF_TEXT = ['authors', 'translator', 'title', 'container', 'publisher', 'year', 'volume', 'issue', 'pages', 'url', 'accessed'] as const;
export const emptyRef = (type: Ref['type']): Omit<Ref, 'id'> => ({ type, authors: '', translator: '', title: '', container: '', publisher: '', year: '', volume: '', issue: '', pages: '', url: '', accessed: '', source: null });

export type CiteStyle = 'korean' | 'apa' | 'chicago';

/** 참고문헌: 출처와, 내보낼 때의 인용 양식·목록에 넣을 것 */
export interface References {
  style: CiteStyle;
  /** 인용한 것만, 모두, 넣지 않음 */
  list: 'cited' | 'all' | 'none';
  items: Ref[];
}

/** 표지 파일 이름. 경로 문자가 들어가지 않는 형식만 허용한다 */
export const COVER_PATTERN = /^cover-[a-z0-9]{12}\.(jpg|png)$/;

export interface ProjectFile {
  formatVersion: number;
  /** 프로젝트 고유 ID (최근 목록·백업 구분용) */
  id: string;
  title: string;
  /** 템플릿 ID (blank, novel, webnovel …) */
  template: string;
  created: string;
  statuses: NamedItem[];
  labels: Label[];
  binder: Record<Section, BinderNode[]>;
  docs: Record<string, DocMeta>;
  collections: Collection[];
  /** 북마크한 문서 ID, 순서대로 */
  bookmarks: string[];
  /** 날짜(YYYY-MM-DD)별 쓴 글자 수. 지운 글이 더 많으면 음수 */
  writingHistory: Record<string, number>;
  /** 전체 원고의 목표 분량. 없으면 null */
  target: Target | null;
  /** 오늘 목표 글자 수. 없으면 null */
  sessionTarget: number | null;
  terms: Term[];
  /** 맞춤법 검사에서 맞는 말로 볼 것 (인물·지명 등) */
  words: string[];
  book: BookInfo;
  references: References;
}

/** 문서 ID: 파일 이름으로 쓰므로 경로 문자가 들어가지 않는 형식만 허용한다. */
export const ID_PATTERN = /^[a-z0-9]{12}$/;

export function newId(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(12));
  const abc = 'abcdefghijklmnopqrstuvwxyz0123456789';
  return Array.from(bytes, (b) => abc[b % abc.length]).join('');
}

export const emptyBook = (): BookInfo => ({ author: '', publisher: '', isbn: '', description: '', cover: null });

export const emptyReferences = (): References => ({ style: 'korean', list: 'cited', items: [] });

export function emptyProject(title: string, template: string, now = new Date()): ProjectFile {
  return {
    formatVersion: FORMAT_VERSION,
    id: newId(),
    title,
    template,
    created: now.toISOString(),
    statuses: [
      { id: 'draft', name: '초안' },
      { id: 'revising', name: '수정 중' },
      { id: 'done', name: '완료' },
    ],
    labels: [],
    binder: { front: [], body: [], back: [], research: [], trash: [] },
    docs: {},
    collections: [],
    bookmarks: [],
    writingHistory: {},
    target: null,
    sessionTarget: null,
    terms: [],
    words: [],
    book: emptyBook(),
    references: emptyReferences(),
  };
}

export function newDocMeta(title: string, kind: DocKind, now = new Date()): DocMeta {
  return { title, kind, synopsis: '', status: null, label: null, keywords: [], notes: '', target: null, created: now.toISOString() };
}

// ---- 검증: 손상된 파일을 받아들이지 않는다. 문제를 모두 모아서 돌려준다. ----

export class ProjectFormatError extends Error {
  constructor(public problems: string[]) {
    super(`project.json 형식이 맞지 않습니다:\n- ${problems.join('\n- ')}`);
    this.name = 'ProjectFormatError';
  }
}

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const isStr = (v: unknown): v is string => typeof v === 'string';
const isStrArr = (v: unknown): v is string[] => Array.isArray(v) && v.every(isStr);
const isCount = (v: unknown) => typeof v === 'number' && Number.isInteger(v) && v >= 0;
const isNullableCount = (v: unknown) => v === null || isCount(v);
const isNullableTarget = (v: unknown) => v === null || (isObj(v) && isCount(v.value) && v.value !== 0 && (v.unit === 'chars' || v.unit === 'pages'));
// docs는 JSON에서 온 일반 객체라 'toString' 같은 상속 이름이 `in`에 걸린다. 자기 키만 본다
const has = (o: object, k: string) => Object.hasOwn(o, k);
/** 바인더가 이보다 깊으면 손상으로 본다 (재귀 호출 넘침 방지) */
const MAX_DEPTH = 64;

export function validateProject(raw: unknown): ProjectFile {
  const p: string[] = [];
  if (!isObj(raw)) throw new ProjectFormatError(['최상위가 객체가 아닙니다']);

  if (raw.formatVersion !== FORMAT_VERSION) p.push(`formatVersion이 ${FORMAT_VERSION}이 아닙니다`);
  for (const k of ['id', 'title', 'template', 'created'] as const) if (!isStr(raw[k])) p.push(`${k}가 문자열이 아닙니다`);
  if (isStr(raw.id) && !ID_PATTERN.test(raw.id)) p.push('프로젝트 id 형식이 잘못됐습니다');

  const named = (key: string, extra?: (item: Record<string, unknown>) => boolean) => {
    const v = raw[key];
    if (!Array.isArray(v) || !v.every((i) => isObj(i) && isStr(i.id) && isStr(i.name) && (!extra || extra(i)))) p.push(`${key} 목록이 잘못됐습니다`);
  };
  named('statuses');
  named('labels', (i) => isStr(i.color));
  named('collections', (i) => isStrArr(i.docIds));

  const docs = raw.docs;
  if (!isObj(docs)) p.push('docs가 객체가 아닙니다');
  else {
    for (const [id, d] of Object.entries(docs)) {
      const ok =
        ID_PATTERN.test(id) &&
        isObj(d) &&
        isStr(d.title) &&
        (d.kind === 'folder' || d.kind === 'text') &&
        isStr(d.synopsis) &&
        (d.status === null || isStr(d.status)) &&
        (d.label === null || isStr(d.label)) &&
        isStrArr(d.keywords) &&
        isStr(d.notes) &&
        isNullableTarget(d.target) &&
        isStr(d.created);
      if (!ok) p.push(`문서 ${id} 정보가 잘못됐습니다`);
    }
  }

  // 바인더: 모든 노드는 docs에 있어야 하고, 한 문서는 바인더에 한 번만 나온다
  const seen = new Set<string>();
  const walk = (nodes: unknown, where: string, depth = 0) => {
    if (depth > MAX_DEPTH) return p.push(`binder.${where}가 너무 깊습니다`);
    if (!Array.isArray(nodes)) return p.push(`binder.${where}가 배열이 아닙니다`);
    for (const n of nodes) {
      if (!isObj(n) || !isStr(n.id) || !ID_PATTERN.test(n.id)) {
        p.push(`binder.${where}에 잘못된 칸이 있습니다`);
        continue;
      }
      if (seen.has(n.id)) p.push(`문서 ${n.id}가 바인더에 두 번 나옵니다`);
      seen.add(n.id);
      if (isObj(docs) && !has(docs, n.id)) p.push(`바인더의 문서 ${n.id}가 docs에 없습니다`);
      walk(n.children, where, depth + 1);
    }
  };
  if (!isObj(raw.binder)) p.push('binder가 객체가 아닙니다');
  else for (const s of SECTIONS) walk(raw.binder[s], s);
  if (isObj(docs)) for (const id of Object.keys(docs)) if (!seen.has(id)) p.push(`문서 ${id}가 바인더에 없습니다`);

  if (!isStrArr(raw.bookmarks)) p.push('bookmarks가 잘못됐습니다');
  if (!isStrArr(raw.words) || raw.words.includes('')) p.push('words가 잘못됐습니다');
  if (!Array.isArray(raw.terms) || !raw.terms.every((t) => isObj(t) && isStr(t.wrong) && t.wrong !== '' && isStr(t.right) && t.right !== '' && t.right !== t.wrong)) p.push('terms가 잘못됐습니다');
  if (!isObj(raw.writingHistory) || !Object.values(raw.writingHistory).every(Number.isInteger)) p.push('writingHistory가 잘못됐습니다');
  const b = raw.book;
  if (!isObj(b) || ![b.author, b.publisher, b.isbn, b.description].every(isStr) || !(b.cover === null || (isStr(b.cover) && COVER_PATTERN.test(b.cover)))) p.push('book이 잘못됐습니다');
  const refs = raw.references;
  const refIds = new Set<string>();
  const isRef = (r: unknown) =>
    isObj(r) && isStr(r.id) && ID_PATTERN.test(r.id) && !refIds.has(r.id) && !!refIds.add(r.id) && ['book', 'chapter', 'article', 'thesis', 'web'].includes(r.type as string) && REF_TEXT.every((k) => isStr(r[k])) && r.title !== '' && (r.source === null || isStr(r.source));
  if (!isObj(refs) || !['korean', 'apa', 'chicago'].includes(refs.style as string) || !['cited', 'all', 'none'].includes(refs.list as string) || !Array.isArray(refs.items) || !refs.items.every(isRef)) p.push('references가 잘못됐습니다');
  if (!isNullableTarget(raw.target)) p.push('target이 잘못됐습니다');
  if (!isNullableCount(raw.sessionTarget)) p.push('sessionTarget이 잘못됐습니다');

  if (p.length) throw new ProjectFormatError(p);
  return raw as unknown as ProjectFile;
}
