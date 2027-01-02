import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readdir, rm } from 'node:fs/promises';
import path from 'node:path';
import { createDoc, createProject, openProject, readDoc, writeDoc, type Project } from './project.js';
import { addWritten, duplicateDoc, emptyTrash, locate, moveDoc, purgeDoc, renameDoc, restoreDoc, setCollections, setNamedList, setSessionTarget, toggleBookmark, trashDoc, updateDocMeta } from './binder.js';
import type { BinderNode } from './schema.js';
import { tmpDir } from './testutil.js';

// 바인더를 제목 트리로 보여 준다: [['1부', ['1장', '2장']], '메모']
const shape = (p: Project, nodes: BinderNode[]): unknown[] =>
  nodes.map((n) => (n.children.length ? [p.data.docs[n.id].title, shape(p, n.children)] : p.data.docs[n.id].title));

async function setup() {
  const p = await createProject(await tmpDir(), '소설');
  const part = await createDoc(p, '1부', 'folder');
  const c1 = await createDoc(p, '1장', 'text', { parentId: part });
  const c2 = await createDoc(p, '2장', 'text', { parentId: part });
  const memo = await createDoc(p, '메모', 'text', { section: 'research' });
  return { p, part, c1, c2, memo };
}

test('이름 바꾸기·문서 정보 고치기가 저장된다, 빈 제목은 "제목 없음"', async () => {
  const { p, c1 } = await setup();
  await renameDoc(p, c1, '  1장 잉크 냄새  ');
  await updateDocMeta(p, c1, { synopsis: '빵집 앞에서', keywords: ['빵집'], target: { value: 3000, unit: 'chars' } });
  const q = await openProject(p.dir);
  assert.equal(q.data.docs[c1].title, '1장 잉크 냄새');
  assert.equal(q.data.docs[c1].synopsis, '빵집 앞에서');
  await renameDoc(p, c1, '   ');
  assert.equal(p.data.docs[c1].title, '제목 없음');
});

test('고칠 수 없는 항목·잘못된 값은 거부하고 그대로 둔다', async () => {
  const { p, c1 } = await setup();
  await assert.rejects(updateDocMeta(p, c1, { kind: 'folder' } as never));
  await assert.rejects(updateDocMeta(p, c1, { target: { value: -5, unit: 'chars' } }));
  assert.equal(p.data.docs[c1].target, null);
  assert.equal(p.data.docs[c1].kind, 'text');
});

test('순서 바꾸기, 다른 폴더로, 구역 맨 위로', async () => {
  const { p, part, c1, c2 } = await setup();
  await moveDoc(p, c2, { parentId: part, index: 0 });
  assert.deepEqual(shape(p, p.data.binder.body), [['1부', ['2장', '1장']]]);
  await moveDoc(p, c1, { section: 'body', index: 0 });
  assert.deepEqual(shape(p, p.data.binder.body), ['1장', ['1부', ['2장']]]);
  await moveDoc(p, c1, { parentId: c2 }); // 문서 아래에도 둘 수 있다 (스크리브너처럼)
  assert.deepEqual(shape(p, p.data.binder.body), [['1부', [['2장', ['1장']]]]]);
  assert.deepEqual(shape(await openProject(p.dir), (await openProject(p.dir)).data.binder.body), [['1부', [['2장', ['1장']]]]]);
});

test('자기 자신이나 자기 아래로는 못 옮긴다', async () => {
  const { p, part, c1 } = await setup();
  await assert.rejects(moveDoc(p, part, { parentId: part }), /자기 안으로/);
  await assert.rejects(moveDoc(p, part, { parentId: c1 }), /자기 안으로/);
  assert.deepEqual(shape(p, p.data.binder.body), [['1부', ['1장', '2장']]]);
});

test('휴지통으로 보내고 되돌리기 (폴더째)', async () => {
  const { p, part } = await setup();
  await trashDoc(p, part);
  assert.deepEqual(p.data.binder.body, []);
  assert.equal(locate(p, part)?.section, 'trash');
  await restoreDoc(p, part);
  assert.deepEqual(shape(p, p.data.binder.body), [['1부', ['1장', '2장']]]);
  await assert.rejects(restoreDoc(p, part), /휴지통에 있는 문서가 아닙니다/);
});

test('휴지통 비우기: 정보·본문 파일·북마크·컬렉션 참조까지 지운다', async () => {
  const { p, part, c1, memo } = await setup();
  p.data.bookmarks = [c1, memo];
  p.data.collections = [{ id: 'c', name: '복선', docIds: [c1, memo] }];
  await trashDoc(p, part);
  assert.equal(await emptyTrash(p), 3);
  const q = await openProject(p.dir);
  assert.deepEqual(Object.values(q.data.docs).map((d) => d.title), ['메모']);
  assert.deepEqual(q.data.bookmarks, [memo]);
  assert.deepEqual(q.data.collections[0].docIds, [memo]);
  assert.deepEqual(await readdir(path.join(p.dir, 'docs')), [`${memo}.md`]);
});

test('휴지통에서 하나만 아주 지운다: 아래까지 지우고, 나머지와 휴지통 밖은 그대로', async () => {
  const { p, part, c1, c2, memo } = await setup();
  await assert.rejects(purgeDoc(p, c1, [c1]), /휴지통에 있는/);
  await trashDoc(p, part);
  await trashDoc(p, memo);
  const all = [part, c1, c2];
  await assert.rejects(purgeDoc(p, part, [part, c1]), /다른 문서가 들어와/);
  await assert.rejects(purgeDoc(p, part, all, () => Promise.reject(new Error('백업 실패'))), /백업 실패/);
  assert.equal(await purgeDoc(p, part, all), 3);
  const q = await openProject(p.dir);
  assert.deepEqual(shape(q, q.data.binder.trash), ['메모']);
  assert.deepEqual(await readdir(path.join(p.dir, 'docs')), [`${memo}.md`]);
});

test('복제: 아래까지 글과 정보를 베껴 바로 뒤에 두고, 원본과 따로 고친다', async () => {
  const { p, part, c1, memo } = await setup();
  await writeDoc(p, c1, '원본 글\n');
  await updateDocMeta(p, c1, { synopsis: '줄거리', keywords: ['빵집'] });
  await toggleBookmark(p, c1);
  const copy = await duplicateDoc(p, part);
  const q = await openProject(p.dir);
  assert.deepEqual(shape(q, q.data.binder.body), [['1부', ['1장', '2장']], ['1부 사본', ['1장', '2장']]]);
  const inner = q.data.binder.body[1].children[0].id;
  assert.equal(q.data.binder.body[1].id, copy);
  assert.equal(await readDoc(q, inner), '원본 글\n');
  assert.deepEqual([q.data.docs[inner].synopsis, q.data.docs[inner].keywords, q.data.bookmarks], ['줄거리', ['빵집'], [c1]]);
  await writeDoc(q, inner, '고친 글\n');
  assert.equal(await readDoc(q, c1), '원본 글\n');
  // 읽지 못하는 문서가 있으면 아무것도 남기지 않는다
  const before = await readdir(path.join(q.dir, 'docs'));
  await rm(path.join(q.dir, 'docs', `${memo}.md`));
  await assert.rejects(duplicateDoc(q, memo));
  assert.deepEqual(await readdir(path.join(q.dir, 'docs')), before.filter((f) => f !== `${memo}.md`));
  await trashDoc(q, c1);
  await assert.rejects(duplicateDoc(q, c1), /휴지통/);
});

test('새 문서를 원하는 자리에 넣는다', async () => {
  const { p, part } = await setup();
  await createDoc(p, '0장', 'text', { parentId: part, index: 0 });
  await createDoc(p, '1.5장', 'text', { parentId: part, index: 2 });
  assert.deepEqual(shape(p, p.data.binder.body), [['1부', ['0장', '1장', '1.5장', '2장']]]);
  await assert.rejects(createDoc(p, 'x', 'text', { section: 'nope' as never }), /없는 구역/);
});

test('없는 문서는 거부', async () => {
  const { p } = await setup();
  await assert.rejects(moveDoc(p, 'abcdefabcdef', { section: 'body' }), /없는 문서/);
  await assert.rejects(trashDoc(p, 'constructor'), /없는 문서/);
});

test('바인더 작업이 겹쳐도 한 작업의 실패가 다른 작업을 되돌리지 않는다', async () => {
  const { p } = await setup();
  const ids = Object.keys(p.data.docs);
  const bad = updateDocMeta(p, ids[0], { nope: 1 } as never);
  const good = updateDocMeta(p, ids[1], { synopsis: '살아남아야 함' });
  const made = createDoc(p, '동시에 만든 문서', 'text');
  await assert.rejects(bad);
  await good;
  const newId = await made;
  const reopened = await openProject(p.dir);
  assert.equal(reopened.data.docs[ids[1]].synopsis, '살아남아야 함');
  assert.ok(reopened.data.docs[newId]);
  assert.equal(p.data.docs[ids[1]].synopsis, '살아남아야 함');
});

test('상태·라벨 목록: 지운 항목을 쓰던 문서는 없음이 되고, 잘못된 목록은 저장하지 않는다', async () => {
  const p = await createProject(await tmpDir(), '소설');
  const id = await createDoc(p, '1장', 'text');
  await setNamedList(p, 'labels', [{ id: 'a', name: ' 민준 시점 ', color: '#b4533c' }]);
  await updateDocMeta(p, id, { label: 'a', status: 'draft' });
  assert.equal(p.data.labels[0].name, '민준 시점');
  await assert.rejects(setNamedList(p, 'labels', [{ id: 'a', name: '가', color: 'url(x)' }]));
  await assert.rejects(setNamedList(p, 'statuses', [{ id: 'x', name: ' ' }]));
  assert.equal(p.data.docs[id].label, 'a');
  await setNamedList(p, 'labels', []);
  await setNamedList(p, 'statuses', [{ id: 'done', name: '끝' }]);
  assert.deepEqual([p.data.docs[id].label, p.data.docs[id].status], [null, null]);
});

test('북마크·컬렉션·작성 기록·오늘 목표', async () => {
  const p = await createProject(await tmpDir(), '소설');
  const id = await createDoc(p, '1장', 'text');
  await toggleBookmark(p, id);
  await setCollections(p, [{ id: 'c', name: '복선', docIds: [id, id, '없는문서'] }]);
  assert.deepEqual([p.data.bookmarks, p.data.collections[0].docIds], [[id], [id]]);
  await trashDoc(p, id);
  await emptyTrash(p);
  assert.deepEqual([p.data.bookmarks, p.data.collections[0].docIds], [[], []]);
  await assert.rejects(toggleBookmark(p, id));

  await addWritten(p, { '2026-12-22': 120 });
  await addWritten(p, { '2026-12-22': -20, '2026-12-23': -5 });
  assert.deepEqual(p.data.writingHistory, { '2026-12-22': 100, '2026-12-23': -5 });
  await assert.rejects(addWritten(p, { __proto__x: 1 }));
  await setSessionTarget(p, 3000);
  await assert.rejects(setSessionTarget(p, -1));
  assert.equal((await openProject(p.dir)).data.sessionTarget, 3000);
});
