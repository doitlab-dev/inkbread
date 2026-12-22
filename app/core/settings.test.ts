import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { cleanFontFamily, DEFAULT_SETTINGS, flushSettings, loadSettings, normalizeView, updateView, removeFormat, saveFormat, updateExports } from './settings.js';
import { tmpDir } from './testutil.js';

test('설정 파일이 없거나 깨졌으면 기본값', async () => {
  const dir = await tmpDir();
  assert.deepEqual(await loadSettings(path.join(dir, 'none.json')), DEFAULT_SETTINGS);
  await writeFile(path.join(dir, 'bad.json'), '{ 깨짐');
  assert.deepEqual(await loadSettings(path.join(dir, 'bad.json')), DEFAULT_SETTINGS);
});

test('보기 설정을 바꾸면 저장되고, 범위 밖 값은 끝값으로', async () => {
  const file = path.join(await tmpDir(), 'settings.json');
  let s = await updateView(file, { fontSize: 99, lineHeight: 0.5, firstLineIndent: true, fontFamily: 'Nanum Myeongjo' });
  assert.deepEqual(s.view, { fontFamily: 'Nanum Myeongjo', fontSize: 32, lineHeight: 1.2, lineWidth: 'normal', firstLineIndent: true, spellcheck: true });
  assert.equal((await updateView(file, { lineWidth: 'wide' })).view.lineWidth, 'wide');
  assert.equal((await updateView(file, { lineWidth: 'toString' })).view.lineWidth, 'wide'); // 모르는 값은 무시
  await updateView(file, { lineWidth: 'normal' });
  s = await updateView(file, { fontSize: 20 }); // 나머지는 그대로
  assert.deepEqual(s.view, { fontFamily: 'Nanum Myeongjo', fontSize: 20, lineHeight: 1.2, lineWidth: 'normal', firstLineIndent: true, spellcheck: true });
  assert.deepEqual((await loadSettings(file)).view, s.view);
  s = await updateView(file, { fontFamily: null }); // 기본 글꼴로
  assert.equal(s.view.fontFamily, null);
  assert.match(await readFile(file, 'utf8'), /"fontSize": 20/);
});

test('여러 번 겹쳐 바꿔도 하나도 빠지지 않는다', async () => {
  const file = path.join(await tmpDir(), 'settings.json');
  await Promise.all([updateView(file, { fontSize: 21 }), updateView(file, { lineHeight: 2 }), updateView(file, { firstLineIndent: true, spellcheck: true })]);
  assert.deepEqual((await loadSettings(file)).view, { fontFamily: null, fontSize: 21, lineHeight: 2, lineWidth: 'normal', firstLineIndent: true, spellcheck: true });
});

test('CSS에 들어갈 수 없는 글꼴 이름·이상한 값은 받지 않는다', () => {
  assert.equal(cleanFontFamily('a"; } body { display:none'), null);
  assert.equal(cleanFontFamily('  본명조  '), '본명조');
  assert.equal(cleanFontFamily(''), null);
  assert.equal(cleanFontFamily(3), null);
  assert.deepEqual(normalizeView({ fontSize: 'big', lineHeight: NaN, firstLineIndent: 'yes' }), DEFAULT_SETTINGS.view);
});

test('글꼴 이름: 제어 문자·줄바꿈은 막고, 괄호·작은따옴표는 받는다. 쓸 수 없는 이름이면 지금 글꼴 유지', () => {
  assert.equal(cleanFontFamily('Font\fName'), null);
  assert.equal(cleanFontFamily('Font\u2028Name'), null);
  assert.equal(cleanFontFamily("Hiragino Sans (W3) O'Neil"), "Hiragino Sans (W3) O'Neil");
  const base = { ...DEFAULT_SETTINGS.view, fontFamily: '본명조' };
  assert.equal(normalizeView({ fontFamily: 'a"b' }, base).fontFamily, '본명조');
  assert.equal(normalizeView({ fontFamily: undefined }, base).fontFamily, '본명조');
  assert.equal(normalizeView({ fontFamily: null }, base).fontFamily, null);
});

test('설정 파일을 못 읽으면(잠김 등) 저장하지 않고 오류: 기존 설정을 기본값으로 덮지 않는다', async () => {
  const dir = await tmpDir();
  const file = path.join(dir, 'settings.json');
  await mkdir(file); // 읽으면 EISDIR
  await assert.rejects(updateView(file, { fontSize: 20 }));
  assert.deepEqual(await loadSettings(file), DEFAULT_SETTINGS); // 화면은 기본값으로라도 열린다
});

test('파일의 다른 항목은 그대로 두고, 설정 폴더가 없어도 만든다', async () => {
  const file = path.join(await tmpDir(), '새 폴더', 'settings.json');
  await updateView(file, { fontSize: 18 });
  const raw = JSON.parse(await readFile(file, 'utf8'));
  raw.future = { keep: true };
  await writeFile(file, JSON.stringify(raw));
  await updateView(file, { lineHeight: 2 });
  const after = JSON.parse(await readFile(file, 'utf8'));
  assert.deepEqual(after.future, { keep: true });
  assert.equal(after.view.fontSize, 18);
  await flushSettings();
});

test('[리뷰] 내보내기 서식은 한 건씩 바꾼다: 화면이 빈 목록을 들고 있어도 만든 서식이 남는다', async () => {
  const file = path.join(await tmpDir(), 'settings.json');
  await saveFormat(file, { id: 'a', name: '가' });
  await saveFormat(file, { id: 'b', name: '나' });
  await updateExports(file, { type: 'pdf', formats: [] });
  let s = await saveFormat(file, { id: 'a', name: '가2' });
  assert.deepEqual([s.exports.formats.map((f) => f.name), s.exports.formatId, s.exports.type], [['가2', '나'], 'a', 'pdf']);
  s = await removeFormat(file, 'a');
  assert.deepEqual([s.exports.formats.map((f) => f.name), s.exports.formatId], [['나'], 'submission']);
  assert.deepEqual(await loadSettings(file), s);
});
