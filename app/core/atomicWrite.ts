// 원고를 잃지 않는 파일 쓰기 (AGENTS 규칙 3)
// 같은 폴더의 임시 파일에 다 쓰고 디스크에 내린 뒤 이름을 바꿔 교체한다.
// 중간에 앱이 죽거나 전원이 나가도 파일은 이전 내용이나 새 내용 중 하나로 남는다.
import { open, rename, rm, readdir, stat } from 'node:fs/promises';
import path from 'node:path';

const TMP_MARK = '.inkbread-tmp-';
const isWin = process.platform === 'win32';

// 같은 파일 쓰기는 들어온 순서대로 하나씩 한다 (늦게 시작한 쓰기가 먼저 끝나 옛 내용으로 덮는 것을 막는다)
const queues = new Map<string, Promise<unknown>>();

/** check는 새 내용을 다 쓰고 바꿔치기하기 바로 전에 부른다. 여기서 오류를 내면 원본은 그대로다 */
export function atomicWrite(file: string, data: string | Uint8Array, check?: () => Promise<void>): Promise<void> {
  const key = path.resolve(file);
  const prev = queues.get(key) ?? Promise.resolve();
  const next = prev.catch(() => {}).then(() => writeNow(key, data, check));
  queues.set(key, next);
  next.finally(() => {
    if (queues.get(key) === next) queues.delete(key);
  }).catch(() => {});
  return next;
}

async function writeNow(file: string, data: string | Uint8Array, check?: () => Promise<void>) {
  const dir = path.dirname(file);
  const tmp = path.join(dir, `${TMP_MARK}${path.basename(file)}-${process.pid}-${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`);
  try {
    const fh = await open(tmp, 'w');
    try {
      await fh.writeFile(data);
      await fh.sync();
    } finally {
      await fh.close();
    }
    await renameWithRetry(tmp, file, check);
  } catch (err) {
    // 원본은 그대로이고 새 내용은 호출한 쪽(화면)이 아직 들고 있다. 임시 파일만 치우고 원래 오류를 알린다
    await rm(tmp, { force: true }).catch(() => {});
    throw err;
  }
  // 이름 바꾼 기록까지 디스크에 내린다. 교체는 이미 끝났으므로 실패해도 저장 실패로 보지 않는다
  // (윈도우는 폴더를 열 수 없고, exFAT·NAS·일부 클라우드 폴더는 폴더 fsync를 지원하지 않는다)
  if (!isWin) {
    try {
      const dh = await open(dir, 'r');
      try {
        await dh.sync();
      } finally {
        await dh.close();
      }
    } catch {
      // 무시
    }
  }
}

/** 진행 중이거나 줄 서 있는 쓰기가 모두 끝날 때까지 기다린다. 앱을 끝내거나 프로젝트를 닫기 전에 부른다. */
export async function flushWrites(): Promise<void> {
  while (queues.size) await Promise.allSettled([...queues.values()]);
}

// 윈도우에서는 백신·검색 색인·동기화 프로그램이 파일을 잠깐 잡고 있으면 교체가 실패한다. 잠시 뒤 다시 한다.
// 기다리는 동안 원본이 바뀔 수 있으므로 check는 시도할 때마다 다시 부른다
async function renameWithRetry(from: string, to: string, check?: () => Promise<void>) {
  for (let i = 0; ; i++) {
    await check?.();
    try {
      return await rename(from, to);
    } catch (err) {
      const code = (err as NodeJS.ErrnoException).code;
      if (i >= 9 || !(code === 'EPERM' || code === 'EACCES' || code === 'EBUSY')) throw err;
      await new Promise((r) => setTimeout(r, 50 * (i + 1)));
    }
  }
}

/**
 * 앱이 죽어서 남은 임시 파일을 지운다. 프로젝트를 열 때 부른다.
 * 다른 InkBread(다른 컴퓨터 포함)가 지금 쓰고 있는 임시 파일을 지우지 않도록 오래된 것만 지운다.
 * 임시 파일이 남았다면 교체 전에 멈춘 것이라 원본 파일은 온전하다.
 */
export async function cleanTempFiles(dir: string, minAgeMs = 10 * 60_000): Promise<number> {
  let n = 0;
  const now = Date.now();
  for (const name of await readdir(dir).catch(() => [] as string[])) {
    if (!name.startsWith(TMP_MARK)) continue;
    const full = path.join(dir, name);
    const st = await stat(full).catch(() => null);
    if (!st || now - st.mtimeMs < minAgeMs) continue;
    await rm(full, { force: true });
    n++;
  }
  return n;
}
