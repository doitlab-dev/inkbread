// 스냅샷·백업·충돌 감지
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { unzipSync, strFromU8 } from 'fflate';
import { changedOnDisk, ConflictError, createDoc, createProject, openProject, readDoc, saveProject, writeDoc } from './project.js';
import { createSnapshot, deleteSnapshot, listSnapshots, readSnapshot, restoreSnapshot } from './snapshots.js';
import { backupProject, listBackups } from './backup.js';
import { findConflictFiles } from './conflicts.js';
import { emptyTrash, trashDoc } from './binder.js';
import { tmpDir } from './testutil.js';

async function setup() {
  const p = await createProject(await tmpDir(), '소설');
  const id = await createDoc(p, '1장', 'text');
  return { p, id };
}

test('스냅샷: 만들기·목록(최신 먼저)·읽기·되돌리기·되돌린 것 다시 되돌리기', async () => {
  const { p, id } = await setup();
  await writeDoc(p, id, '초고');
  const first = await createSnapshot(p, id, '초고');
  await writeDoc(p, id, '퇴고한 글');
  await createSnapshot(p, id, '퇴고');
  assert.deepEqual((await listSnapshots(p, id)).map((s) => s.name), ['퇴고', '초고']);
  assert.equal(await readSnapshot(p, id, first.id), '초고');

  await writeDoc(p, id, '실수로 망친 글');
  assert.equal(await restoreSnapshot(p, id, first.id), '초고');
  assert.equal(await readDoc(p, id), '초고');
  const list = await listSnapshots(p, id);
  assert.match(list[0].name, /^되돌리기 전/);
  assert.equal(await readSnapshot(p, id, list[0].id), '실수로 망친 글'); // 되돌리기 전 글도 남아 있다
});

test('스냅샷 지우기, 없는 스냅샷·경로 문자는 거부', async () => {
  const { p, id } = await setup();
  const s = await createSnapshot(p, id, 'a');
  await deleteSnapshot(p, id, s.id);
  assert.deepEqual(await listSnapshots(p, id), []);
  await assert.rejects(readSnapshot(p, id, s.id), /없는 스냅샷/);
  await assert.rejects(readSnapshot(p, id, '../../project'), /없는 스냅샷/);
  await assert.rejects(createSnapshot(p, '../x', 'a'), /없는 문서/);
});

test('휴지통을 비우면 스냅샷도 지운다', async () => {
  const { p, id } = await setup();
  await createSnapshot(p, id, 'a');
  await trashDoc(p, id);
  await emptyTrash(p);
  assert.deepEqual(await readdir(path.join(p.dir, 'snapshots')), []);
});

test('백업: zip을 풀면 그대로 열리는 프로젝트, 정해진 개수만 남긴다', async () => {
  const { p, id } = await setup();
  await writeDoc(p, id, '# 1장\n\n닭이 앉았다\n');
  await writeFile(path.join(p.dir, 'docs', '.inkbread-tmp-x'), '임시');
  const root = await tmpDir();
  const file = await backupProject(p, root);
  const files = unzipSync(new Uint8Array(await readFile(file)));
  assert.deepEqual(Object.keys(files).sort(), ['docs/' + id + '.md', 'project.json']);
  assert.equal(strFromU8(files[`docs/${id}.md`]), '# 1장\n\n닭이 앉았다\n');
  assert.equal(JSON.parse(strFromU8(files['project.json'])).id, p.data.id);

  for (let i = 0; i < 5; i++) await backupProject(p, root, 3, new Date(Date.now() + (i + 1) * 1000));
  const left = await listBackups(p, root);
  assert.equal(left.length, 3);
});

test('충돌: 다른 곳에서 바뀐 본문은 덮어쓰지 않는다, 내 것으로 덮기(force) 가능', async () => {
  const { p, id } = await setup();
  await writeDoc(p, id, '내 글');
  await writeFile(path.join(p.dir, 'docs', `${id}.md`), '다른 기기에서 쓴 글');
  assert.equal(await changedOnDisk(p, id), true);
  await assert.rejects(writeDoc(p, id, '내 글 이어서'), ConflictError);
  assert.equal(await readFile(path.join(p.dir, 'docs', `${id}.md`), 'utf8'), '다른 기기에서 쓴 글');
  await writeDoc(p, id, '내 글 이어서', { force: true });
  assert.equal(await changedOnDisk(p, id), false);
});

test('충돌: 다시 읽으면 그 내용 기준으로 저장된다', async () => {
  const { p, id } = await setup();
  await writeFile(path.join(p.dir, 'docs', `${id}.md`), '밖에서 고침');
  assert.equal(await readDoc(p, id), '밖에서 고침');
  await writeDoc(p, id, '이어서 씀');
});

test('충돌: project.json이 밖에서 바뀌면 바인더 저장을 멈춘다', async () => {
  const { p } = await setup();
  const other = await openProject(p.dir); // 다른 기기라고 치자
  other.data.title = '다른 기기에서 바꾼 제목';
  await saveProject(other);
  p.data.title = '여기서 바꾼 제목';
  await assert.rejects(saveProject(p), ConflictError);
  assert.equal((await openProject(p.dir)).data.title, '다른 기기에서 바꾼 제목');
});

test('같은 문서를 빠르게 여러 번 저장해도 충돌로 오인하지 않는다', async () => {
  const { p, id } = await setup();
  await Promise.all(Array.from({ length: 20 }, (_, i) => writeDoc(p, id, `판 ${i}`)));
  assert.equal(await readDoc(p, id), '판 19');
});

test('클라우드 충돌 사본 찾기', async () => {
  const { p, id } = await setup();
  const names = [`${id} (홍길동's conflicted copy 2026-12-19).md`, `${id} 2.md`, `${id} (1).md`, `${id}-DESKTOP-1A2B.md`];
  for (const n of names) await writeFile(path.join(p.dir, 'docs', n), 'x');
  await writeFile(path.join(p.dir, 'docs', 'zzzzzzzzzzzz 2.md'), 'x'); // 없는 문서
  await writeFile(path.join(p.dir, 'project 2.json'), '{}');
  await writeFile(path.join(p.dir, 'project.json.v1.bak'), '{}');
  const found = await findConflictFiles(p);
  assert.deepEqual(found.map((f) => f.target).sort(), [id, id, id, id, 'project.json'].sort());
});

test('스냅샷을 찍어도 충돌 판정 기준은 그대로: 다른 곳에서 바뀐 본문을 몰래 덮지 않는다', async () => {
  const { p, id } = await setup();
  await writeDoc(p, id, '화면의 글');
  await writeFile(path.join(p.dir, 'docs', `${id}.md`), '다른 기기의 글');
  await createSnapshot(p, id, '중간');
  await assert.rejects(writeDoc(p, id, '화면의 글 + 이어 쓴 글'), ConflictError);
  assert.equal(await changedOnDisk(p, id), true);
  // 되돌리기도 다른 곳에서 바뀐 본문을 덮지 않는다
  const snaps = await listSnapshots(p, id);
  await assert.rejects(restoreSnapshot(p, id, snaps[0].id), ConflictError);
  assert.equal(await readFile(path.join(p.dir, 'docs', `${id}.md`), 'utf8'), '다른 기기의 글');
});

test('스냅샷을 동시에 여러 개 찍어도 목록에서 빠지지 않는다', async () => {
  const { p, id } = await setup();
  await writeDoc(p, id, '글');
  await Promise.all(Array.from({ length: 8 }, (_, i) => createSnapshot(p, id, `s${i}`)));
  assert.equal((await listSnapshots(p, id)).length, 8);
});

test('손상된 스냅샷 목록의 이상한 ID는 무시하고 지우기도 거부', async () => {
  const { p, id } = await setup();
  await writeDoc(p, id, '글');
  await createSnapshot(p, id, '정상');
  const index = path.join(p.dir, 'snapshots', id, 'index.json');
  const list = JSON.parse(await readFile(index, 'utf8'));
  list.push({ id: '../../docs/x', name: '나쁜', created: '', chars: 0 }, null, 3);
  await writeFile(index, JSON.stringify(list));
  assert.deepEqual((await listSnapshots(p, id)).map((s) => s.name), ['정상']);
  await assert.rejects(deleteSnapshot(p, id, '../../docs/x'), /잘못된 스냅샷 ID/);
});
