import assert from 'node:assert/strict';
import { test } from 'node:test';
import { emptyBook } from './schema.js';
import { checkStore, STORE_URLS, STORES, type CoverInfo } from './stores.js';

const store = (id: string) => STORES.find((s) => s.id === id)!;
const book = { ...emptyBook(), author: '김작가', description: '소개' };
const cover = (width: number, height: number, type: CoverInfo['type'] = 'jpg', bytes = 1000): CoverInfo => ({ width, height, type, bytes });
const fixes = (id: string, c: CoverInfo | 'broken' | null, b = book) => checkStore(store(id), b, c).filter((x) => x.level === 'fix').map((x) => x.text);

test('서점 여섯 곳, 주소는 모두 https', () => {
  assert.deepEqual(STORES.map((s) => s.id).sort(), ['apple', 'google', 'kdp', 'kyobo', 'ridi', 'yes24']);
  for (const u of STORE_URLS) assert.equal(new URL(u).protocol, 'https:');
});

test('표지 규격: 경계값, 형식, 용량, 규격이 없는 곳', () => {
  assert.deepEqual(fixes('google', cover(640, 960, 'png')), []);
  assert.match(fixes('google', cover(639, 960))[0], /640/);
  assert.match(fixes('google', cover(5000, 7201))[0], /7,200/);
  assert.deepEqual(fixes('apple', cover(1400, 2100, 'png')), []);
  assert.match(fixes('apple', cover(1399, 2100))[0], /1,400/);
  assert.deepEqual(fixes('kdp', cover(625, 1000)), []);
  assert.match(fixes('kdp', cover(700, 999))[0], /625×1,000/);
  assert.match(fixes('kdp', cover(1600, 2560, 'png'))[0], /JPG/);
  assert.match(fixes('kdp', cover(1600, 2560, 'jpg', 50 * 1024 * 1024))[0], /50MB/);
  assert.deepEqual(fixes('kyobo', cover(10, 10)), []);
  assert.equal(fixes('kyobo', null).length, 1);
  assert.equal(fixes('google', 'broken').length, 1);
});

test('책 정보: 지은이·ISBN', () => {
  assert.equal(fixes('google', cover(1600, 2560), { ...book, author: ' ' }).length, 1);
  assert.equal(fixes('google', cover(1600, 2560), { ...book, isbn: '123' }).length, 1);
  const isbn = (id: string) => checkStore(store(id), book, null).find((c) => c.text.includes('ISBN'))!.level;
  assert.deepEqual([isbn('google'), isbn('kyobo')], ['ok', 'note']);
});
