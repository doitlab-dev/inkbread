// 최근 연 프로젝트 목록 (앱 설정 폴더의 recent.json)
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { atomicWrite } from './atomicWrite.js';

export interface RecentEntry {
  dir: string;
  title: string;
  openedAt: string;
}

const MAX = 10;

export async function loadRecent(file: string): Promise<RecentEntry[]> {
  let text: string;
  try {
    text = await readFile(file, 'utf8');
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code === 'ENOENT') return [];
    // 잠깐 못 읽은 것일 수 있으니 빈 목록으로 덮어쓰지 않게 오류를 그대로 올린다
    throw e;
  }
  try {
    const list = JSON.parse(text);
    return Array.isArray(list) ? list.filter((e) => typeof e?.dir === 'string' && typeof e?.title === 'string').slice(0, MAX) : [];
  } catch {
    // 깨진 목록은 빈 목록으로 다시 시작한다 (원고와 무관한 파일)
    return [];
  }
}

// 읽고-고치고-쓰기가 겹쳐 한쪽 변경이 사라지지 않게 하나씩 한다
let chain: Promise<unknown> = Promise.resolve();
function serial<T>(fn: () => Promise<T>): Promise<T> {
  const next = chain.catch(() => {}).then(fn);
  chain = next;
  return next;
}

export function addRecent(file: string, entry: Omit<RecentEntry, 'openedAt'>, now = new Date()): Promise<RecentEntry[]> {
  return serial(async () => {
    const dir = path.resolve(entry.dir);
    const list = (await loadRecent(file)).filter((e) => path.resolve(e.dir) !== dir);
    const next = [{ ...entry, dir, openedAt: now.toISOString() }, ...list].slice(0, MAX);
    await atomicWrite(file, JSON.stringify(next, null, 2) + '\n');
    return next;
  });
}

export function removeRecent(file: string, dir: string): Promise<RecentEntry[]> {
  return serial(async () => {
    const target = path.resolve(dir);
    const next = (await loadRecent(file)).filter((e) => path.resolve(e.dir) !== target);
    await atomicWrite(file, JSON.stringify(next, null, 2) + '\n');
    return next;
  });
}
