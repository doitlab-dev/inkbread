// 스냅샷: 문서 본문을 그 시점 그대로 남겨 두고 되돌릴 수 있게 한다 (스크리브너의 스냅샷)
// 위치: <프로젝트>/snapshots/<문서ID>/<스냅샷ID>.md + 목록 index.json
// 되돌리기 전에 지금 본문을 자동으로 스냅샷으로 남겨서, 되돌린 것도 다시 되돌릴 수 있다.
import { mkdir, readFile, rm } from 'node:fs/promises';
import path from 'node:path';
import { atomicWrite } from './atomicWrite.js';
import { ProjectError, peekDoc, withLock, writeDoc, type Project } from './project.js';
import { ID_PATTERN, newId } from './schema.js';

export const SNAPSHOTS_DIR = 'snapshots';

export interface SnapshotInfo {
  id: string;
  name: string;
  created: string;
  /** 공백 포함 글자 수 (목록 표시용) */
  chars: number;
}

function dirOf(project: Project, docId: string): string {
  if (!ID_PATTERN.test(docId) || !Object.hasOwn(project.data.docs, docId)) throw new ProjectError(`없는 문서입니다: ${docId}`);
  return path.join(project.dir, SNAPSHOTS_DIR, docId);
}

export async function listSnapshots(project: Project, docId: string): Promise<SnapshotInfo[]> {
  try {
    const list = JSON.parse(await readFile(path.join(dirOf(project, docId), 'index.json'), 'utf8'));
    // 손상되거나 손으로 고친 목록의 항목은 건너뛴다 (ID가 경로로 쓰이므로 형식이 맞는 것만)
    return Array.isArray(list)
      ? list
          .filter((s): s is SnapshotInfo => !!s && typeof s === 'object' && typeof s.id === 'string' && ID_PATTERN.test(s.id) && typeof s.name === 'string' && typeof s.created === 'string')
          .map((s) => ({ ...s, chars: Number.isFinite(s.chars) ? s.chars : 0 }))
      : [];
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code === 'ENOENT') return [];
    throw e;
  }
}

/**
 * 스냅샷을 남긴다. 최신이 맨 앞. body를 주면 그 글을, 없으면 지금 저장된 본문을 남긴다
 * (충돌 때 화면에만 있는 내 글을 남기려고 body를 받는다).
 */
// 같은 문서의 스냅샷 목록(index.json)을 고치는 작업은 하나씩 (겹치면 한쪽 항목이 사라진다)
const lockKey = (docId: string) => `snapshots:${docId}`;

export async function createSnapshot(project: Project, docId: string, name: string, now = new Date(), body?: string): Promise<SnapshotInfo> {
  dirOf(project, docId);
  return withLock(project, lockKey(docId), () => createSnapshotNow(project, docId, name, now, body));
}

async function createSnapshotNow(project: Project, docId: string, name: string, now: Date, body?: string): Promise<SnapshotInfo> {
  const dir = dirOf(project, docId);
  body ??= await peekDoc(project, docId);
  const info: SnapshotInfo = { id: newId(), name: name.trim() || now.toLocaleString('ko-KR'), created: now.toISOString(), chars: body.length };
  await mkdir(dir, { recursive: true });
  // 본문 파일을 먼저 쓰고 목록에 올린다 (목록에 있는데 파일이 없는 스냅샷이 생기지 않게)
  await atomicWrite(path.join(dir, `${info.id}.md`), body);
  const list = [info, ...(await listSnapshots(project, docId))];
  await atomicWrite(path.join(dir, 'index.json'), JSON.stringify(list, null, 2) + '\n');
  return info;
}

export async function readSnapshot(project: Project, docId: string, snapId: string): Promise<string> {
  if (!ID_PATTERN.test(snapId) || !(await listSnapshots(project, docId)).some((s) => s.id === snapId)) throw new ProjectError(`없는 스냅샷입니다: ${snapId}`);
  return readFile(path.join(dirOf(project, docId), `${snapId}.md`), 'utf8');
}

/** 스냅샷으로 되돌린다. 되돌리기 전 본문은 '되돌리기 전' 스냅샷으로 남긴다. 되돌린 본문을 돌려준다 */
// 되돌리기 전 본문은 화면이 마지막으로 읽거나 쓴 기준과 비교해 쓰므로(writeDoc), 다른 곳에서 바뀐 본문을 몰래 덮지 않는다
export async function restoreSnapshot(project: Project, docId: string, snapId: string): Promise<string> {
  dirOf(project, docId);
  return withLock(project, lockKey(docId), async () => {
    const body = await readSnapshot(project, docId, snapId);
    const target = (await listSnapshots(project, docId)).find((s) => s.id === snapId)!;
    await createSnapshotNow(project, docId, `되돌리기 전 (→ ${target.name})`, new Date());
    await writeDoc(project, docId, body);
    return body;
  });
}

export async function deleteSnapshot(project: Project, docId: string, snapId: string): Promise<void> {
  if (!ID_PATTERN.test(snapId)) throw new ProjectError(`잘못된 스냅샷 ID: ${snapId}`);
  dirOf(project, docId);
  return withLock(project, lockKey(docId), () => deleteSnapshotNow(project, docId, snapId));
}

async function deleteSnapshotNow(project: Project, docId: string, snapId: string): Promise<void> {
  const dir = dirOf(project, docId);
  const list = await listSnapshots(project, docId);
  if (!list.some((s) => s.id === snapId)) throw new ProjectError(`없는 스냅샷입니다: ${snapId}`);
  // 목록에서 먼저 빼고 파일을 지운다
  await atomicWrite(path.join(dir, 'index.json'), JSON.stringify(list.filter((s) => s.id !== snapId), null, 2) + '\n');
  await rm(path.join(dir, `${snapId}.md`), { force: true });
}

/** 문서를 아주 지울 때 스냅샷도 같이 지운다 */
export async function removeAllSnapshots(project: Project, docId: string): Promise<void> {
  if (!ID_PATTERN.test(docId)) return;
  await rm(path.join(project.dir, SNAPSHOTS_DIR, docId), { recursive: true, force: true });
}
