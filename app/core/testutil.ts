// 테스트용 임시 폴더: 테스트 파일마다 하나의 뿌리 아래에 만들고, 그 파일의 테스트가 다 끝나면 지운다
import { after } from 'node:test';
import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

let root: Promise<string> | null = null;

// 모듈을 불러올 때(테스트 밖에서) 등록해야 파일 전체가 끝난 뒤에 돈다
after(async () => {
  if (root) await rm(await root, { recursive: true, force: true });
});

export async function tmpDir(): Promise<string> {
  root ??= mkdtemp(path.join(os.tmpdir(), 'inkbread-test-'));
  return mkdtemp(path.join(await root, 't-'));
}
