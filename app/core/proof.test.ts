import { test } from 'node:test';
import assert from 'node:assert/strict';
import { diffDocs } from './diffText.js';
import { findInDoc } from './findText.js';
import { markdownToDoc } from './markdown.js';
import { checkLong, checkPunct, checkRepeats, checkSpell, checkTerms, isKnown, locateText, locateToFix, sentencesOf, wordsOf } from './proof.js';
import { proofProject } from './projectProof.js';
import { createDoc, createProject, writeDoc } from './project.js';
import { setProofing, trashDoc } from './binder.js';
import { tmpDir } from './testutil.js';

const d = (...paragraphs: string[]) => markdownToDoc(paragraphs.join('\n\n'));
const texts = (l: { text: string }[]) => l.map((i) => i.text);

test('맞춤법: 서식이 끼어도 한 낱말, 숫자·영문·낱자에 붙은 글자는 뺀다. 이름은 조사가 붙어도 안다', () => {
  const doc = d('안**되**요 3월에 AI는 ㅋㅋ 됬다.');
  assert.deepEqual(texts(wordsOf(doc)), ['안되요', '됬다']);
  const [i] = checkSpell(doc, new Set(['됬다']));
  assert.equal(doc.textBetween(i.from, i.to), '됬다');
  assert.ok(isKnown('서연이가', ['서연']));
  assert.ok(!isKnown('연서가', ['서연']));
  for (const w of ['서연', '서연은', '서연에게서도', '서연이었다', '서연입니다', '서연이라고', '서연씨가']) assert.ok(isKnown(w, ['서연']), w);
  for (const w of ['서연입니댜', '서연햇다', '서연가나다라']) assert.ok(!isKnown(w, ['서연']), w);
  assert.ok(!isKnown('한뻡', ['한']));
});

test('표기 통일: 틀린 표기만 짚고, 맞는 표기 안에 들어 있는 것은 뺀다', () => {
  const doc = d('메세지가 왔다. 지우와 지우개.');
  const got = checkTerms(doc, [{ wrong: '메세지', right: '메시지' }, { wrong: '지우', right: '지우개' }]);
  assert.deepEqual(got.map((i) => [i.text, i.fix, i.after.slice(0, 2)]), [['메세지', '메시지', '가 '], ['지우', '지우개', '와 ']]);
  assert.deepEqual(checkTerms(d('톡톡 두드렸다'), [{ wrong: '톡', right: '톡톡' }]), []);
});

test('문장부호: 짝이 없는 따옴표·괄호, 섞어 쓴 말줄임표', () => {
  assert.deepEqual(checkPunct(d('“안녕.” 그가 ‘왔다’고 (웃으며) 말했다.', '1) 첫째', '’90년대'), 'char'), []);
  assert.deepEqual(checkPunct(d('“안녕. 그가 말했다.', '안녕.” (그가', '"하나" "둘'), 'char').map((i) => i.note), ['닫는 짝이 없습니다', '여는 짝이 없습니다', '닫는 짝이 없습니다', '따옴표 짝이 맞지 않습니다']);
  assert.equal(checkPunct(d('나는 집에 갔다)'), 'char').length, 1);
  assert.deepEqual(checkPunct(d('그랬다....'), 'char').map((i) => i.fix), ['….']);
  assert.deepEqual(checkPunct(d('그랬다..'), 'dots').map((i) => i.fix), ['...']);
  assert.deepEqual(checkPunct(d('글쎄... 음......'), 'char').map((i) => i.fix), ['…', '……']);
  assert.deepEqual(checkPunct(d('글쎄… 음……'), 'dots').map((i) => i.fix), ['...', '......']);
});

test('반복: 가까이 세 번 쓴 말은 처음 한 번만, 멀리 있으면 짚지 않는다. 잇달아 쓴 말', () => {
  assert.deepEqual(checkRepeats(d('창문을 열었다. 창문이 흔들렸다.', '창문은 낡았다. 창문')).map((i) => i.note), ["'창문' 가까이에서 4번"]);
  assert.deepEqual(checkRepeats(d('창문을 열었다.', '가 '.repeat(150), '창문이', '나 '.repeat(150), '창문은')), []);
  assert.deepEqual(texts(checkRepeats(d('그날 아침 아침 그는 갔다.'))), ['아침']);
});

test('문장 나누기: 따옴표·줄바꿈·말줄임표. 긴 문장', () => {
  assert.deepEqual(texts(sentencesOf(d('“안녕?” 그가 말했다. 음… 그래\\\n다음 줄', '끝'))), ['“안녕?”', '그가 말했다.', '음… 그래', '다음 줄', '끝']);
  assert.deepEqual(texts(sentencesOf(d('그랬다… 나는... 정말 2026. 12. 22. 왔다. 끝?!'))), ['그랬다…', '나는... 정말 2026. 12. 22. 왔다.', '끝?!']);
  const doc = d(`짧다. ${'가나다 '.repeat(30)}끝.`);
  const [long, ...rest] = checkLong(doc);
  assert.equal(rest.length, 0);
  assert.equal(doc.textBetween(long.from, long.to), long.text);
});

test('자리 다시 찾기: 앞에 글이 늘어도 가장 가까운 같은 글', () => {
  const [, second] = checkTerms(d('메세지 둘 메세지'), [{ wrong: '메세지', right: '메시지' }]);
  const moved = d('앞 메세지 둘 메세지');
  assert.equal(moved.textBetween(1, locateText(moved, second)!.from), '앞 메세지 둘 ');
  assert.equal(locateText(d('없다'), second), null);
  // 고칠 때는 앞뒤 글까지 같은 곳만
  const [one, two] = checkTerms(d('메세지 둘 메세지'), [{ wrong: '메세지', right: '메시지' }]);
  assert.equal(locateToFix(d('메시지 둘 메세지'), one), null);
  assert.equal(locateToFix(d('새 문단', '메세지 둘 메세지'), two)!.from, two.from + 6);
  const twin = d('메세지 둘', '메세지 둘');
  assert.equal(locateToFix(twin, { ...checkTerms(twin, [{ wrong: '메세지', right: '메시지' }])[0], from: 3, to: 6 }), null);
});

test('차이: 고친 낱말만, 넣고 뺀 문단. 합치면 앞뒤 글이 그대로 나온다', () => {
  const a = d('그는 학교에 갔다.', '지울 문단', '그대로');
  const b = d('그는 어제 학교에 왔다.', '그대로', '새 문단');
  const got = diffDocs(a, b);
  assert.deepEqual(got[0], [{ op: 'same', text: '그는 ' }, { op: 'add', text: '어제 ' }, { op: 'same', text: '학교에 ' }, { op: 'del', text: '갔다.' }, { op: 'add', text: '왔다.' }]);
  assert.deepEqual(got.slice(1), [[{ op: 'del', text: '지울 문단' }], [{ op: 'same', text: '그대로' }], [{ op: 'add', text: '새 문단' }]]);
  let seed = 3;
  const rnd = (n: number) => Math.floor(((seed = (seed * 48271) % 2147483647) / 2147483647) * n);
  const some = () => d(...Array.from({ length: 1 + rnd(6) }, () => Array.from({ length: 1 + rnd(5) }, () => '가나다라'[rnd(4)]).join(' ')));
  for (let i = 0; i < 500; i++) {
    const [x, y] = [some(), some()];
    const blocks = diffDocs(x, y);
    const side = (skip: string) => blocks.filter((ps) => ps.some((p) => p.op !== skip)).map((ps) => ps.filter((p) => p.op !== skip).map((p) => p.text).join('')).join('|');
    const plain = (n: typeof x) => n.textBetween(0, n.content.size, '|');
    assert.equal(side('add'), plain(x));
    assert.equal(side('del'), plain(y));
  }
});

test('프로젝트 전체: 자료·휴지통은 빼고, 사전에 넣은 말은 묻지 않고, 말줄임표는 많이 쓴 쪽이 기준', async () => {
  const p = await createProject(await tmpDir(), 'a');
  const one = await createDoc(p, '1', 'text');
  const two = await createDoc(p, '2', 'text');
  const note = await createDoc(p, '자료', 'text', { section: 'research' });
  const gone = await createDoc(p, '버림', 'text');
  await writeDoc(p, one, '서연이가 됬다... 음... 메세지');
  await writeDoc(p, two, '글쎄…');
  await writeDoc(p, note, '됬다');
  await writeDoc(p, gone, '됬다');
  await trashDoc(p, gone);
  await setProofing(p, { terms: [{ wrong: ' 메세지 ', right: '메시지' }], words: ['서연', '서연', ' '] });
  assert.deepEqual(p.data.words, ['서연']);
  let asked: string[] = [];
  const spell = await proofProject(p, 'spell', async (w) => ((asked = w), ['됬다']));
  assert.deepEqual(asked, ['됬다', '음', '메세지', '글쎄']);
  assert.deepEqual(spell.docs.map((x) => [x.id, x.count]), [[one, 1]]);
  const none = async () => [];
  assert.deepEqual((await proofProject(p, 'punct', none)).docs.map((x) => x.id), [two]);
  assert.equal((await proofProject(p, 'term', none)).docs[0].shown[0].fix, '메시지');
  await assert.rejects(setProofing(p, { terms: [{ wrong: '가', right: '가' }] }), /같습니다/);
});

test('[리뷰] 각주 자리: 긴 문장 길이에 넣지 않고, 찾아 바꿔서 지울 수 없다', () => {
  assert.equal(checkLong(markdownToDoc(`${'가'.repeat(99)}^[각주].\n`)).length, 0);
  assert.equal(checkLong(markdownToDoc(`${'가'.repeat(100)}^[각주].\n`))[0].note, '101자');
  assert.equal(findInDoc(markdownToDoc('가^[각주]나\n'), { query: '\ufffc', matchCase: true }).length, 0);
});
