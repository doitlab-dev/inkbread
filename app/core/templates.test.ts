import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createProject, openProject, readDoc } from './project.js';
import { TEMPLATES } from './templates.js';
import { tmpDir } from './testutil.js';

test('템플릿 10종 모두: 만든 뒤 다시 열리고, 문서마다 본문 파일이 있다', async () => {
  assert.equal(TEMPLATES.length, 10);
  assert.equal(new Set(TEMPLATES.map((t) => t.id)).size, 10);
  for (const t of TEMPLATES) {
    const made = await createProject(await tmpDir(), t.name.replace(/·/g, ' '), t.id);
    const p = await openProject(made.dir);
    assert.deepEqual(p.data, made.data);
    assert.equal(p.data.template, t.id);
    const ids = Object.keys(p.data.docs);
    assert.ok(ids.some((id) => p.data.docs[id].kind === 'text'), t.name);
    for (const id of ids) assert.equal(await readDoc(p, id), '');
  }
});

test('웹소설: 권 아래 회차, 연재됨 상태. 없는 템플릿은 만들지 않는다', async () => {
  const { data } = await createProject(await tmpDir(), 'a', 'webnovel');
  const [book] = data.binder.body;
  assert.equal(data.docs[book.id].kind, 'folder');
  assert.deepEqual(book.children.map((n) => data.docs[n.id].title), ['제목 없음', '제목 없음', '제목 없음']);
  assert.ok(data.statuses.some((s) => s.name === '연재됨'));
  await assert.rejects(createProject(await tmpDir(), 'a', 'nope'), /없는 템플릿/);
});
