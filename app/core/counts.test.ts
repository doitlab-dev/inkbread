import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { countDoc, paragraphLines, progress, toPages } from './counts.js';
import { markdownToDoc } from './markdown.js';
import { editorSchema } from './editorSchema.js';
import { countDocs } from './docCounts.js';
import { markdownToJson } from './markdown.js';
import { createDoc, createProject, writeDoc } from './project.js';

const count = (md: string) => countDoc(editorSchema.nodeFromJSON(markdownToJson(md)));
const ga = (n: number) => '가'.repeat(n);

test('문단 첫 칸을 비우고 20칸마다 줄이 바뀐다', () => {
  assert.equal(paragraphLines(ga(19)), 1);
  assert.equal(paragraphLines(ga(20)), 2);
  assert.equal(paragraphLines(ga(39)), 2);
  assert.equal(paragraphLines(ga(40)), 3);
  assert.equal(paragraphLines(''), 1);
});

test('숫자·영문 소문자는 두 자가 한 칸, 대문자와 한글은 한 자가 한 칸', () => {
  assert.equal(paragraphLines('1'.repeat(38)), 1);
  assert.equal(paragraphLines('1'.repeat(39)), 2);
  assert.equal(paragraphLines('A'.repeat(20)), 2);
  assert.equal(paragraphLines(ga(17) + '1나2'), 2); // 떨어진 숫자는 각각 한 칸
  assert.equal(paragraphLines(ga(17) + '12나'), 1);
});

test('줄 첫 칸에 공백과 닫는 문장부호가 오지 않는다', () => {
  assert.equal(paragraphLines(ga(19) + '.'), 1);
  assert.equal(paragraphLines(ga(19) + '?”'), 1);
  assert.equal(paragraphLines(ga(19) + ' ' + ga(20)), 2);
  assert.equal(paragraphLines(ga(19) + '“'), 2); // 여는 따옴표는 다음 줄로
});

test('문단 안 줄바꿈은 새 줄이고 첫 칸을 비우지 않는다', () => {
  assert.equal(paragraphLines('가\n' + ga(20)), 2);
  assert.equal(paragraphLines('가\n' + ga(21)), 3);
});

test('문단 안 줄바꿈 바로 뒤의 공백은 칸을 차지하지 않는다', () => {
  assert.equal(paragraphLines('가\n ' + ga(20)), 2);
});

test('이모지·옛한글도 보이는 한 글자가 한 칸', () => {
  assert.equal(paragraphLines('👨‍👩‍👧'.repeat(19)), 1);
  assert.equal(paragraphLines('👍🏽'.repeat(20)), 2);
  assert.equal(paragraphLines('ᄒᆞᆫ'.repeat(19)), 1);
  assert.equal(paragraphLines('1️⃣'.repeat(20)), 2); // 숫자 이모지는 두 자가 한 칸이 아니다
});

test('전각 닫는 괄호도 줄 첫 칸에 오지 않는다', () => {
  for (const ch of '）］｝】〕〗〙：；') assert.equal(paragraphLines(ga(19) + ch), 1, ch);
});

test('윗줄 끝 칸에 같이 쓰는 문장부호는 세 개까지', () => {
  assert.equal(paragraphLines(ga(19) + '……”'), 1);
  assert.equal(paragraphLines(ga(19) + '.'.repeat(4)), 2);
  assert.equal(paragraphLines(ga(19) + '.'.repeat(100)), 6); // 한 줄에 20칸 + 3개씩
  assert.equal(paragraphLines(ga(19) + ' '.repeat(5) + '가'), 2); // 줄 끝 공백은 몇 개든 칸이 없다
});

test('자모가 풀린 한글(NFD)도 한 글자가 한 칸', () => {
  assert.equal(paragraphLines(ga(19).normalize('NFD')), 1);
});

test('문서: 대화처럼 짧은 문단이 많으면 글자 수 ÷ 200보다 매수가 많다', () => {
  const c = count(Array(20).fill('“응.”').join('\n\n'));
  assert.deepEqual(c, { withSpaces: 80, withoutSpaces: 80, lines: 20 });
  assert.equal(toPages(c.lines), 2);
});

test('문서: 제목·장면 구분·굵게도 센다, 빈 문서는 0매', () => {
  assert.equal(count('# 1장\n\n**가**나\n\n* * *\n\n다').lines, 4);
  assert.deepEqual(count(''), { withSpaces: 0, withoutSpaces: 0, lines: 0 });
});

test('인용문 안의 문단도 문단마다 첫 칸을 비워 센다', () => {
  assert.deepEqual(count(`> ${ga(20)}\n>\n> 가`), { withSpaces: 21, withoutSpaces: 21, lines: 3 });
});

test('글 끝의 빈 문단은 세지 않고, 글 사이의 빈 문단은 센다', () => {
  const p = (t?: string) => ({ type: 'paragraph', ...(t ? { content: [{ type: 'text', text: t }] } : {}) });
  const lines = (...content: object[]) => countDoc(editorSchema.nodeFromJSON({ type: 'doc', content })).lines;
  assert.equal(lines(p('가'), p(), p('나'), p(), p()), 3);
  assert.equal(lines(p('가'), { type: 'horizontalRule' }, p()), 2);
  assert.equal(lines({ type: 'horizontalRule' }), 1); // 장면 구분만 있는 문서
  assert.equal(lines(p(), p()), 0);
});

test('목표 대비 진행률: 매·글자 수(공백 포함), 다 채우기 전에는 100이 되지 않는다', () => {
  const c = { withSpaces: 2999, withoutSpaces: 2500, lines: 199 };
  assert.equal(progress(c, { value: 20, unit: 'pages' }), 99);
  assert.equal(progress({ ...c, lines: 200 }, { value: 20, unit: 'pages' }), 100);
  assert.equal(progress({ ...c, lines: 23 }, { value: 10, unit: 'pages' }), 23); // 소수 오차로 22가 되지 않는다
  assert.equal(progress(c, { value: 3000, unit: 'chars' }), 99);
  assert.equal(progress(c, { value: 1000, unit: 'chars' }), 299);
});

test('저장된 문서 전체 세기: 못 읽은 문서는 null, 충돌 판정 기준은 그대로', async () => {
  const parent = await mkdtemp(path.join(os.tmpdir(), 'inkbread-counts-'));
  const p = await createProject(parent, '분량');
  const a = await createDoc(p, '가', 'text');
  const b = await createDoc(p, '나', 'text');
  await writeDoc(p, a, ga(40));
  await rm(path.join(p.dir, 'docs', `${b}.md`));
  const known = new Map(p.known);
  assert.deepEqual(await countDocs(p), { [a]: { withSpaces: 40, withoutSpaces: 40, lines: 3 }, [b]: null });
  assert.deepEqual(Object.keys(await countDocs(p, a)), [a]);
  assert.deepEqual(p.known, known);
  await rm(parent, { recursive: true });
});

test('각주 표시는 분량에 들어가지 않는다', () => {
  assert.deepEqual(countDoc(markdownToDoc('그가 말했다^[긴 각주 글].\n')), countDoc(markdownToDoc('그가 말했다.\n')));
});
