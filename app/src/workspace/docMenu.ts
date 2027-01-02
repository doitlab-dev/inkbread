// 문서의 우클릭 메뉴 (바인더·카드·표가 같이 쓴다)
import type { ProjectFile } from '../../core/schema';
import type { NewDocWhere } from '../../electron/api';
import { findLoc } from './tree';

const api = window.inkbread;

export interface DocMenuActions {
  onCreate(kind: 'text' | 'folder', where: NewDocWhere): void;
  onStartRename(id: string): void;
  onTrash(id: string): void;
  onRestore(id: string): void;
  onDuplicate(id: string): void;
  /** 원고 옆에 띄운다 */
  onSide(id: string): void;
  /** 휴지통의 문서를 아주 지울지 묻는다 */
  onPurge(id: string): void;
}

type Item = [string, () => void] | null;

/** 바인더의 그 줄이 가리키는 문서 (책갈피·컬렉션에 나온 것도). 구역 이름처럼 문서가 아니면 undefined */
export function docOfRow(row: Element): string | undefined {
  const at = [...row.querySelectorAll<HTMLElement>('[data-doc-id], [data-ref-id]')].find((e) => e.closest('[role=treeitem]') === row);
  return at?.dataset.docId ?? at?.dataset.refId;
}

/** 마우스 자리에 메뉴를 띄우고 고른 일을 한다. id가 없으면(빈 곳) place에 더하는 메뉴 */
export async function popDocMenu(getData: () => ProjectFile, id: string | undefined, place: NewDocWhere, on: DocMenuActions) {
  await popMenu(() => menuItems(getData(), id, place, on));
}

/** 메뉴를 띄우고 고른 일을 한다. items는 고른 뒤에 지금 상태로 한 번 더 부른다 */
export async function popMenu(items: () => Item[]) {
  (document.activeElement as HTMLElement | null)?.blur?.(); // 원고에서 조합하던 글자나 고치던 이름을 확정한다
  const labels = items().map((i) => i && i[0]);
  const r = await api.menu.popup(labels);
  if (!r.ok || r.value === null) return;
  // 메뉴가 떠 있는 동안 문서를 옮기거나 지웠을 수 있으므로 지금 것으로 다시 만들어, 같은 메뉴일 때만 한다
  const now = items();
  if (now.length === labels.length) now[r.value]?.[1]();
}

/** [이름, 할 일]. null은 줄 */
function menuItems(data: ProjectFile, id: string | undefined, place: NewDocWhere, on: DocMenuActions): Item[] {
  const add = (label: string, kind: 'text' | 'folder', where: NewDocWhere): [string, () => void] => [label, () => on.onCreate(kind, where)];
  // 메뉴가 떠 있는 동안 그 폴더를 버렸으면 더하지 않는다
  if (!id && 'parentId' in place && place.parentId && (findLoc(data, place.parentId)?.section ?? 'trash') === 'trash') return [];
  if (!id) return [add('새 문서', 'text', place), add('새 폴더', 'folder', place)];
  const loc = findLoc(data, id);
  if (!loc) return [];
  if (loc.section === 'trash') return [['되돌리기', () => on.onRestore(id)], null, ['아주 지우기…', () => on.onPurge(id)]];
  const below: NewDocWhere = loc.parentId ? { parentId: loc.parentId, index: loc.index + 1 } : { section: loc.section, index: loc.index + 1 };
  return [
    ...(data.docs[id].kind === 'folder' ? [add('안에 새 문서', 'text', { parentId: id }), add('안에 새 폴더', 'folder', { parentId: id }), null] : []),
    add('아래에 새 문서', 'text', below),
    add('아래에 새 폴더', 'folder', below),
    null,
    ['옆에 띄우기', () => on.onSide(id)],
    ['복제', () => on.onDuplicate(id)],
    ['이름 바꾸기', () => on.onStartRename(id)],
    ['휴지통으로', () => on.onTrash(id)],
  ];
}
