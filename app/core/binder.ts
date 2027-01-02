// 바인더 조작: 이름 바꾸기, 문서 정보 고치기, 이동, 휴지통, 복원, 휴지통 비우기
// 모두 메모리에서 바꾼 뒤 project.json을 저장한다. 저장에 실패하면 메모리 상태를 되돌린다.
// 순서만 바꾸므로 본문 파일 이름(고정 ID)은 그대로다.
import { constants, lstat, open, rm } from 'node:fs/promises';
import path from 'node:path';
import { atomicWrite } from './atomicWrite.js';
import { BINDER_LOCK, DOCS_DIR, hashOf, peekDoc, ProjectError, saveProject, withLock, type Project } from './project.js';
import { removeAllSnapshots } from './snapshots.js';
import { markdownToDoc } from './markdown.js';
import { refKeys } from './refImport.js';
import { switchTemplate, TEMPLATES } from './templates.js';
import { newId, REF_TEXT, SECTIONS, type BinderNode, type BookInfo, type Collection, type DocMeta, type Label, type NamedItem, type Ref, type References, type Section, type Target, type Term } from './schema.js';

export interface Location {
  section: Section;
  /** 바로 위 폴더(문서). 구역 맨 위면 null */
  parent: BinderNode | null;
  siblings: BinderNode[];
  index: number;
  node: BinderNode;
}

export function locate(project: Project, id: string): Location | null {
  const walk = (nodes: BinderNode[], section: Section, parent: BinderNode | null): Location | null => {
    for (let i = 0; i < nodes.length; i++) {
      const n = nodes[i];
      if (n.id === id) return { section, parent, siblings: nodes, index: i, node: n };
      const found = walk(n.children, section, n);
      if (found) return found;
    }
    return null;
  };
  for (const s of SECTIONS) {
    const found = walk(project.data.binder[s], s, null);
    if (found) return found;
  }
  return null;
}

function mustLocate(project: Project, id: string): Location {
  const loc = locate(project, id);
  if (!loc) throw new ProjectError(`없는 문서입니다: ${id}`);
  return loc;
}

function subtreeIds(node: BinderNode, out: string[] = []): string[] {
  out.push(node.id);
  for (const c of node.children) subtreeIds(c, out);
  return out;
}

// 바꾸고 저장한다. 저장에 실패하면 바꾸기 전 상태로 되돌린다
// 다른 바인더 작업과 겹치지 않게 하나씩 돈다 (겹치면 한 작업의 되돌림이 다른 작업까지 지운다)
function mutate<T>(project: Project, fn: () => T): Promise<T> {
  return withLock(project, BINDER_LOCK, () => mutateNow(project, fn));
}

async function mutateNow<T>(project: Project, fn: () => T): Promise<T> {
  const before = structuredClone(project.data);
  try {
    const result = fn();
    await saveProject(project);
    return result;
  } catch (e) {
    project.data = before;
    throw e;
  }
}

export type DocMetaPatch = Partial<Omit<DocMeta, 'kind' | 'created'>>;

export function updateDocMeta(project: Project, id: string, patch: DocMetaPatch): Promise<void> {
  return mutate(project, () => {
    mustLocate(project, id);
    const meta = project.data.docs[id];
    for (const [k, v] of Object.entries(patch)) {
      if (!['title', 'synopsis', 'status', 'label', 'keywords', 'notes', 'target'].includes(k)) throw new ProjectError(`고칠 수 없는 항목입니다: ${k}`);
      (meta as unknown as Record<string, unknown>)[k] = v;
    }
    if (typeof meta.title === 'string') meta.title = meta.title.trim() || '제목 없음';
  });
}

export function toggleBookmark(project: Project, id: string): Promise<void> {
  return mutate(project, () => {
    mustLocate(project, id);
    const list = project.data.bookmarks;
    project.data.bookmarks = list.includes(id) ? list.filter((b) => b !== id) : [...list, id];
  });
}

/** 날짜별 쓴 글자 수에 더한다 (지운 글은 음수). 합도 음수 그대로 둔다: 0에서 자르면 저장한 때에 따라 합이 달라진다 */
export function addWritten(project: Project, byDay: Record<string, number>): Promise<void> {
  return mutate(project, () => {
    for (const [day, n] of Object.entries(byDay)) {
      if (!/^\d{4}-\d{2}-\d{2}$/.test(day) || !Number.isInteger(n)) throw new ProjectError('작성 기록 값이 잘못됐습니다');
      project.data.writingHistory[day] = (project.data.writingHistory[day] ?? 0) + n;
    }
  });
}

export function setSessionTarget(project: Project, target: number | null): Promise<void> {
  return mutate(project, () => {
    project.data.sessionTarget = target;
  });
}

/** 교정 사전(표기 통일, 맞는 말로 볼 낱말)을 통째로 바꾼다. 주지 않은 쪽은 그대로 */
export function setProofing(project: Project, patch: { terms?: Term[]; words?: string[] }): Promise<void> {
  return mutate(project, () => {
    if (patch.terms) {
      const terms = patch.terms.map((t) => ({ wrong: String(t.wrong).trim(), right: String(t.right).trim() }));
      if (terms.some((t) => !t.wrong || !t.right)) throw new ProjectError('두 칸을 모두 채우세요');
      if (terms.some((t) => t.wrong === t.right)) throw new ProjectError('틀린 표기와 맞는 표기가 같습니다');
      project.data.terms = terms;
    }
    if (patch.words) project.data.words = [...new Set(patch.words.map((w) => String(w).trim()).filter(Boolean))];
  });
}

/**
 * 문서를 아래까지 베껴 바로 뒤에 둔다. 스냅샷·책갈피·컬렉션은 베끼지 않는다.
 * 본문 파일을 먼저 다 쓴 뒤 project.json을 저장한다 (createDoc과 같은 순서)
 */
export function duplicateDoc(project: Project, id: string): Promise<string> {
  return withLock(project, BINDER_LOCK, async () => {
    const source = mustLocate(project, id);
    if (source.section === 'trash') throw new ProjectError('휴지통에 있는 문서는 복제할 수 없습니다');
    const ids = new Map(subtreeIds(source.node).map((d) => [d, newId()]));
    const file = (d: string) => path.join(project.dir, DOCS_DIR, `${d}.md`);
    try {
      for (const [from, to] of ids) {
        const text = await peekDoc(project, from); // 못 읽는 문서가 있으면 여기서 멈춘다
        await atomicWrite(file(to), text);
        project.known.set(to, hashOf(text));
      }
      const copy = (n: BinderNode): BinderNode => ({ id: ids.get(n.id)!, children: n.children.map(copy) });
      await mutateNow(project, () => {
        const { siblings, index, node } = mustLocate(project, id);
        const created = new Date().toISOString();
        for (const [from, to] of ids) project.data.docs[to] = { ...structuredClone(project.data.docs[from]), created };
        const top = project.data.docs[ids.get(id)!];
        if (top.title !== '제목 없음') top.title = `${top.title} 사본`;
        siblings.splice(index + 1, 0, copy(node));
      });
    } catch (e) {
      for (const to of ids.values()) {
        project.known.delete(to);
        await rm(file(to), { force: true }).catch(() => {});
      }
      throw e;
    }
    return ids.get(id)!;
  });
}

/** 템플릿 바꾸기 */
export function setTemplate(project: Project, id: string): Promise<void> {
  const template = TEMPLATES.find((t) => t.id === id);
  if (!template) throw new ProjectError(`없는 템플릿입니다: ${id}`);
  return mutate(project, () => switchTemplate(project.data, template));
}

/** 프로젝트 이름 바꾸기. 폴더는 다른 곳(클라우드·최근 목록)에서 가리키고 있어 그대로 둔다 */
export function setTitle(project: Project, title: string): Promise<void> {
  const next = title.trim();
  if (!next) throw new ProjectError('이름을 입력하세요');
  return mutate(project, () => void (project.data.title = next));
}

/** 책 정보 일부를 바꾼다 (표지는 setCover로) */
export function setBook(project: Project, patch: Partial<Omit<BookInfo, 'cover'>>): Promise<void> {
  return mutate(project, () => {
    for (const k of ['author', 'publisher', 'isbn', 'description'] as const) if (patch[k] !== undefined) project.data.book[k] = patch[k].trim();
  });
}

/** 표지 그림을 프로젝트 폴더에 복사해 둔다. null이면 뺀다. 새 이름으로 쓰고 저장한 뒤 옛 파일을 지운다 (중간에 죽어도 표지가 깨지지 않게) */
export function setCover(project: Project, cover: { type: 'jpg' | 'png'; data: Uint8Array } | null): Promise<void> {
  return withLock(project, BINDER_LOCK, async () => {
    const old = project.data.book.cover;
    const name = cover && `cover-${newId()}.${cover.type}`;
    if (name) await atomicWrite(path.join(project.dir, name), cover.data);
    try {
      await mutateNow(project, () => {
        project.data.book.cover = name;
      });
    } catch (e) {
      if (name) await rm(path.join(project.dir, name), { force: true }).catch(() => {});
      throw e;
    }
    if (old) await rm(path.join(project.dir, old), { force: true }).catch(() => {});
  });
}

/** 인용 양식, 목록에 넣을 것 */
export function setCiting(project: Project, patch: Partial<Pick<References, 'style' | 'list'>>): Promise<void> {
  return mutate(project, () => {
    const r = project.data.references;
    if (patch.style !== undefined) r.style = patch.style;
    if (patch.list !== undefined) r.list = patch.list;
  });
}

/** 붙여 넣거나 가져온 값의 줄바꿈·이어진 공백을 한 칸으로 */
function tidyRef(ref: Omit<Ref, 'id'>, id: string): Ref {
  const out = { ...ref, id };
  for (const k of REF_TEXT) out[k] = String(ref[k] ?? '').replace(/\s+/g, ' ').trim();
  return out;
}

/** 출처 한 건을 더하거나(id가 없거나 목록에 없음) 고친다. 그 ID를 돌려준다 */
export function saveRef(project: Project, ref: Omit<Ref, 'id'> & { id?: string }): Promise<string> {
  return mutate(project, () => {
    const clean = tidyRef(ref, ref.id ?? newId());
    if (!clean.title) throw new ProjectError('제목을 입력하세요');
    const { items } = project.data.references;
    const at = items.findIndex((r) => r.id === clean.id);
    if (at < 0) items.push(clean);
    else items[at] = clean;
    return clean.id;
  });
}

/** 가져온 출처를 더한다. 이미 있는 것은 건너뛴다. 더한 수를 돌려준다 */
export function addRefs(project: Project, refs: Omit<Ref, 'id'>[]): Promise<number> {
  return mutate(project, () => {
    const { items } = project.data.references;
    const before = items.length;
    const seen = new Set(items.flatMap(refKeys));
    for (const raw of refs) {
      const r = tidyRef(raw, newId());
      const keys = refKeys(r);
      if (!r.title || keys.some((k) => seen.has(k))) continue;
      items.push(r);
      for (const k of keys) seen.add(k);
    }
    return items.length - before;
  });
}

/** 출처를 지운다. 인용한 문서가 있으면(휴지통 포함) 지우지 않는다: 각주가 가리킬 곳을 잃는다 */
export function removeRef(project: Project, id: string): Promise<void> {
  return withLock(project, BINDER_LOCK, async () => {
    const using: string[] = [];
    for (const [docId, meta] of Object.entries(project.data.docs)) {
      const text = await peekDoc(project, docId);
      // 글자로 쓴 것과 진짜 인용을 가른다. 여는 데 오래 걸리지 않게 ID가 있는 문서만
      if (text.includes(id)) markdownToDoc(text).descendants((n) => void (n.type.name === 'note' && n.attrs.ref === id && using.at(-1) !== meta.title && using.push(meta.title)));
    }
    if (using.length) throw new ProjectError(`인용한 문서가 있어 지우지 않았습니다. 각주를 먼저 지우거나 다른 출처로 바꾸세요: ${using.join(', ')}`);
    await mutateNow(project, () => {
      const r = project.data.references;
      r.items = r.items.filter((x) => x.id !== id);
    });
  });
}

export const MAX_COVER = 10 * 1024 * 1024;

/** 확장자가 아니라 내용으로 그림 형식을 정한다 */
export const imageType = (d: Uint8Array): 'jpg' | 'png' | null => (d[0] === 0x89 && d[1] === 0x50 && d[2] === 0x4e && d[3] === 0x47 ? 'png' : d[0] === 0xff && d[1] === 0xd8 ? 'jpg' : null);

/** 받은 프로젝트의 표지가 바깥 파일을 가리키는 링크일 수 있다. 링크는 따라가지 않고, 그림이 아니면 쓰지 않는다 */
export async function readCover(project: Project): Promise<{ type: 'jpg' | 'png'; data: Uint8Array } | null> {
  const name = project.data.book.cover;
  if (!name) return null;
  try {
    const file = path.join(project.dir, name);
    // 윈도우에는 O_NOFOLLOW가 없어 먼저 본다
    if ((await lstat(file)).isSymbolicLink()) throw new Error('링크');
    const fh = await open(file, constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0));
    try {
      const st = await fh.stat();
      const data = st.isFile() && st.size <= MAX_COVER ? new Uint8Array(await fh.readFile()) : new Uint8Array();
      const type = imageType(data);
      if (!type) throw new Error('그림이 아님');
      return { type, data };
    } finally {
      await fh.close();
    }
  } catch {
    throw new ProjectError('표지 그림을 읽지 못했습니다. 책 정보에서 표지를 다시 고르거나 빼 주세요.');
  }
}

/** 컬렉션 목록을 통째로 바꾼다 (이름·담긴 문서). 없는 문서는 뺀다 */
export function setCollections(project: Project, items: Collection[]): Promise<void> {
  return mutate(project, () => {
    project.data.collections = items.map((c) => ({
      id: c.id,
      name: String(c.name).trim(),
      docIds: [...new Set(c.docIds ?? [])].filter((d) => Object.hasOwn(project.data.docs, d)),
    }));
    if (project.data.collections.some((c) => !c.name)) throw new ProjectError('이름을 입력하세요');
  });
}

/** 상태나 라벨 목록을 바꾼다. 목록에서 빠진 것을 쓰던 문서는 '없음'이 된다 */
export function setNamedList(project: Project, kind: 'statuses' | 'labels', items: (NamedItem | Label)[]): Promise<void> {
  return mutate(project, () => {
    const list = items.map((i) => ({ ...i, name: String(i.name).trim() }));
    const ids = new Set(list.map((i) => i.id));
    if (list.some((i) => !i.name)) throw new ProjectError('이름을 입력하세요');
    if (ids.size !== list.length) throw new ProjectError('같은 항목이 두 번 있습니다');
    if (kind === 'labels' && list.some((i) => !/^#[0-9a-f]{6}$/i.test((i as Label).color))) throw new ProjectError('라벨 색이 잘못됐습니다');
    (project.data as unknown as Record<string, unknown>)[kind] = list;
    const field = kind === 'statuses' ? 'status' : 'label';
    for (const d of Object.values(project.data.docs)) if (d[field] !== null && !ids.has(d[field])) d[field] = null;
  });
}

/** 전체 원고의 목표 분량 */
export function setProjectTarget(project: Project, target: Target | null): Promise<void> {
  return mutate(project, () => {
    project.data.target = target;
  });
}

export function renameDoc(project: Project, id: string, title: string): Promise<void> {
  return updateDocMeta(project, id, { title });
}

export type MoveTarget = { section: Section; index?: number } | { parentId: string; index?: number };

/** 문서를 옮긴다. index가 없으면 맨 끝. 자기 자신이나 자기 아래로는 못 옮긴다 */
export function moveDoc(project: Project, id: string, target: MoveTarget): Promise<void> {
  return withLock(project, BINDER_LOCK, () => moveDocNow(project, id, target));
}

function moveDocNow(project: Project, id: string, target: MoveTarget): Promise<void> {
  return mutateNow(project, () => {
    const from = mustLocate(project, id);
    let siblings: BinderNode[];
    if ('parentId' in target) {
      if (subtreeIds(from.node).includes(target.parentId)) throw new ProjectError('문서를 자기 안으로 옮길 수 없습니다');
      siblings = mustLocate(project, target.parentId).node.children;
    } else {
      if (!SECTIONS.includes(target.section)) throw new ProjectError(`없는 구역입니다: ${target.section}`);
      siblings = project.data.binder[target.section];
    }
    from.siblings.splice(from.index, 1);
    const max = siblings.length;
    const index = typeof target.index !== 'number' || !Number.isFinite(target.index) ? max : Math.max(0, Math.min(max, Math.trunc(target.index)));
    siblings.splice(index, 0, from.node);
  });
}

export function trashDoc(project: Project, id: string): Promise<void> {
  return moveDoc(project, id, { section: 'trash' });
}

/** 휴지통에서 본문 구역 끝으로 되돌린다 */
export function restoreDoc(project: Project, id: string): Promise<void> {
  // 휴지통에 있는지는 잠금 안에서 본다 (앞서 기다리던 작업이 상태를 바꿨을 수 있다)
  return withLock(project, BINDER_LOCK, async () => {
    if (mustLocate(project, id).section !== 'trash') throw new ProjectError('휴지통에 있는 문서가 아닙니다');
    await moveDocNow(project, id, { section: 'body' });
  });
}

/**
 * 휴지통을 비운다. project.json에서 먼저 빼고 저장한 뒤 본문 파일과 스냅샷을 지운다:
 * 중간에 죽어도 바인더에 있는데 본문이 없는 문서는 생기지 않는다 (남는 건 고아 파일뿐).
 * beforeDelete(백업)는 같은 잠금 안에서 먼저 돈다:
 * 백업과 비우기 사이에 휴지통에 새로 들어온 문서가 백업 없이 지워지지 않게.
 */
export function emptyTrash(project: Project, beforeDelete?: () => Promise<void>): Promise<number> {
  return withLock(project, BINDER_LOCK, async () => {
    await beforeDelete?.();
    return emptyTrashNow(project);
  });
}

/**
 * 휴지통의 문서 하나(와 그 아래)만 아주 지운다. 순서와 백업은 emptyTrash와 같다.
 * confirmed는 사용자에게 보이고 확인받은 문서들: 그사이 안에 다른 원고가 들어왔으면 지우지 않는다
 */
export function purgeDoc(project: Project, id: string, confirmed: string[], beforeDelete?: () => Promise<void>): Promise<number> {
  return withLock(project, BINDER_LOCK, async () => {
    const at = mustLocate(project, id);
    if (at.section !== 'trash') throw new ProjectError('휴지통에 있는 문서가 아닙니다');
    if (subtreeIds(at.node).some((d) => !confirmed.includes(d))) throw new ProjectError('그사이 이 폴더에 다른 문서가 들어와 지우지 않았습니다. 확인하고 다시 지우세요.');
    await beforeDelete?.();
    return emptyTrashNow(project, id);
  });
}

/** only를 주면 그 문서만 */
async function emptyTrashNow(project: Project, only?: string): Promise<number> {
  const ids = await mutateNow(project, () => {
    const { trash } = project.data.binder;
    const at = only === undefined ? null : mustLocate(project, only);
    const ids = (at ? at.siblings.splice(at.index, 1) : trash.splice(0)).flatMap((n) => subtreeIds(n));
    const gone = new Set(ids);
    for (const id of ids) delete project.data.docs[id];
    project.data.bookmarks = project.data.bookmarks.filter((b) => !gone.has(b));
    for (const c of project.data.collections) c.docIds = c.docIds.filter((d) => !gone.has(d));
    return ids;
  });
  // 바인더에서는 이미 빠졌다. 파일 지우기가 실패해도(잠김·권한) 오류로 돌려주지 않는다:
  // 화면은 지워진 상태로 가야 하고, 남은 파일은 바인더에 없는 고아 파일일 뿐 원고를 해치지 않는다
  for (const id of ids) {
    project.known.delete(id);
    await rm(path.join(project.dir, DOCS_DIR, `${id}.md`), { force: true }).catch(() => {});
    await withLock(project, `snapshots:${id}`, () => removeAllSnapshots(project, id)).catch(() => {});
  }
  return ids.length;
}
