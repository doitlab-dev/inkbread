import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { NoteAttrs } from './editorSchema.js';
import { fromZotero, parseRis, sameRef } from './refImport.js';
import { bibliography, createCiter, MissingRefError, type Run } from './refs.js';
import { emptyRef, type CiteStyle, type Ref } from './schema.js';

const ref = (id: string, type: Ref['type'], v: Partial<Ref>): Ref => ({ ...emptyRef(type), id, ...v });
const book = ref('b', 'book', { authors: '홍길동', title: '잉크의 역사', publisher: '두잇출판', year: '2020' });
const paper = ref('p', 'article', { authors: '김서연; 박지우', title: '빵과 원고', container: '한국문학', volume: '12', issue: '3', year: '2019', pages: '45-67' });
const west = ref('w', 'book', { authors: 'Smith, John A.; Lee, Mary', title: 'The Ink: A History', publisher: 'MIT Press', year: '2018' });
const wpaper = ref('q', 'article', { authors: 'Jones, Ann', title: 'On Bread', container: 'Food Studies', volume: '7', issue: '2', year: '2015', pages: '10-20' });
const thesis = ref('t', 'thesis', { authors: '이하늘', title: '연재 연구', publisher: '한국대학교', container: '박사학위논문', year: '2021' });
const chapter = ref('c', 'chapter', { authors: '최바다', title: '여는 글', container: '작가의 방', publisher: '숲', year: '2017', pages: '1-20' });
const web = ref('u', 'web', { authors: '', title: '원고지 쓰는 법', container: '두잇랩', year: '2024', url: 'https://doitlab.dev/a', accessed: '2026-12-22' });
const all = [book, paper, west, wpaper, thesis, chapter, web];

const plain = (runs: Run[]) => runs.map((r) => (r.italic ? `*${r.text}*` : r.text)).join('');
const cite = (style: CiteStyle, notes: Partial<NoteAttrs>[], refs = all) => {
  const c = createCiter(refs, style, new Set(notes.map((n) => n.ref ?? '').filter(Boolean)));
  return notes.map((n) => {
    const r = c({ text: '', ref: '', pages: '', ...n });
    return r && (r.kind === 'inline' ? '본문' : '') + plain(r.runs);
  });
};

test('한국 각주식: 처음, 바로 앞, 앞서 인용, 같은 저자의 다른 책', () => {
  assert.deepEqual(cite('korean', [{ ref: 'b', pages: '23' }, { ref: 'b', pages: '25-27' }, { ref: 'b' }, { ref: 'p', pages: '50' }, { ref: 'b', pages: '3장' }, { ref: 'p' }]), [
    '홍길동, 『잉크의 역사』, 두잇출판, 2020, 23쪽.',
    '위의 책, 25-27쪽.',
    '위의 책.',
    '김서연·박지우, 「빵과 원고」, 『한국문학』 12(3), 2019, 50쪽.',
    '홍길동, 앞의 책, 3장.',
    '김서연·박지우, 앞의 글.',
  ]);
  // 사이에 글 각주가 끼면 '위의 책'이 아니다
  assert.deepEqual(cite('korean', [{ ref: 'b' }, { text: '덧붙임' }, { ref: 'b', text: '참조.' }]).slice(1), ['덧붙임', '홍길동, 앞의 책. 참조.']);
  const second = { ...book, id: 'b2', title: '종이의 역사' };
  assert.deepEqual(cite('korean', [{ ref: 'b' }, { ref: 'b2' }, { ref: 'b', pages: '1' }], [book, second]).at(-1), '홍길동, 『잉크의 역사』, 1쪽.');
  assert.deepEqual(cite('korean', [{ ref: 'w', pages: '12-14' }, { ref: 'w' }, { ref: 'q', pages: '11' }, { ref: 'w', pages: '9' }]), [
    'John A. Smith and Mary Lee, *The Ink: A History*, MIT Press, 2018, pp. 12–14.',
    'Ibid.',
    'Ann Jones, “On Bread”, *Food Studies* 7(2), 2015, p. 11.',
    'John A. Smith and Mary Lee, op. cit., p. 9.',
  ]);
  assert.deepEqual(cite('korean', [{ ref: 't' }, { ref: 'c', pages: '5' }, { ref: 'u' }]), [
    '이하늘, 「연재 연구」, 한국대학교 박사학위논문, 2021.',
    '최바다, 「여는 글」, 『작가의 방』, 숲, 2017, 5쪽.',
    '「원고지 쓰는 법」, 두잇랩, 2024, https://doitlab.dev/a (검색일: 2026-12-22).',
  ]);
});

test('APA: 본문 인용, 글을 덧붙이면 각주, 같은 저자·연도 구별, 목록', () => {
  assert.deepEqual(cite('apa', [{ ref: 'b', pages: '23' }, { ref: 'p' }, { ref: 'w', pages: '3-5' }, { ref: 'u' }, { ref: 'b', text: '참조.' }, { text: '메모' }]), [
    '본문(홍길동, 2020, p. 23)',
    '본문(김서연, 박지우, 2019)',
    '본문(Smith & Lee, 2018, pp. 3–5)',
    '본문(「원고지 쓰는 법」, 2024)',
    '(홍길동, 2020) 참조.',
    '메모',
  ]);
  const twin = { ...book, id: 'b2', title: '종이의 역사' };
  assert.deepEqual(cite('apa', [{ ref: 'b2' }, { ref: 'b' }], [book, twin]), ['본문(홍길동, 2020b)', '본문(홍길동, 2020a)']);
  assert.deepEqual(bibliography(all, 'apa').map(plain), [
    '김서연, 박지우 (2019). 빵과 원고. *한국문학*, *12*(3), 45–67.',
    '원고지 쓰는 법 (2024). 두잇랩. https://doitlab.dev/a'.replace('원고지 쓰는 법', '*원고지 쓰는 법*'),
    '이하늘 (2021). *연재 연구* [박사학위논문, 한국대학교].',
    '최바다 (2017). 여는 글. *작가의 방* (pp. 1–20). 숲.',
    '홍길동 (2020). *잉크의 역사*. 두잇출판.',
    'Jones, A. (2015). On Bread. *Food Studies*, *7*(2), 10–20.',
    'Smith, J. A., & Lee, M. (2018). *The Ink: A History*. MIT Press.',
  ]);
});

test('시카고: 처음과 다시, 목록', () => {
  assert.deepEqual(cite('chicago', [{ ref: 'w', pages: '23-25' }, { ref: 'w', pages: '30' }, { ref: 'q', pages: '11' }, { ref: 'q', pages: '12' }, { ref: 'b', pages: '3' }]), [
    'John A. Smith and Mary Lee, *The Ink: A History* (MIT Press, 2018), 23–25.',
    'Smith and Lee, *The Ink*, 30.',
    'Ann Jones, “On Bread,” *Food Studies* 7, no. 2 (2015): 11.',
    'Jones, “On Bread,” 12.',
    '홍길동, *잉크의 역사* (두잇출판, 2020), 3.',
  ]);
  assert.deepEqual(bibliography([west, wpaper, thesis], 'chicago').map(plain), [
    '이하늘. 「연재 연구」. 박사학위논문, 한국대학교, 2021.',
    'Jones, Ann. “On Bread.” *Food Studies* 7, no. 2 (2015): 10–20.',
    'Smith, John A., and Mary Lee. *The Ink: A History*. MIT Press, 2018.',
  ]);
});

test('칸이 비어 있어도 쉼표·괄호만 남지 않는다', () => {
  for (const type of ['book', 'chapter', 'article', 'thesis', 'web'] as const)
    for (const title of ['제목', 'Title']) {
      const r = ref('x', type, { title });
      for (const style of ['korean', 'apa', 'chicago'] as const) {
        const out = [...cite(style, [{ ref: 'x' }, { ref: 'x' }], [r]).map(String), ...bibliography([r], style).map(plain)];
        for (const s of out) assert.doesNotMatch(s, /, ,|\(\)|^,|\*\*|,\.|\.\.|undefined|  | \.$|,$/, `${type} ${style}: ${s}`);
      }
    }
});

test('빈 각주는 없는 것으로, 지운 출처는 오류', () => {
  assert.deepEqual(cite('korean', [{ text: '  ' }]), [null]);
  assert.throws(() => cite('korean', [{ ref: 'zzz' }]), MissingRefError);
});

test('RIS: 여러 항목, 저자 여럿, 쪽, 이어진 줄, BOM', () => {
  const got = parseRis(
    '\ufeffTY  - JOUR\r\nAU  - 홍, 길동\r\nAU  - Smith, John\r\nTI  - 긴 제목이\r\n  이어진다\r\nT2  - 학술지\r\nVL  - 3\r\nIS  - 1\r\nSP  - 10\r\nEP  - 20\r\nPY  - 2020/05/01\r\nER  - \r\n\r\nTY  - THES\nA1  - 이하늘\nT1  - 논문\nPB  - 한국대\nM3  - 석사학위논문\nY1  - 2019\nER  -\nTY  - BOOK\nTI  - 끝 표시 없는 책\n',
  );
  assert.deepEqual(got.map((r) => [r.type, r.authors, r.title, r.container, r.publisher, r.year, r.volume, r.issue, r.pages]), [
    ['article', '홍길동; Smith, John', '긴 제목이 이어진다', '학술지', '', '2020', '3', '1', '10-20'],
    ['thesis', '이하늘', '논문', '석사학위논문', '한국대', '2019', '', '', ''],
    ['book', '', '끝 표시 없는 책', '', '', '', '', '', ''],
  ]);
  assert.deepEqual(parseRis('아무 글'), []);
});

test('Zotero 항목: 첨부·메모는 빼고, 이상한 값에도 죽지 않는다', () => {
  const got = fromZotero([
    { key: 'AB12', data: { itemType: 'journalArticle', title: 'T', creators: [{ creatorType: 'author', lastName: 'Kim', firstName: 'A' }, { creatorType: 'translator', name: '옮긴이' }], publicationTitle: 'J', date: 'May 2021', pages: '1-2', url: 'u', accessDate: '2024-01-02T03:04:05Z' } },
    { key: 'CD34', data: { itemType: 'book', title: '책', creators: [{ creatorType: 'editor', lastName: '홍', firstName: '길동' }], publisher: '숲', date: '2001' } },
    { key: 'X', data: { itemType: 'attachment', title: 'pdf' } },
    { key: 'Y', data: { itemType: 'book' } },
    null,
    {},
  ]);
  assert.deepEqual(got.map((r) => [r.type, r.authors, r.translator, r.title, r.container, r.year, r.accessed, r.source]), [
    ['article', 'Kim, A', '옮긴이', 'T', 'J', '2021', '2024-01-02', 'zotero:AB12'],
    ['book', '홍길동', '', '책', '', '2001', '', 'zotero:CD34'],
  ]);
  assert.deepEqual(fromZotero('x'), []);
  assert.ok(sameRef(got[0], { ...got[0], title: '바뀜' }));
  assert.ok(!sameRef(got[0], got[1]));
});

test('[리뷰] APA 연도 구별은 목록에 넣는 출처까지 함께 센다. 27번째도 구별한다', () => {
  const twin = { ...book, id: 'b2', title: '종이의 역사' };
  const c = createCiter([book, twin], 'apa', new Set(['b2']), [book, twin]);
  assert.equal(plain(c({ ref: 'b2', text: '', pages: '' })!.runs), '(홍길동, 2020b)');
  const many = Array.from({ length: 28 }, (_, i) => ({ ...book, id: `m${i}`, title: `책 ${i}` }));
  const years = bibliography(many, 'apa').map((r) => /\((\d+[a-z]*)\)/.exec(plain(r))![1]);
  assert.equal(new Set(years).size, 28);
  assert.deepEqual(years.slice(25), ['2020z', '2020aa', '2020ab']);
});

test('[리뷰] 이상한 값: 하이픈만 있는 이름, 기울임 표시 글자, 제어 문자뿐인 각주', () => {
  for (const authors of ['Smith, Jean--Luc', 'Smith, A-', 'Smith, -', 'Smith ,J', ', ', ';;', '-']) for (const s of ['korean', 'apa', 'chicago'] as const) bibliography([{ ...west, authors }], s);
  assert.match(plain(bibliography([{ ...west, authors: 'Smith, Jean--Luc' }], 'apa')[0]), /^Smith, J\.-L\. \(2018\)/);
  assert.equal(cite('korean', [{ ref: 'x' }], [{ ...book, id: 'x', title: '잉크\u0001의' }])[0], '홍길동, 『잉크의』, 두잇출판, 2020.');
  assert.deepEqual(cite('korean', [{ text: '\u0007' }]), [null]);
  assert.deepEqual(fromZotero([{ key: 'A', data: { itemType: 'toString', title: 'T' } }, { key: 'B', data: { itemType: 'book', title: 'T', creators: [null, 3, { creatorType: 'author', lastName: 5, firstName: 'J' }] } }]).map((r) => r.authors), ['J']);
  assert.deepEqual(parseRis('TY  - JOUR\nTI  - 가\nEP  - 25\nER  - \n')[0].pages, '25');
  assert.equal(parseRis('TY  - toString\nTI  - 가\nER  - \n')[0].type, 'article');
});
