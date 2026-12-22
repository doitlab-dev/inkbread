import { test } from 'node:test';
import assert from 'node:assert/strict';
import { emptyProject, newDocMeta, newId, ID_PATTERN, ProjectFormatError, validateProject } from './schema.js';
import { migrate, NewerFormatError } from './migrate.js';

const sample = () => {
  const p = emptyProject('소설', 'blank');
  const folder = newId();
  const doc = newId();
  p.docs[folder] = newDocMeta('1부', 'folder');
  p.docs[doc] = newDocMeta('1장', 'text');
  p.binder.body.push({ id: folder, children: [{ id: doc, children: [] }] });
  return { p, folder, doc };
};

const problems = (raw: unknown) => {
  try {
    validateProject(raw);
    return [];
  } catch (e) {
    assert.ok(e instanceof ProjectFormatError);
    return e.problems;
  }
};

test('새 ID는 파일 이름으로 안전한 형식', () => {
  for (let i = 0; i < 100; i++) assert.match(newId(), ID_PATTERN);
});

test('빈 프로젝트와 문서가 든 프로젝트는 통과', () => {
  assert.deepEqual(problems(emptyProject('a', 'blank')), []);
  assert.deepEqual(problems(sample().p), []);
});

test('JSON으로 저장했다 읽어도 그대로', () => {
  const { p } = sample();
  assert.deepEqual(validateProject(JSON.parse(JSON.stringify(p))), p);
});

test('바인더와 docs가 어긋나면 거부', () => {
  const a = sample();
  delete a.p.docs[a.doc];
  assert.ok(problems(a.p).some((m) => m.includes('docs에 없습니다')));

  const b = sample();
  b.p.binder.body = [];
  assert.ok(problems(b.p).some((m) => m.includes('바인더에 없습니다')));

  const c = sample();
  c.p.binder.trash.push({ id: c.doc, children: [] });
  assert.ok(problems(c.p).some((m) => m.includes('두 번')));
});

test('경로 문자가 든 문서 ID는 거부', () => {
  const { p } = sample();
  (p.docs as Record<string, unknown>)['../../etc'] = newDocMeta('x', 'text');
  p.binder.body.push({ id: '../../etc', children: [] });
  assert.ok(problems(p).some((m) => m.includes('../../etc')));
});

test('상속된 이름(toString 등)을 문서 ID로 인정하지 않는다', () => {
  const { p } = sample();
  p.binder.body.push({ id: 'toString', children: [] });
  assert.ok(problems(p).length > 0);
});

test('너무 깊은 바인더는 손상으로 거부 (스택 넘침 대신)', () => {
  const { p } = sample();
  let node = p.binder.body[0];
  for (let i = 0; i < 100; i++) {
    const id = newId();
    p.docs[id] = newDocMeta(`${i}`, 'folder');
    const child = { id, children: [] };
    node.children.push(child);
    node = child;
  }
  assert.ok(problems(p).some((m) => m.includes('너무 깊습니다')));
});

test('목표 분량·작성 기록은 0 이상의 정수만', () => {
  const a = sample();
  for (const bad of [{ value: 10.5, unit: 'chars' }, { value: 0, unit: 'pages' }, { value: 10, unit: '매' }, 10]) {
    (a.p.docs[a.doc] as unknown as Record<string, unknown>).target = bad;
    assert.ok(problems(a.p).length > 0, JSON.stringify(bad));
  }
  a.p.docs[a.doc].target = { value: 20, unit: 'pages' };
  assert.deepEqual(problems(a.p), []);
  (a.p as unknown as Record<string, unknown>).target = -1;
  assert.ok(problems(a.p).length > 0);
  const b = sample();
  b.p.writingHistory['2026-12-19'] = 1.5;
  assert.ok(problems(b.p).length > 0);
});

test('문서 정보 필드가 잘못되면 거부', () => {
  const { p, doc } = sample();
  (p.docs[doc] as unknown as Record<string, unknown>).keywords = '빵집';
  assert.ok(problems(p).length > 0);
});

test('migrate: 지금 형식은 그대로, 새 형식은 업데이트 안내, 버전 없으면 거부', () => {
  const { p } = sample();
  const r = migrate(JSON.parse(JSON.stringify(p)));
  assert.equal(r.migrated, false);
  assert.throws(() => migrate({ ...p, formatVersion: 99 }), NewerFormatError);
  assert.throws(() => migrate({ ...p, formatVersion: undefined }), ProjectFormatError);
  assert.throws(() => migrate([]), ProjectFormatError);
});

test('migrate: 형식 1의 목표(글자 수)에 단위가 붙고 나머지는 그대로', () => {
  const { p, folder, doc } = sample();
  const { target: _, terms: _t, words: _w, ...v1 } = JSON.parse(JSON.stringify(p));
  v1.formatVersion = 1;
  v1.docs[doc].target = 3000;
  v1.docs[folder].target = 0;
  const r = migrate(v1);
  assert.equal(r.migrated, true);
  assert.equal(r.from, 1);
  p.docs[doc].target = { value: 3000, unit: 'chars' };
  assert.deepEqual(r.project, p);
  v1.docs[doc].target = -5;
  assert.throws(() => migrate(v1), ProjectFormatError);
});

test('migrate: 형식 2에 교정 사전이 빈 채로 생기고 나머지는 그대로', () => {
  const { p } = sample();
  const { terms: _t, words: _w, ...v2 } = JSON.parse(JSON.stringify(p));
  const r = migrate({ ...v2, formatVersion: 2 });
  assert.deepEqual([r.migrated, r.from], [true, 2]);
  assert.deepEqual(r.project, p);
  assert.ok(problems({ ...p, terms: [{ wrong: '', right: 'a' }] } as typeof p).length > 0);
});
