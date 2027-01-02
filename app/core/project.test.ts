import { test } from 'node:test';
import assert from 'node:assert/strict';
import { TEMPLATES } from './templates.js';
import { mkdir, readdir, readFile, rm, utimes, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { checkProjectName, createDoc, createProject, openProject, ProjectError, readDoc, saveProject, untitledName, writeDoc } from './project.js';
import { setTitle } from './binder.js';
import { newDocMeta, newId, ProjectFormatError } from './schema.js';
import { NewerFormatError } from './migrate.js';
import { addRecent, loadRecent, normalizePlace, removeRecent, updateRecent } from './recent.js';
import { tmpDir } from './testutil.js';

test('만들기 → 문서 만들고 쓰기 → 다시 열기', async () => {
  const parent = await tmpDir();
  const p = await createProject(parent, '잉크 냄새');
  assert.equal(p.dir, path.join(parent, '잉크 냄새'));
  const part = await createDoc(p, '1부', 'folder');
  const id = await createDoc(p, '1장', 'text', { parentId: part });
  await writeDoc(p, id, '# 1장\n\n그날 아침 빵집 앞을 지나던 그는\n');

  const q = await openProject(p.dir);
  assert.deepEqual(q.data, p.data);
  assert.deepEqual(q.data.binder.body, [{ id: part, children: [{ id, children: [] }] }]);
  assert.equal(await readDoc(q, id), '# 1장\n\n그날 아침 빵집 앞을 지나던 그는\n');
  assert.equal(await readDoc(q, part), '');
  assert.deepEqual((await readdir(p.dir)).sort(), ['docs', 'project.json']);
});

test('보던 자리: 다시 열어도 남고, 목록에 없으면 두지 않고, 이상한 값은 버린다', async () => {
  const file = path.join(await tmpDir(), 'recent.json');
  await addRecent(file, { dir: '/a', title: 'a' });
  await updateRecent(file, '/a', { place: { doc: 'd1', collapsed: ['f1'] } });
  await updateRecent(file, '/b', { place: { doc: 'd2', collapsed: [] } });
  const [a, ...rest] = await addRecent(file, { dir: '/a', title: '새 이름' });
  assert.deepEqual([a.title, a.place, rest.length], ['새 이름', { doc: 'd1', collapsed: ['f1'] }, 0]);
  assert.deepEqual(normalizePlace({ doc: 3, collapsed: ['x', 1] }), { doc: null, collapsed: ['x'] });
  assert.deepEqual(normalizePlace(undefined), { doc: null, collapsed: [] });
});

test('이름 없이 만들기: 겹치지 않는 이름을 쓰고, 나중에 바꿔도 폴더는 그대로', async () => {
  const parent = await tmpDir();
  assert.equal(await untitledName(parent), '제목 없는 글');
  const p = await createProject(parent, '제목 없는 글', 'blank');
  assert.equal(await untitledName(parent), '제목 없는 글 2');
  await setTitle(p, ' 잉크 냄새 ');
  assert.throws(() => setTitle(p, '  '), ProjectError);
  const q = await openProject(p.dir);
  assert.equal(q.data.title, '잉크 냄새');
  assert.equal(path.basename(q.dir), '제목 없는 글');
});

test('본문 파일이 없으면 빈 문서로 넘기지 않고 오류 (동기화 덜 된 원고를 빈 파일로 덮지 않게)', async () => {
  const p = await createProject(await tmpDir(), 'a');
  const id = await createDoc(p, '1장', 'text');
  await rm(path.join(p.dir, 'docs', `${id}.md`));
  await assert.rejects(readDoc(p, id), /본문 파일을 찾을 수 없습니다/);
});

test('없는 문서·경로 문자·상속 이름 ID는 거부 (프로젝트 밖 파일을 못 건드린다)', async () => {
  const p = await createProject(await tmpDir(), 'a');
  await assert.rejects(readDoc(p, 'abcdefabcdef'), ProjectError);
  await assert.rejects(readDoc(p, '../project'), ProjectError);
  await assert.rejects(readDoc(p, 'constructor'), ProjectError);
  await assert.rejects(writeDoc(p, '../../evil', 'x'), ProjectError);
  await assert.rejects(createDoc(p, 'x', 'text', { parentId: 'abcdefabcdef' }), ProjectError);
});

test('잘못된 상태는 저장하지 않고 기존 파일을 지킨다', async () => {
  const p = await createProject(await tmpDir(), 'a');
  await createDoc(p, '1장', 'text');
  const before = await readFile(path.join(p.dir, 'project.json'), 'utf8');
  p.data.binder.body.push({ id: newId(), children: [] }); // docs에 없는 문서
  await assert.rejects(saveProject(p), ProjectFormatError);
  assert.equal(await readFile(path.join(p.dir, 'project.json'), 'utf8'), before);
});

test('이미 내용이 있는 폴더에는 만들지 않는다 (OS가 만든 파일만 있으면 괜찮다)', async () => {
  const parent = await tmpDir();
  await mkdir(path.join(parent, 'a'));
  await writeFile(path.join(parent, 'a', 'note.txt'), '중요한 파일');
  await assert.rejects(createProject(parent, 'a'), /이미 내용이 있는 폴더/);
  assert.equal(await readFile(path.join(parent, 'a', 'note.txt'), 'utf8'), '중요한 파일');

  await mkdir(path.join(parent, 'b'));
  await writeFile(path.join(parent, 'b', 'desktop.ini'), '');
  await writeFile(path.join(parent, 'b', '.DS_Store'), '');
  await createProject(parent, 'b');
});

test('프로젝트 이름 검사', () => {
  assert.equal(checkProjectName('장편 소설 1'), null);
  assert.ok(checkProjectName(''));
  assert.ok(checkProjectName('a/b'));
  assert.ok(checkProjectName('a:b'));
  assert.ok(checkProjectName('끝에 점.'));
  assert.ok(checkProjectName('CON'));
});

test('프로젝트가 아닌 폴더, 깨진 JSON, 더 새 형식은 알아듣게 거부하고 파일은 건드리지 않는다', async () => {
  await assert.rejects(openProject(await tmpDir()), /프로젝트 폴더가 아닙니다/);

  const p = await createProject(await tmpDir(), 'a');
  const file = path.join(p.dir, 'project.json');
  await writeFile(file, '{ "formatVersion": 1, ');
  await assert.rejects(openProject(p.dir), ProjectFormatError);
  assert.equal(await readFile(file, 'utf8'), '{ "formatVersion": 1, ');

  const newer = JSON.stringify({ ...p.data, formatVersion: 99 });
  await writeFile(file, newer);
  await assert.rejects(openProject(p.dir), NewerFormatError);
  assert.equal(await readFile(file, 'utf8'), newer);
});

test('메모장이 붙인 BOM이 있어도 연다', async () => {
  const p = await createProject(await tmpDir(), 'a');
  await writeFile(path.join(p.dir, 'project.json'), '\uFEFF' + JSON.stringify(p.data));
  assert.equal((await openProject(p.dir)).data.title, 'a');
});

test('열 때 죽은 쓰기가 남긴 오래된 임시 파일만 정리', async () => {
  const p = await createProject(await tmpDir(), 'a');
  const stale = path.join(p.dir, 'docs', '.inkbread-tmp-x.md-1-a');
  await writeFile(stale, '반쯤 쓴 내용');
  const hourAgo = new Date(Date.now() - 3600_000);
  await utimes(stale, hourAgo, hourAgo);
  await writeFile(path.join(p.dir, 'docs', '.inkbread-tmp-y.md-2-b'), '다른 InkBread가 쓰는 중');
  await openProject(p.dir);
  assert.deepEqual(await readdir(path.join(p.dir, 'docs')), ['.inkbread-tmp-y.md-2-b']);
});

test('문서 300개 프로젝트 열기 (본문은 읽지 않는다)', async () => {
  const p = await createProject(await tmpDir(), '웹소설');
  const ids = Array.from({ length: 300 }, (_, i) => {
    const id = newId();
    p.data.docs[id] = newDocMeta(`${i + 1}화`, 'text');
    p.data.binder.body.push({ id, children: [] });
    return id;
  });
  await saveProject(p);
  const body = '그날 아침 빵집 앞을 지나던 그는 잉크 냄새가 밴 손끝으로 문고리를 잡았다. '.repeat(120); // 회차당 약 5천 자
  await Promise.all(ids.map((id) => writeDoc(p, id, body)));

  const t = performance.now();
  const q = await openProject(p.dir);
  const ms = performance.now() - t;
  console.log(`  문서 300개 열기: ${ms.toFixed(1)}ms`);
  assert.equal(Object.keys(q.data.docs).length, 300);
  assert.ok(ms < 500, `${ms}ms`);
});

test('최근 프로젝트 목록: 최신순, 중복 없음, 10개까지, 깨진 파일은 빈 목록', async () => {
  const f = path.join(await tmpDir(), 'recent.json');
  assert.deepEqual(await loadRecent(f), []);
  for (let i = 0; i < 12; i++) await addRecent(f, { dir: `/p/${i}`, title: `${i}` });
  await addRecent(f, { dir: '/p/5/', title: '5' }); // 끝 슬래시가 달라도 같은 프로젝트
  const list = await loadRecent(f);
  assert.equal(list.length, 10);
  assert.equal(list[0].dir, path.resolve('/p/5'));
  assert.equal(list.filter((e) => e.dir === path.resolve('/p/5')).length, 1);
  assert.equal((await removeRecent(f, '/p/5')).length, 9);
  await writeFile(f, 'not json');
  assert.deepEqual(await loadRecent(f), []);
});

test('최근 목록에 동시에 추가해도 하나도 사라지지 않는다', async () => {
  const f = path.join(await tmpDir(), 'recent.json');
  await Promise.all(Array.from({ length: 5 }, (_, i) => addRecent(f, { dir: `/q/${i}`, title: `${i}` })));
  assert.equal((await loadRecent(f)).length, 5);
});

test('만들다 실패하면 반쪽 폴더를 남기지 않아 같은 이름으로 다시 만들 수 있다', async () => {
  const parent = await tmpDir();
  // 제목이 글자가 아니면 project.json 저장 직전 검증에서 실패한다
  const novel = TEMPLATES.find((t) => t.id === 'short')!;
  const binder = novel.binder;
  novel.binder = { body: ['본문', [5 as unknown as string, []]] };
  await assert.rejects(createProject(parent, 'a', 'short')).finally(() => (novel.binder = binder));
  await assert.rejects(readdir(path.join(parent, 'a')), /ENOENT/);
  await createProject(parent, 'a', 'short');
});
