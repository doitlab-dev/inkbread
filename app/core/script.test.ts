import assert from 'node:assert/strict';
import { test } from 'node:test';
import { strFromU8, unzipSync } from 'fflate';
import { setTemplate } from './binder.js';
import { isRun } from './blocks.js';
import { collectBook } from './book.js';
import { bookToDocx } from './docx.js';
import { docTitle, episodeNumbers, stockOf, unitCount } from './episodes.js';
import { PRESETS } from './exportFormat.js';
import { blocksToHtml } from './exportHtml.js';
import { bookToHwpx } from './hwpx.js';
import { markdownToDoc } from './markdown.js';
import { createDoc, createProject, openProject, writeDoc } from './project.js';
import { nextSpeakers, scenesBefore, scriptLine } from './script.js';
import { tmpDir } from './testutil.js';

test('줄 모양으로 씬 제목·대사·지문을 가린다', () => {
  for (const s of ['S#1. 카페 / 낮', 's# 12 골목', '  S#']) assert.equal(scriptLine(s)?.kind, 'scene', s);
  assert.deepEqual(scriptLine('지우\t안녕'), { kind: 'speech', who: '지우', end: 2, at: 3 });
  assert.deepEqual(scriptLine('지우 (놀라며)\t\t안녕'), { kind: 'speech', who: '지우 (놀라며)', end: 8, at: 10 });
  assert.deepEqual(scriptLine('지우: 안녕'), { kind: 'speech', who: '지우', end: 2, at: 4 });
  assert.deepEqual(scriptLine('지우 : 안녕'), { kind: 'speech', who: '지우', end: 3, at: 5 });
  for (const s of ['지우\t', '지우 (V.O.)\t안녕', '지우(O.S.): 안녕', '지우\ufffc: 안녕', '남자 1: 저기요', '내레이션: 그날 밤']) assert.equal(scriptLine(s)?.kind, 'speech', s);
  const t = performance.now();
  for (const s of [' '.repeat(100_000) + '가', '가 '.repeat(50_000), '('.repeat(50_000) + ':']) scriptLine(s);
  assert.ok(performance.now() - t < 100);
  for (const s of ['', '지우가 문을 연다.', '문이 열린다. 지우\t들어온다', '장소: 카페', '시간 : 밤', '지우:', '오후 3:20에 만난 두 사람', '그가 남긴 아주 긴 말은 이랬다: 안녕', '\t들여 쓴 지문', '  \t들여 쓴 지문', ' : 설명', 'https://doitlab.dev', 'BGM: 잔잔한 피아노', '장소(실내): 카페', '자막 1: 3년 뒤', '오후 3시: 비', '조명: 암전', '지우:\n안녕', '지우\n\t안녕']) assert.equal(scriptLine(s), null, s);
});

test('다음에 말할 사람: 바로 앞 사람 말고 그 앞 사람부터. 괄호 지문은 뺀다', () => {
  const doc = markdownToDoc('지우\t가\n\n민호 (웃으며)\t나\n\n지문\n\n지우\t다\n\n끝\n');
  const last = doc.content.size - doc.lastChild!.nodeSize;
  assert.deepEqual(nextSpeakers(doc, last), ['민호', '지우']);
  assert.deepEqual(nextSpeakers(doc, 0), []);
  assert.equal(scenesBefore(markdownToDoc('S#1. 가\n\n나\n\nS#2. 다\n\nS#3\n'), 14), 1);
});

test('씬 번호: 회마다 새로 세고, 직접 적은 번호는 순서로 센 번호로 바뀐다', async () => {
  const p = await createProject(await tmpDir(), 'a', 'screenplay');
  const ep1 = p.data.binder.body[0];
  const ids = ep1.children.map((n) => n.id);
  p.data.docs[ids[0]].title = 'S#7. 카페 / 낮';
  p.data.docs[ids[1]].title = 'S#1';
  const ep2 = await createDoc(p, '2회', 'folder');
  const scene = await createDoc(p, '골목 / 밤', 'text', { parentId: ep2 });
  const n = episodeNumbers(p.data);
  assert.deepEqual([...ids, scene].map((id) => docTitle(p.data, id, n)), ['S#1 카페 / 낮', 'S#2', 'S#3', 'S#1 골목 / 밤']);
  assert.equal(unitCount(p.data), '2회 · 4씬');
  // [리뷰] 회 밖의 씬은 앞 회에 이어 세지 않는다. 가지번호도 떼고 보인다
  const end = await createDoc(p, 'S#1-1 에필로그', 'text');
  p.data.docs[ids[2]].title = 'S#1.5 회상';
  const m = episodeNumbers(p.data);
  assert.deepEqual([docTitle(p.data, end, m), docTitle(p.data, ids[2], m)], ['S#1 에필로그', 'S#3 회상']);
});

test('템플릿 바꾸기: 문서는 그대로, 없는 상태만 더하고, 번호·단위가 따라 바뀐다', async () => {
  const p = await createProject(await tmpDir(), 'a', 'poetry');
  assert.equal(unitCount(p.data), '3편');
  p.data.statuses.find((s) => s.id === 'done')!.name = '탈고';
  const { binder, docs } = structuredClone(p.data);
  await setTemplate(p, 'webnovel');
  assert.deepEqual([p.data.binder, p.data.docs], [binder, docs]);
  assert.deepEqual(p.data.statuses.map((s) => s.name), ['초안', '수정 중', '탈고', '연재됨']);
  assert.deepEqual([unitCount(p.data), stockOf(p.data)], [null, { stock: 0, published: 0 }]);
  assert.equal((await openProject(p.dir)).data.template, 'webnovel');
  assert.throws(() => setTemplate(p, 'nope'), /없는 템플릿/);
});

test('내보내기: 대본에서만 이름을 굵게 나누고, 이름의 각주·굵게가 섞여도 글을 잃지 않는다', async () => {
  const p = await createProject(await tmpDir(), 'a', 'screenplay');
  const f = PRESETS.find((x) => x.id === 'script')!;
  const id = p.data.binder.body[0].children[0].id;
  await writeDoc(p, id, 'S#2. 골목\n\n지우: 안**녕** 하세요\n\n*민호*^[배우]\t그래^[각주]\\\n둘째 줄\n\n문이 <닫힌다>.\n');
  const front = await createDoc(p, '제작진', 'text', { section: 'front' });
  await writeDoc(p, front, '감독: 홍길동\n');
  assert.ok((await collectBook(p, 'all', f)).blocks.some((b) => b.kind === 'para' && !b.script && b.inlines.some((i) => isRun(i) && i.text === '감독: 홍길동')));
  const book = await collectBook(p, { docId: id }, f);
  const text = book.blocks.map((b) => ('inlines' in b ? [b.kind === 'para' ? (b.script ?? '') : 'h', b.inlines.map((i) => (i === 'br' ? '/' : isRun(i) ? (i.bold ? `*${i.text}*` : i.text) : '^')).join('')] : [b.kind]));
  assert.deepEqual(text.slice(-5), [['h', 'S#1'], ['scene', '*S#2. 골목*'], ['speech', '*지우*\t안*녕* 하세요'], ['speech', '*민호*^\t그래^/둘째 줄'], ['', '문이 <닫힌다>.']]);
  const xml = (zip: Uint8Array, name: string) => strFromU8(unzipSync(zip)[name]);
  assert.match(xml(bookToDocx(book, f), 'word/document.xml'), /<w:ind w:left="1320" w:hanging="1320"\/><\/w:pPr><w:r><w:rPr><w:b\/><w:bCs\/><\/w:rPr><w:t xml:space="preserve">지우<\/w:t><\/w:r><w:r><w:tab\/>/);
  assert.match(xml(bookToHwpx(book, f), 'Contents/header.xml'), /tabPrIDRef="1"/);
  assert.match(blocksToHtml(book.blocks, f), /<p class="gap speech"><span class="who"><strong>지우<\/strong> <\/span>안<strong>녕<\/strong> 하세요<\/p>/);
  await setTemplate(p, 'novel');
  assert.ok((await collectBook(p, { docId: id }, f)).blocks.every((b) => !('script' in b)));
});
