import { test } from 'node:test';
import assert from 'node:assert/strict';
import { moveDoc, updateDocMeta } from './binder.js';
import { episodeNumbers, stockOf } from './episodes.js';
import { createDoc, createProject } from './project.js';
import { tmpDir } from './testutil.js';

test('회차 번호: 권이 바뀌어도 이어지고, 순서를 바꾸면 따라 바뀐다. 앞부분·자료는 세지 않는다', async () => {
  const p = await createProject(await tmpDir(), 'a', 'webnovel');
  const book = p.data.binder.body[0];
  const [one, two] = book.children.map((n) => n.id);
  await createDoc(p, '프롤로그', 'text', { section: 'front' });
  const vol2 = await createDoc(p, '2권', 'folder');
  const four = await createDoc(p, '새 문서', 'text', { parentId: vol2 });
  assert.deepEqual([...episodeNumbers(p.data).values()], [1, 2, 3, 4]);
  assert.equal(episodeNumbers(p.data).get(four), 4);
  await moveDoc(p, one, { parentId: book.id, index: 1 });
  assert.deepEqual([episodeNumbers(p.data).get(two), episodeNumbers(p.data).get(one)], [1, 2]);
});

test('비축분: 완료했지만 연재하지 않은 회차. 상태 이름을 바꿔도 센다', async () => {
  const p = await createProject(await tmpDir(), 'a', 'webnovel');
  const ids = p.data.binder.body[0].children.map((n) => n.id);
  await updateDocMeta(p, ids[0], { status: 'published' });
  await updateDocMeta(p, ids[1], { status: 'done' });
  await updateDocMeta(p, p.data.binder.research[0].children[0].id, { status: 'done' });
  p.data.statuses.find((s) => s.id === 'done')!.name = '탈고';
  assert.deepEqual(stockOf(p.data), { stock: 1, published: 1 });
  p.data.statuses = p.data.statuses.filter((s) => s.id !== 'published');
  assert.equal(stockOf(p.data), null);
  assert.equal(stockOf((await createProject(await tmpDir(), 'b', 'novel')).data), null);
});
