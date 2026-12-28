// 웹소설 회차 번호와 비축분, 대본 씬 번호, 템플릿별 분량 단위. 번호는 저장하지 않고 바인더 순서로 센다: 순서를 바꾸면 따라 바뀐다.
import type { BinderNode, ProjectFile } from './schema.js';

/** 원고 구역의 글 문서마다 몇 화·몇 씬인지. 웹소설은 권이 바뀌어도 이어 세고, 대본은 맨 윗단 폴더(회)마다 새로 센다(폴더 밖의 씬은 저희끼리). 다른 템플릿이면 비어 있다 */
export function episodeNumbers(data: ProjectFile): Map<string, number> {
  const out = new Map<string, number>();
  const script = data.template === 'screenplay';
  if (data.template !== 'webnovel' && !script) return out;
  const walk = (nodes: BinderNode[], count: { n: number }, depth: number) => {
    for (const n of nodes) {
      const isFolder = data.docs[n.id].kind === 'folder';
      if (!isFolder) out.set(n.id, ++count.n);
      walk(n.children, script && depth === 0 && isFolder ? { n: 0 } : count, depth + 1);
    }
  };
  walk(data.binder.body, { n: 0 }, 0);
  return out;
}

/** 비축분(다 썼지만 아직 올리지 않음)과 연재한 회차 수. 웹소설이 아니거나 그 상태를 지웠으면 null */
export function stockOf(data: ProjectFile): { stock: number; published: number } | null {
  if (data.template !== 'webnovel' || !['done', 'published'].every((id) => data.statuses.some((s) => s.id === id))) return null;
  const count = (status: string) => [...episodeNumbers(data).keys()].filter((id) => data.docs[id].status === status).length;
  return { stock: count('done'), published: count('published') };
}

/** 직접 적은 씬 번호 (S#1 같은 템플릿 제목). 순서로 센 번호가 대신한다 */
const OWN_SCENE = /^\s*S\s*#\s*(?:\d+(?:[.-]\d+)?)?\s*[.):]?\s*/i;

/** 화면에 보일 제목: 웹소설 회차·대본 씬이면 앞에 번호를 붙인다. 이름을 안 지었으면 번호만 */
export function docTitle(data: ProjectFile, id: string, episodes: Map<string, number>): string {
  const n = episodes.get(id);
  const { title } = data.docs[id];
  if (!n) return title;
  if (data.template !== 'screenplay') return title === '제목 없음' ? `${n}화` : `${n}화 ${title}`;
  const rest = title.replace(OWN_SCENE, '');
  return rest && rest !== '제목 없음' ? `S#${n} ${rest}` : `S#${n}`;
}

/** 분량을 세는 이름: [맨 윗단 폴더, 글 문서] */
const UNITS: Record<string, [string | null, string]> = { nonfiction: ['장', '꼭지'], poetry: [null, '편'], screenplay: ['회', '씬'], webtoon: ['화', '컷'] };

/** '2회 · 14씬'처럼 템플릿에 맞는 단위로 센 원고 구역의 문서 수. 매수·글자 수로 보는 템플릿이면 null */
export function unitCount(data: ProjectFile): string | null {
  if (!Object.hasOwn(UNITS, data.template)) return null;
  const [top, doc] = UNITS[data.template];
  const texts = (nodes: BinderNode[]): number => nodes.reduce((n, x) => n + (data.docs[x.id].kind === 'text' ? 1 : 0) + texts(x.children), 0);
  const folders = data.binder.body.filter((n) => data.docs[n.id].kind === 'folder').length;
  return [top && folders ? `${folders.toLocaleString()}${top}` : null, `${texts(data.binder.body).toLocaleString()}${doc}`].filter(Boolean).join(' · ');
}

/** 원고 맨 윗단 폴더를 부르는 이름 */
const PARTS: Record<string, string> = { novel: '부', webnovel: '권', nonfiction: '장', poetry: '부', lecture: '차시', screenplay: '회', webtoon: '화' };

/** 원고 끝에 더할 다음 폴더의 이름 ('3권'). 맨 윗단에 폴더를 두지 않는 템플릿이면 null */
export function nextPart(data: ProjectFile): string | null {
  if (!Object.hasOwn(PARTS, data.template)) return null;
  const part = PARTS[data.template];
  const numbers = data.binder.body.filter((n) => data.docs[n.id].kind === 'folder').map((n) => Number(new RegExp(`^\\s*(?:제\\s*)?(\\d+)\\s*${part}(?![가-힣])`).exec(data.docs[n.id].title)?.[1] ?? 0));
  return `${Math.max(0, ...numbers) + 1}${part}`;
}

/** 목표 분량의 처음 단위. 소설만 원고지 매수, 나머지는 글자 수 */
export const defaultUnit = (template: string) => (template === 'novel' || template === 'short' ? 'pages' : 'chars');
