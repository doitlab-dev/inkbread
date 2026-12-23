import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdir, readdir, readFile, utimes, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { atomicWrite, cleanTempFiles, flushWrites } from './atomicWrite.js';
import { tmpDir } from './testutil.js';
const here = path.dirname(fileURLToPath(import.meta.url));

test('쓰고 읽기, 한글 그대로', async () => {
  const dir = await tmpDir();
  const f = path.join(dir, 'a.md');
  await atomicWrite(f, '닭이 앉았다가 읽었습니다.\n');
  assert.equal(await readFile(f, 'utf8'), '닭이 앉았다가 읽었습니다.\n');
  assert.deepEqual(await readdir(dir), ['a.md']); // 임시 파일이 남지 않는다
});

test('동시에 여러 번 쓰면 마지막에 부른 내용이 남는다', async () => {
  const dir = await tmpDir();
  const f = path.join(dir, 'a.md');
  // 앞쪽 쓰기일수록 크게 만들어서, 순서를 지키지 않으면 늦게 끝난 큰 쓰기가 덮도록 한다
  await Promise.all(Array.from({ length: 20 }, (_, i) => atomicWrite(f, String(i).repeat((20 - i) * 50_000))));
  assert.equal(await readFile(f, 'utf8'), '19'.repeat(50_000));
});

test('쓰는 도중 프로세스가 죽어도 파일은 이전 내용이나 새 내용 중 하나', async () => {
  const dir = await tmpDir();
  const f = path.join(dir, 'a.md');
  const SIZE = 8_000_000;
  const child = path.join(here, 'atomicWrite.crash-child.js');
  let sawOld = 0;
  let sawNew = 0;
  // 한 번 쓰는 데 걸리는 시간은 컴퓨터마다 달라서, 재 보고 그 두 배까지 고르게 나눠 죽인다
  const began = Date.now();
  await atomicWrite(f, 'A'.repeat(SIZE));
  const step = Math.max(2, ((Date.now() - began) * 2) / 25);
  for (let i = 0; i < 25; i++) {
    await writeFile(f, 'A'.repeat(SIZE));
    const p = spawn(process.execPath, [child, f, String(SIZE)], { stdio: ['ignore', 'pipe', 'inherit'] });
    // 자식이 쓰기를 시작했다고 알리면, 매번 다른 시점에 강제로 끝낸다
    await new Promise<void>((r) => p.stdout.once('data', () => r()));
    await new Promise((r) => setTimeout(r, i * step));
    p.kill('SIGKILL');
    await new Promise((r) => p.once('exit', r));
    const text = await readFile(f, 'utf8');
    assert.equal(text.length, SIZE, `${i}번째: 길이가 ${text.length}`);
    assert.ok(text === 'A'.repeat(SIZE) || text === 'B'.repeat(SIZE), `${i}번째: 내용이 섞임`);
    if (text[0] === 'A') sawOld++;
    else sawNew++;
    await cleanTempFiles(dir, 0);
  }
  console.log(`  강제 종료 25회: 이전 내용 ${sawOld}회, 새 내용 ${sawNew}회, 깨진 파일 0회`);
  // 쓰기 전후에만 죽인 게 아닌지: 두 경우가 다 나와야 교체 도중에도 죽여 본 것이다
  assert.ok(sawOld > 0 && sawNew > 0, '이전·새 내용이 둘 다 나오지 않음 (종료 시점 분포가 치우침)');
});

test('남은 임시 파일 정리: 오래된 것만 지운다 (다른 InkBread가 쓰는 중인 것은 남긴다)', async () => {
  const dir = await tmpDir();
  const old = path.join(dir, '.inkbread-tmp-a.md-1-x');
  await writeFile(old, 'x');
  const hourAgo = new Date(Date.now() - 3600_000);
  await utimes(old, hourAgo, hourAgo);
  await writeFile(path.join(dir, '.inkbread-tmp-b.md-2-y'), '쓰는 중');
  await writeFile(path.join(dir, 'a.md'), 'keep');
  assert.equal(await cleanTempFiles(dir), 1);
  assert.deepEqual((await readdir(dir)).sort(), ['.inkbread-tmp-b.md-2-y', 'a.md']);
});

test('쓰기에 실패하면 임시 파일을 남기지 않고 원래 오류를 알린다', async () => {
  const dir = await tmpDir();
  // 대상이 폴더라 교체(rename)가 실패한다
  const target = path.join(dir, 'folder');
  await mkdir(target);
  await writeFile(path.join(target, 'x'), 'x');
  await assert.rejects(atomicWrite(target, 'data'));
  assert.deepEqual(await readdir(dir), ['folder']);
});

test('flushWrites는 줄 선 쓰기가 다 끝날 때까지 기다린다', async () => {
  const dir = await tmpDir();
  const f = path.join(dir, 'a.md');
  for (let i = 0; i < 5; i++) void atomicWrite(f, 'x'.repeat(1_000_000) + i);
  await flushWrites();
  assert.equal((await readFile(f, 'utf8')).at(-1), '4');
});
