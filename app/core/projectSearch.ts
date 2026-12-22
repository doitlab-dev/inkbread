// 프로젝트 전체 찾기·바꾸기 (본문만, 휴지통 제외)
import { findInDoc, replaceInDoc, type FindOptions, type Match } from './findText.js';
import { docToMarkdown, markdownToDoc } from './markdown.js';
import { BINDER_LOCK, peekDoc, ProjectError, readDoc, rewriteDoc, withLock, type Project } from './project.js';
import { SECTIONS, type BinderNode } from './schema.js';
import { createSnapshot, deleteSnapshot } from './snapshots.js';

/** 목록에 보여 줄 자리 수 한도 (흔한 글자를 찾아도 화면이 멈추지 않게). 개수는 끝까지 센다 */
const MAX_SHOWN = 500;

/** 한꺼번에 바꾸는 문서 수 */
const AT_ONCE = 8;

export interface DocHits {
  id: string;
  count: number;
  /** 앞에서부터 일부. 순서가 곧 문서 안에서 몇 번째인지다 */
  shown: Pick<Match, 'before' | 'text' | 'after'>[];
}

export interface SearchResult {
  docs: DocHits[];
  /** 본문을 읽지 못해 찾지 못한 문서 */
  failed: string[];
}

export interface ReplaceResult {
  changed: { id: string; count: number }[];
  /** 바꾸지 못한 문서 (그 문서는 그대로다) */
  failed: { id: string; error: string }[];
  /** 열려 있는 문서가 바뀌었으면 바뀐 본문. 화면이 옛 글을 다시 저장하지 않게 바로 바꿔 끼운다 */
  open: string | null;
}

/** 휴지통을 뺀 문서를 바인더 순서로 */
function searchable(project: Project): string[] {
  const walk = (nodes: BinderNode[]): string[] => nodes.flatMap((n) => [n.id, ...walk(n.children)]);
  return SECTIONS.filter((s) => s !== 'trash').flatMap((s) => walk(project.data.binder[s]));
}

export async function searchProject(project: Project, options: FindOptions): Promise<SearchResult> {
  const result: SearchResult = { docs: [], failed: [] };
  let room = MAX_SHOWN;
  for (const id of searchable(project)) {
    const matches = await peekDoc(project, id).then((md) => findInDoc(markdownToDoc(md), options), () => null);
    if (!matches) result.failed.push(id);
    else if (matches.length) {
      const shown = matches.slice(0, room).map(({ before, text, after }) => ({ before, text, after }));
      room -= shown.length;
      result.docs.push({ id, count: matches.length, shown });
    }
  }
  return result;
}

const short = (s: string) => ([...s].length > 20 ? `${[...s].slice(0, 20).join('')}…` : s);

/**
 * ids 문서에서 찾은 곳을 모두 바꾼다. 문서마다 바꾸기 전 글을 스냅샷으로 남긴 뒤에만 쓴다.
 * 한 문서가 실패해도 나머지는 계속한다. 바인더 잠금 안에서 돌아, 끝나기 전에 창이 닫히거나 휴지통이 비워지지 않는다.
 */
export function replaceInProject(project: Project, ids: string[], options: FindOptions, replacement: string, openId: string | null): Promise<ReplaceResult> {
  if (!options.query) throw new ProjectError('찾을 말이 비어 있습니다');
  if (/[\r\n]/.test(replacement)) throw new ProjectError('바꿀 말에 줄바꿈을 넣을 수 없습니다');
  return withLock(project, BINDER_LOCK, async () => {
    const result: ReplaceResult = { changed: [], failed: [], open: null };
    const wanted = new Set(ids);
    const targets = searchable(project).filter((id) => wanted.has(id));
    const one = async (id: string) => {
      try {
        const before = await peekDoc(project, id);
        const { doc, count } = replaceInDoc(markdownToDoc(before), options, replacement);
        if (count === 0) return;
        const after = docToMarkdown(doc);
        if (after === before) return;
        const snap = await createSnapshot(project, id, `바꾸기 전 ('${short(options.query)}' → '${short(replacement)}')`, new Date(), before);
        try {
          await rewriteDoc(project, id, before, after);
        } catch (e) {
          await deleteSnapshot(project, id, snap.id).catch(() => {}); // 바뀌지 않은 문서에 '바꾸기 전'이 남지 않게
          throw e;
        }
        result.changed.push({ id, count });
        if (id === openId) result.open = after;
      } catch (e) {
        result.failed.push({ id, error: e instanceof Error ? e.message : String(e) });
      }
    };
    // 디스크에 확실히 쓰기를 기다리는 시간이 대부분이라 몇 문서씩 같이 한다
    for (let i = 0; i < targets.length; i += AT_ONCE) await Promise.all(targets.slice(i, i + AT_ONCE).map(one));
    // 같이 하다 보면 끝나는 순서가 뒤섞이므로 바인더 순서로 맞춘다
    const order = new Map(targets.map((id, i) => [id, i]));
    for (const list of [result.changed, result.failed]) list.sort((a, b) => order.get(a.id)! - order.get(b.id)!);
    // 바꾼 뒤 그사이 또 바뀌었을 수 있으므로 화면에는 지금 디스크의 글을 준다 (충돌 판정 기준도 같이 맞춘다)
    if (openId && result.open !== null) result.open = await readDoc(project, openId).catch(() => result.open);
    return result;
  });
}
