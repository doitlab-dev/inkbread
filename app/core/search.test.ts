// 찾기·바꾸기: 한 문서(findText)와 프로젝트 전체(projectSearch)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { findInDoc, replaceInDoc } from './findText.js';
import { docToMarkdown, markdownToDoc } from './markdown.js';
import { replaceInProject, searchProject } from './projectSearch.js';
import { changedOnDisk, createDoc, createProject, readDoc, rewriteDoc, writeDoc } from './project.js';
import { listSnapshots, readSnapshot, restoreSnapshot } from './snapshots.js';
import { trashDoc } from './binder.js';
import { tmpDir } from './testutil.js';

const find = (md: string, query: string, matchCase = false) => findInDoc(markdownToDoc(md), { query, matchCase }).map((m) => m.text);
const replace = (md: string, query: string, to: string, matchCase = false) => {
  const r = replaceInDoc(markdownToDoc(md), { query, matchCase }, to);
  return [docToMarkdown(r.doc), r.count];
};

test('찾기: 서식이 끼어도 보이는 글자대로, 마크다운 기호는 찾지 않는다', () => {
  assert.equal(find('안**녕**하세요', '안녕하').length, 1);
  assert.equal(find('# 안녕\n\n안녕 **안녕**', '안녕').length, 3);
  assert.equal(find('**굵게**', '*').length, 0);
  assert.equal(find('가\n\n나', '가나').length, 0); // 문단을 넘지 않는다
  assert.equal(find('가나', '').length, 0);
});

test('찾기: 대소문자, 특수 문자, 자모가 풀린 글', () => {
  assert.deepEqual(find('Tom tom', 'tom'), ['Tom', 'tom']);
  assert.deepEqual(find('Tom tom', 'tom', true), ['tom']);
  assert.deepEqual(find('뭐(진짜)? 뭐', '(진짜)?'), ['(진짜)?']);
  assert.deepEqual(find('a.b axb', 'a.b'), ['a.b']);
  assert.equal(find('민준이 민준'.normalize('NFD'), '민준').length, 2);
  assert.equal(find('각'.normalize('NFD'), '가').length, 0);
  assert.equal(find('민' + '준'.normalize('NFD') + '이', '민준이').length, 1); // 두 가지가 섞인 글
  assert.equal(find('가\\\n나', '가\n나').length, 0);
});

test('찾기: 앞뒤 글과 위치', () => {
  const [m] = findInDoc(markdownToDoc('첫 줄\n\n그때 민준이 왔다'), { query: '민준', matchCase: false });
  assert.deepEqual([m.before, m.text, m.after], ['그때 ', '민준', '이 왔다']);
  assert.equal(markdownToDoc('첫 줄\n\n그때 민준이 왔다').textBetween(m.from, m.to), '민준');
});

test('바꾸기: 서식·줄바꿈·장면 구분은 그대로, 길이가 달라도 모두', () => {
  assert.deepEqual(replace('민준과 **민준**, *민준*\\\n민준\n\n* * *\n\n민준', '민준', '서연이'), ['서연이과 **서연이**, *서연이*\\\n서연이\n\n* * *\n\n서연이\n', 5]);
  assert.deepEqual(replace('안**녕**', '안녕', '잘가'), ['잘가\n', 1]);
  assert.deepEqual(replace('가 가', '가', ''), ['&#32;\n', 2]);
  assert.deepEqual(replace('가', '가', '$& **나** &amp;')[1], 1);
  assert.equal(markdownToDoc(replace('가', '가', '$& **나** &amp;')[0] as string).textContent, '$& **나** &amp;'); // 바꿀 말은 글자 그대로
  assert.deepEqual(replace('가가', '가', '가가'), ['가가가가\n', 2]); // 바꾼 글을 다시 바꾸지 않는다
});

async function setup() {
  const p = await createProject(await tmpDir(), '소설');
  const ids: string[] = [];
  for (const [title, body] of [['1장', '민준이 왔다. 민준!'], ['2장', '**민준**'], ['3장', '아무도 없다'], ['버린 글', '민준']]) {
    const id = await createDoc(p, title, 'text');
    await writeDoc(p, id, body);
    ids.push(id);
  }
  await trashDoc(p, ids[3]);
  return { p, ids, file: (id: string) => path.join(p.dir, 'docs', `${id}.md`) };
}
const q = { query: '민준', matchCase: false };

test('전체 찾기: 바인더 순서, 휴지통 제외, 못 읽은 문서 알림', async () => {
  const { p, ids, file } = await setup();
  await rm(file(ids[2]));
  const r = await searchProject(p, q);
  assert.deepEqual(r.docs.map((d) => [d.id, d.count]), [[ids[0], 2], [ids[1], 1]]);
  assert.deepEqual(r.failed, [ids[2]]);
});

test('전체 바꾸기: 고른 문서만, 문서마다 스냅샷, 되돌릴 수 있다', async () => {
  const { p, ids, file } = await setup();
  const r = await replaceInProject(p, [ids[0], ids[2], ids[3]], q, '서연', ids[0]);
  assert.deepEqual(r, { changed: [{ id: ids[0], count: 2 }], failed: [], open: '서연이 왔다. 서연!\n' });
  assert.equal(await readFile(file(ids[1]), 'utf8'), '**민준**'); // 고르지 않음
  assert.equal(await readFile(file(ids[3]), 'utf8'), '민준'); // 휴지통
  assert.deepEqual(await listSnapshots(p, ids[2]), []); // 바뀐 것이 없으면 스냅샷도 없다
  const [snap] = await listSnapshots(p, ids[0]);
  assert.equal(snap.name, "바꾸기 전 ('민준' → '서연')");
  assert.equal(await readSnapshot(p, ids[0], snap.id), '민준이 왔다. 민준!');
  assert.equal(await changedOnDisk(p, ids[0]), false); // 바꾼 뒤 저장이 충돌로 막히지 않는다
  assert.equal(await restoreSnapshot(p, ids[0], snap.id), '민준이 왔다. 민준!');
});

test('전체 바꾸기: 한 문서가 실패해도 나머지는 바뀌고, 스냅샷을 못 남긴 문서는 그대로', async () => {
  const { p, ids, file } = await setup();
  // 1장의 스냅샷 자리에 파일을 둬서 스냅샷을 못 만들게 한다
  await writeFile(path.join(p.dir, 'snapshots'), '').catch(() => {});
  let r = await replaceInProject(p, ids, q, '서연', null);
  assert.deepEqual(r.changed, []);
  assert.deepEqual(r.failed.map((f) => f.id), [ids[0], ids[1]]);
  assert.equal(await readFile(file(ids[0]), 'utf8'), '민준이 왔다. 민준!');
  await rm(path.join(p.dir, 'snapshots'));
  await rm(file(ids[0]));
  r = await replaceInProject(p, ids, q, '서연', null);
  assert.deepEqual(r.changed, [{ id: ids[1], count: 1 }]);
  assert.deepEqual(r.failed.map((f) => f.id), [ids[0]]);
});

test('rewriteDoc: 그사이 다른 곳에서 바뀌었으면 쓰지 않고, 충돌 판정 기준도 그대로', async () => {
  const { p, ids, file } = await setup();
  await readDoc(p, ids[0]);
  await writeFile(file(ids[0]), '다른 기기의 글');
  await assert.rejects(rewriteDoc(p, ids[0], '민준이 왔다. 민준!', '서연'), { name: 'ConflictError' });
  assert.equal(await readFile(file(ids[0]), 'utf8'), '다른 기기의 글');
  await assert.rejects(writeDoc(p, ids[0], '화면의 옛 글'), { name: 'ConflictError' });
});

test('바꾸기: 링크가 일부에만 걸린 글은 링크를 넓히지 않고, 같은 말로 바꾸면 그대로 둔다', () => {
  const md = '[서울](doc:aaaaaaaaaaaa)역\n';
  const swap = (query: string, to: string) => docToMarkdown(replaceInDoc(markdownToDoc(md), { query, matchCase: false }, to).doc);
  assert.equal(swap('서울역', '서울역'), md);
  assert.equal(swap('서울역', '부산역'), '부산역\n');
  assert.equal(swap('서울', '부산'), '[부산](doc:aaaaaaaaaaaa)역\n');
});
