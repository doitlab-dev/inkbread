import { test } from 'node:test';
import assert from 'node:assert/strict';
import { markdownToDoc } from './markdown.js';
import { docToPlainText } from './plainText.js';

const NB = '\u00a0';

test('문단 사이를 한 줄 띄우거나 붙인다. 일부러 더 띄운 줄은 남긴다', () => {
  const d = markdownToDoc(`가\n\n나\n\n${NB}\n\n${NB}\n\n다\n`);
  assert.equal(docToPlainText(d, 1), '가\n\n나\n\n\n다');
  assert.equal(docToPlainText(d, 0), '가\n나\n\n\n다');
});

test('빈 문단 하나로 띄워 쓴 글을 한 줄 띄우기로 복사해도 두 줄이 되지 않는다', () => {
  assert.equal(docToPlainText(markdownToDoc(`가\n\n${NB}\n\n나\n`), 1), '가\n\n나');
});

test('서식 기호는 빼고 제목·인용문·장면 구분·문단 안 줄바꿈은 남긴다. 글 앞뒤 빈 줄과 줄 끝 공백은 뺀다', () => {
  const d = markdownToDoc(`${NB}\n\n# 1화\n\n**굵게** [지우](doc:aaaaaaaaaaaa)는&#32;\\\n다음 줄&#32;&#32;\n\n* * *\n\n> 편지\n>\n> 둘째\n\n&#32;&#32;들여 쓴 줄\n\n${NB}\n`);
  assert.equal(docToPlainText(d, 0), '1화\n굵게 지우는\n다음 줄\n* * *\n편지\n둘째\n  들여 쓴 줄');
  assert.equal(docToPlainText(markdownToDoc(''), 1), '');
});

test('각주는 1) 표시를 남기고 글 끝에 모은다. 본문 인용은 그 자리에', () => {
  const d = markdownToDoc('가^[첫 각주]나[@aaaaaaaaaaaa].\n\n다^[]\n');
  const cite = (n: { text: string; ref: string }) => (n.ref ? { kind: 'inline' as const, runs: [{ text: '(홍, 2020)', bold: false, italic: false }] } : n.text ? { kind: 'note' as const, runs: [{ text: n.text, bold: false, italic: false }] } : null);
  assert.equal(docToPlainText(d, 0, cite), '가1)나(홍, 2020).\n다\n\n1) 첫 각주');
});
