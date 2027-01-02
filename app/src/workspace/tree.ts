// 바인더 트리 계산 (화면 쪽). 실제 변경은 메인이 하고, 여기서는 어디로 옮길지만 정한다.
import type { BinderNode, ProjectFile, Section } from '../../core/schema';
import { docTitle, episodeNumbers } from '../../core/episodes';
import type { MoveTarget } from '../../core/binder';
import type { NewDocWhere } from '../../electron/api';

export { docTitle };

export const SECTION_LABEL: Record<Section, string> = {
  front: '앞부분',
  body: '원고',
  back: '뒷부분',
  research: '자료',
  trash: '휴지통',
};

export interface Loc {
  section: Section;
  parentId: string | null;
  siblings: BinderNode[];
  index: number;
  node: BinderNode;
}

export function findLoc(data: ProjectFile, id: string): Loc | null {
  const walk = (nodes: BinderNode[], section: Section, parentId: string | null): Loc | null => {
    for (let i = 0; i < nodes.length; i++) {
      if (nodes[i].id === id) return { section, parentId, siblings: nodes, index: i, node: nodes[i] };
      const found = walk(nodes[i].children, section, nodes[i].id);
      if (found) return found;
    }
    return null;
  };
  for (const s of Object.keys(data.binder) as Section[]) {
    const found = walk(data.binder[s], s, null);
    if (found) return found;
  }
  return null;
}

/** 그 문서와 아래의 모든 문서 */
export const subtree = (node: BinderNode): string[] => [node.id, ...node.children.flatMap(subtree)];

const contains = (node: BinderNode, id: string): boolean => node.id === id || node.children.some((c) => contains(c, id));

export type DropPos = 'before' | 'inside' | 'after';

/** 끌어온 문서를 다른 문서의 위·안·아래에 놓을 때 옮길 곳. 놓을 수 없으면 null */
export function dropTarget(data: ProjectFile, dragId: string, overId: string, pos: DropPos): MoveTarget | null {
  const drag = findLoc(data, dragId);
  const over = findLoc(data, overId);
  if (!drag || !over || contains(drag.node, overId)) return null;
  if (pos === 'inside') return { parentId: overId };
  let index = over.index + (pos === 'after' ? 1 : 0);
  // 같은 줄에서 뒤로 옮기면, 빼낸 뒤에는 한 칸씩 앞당겨진다
  if (drag.siblings === over.siblings && drag.index < index) index--;
  if (drag.siblings === over.siblings && drag.index === index) return null;
  return over.parentId ? { parentId: over.parentId, index } : { section: over.section, index };
}

/** 새 문서를 넣을 곳: 폴더를 골랐으면 그 안 끝, 문서를 골랐으면 바로 뒤, 휴지통이거나 없으면 원고 끝 */
export function newDocPlace(data: ProjectFile, selectedId: string | null): NewDocWhere {
  const loc = selectedId ? findLoc(data, selectedId) : null;
  if (!loc || loc.section === 'trash') return { section: 'body' };
  if (data.docs[loc.node.id].kind === 'folder') return { parentId: loc.node.id };
  return loc.parentId ? { parentId: loc.parentId, index: loc.index + 1 } : { section: loc.section, index: loc.index + 1 };
}

/** 그 구역에서 처음 보이는 글 문서 (프로젝트를 열면 원고의 첫 문서를 고른다) */
export function firstDoc(data: ProjectFile, section: Section = 'body'): string | null {
  const walk = (nodes: BinderNode[]): string | null => {
    for (const n of nodes) {
      if (data.docs[n.id].kind === 'text') return n.id;
      const found = walk(n.children);
      if (found) return found;
    }
    return null;
  };
  return walk(data.binder[section]) ?? data.binder[section][0]?.id ?? null;
}

export function pathOf(data: ProjectFile, id: string): string {
  const parts: string[] = [];
  let loc = findLoc(data, id);
  if (!loc) return '';
  const section = loc.section;
  while (loc?.parentId) {
    parts.unshift(data.docs[loc.parentId].title);
    loc = findLoc(data, loc.parentId);
  }
  return [SECTION_LABEL[section], ...parts].join(' / ');
}

/** 문서 고르기 목록: 휴지통을 뺀 모든 문서를 바인더 순서로. 같은 이름(1절 등)을 구별하게 있는 곳을 붙인다 */
export function docOptions(data: ProjectFile): { value: string; label: string; title: string }[] {
  const episodes = episodeNumbers(data);
  const walk = (nodes: BinderNode[], where: string): { value: string; label: string; title: string }[] =>
    nodes.flatMap((n) => [{ value: n.id, title: docTitle(data, n.id, episodes), label: `${docTitle(data, n.id, episodes)} · ${where}` }, ...walk(n.children, data.docs[n.id].title)]);
  return (Object.keys(data.binder) as Section[]).filter((s) => s !== 'trash').flatMap((s) => walk(data.binder[s], SECTION_LABEL[s]));
}
