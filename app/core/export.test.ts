import assert from 'node:assert/strict';
import { readdir, rm, symlink, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { test } from 'node:test';
import { strFromU8, unzipSync } from 'fflate';
import { addRefs, readCover, removeRef, saveRef, setBook, setCiting, setCover, updateDocMeta } from './binder.js';
import { textOf, type Block } from './blocks.js';
import { collectBook } from './book.js';
import { bookToDocx } from './docx.js';
import { bookToEpub } from './epub.js';
import { normalizeExports, normalizeFormat, PRESETS, type ExportFormat } from './exportFormat.js';
import { blocksToHtml, formatCss, printHtml } from './exportHtml.js';
import { bookToHwpx } from './hwpx.js';
import { cleanIsbn } from './isbn.js';
import { createDoc, createProject, openProject, writeDoc, type Project } from './project.js';
import { emptyRef } from './schema.js';
import { tmpDir } from './testutil.js';

const F: ExportFormat = { ...PRESETS[0], titlePage: false };
const idOf = (p: Project, title: string, n = 0) => Object.keys(p.data.docs).filter((k) => p.data.docs[k].title === title)[n];
const show = (blocks: Block[]) =>
  blocks.map((b) => (b.pageBreak ? '|' : '') + '>'.repeat(b.quote) + (b.kind === 'heading' ? `#${b.style}/${b.level} ${textOf(b.inlines)}` : b.kind === 'para' ? textOf(b.inlines) : b.kind === 'scene' ? '***' : `${b.kind}:${b.text}`));
const novel = async () => createProject(await tmpDir(), '책', 'novel');
const files = (zip: Uint8Array) => Object.fromEntries(Object.entries(unzipSync(zip)).map(([k, v]) => [k, strFromU8(v)]));

test('바인더 순서대로 모은다: 제목 단계, 새 쪽, 앞뒤 빈 줄, 자료·휴지통 제외', async () => {
  const p = await novel();
  await writeDoc(p, idOf(p, '1절'), '\u00a0\n\n첫 글 [링크](doc:' + idOf(p, '주인공') + ')다\n\n\u00a0\n\n# 안 제목\n\n> 인용\n\n\u00a0\n');
  await writeDoc(p, idOf(p, '주인공'), '설정\n');
  const { blocks } = await collectBook(p, 'body', F);
  assert.deepEqual(show(blocks), ['#0/1 1부', '|#1/2 1장', '#2/3 1절', '첫 글 링크다', '', '#sub1/4 안 제목', '>인용', '#2/3 2절', '|#1/2 2장', '#2/3 1절', '|#0/1 2부', '|#1/2 3장', '#2/3 1절']);
  assert.deepEqual(blocks[3].kind === 'para' && blocks[3].inlines, [{ text: '첫 글 링크다', bold: false, italic: false }]);
  assert.deepEqual(show((await collectBook(p, { docId: idOf(p, '1장') }, F)).blocks)[0], '#1/1 1장');
  assert.deepEqual(show((await collectBook(p, { docId: idOf(p, '주인공') }, F)).blocks), ['#1/1 주인공', '설정']);
  const all = show((await collectBook(p, 'all', F)).blocks);
  assert.equal(all[0], '#0/1 헌사');
  assert.equal(all.at(-1), '|#0/1 작가의 말');
});

test('제목을 감추면 문서 사이에 장면 구분이 들어가고, 이미 있으면 겹치지 않는다', async () => {
  const p = await novel();
  const f = { ...F, headings: F.headings.map((h) => ({ ...h, show: false })) as ExportFormat['headings'] };
  await writeDoc(p, idOf(p, '1절', 0), '가\n');
  await writeDoc(p, idOf(p, '2절'), '나\n');
  await writeDoc(p, idOf(p, '1절', 1), '* * *\n\n다\n');
  assert.deepEqual(show((await collectBook(p, 'body', f)).blocks), ['가', '***', '나', '***', '다']);
  // [리뷰] 원고 안 제목으로 시작하면 그 제목이 나눠 준다
  await writeDoc(p, idOf(p, '2절'), '# 나\n');
  assert.deepEqual(show((await collectBook(p, 'body', f)).blocks), ['가', '#sub1/1 나', '***', '다']);
});

test('속표지는 맨 앞에, 다음 글은 새 쪽에서. 지은이가 없으면 제목만', async () => {
  const p = await novel();
  const f = { ...F, titlePage: true };
  assert.deepEqual(show((await collectBook(p, 'body', f)).blocks).slice(0, 2), ['bookTitle:책', '|#0/1 1부']);
  await setBook(p, { author: ' 지은이 ' });
  assert.deepEqual(show((await collectBook(p, 'body', f)).blocks).slice(0, 3), ['bookTitle:책', 'bookAuthor:지은이', '|#0/1 1부']);
});

test('웹소설은 회차 번호를 붙이고, 이름 없는 회차는 번호만', async () => {
  const p = await createProject(await tmpDir(), '웹', 'webnovel');
  await updateDocMeta(p, idOf(p, '제목 없음', 1), { title: '밤' });
  const heads = show((await collectBook(p, 'body', F)).blocks).filter((s) => s.includes('#1'));
  assert.deepEqual(heads, ['|#1/2 1화', '|#1/2 2화 밤', '|#1/2 3화']);
});

test('본문을 하나라도 못 읽거나 내보낼 글이 없으면 멈춘다', async () => {
  const p = await novel();
  await rm(path.join(p.dir, 'docs', `${idOf(p, '2절')}.md`));
  await assert.rejects(collectBook(p, 'body', F), /2절/);
  await assert.rejects(collectBook(p, { docId: 'aaaaaaaaaaaa' }, F), /찾을 수 없습니다/);
  const blank = await createProject(await tmpDir(), '빈', 'blank');
  await assert.rejects(collectBook(blank, 'all', F), /내보낼 글이 없습니다/);
});

// 태그가 짝이 맞는지만 본다 (형식마다 진짜 프로그램으로 여는 것은 TC)
function wellFormed(xml: string, name: string) {
  const stack: string[] = [];
  for (const [, close, tag, self] of xml.replace(/<\?.*?\?>|<!DOCTYPE[^>]*>/g, '').matchAll(/<(\/?)([\w:.-]+)(?:\s+[\w:.-]+="[^"<]*")*\s*(\/?)>/g)) {
    if (close) assert.equal(stack.pop(), tag, name);
    else if (!self) stack.push(tag);
  }
  assert.deepEqual(stack, [], name);
  assert.doesNotMatch(xml.replace(/<[^<>]*>/g, ''), /[<>]|&(?!(amp|lt|gt|quot|#\d+);)/, name);
}

test('특수 글자·제어 문자·탭·줄바꿈이 있어도 모든 파일이 올바른 XML이고 글자가 남는다', async () => {
  const p = await novel();
  await setBook(p, { author: '안 & <작가> "님"', publisher: 'A&B', description: '<소개>' });
  await writeDoc(p, idOf(p, '1절'), '5 < 6 && "따옴표"\u0007 \\\n둘째 줄&#9;탭 **굵게** *기울임*\n\n> > 두 겹\n\n* * *\n\n끝\n');
  await updateDocMeta(p, idOf(p, '1장'), { title: '<1장> & "하나"' });
  for (const f of [F, ...PRESETS, { ...F, scene: '<&>', gap: 1 }]) {
    const book = await collectBook(p, 'all', f);
    for (const [kind, zip] of Object.entries({ docx: bookToDocx(book, f), hwpx: bookToHwpx(book, f), epub: bookToEpub(book, f, null) })) {
      const out = files(zip);
      for (const [name, text] of Object.entries(out)) if (/\.(xml|rels|hpf|opf|ncx|xhtml)$/.test(name)) wellFormed(text, `${kind}/${name}`);
      const all = Object.values(out).join('');
      assert.match(all, /5 &lt; 6 &amp;&amp; &quot;따옴표&quot; /, kind);
      assert.match(all, /&lt;1장&gt; &amp; &quot;하나&quot;/, kind);
    }
  }
});

test('EPUB: mimetype이 맨 앞에 압축 없이, 차례는 제목 단계대로, 표지와 ISBN', async () => {
  const p = await novel();
  await setBook(p, { isbn: '978-89-374-6044-9' });
  const zip = bookToEpub(await collectBook(p, 'body', F), F, { type: 'jpg', data: new Uint8Array([1, 2]) });
  assert.equal(strFromU8(zip.subarray(30, 38)), 'mimetype');
  assert.equal(strFromU8(zip.subarray(38, 58)), 'application/epub+zip');
  const out = files(zip);
  assert.match(out['OEBPS/content.opf'], /urn:isbn:9788937460449/);
  assert.match(out['OEBPS/content.opf'], /href="cover\.jpg" media-type="image\/jpeg" properties="cover-image"/);
  assert.match(out['OEBPS/nav.xhtml'], /<li><a href="part0001\.xhtml#h1">1부<\/a><ol><li><a href="part0002\.xhtml#h2">1장<\/a><ol><li><a href="part0002\.xhtml#h3">1절/);
  for (const [, file, id] of out['OEBPS/nav.xhtml'].matchAll(/href="(part\d+\.xhtml)#(h\d+)"/g)) assert.ok(out[`OEBPS/${file}`].includes(`id="${id}"`));
  await setBook(p, { isbn: '978-89-374-6044-8' });
  const wrong = await collectBook(p, 'body', F);
  assert.throws(() => bookToEpub(wrong, F, null), /ISBN/);
});

test('EPUB: 제목이 하나도 없어도 차례가 비지 않는다', async () => {
  const p = await createProject(await tmpDir(), '빈 책', 'blank');
  await writeDoc(p, idOf(p, '제목 없음'), '글\n');
  assert.match(files(bookToEpub(await collectBook(p, 'all', F), F, null))['OEBPS/nav.xhtml'], /<li><a href="part0001\.xhtml">빈 책<\/a><\/li>/);
});

test('서식이 네 형식에 들어간다: 판형, 글꼴, 쪽번호, 문단 간격', async () => {
  const p = await novel();
  await writeDoc(p, idOf(p, '1절'), '가\n\n나\n');
  const f: ExportFormat = { ...F, page: 'b6', font: '나눔명조', pageNumber: false, gap: 1, size: 10, lineHeight: 2, indent: 2 };
  const book = await collectBook(p, 'body', f);
  const docx = files(bookToDocx(book, f));
  assert.match(docx['word/document.xml'], /<w:pgSz w:w="7257" w:h="10658"\/>/);
  assert.match(docx['word/document.xml'], /<w:spacing w:after="400"\/><\/w:pPr><w:r><w:t xml:space="preserve">가</);
  assert.match(docx['word/styles.xml'], /w:eastAsia="나눔명조"/);
  assert.equal(docx['word/footer1.xml'], undefined);
  const hwpx = files(bookToHwpx(book, f));
  assert.match(hwpx['Contents/section0.xml'], /width="36283" height="53291"/);
  assert.doesNotMatch(hwpx['Contents/section0.xml'], /pageNum pos/);
  assert.match(hwpx['Contents/header.xml'], /face="나눔명조"/);
  assert.match(printHtml('책', book.blocks, f, []), /@page \{ size: 128mm 188mm/);
  assert.match(formatCss(f, { serif: 'serif', sans: 'sans-serif' }, 'body'), /font-family: "나눔명조", serif; line-height: 2/);
  assert.match(blocksToHtml(book.blocks, f), /<p class="gap">가<\/p>\n<p>나<\/p>/);
});

test('한글 문서가 가리키는 글자·문단 모양 번호가 모두 있다', async () => {
  const p = await novel();
  await writeDoc(p, idOf(p, '1절'), '**굵게** *기울임* ***둘***\n\n> 인용\n\n## 소제목\n');
  const f = PRESETS[1];
  const out = files(bookToHwpx(await collectBook(p, 'all', f), f));
  const count = (name: string) => Number(new RegExp(`<hh:${name} itemCnt="(\\d+)"`).exec(out['Contents/header.xml'])![1]);
  for (const [attr, list] of [['charPrIDRef', 'charProperties'], ['paraPrIDRef', 'paraProperties'], ['styleIDRef', 'styles']] as const)
    for (const [, n] of out['Contents/section0.xml'].matchAll(new RegExp(` ${attr}="(\\d+)"`, 'g'))) assert.ok(Number(n) < count(list), `${attr} ${n}`);
});

test('ISBN 검사 숫자', () => {
  assert.equal(cleanIsbn('978-89-374-6044-9'), '9788937460449');
  assert.equal(cleanIsbn('0-306-40615-2'), '0306406152');
  assert.equal(cleanIsbn('978-89-374-6044-8'), null);
  assert.equal(cleanIsbn('123'), null);
});

test('서식 값을 고쳐 받는다: 범위 밖, 모르는 값, 위험한 글꼴 이름', () => {
  const f = normalizeFormat({ id: 'x1', name: ' 내 서식 ', page: 'toString', size: 999, lineHeight: NaN, font: 'a"; } body { x', scene: ' ◇  ◇\n', headings: [{ show: false, size: 1 }], margin: { top: -5 } });
  assert.equal(f.name, '내 서식');
  assert.equal(f.page, PRESETS[0].page);
  assert.equal(f.size, 24);
  assert.equal(f.lineHeight, PRESETS[0].lineHeight);
  assert.equal(f.font, '@serif');
  assert.equal(f.scene, '◇ ◇');
  assert.deepEqual([f.headings[0].show, f.headings[0].size, f.headings[1]], [false, 6, PRESETS[0].headings[1]]);
  assert.equal(f.margin.top, 5);
  for (const p of PRESETS) assert.deepEqual(normalizeFormat(p), p);
  // 기본 서식의 ID로는 저장하지 못하고, 없는 서식을 고르면 처음 것으로
  const s = normalizeExports({ formats: [{ ...f, id: 'book' }, f, f], formatId: 'nope', type: 'doc' });
  assert.deepEqual([s.formats.map((x) => x.id), s.formatId, s.type], [['x1'], PRESETS[0].id, 'docx']);
});

test('표지: 바꾸면 옛 파일이 지워지고, 다시 열어도 남고, 파일이 사라졌으면 알린다', async () => {
  const p = await novel();
  const covers = async () => (await readdir(p.dir)).filter((n) => n.startsWith('cover-'));
  assert.equal(await readCover(p), null);
  const png = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 1]);
  await setCover(p, { type: 'jpg', data: new Uint8Array([0xff, 0xd8]) });
  await setCover(p, { type: 'png', data: png });
  assert.deepEqual(await covers(), [p.data.book.cover]);
  const again = await openProject(p.dir);
  assert.deepEqual(await readCover(again), { type: 'png', data: png });
  const file = path.join(p.dir, p.data.book.cover!);
  await rm(file);
  await assert.rejects(readCover(again), /표지/);
  // [리뷰] 받은 프로젝트의 표지가 바깥 파일을 가리켜도 읽지 않는다. 그림이 아닌 것도
  const outside = path.join(await tmpDir(), 'x.png');
  await writeFile(outside, png);
  await symlink(outside, file);
  await assert.rejects(readCover(again), /표지/);
  await rm(file);
  await writeFile(file, '비밀');
  await assert.rejects(readCover(again), /표지/);
  await setCover(again, null);
  assert.equal(again.data.book.cover, null);
});

test('형식 3 프로젝트를 열면 책 정보가 생기고 원본을 남긴다', async () => {
  const p = await novel();
  const { book: _book, ...old } = p.data;
  await writeFile(path.join(p.dir, 'project.json'), JSON.stringify({ ...old, formatVersion: 3 }));
  const opened = await openProject(p.dir);
  assert.deepEqual(opened.data.book, { author: '', publisher: '', isbn: '', description: '', cover: null });
  assert.ok((await readdir(p.dir)).includes('project.json.v3.bak'));
  p.data.book.cover = '../secret.png';
  await writeFile(path.join(p.dir, 'project.json'), JSON.stringify(p.data));
  await assert.rejects(openProject(p.dir), /book/);
});

test('[리뷰] 감춘 제목과 차례: 글자 없는 제목은 빼고, 이름 없는 폴더의 글이 앞 폴더 밑으로 가지 않는다', async () => {
  const p = await createProject(await tmpDir(), '책', 'blank');
  p.data.title = '책\u0007';
  await writeDoc(p, idOf(p, '제목 없음'), '가\n\n# 끝 제목\n');
  const one = await createDoc(p, '1부', 'folder');
  await createDoc(p, '첫 글', 'text', { parentId: one });
  const none = await createDoc(p, '제목 없음', 'folder');
  const second = await createDoc(p, '둘째 글', 'text', { parentId: none });
  await writeDoc(p, second, '# \u0007\n\n# &#10;\n\n나\\\n&#xE00F;\n');
  const last = await createDoc(p, '\u0007', 'text');
  await writeDoc(p, last, '다\n');
  const f = { ...F, titlePage: true };
  const book = await collectBook(p, 'all', f);
  assert.deepEqual(show(book.blocks), ['bookTitle:책', '|가', '#sub1/1 끝 제목', '|#0/1 1부', '|#1/2 첫 글', '|#1/1 둘째 글', '나 ', '|다']);
  const nav = files(bookToEpub(book, f, null))['OEBPS/nav.xhtml'];
  assert.match(nav, /1부<\/a><ol><li><a[^>]*>첫 글<\/a><\/li><\/ol><\/li><li><a[^>]*>둘째 글/);
  assert.doesNotMatch(nav, /><\/a>/);
  assert.match(blocksToHtml(book.blocks, f), /나<br\/><br\/>/);
  // 앞 글이 원고 안 제목으로 끝나도 문서 사이를 나눈다
  const hidden = { ...F, headings: F.headings.map((h) => ({ ...h, show: false })) as ExportFormat['headings'] };
  assert.deepEqual(show((await collectBook(p, 'all', hidden)).blocks), ['가', '#sub1/1 끝 제목', '***', '나 ', '***', '다']);
});

test('[리뷰] 제목이 없고 속표지가 있으면 차례는 속표지가 아니라 본문을 가리킨다', async () => {
  const p = await createProject(await tmpDir(), '빈 책', 'blank');
  await writeDoc(p, idOf(p, '제목 없음'), '글\n');
  const f = { ...F, titlePage: true };
  assert.match(files(bookToEpub(await collectBook(p, 'all', f), f, null))['OEBPS/nav.xhtml'], /href="part0002\.xhtml">빈 책/);
});

const REF = 'rrrrrrrrrrrr';
async function cited(style: 'korean' | 'apa' | 'chicago') {
  const p = await novel();
  await addRefs(p, [{ ...emptyRef('book'), authors: '홍길동', title: '잉크 & 역사', publisher: '두잇', year: '2020' }, { ...emptyRef('book'), title: '안 쓴 책' }]);
  p.data.references.items[0].id = REF;
  await setCiting(p, { style });
  await writeDoc(p, idOf(p, '1절', 0), `가^[첫 <각주>\n].\n`.replace('\n]', '&#10;둘째 줄]') + `\n나[@${REF}, 3]다.^[]\n`);
  await writeDoc(p, idOf(p, '1절', 1), `라[@${REF}]\n`);
  return p;
}

test('각주·인용: 네 형식에 책 전체 순서로 들어가고, 참고문헌은 인용한 것만 끝에', async () => {
  const p = await cited('korean');
  const book = await collectBook(p, 'body', F);
  const notes = book.blocks.flatMap((b) => ('inlines' in b ? b.inlines : [])).flatMap((i) => (typeof i === 'object' && 'note' in i ? [i.note.map((r) => r.text).join('')] : []));
  assert.deepEqual(notes, ['첫 <각주>\n둘째 줄', '홍길동, 『잉크 & 역사』, 두잇, 2020, 3쪽.', '위의 책.']);
  assert.deepEqual(show(book.blocks).slice(-2), ['|#0/1 참고문헌', '홍길동, 『잉크 & 역사』, 두잇, 2020.']);

  const docx = files(bookToDocx(book, F));
  assert.equal(docx['word/footnotes.xml'].match(/<w:footnote /g)!.length, 5);
  assert.deepEqual([...docx['word/document.xml'].matchAll(/footnoteReference w:id="(\d)"/g)].map((m) => m[1]), ['1', '2', '3']);
  assert.match(docx['word/footnotes.xml'], /첫 &lt;각주&gt;<\/w:t><\/w:r><w:r><w:br\/>/);
  assert.match(docx['[Content_Types].xml'], /footnotes\.xml/);
  assert.match(docx['word/document.xml'], /w:hanging=/);
  const hwpx = files(bookToHwpx(book, F))['Contents/section0.xml'];
  assert.equal(hwpx.match(/<hp:footNote /g)!.length, 3);
  const epub = files(bookToEpub(book, F, null));
  const pages = Object.entries(epub).flatMap(([name, x]) => (/part\d+\.xhtml$/.test(name) ? [x] : [])).join('');
  for (const n of [1, 2, 3]) for (const id of [`id="n${n}"`, `href="#n${n}"`, `id="r${n}"`, `href="#r${n}"`]) assert.equal(pages.split(id).length, 2, id);
  const html = printHtml('책', book.blocks, F, []);
  assert.equal(html.match(/<sup>/g)!.length, 3);
  assert.equal(html.match(/class="notes"/g)!.length, 2);
  for (const [name, text] of Object.entries({ ...docx, 'section0.xml': hwpx, ...epub })) if (/\.(xml|rels|xhtml)$/.test(name)) wellFormed(text, name);
  // 각주가 없으면 각주 파일도 없다
  assert.equal(files(bookToDocx(await collectBook(p, { docId: idOf(p, '3장') }, F).then((b) => ({ ...b, blocks: b.blocks.slice(0, 1) })), F))['word/footnotes.xml'], undefined);
});

test('APA는 본문에, 참고문헌 문서가 있으면 그 안에, 지운 출처면 멈춘다', async () => {
  const p = await cited('apa');
  const back = await createDoc(p, '참고문헌', 'text', { section: 'back', index: 0 });
  await writeDoc(p, back, '머리글\n');
  const s = show((await collectBook(p, 'all', F)).blocks);
  assert.ok(s.includes('나(홍길동, 2020, p. 3)다.'));
  const at = s.indexOf('|#0/1 참고문헌');
  assert.deepEqual(s.slice(at, at + 4), ['|#0/1 참고문헌', '머리글', '홍길동 (2020). 잉크 & 역사. 두잇.', '|#0/1 에필로그']);
  assert.equal(s.filter((x) => x.includes('참고문헌')).length, 1);
  await setCiting(p, { list: 'all' });
  assert.ok(show((await collectBook(p, 'all', F)).blocks).some((x) => x.includes('안 쓴 책')));
  await setCiting(p, { list: 'none' });
  assert.ok(!show((await collectBook(p, 'all', F)).blocks).some((x) => x.includes('두잇')));
  await assert.rejects(removeRef(p, REF), /인용한 문서.*1절/);
  p.data.references.items = [];
  await assert.rejects(collectBook(p, 'all', F), /지운 출처.*1절/);
});

test('출처 저장: 고치기·더하기·겹치는 것 건너뛰기·지우기, 형식 4를 열면 빈 목록', async () => {
  const p = await novel();
  const id = await saveRef(p, { ...emptyRef('book'), title: ' 책\n이름 ' });
  assert.equal(p.data.references.items[0].title, '책 이름');
  await saveRef(p, { ...p.data.references.items[0], year: '2020' });
  assert.deepEqual([p.data.references.items.length, p.data.references.items[0].year], [1, '2020']);
  await assert.rejects(saveRef(p, emptyRef('book')), /제목/);
  assert.equal(await addRefs(p, [{ ...emptyRef('book'), title: '책 이름', year: '2020' }, { ...emptyRef('web'), title: '새 글' }]), 1);
  await removeRef(p, id);
  assert.deepEqual(p.data.references.items.map((r) => r.title), ['새 글']);
  await assert.rejects(setCiting(p, { style: 'mla' as 'apa' }), /references/);
  assert.equal(p.data.references.style, 'korean');
  const { references: _r, ...old } = p.data;
  await writeFile(path.join(p.dir, 'project.json'), JSON.stringify({ ...old, formatVersion: 4 }));
  assert.deepEqual((await openProject(p.dir)).data.references, { style: 'korean', list: 'cited', items: [] });
});

test('[리뷰] 글자로 쓴 출처 ID는 인용이 아니고, 각주만 있는 제목의 각주를 잃지 않고, 폴더면 자식 뒤에 목록', async () => {
  const p = await cited('korean');
  const other = await saveRef(p, { ...emptyRef('book'), title: '지울 책' });
  await writeDoc(p, idOf(p, '2절'), `\\[@${other}\\] 글자\n\n# ^[제목 각주]\n`);
  await removeRef(p, other);
  const book = await collectBook(p, 'body', F);
  assert.ok(book.blocks.some((b) => b.kind === 'para' && b.inlines.some((i) => typeof i === 'object' && 'note' in i && i.note[0].text === '제목 각주')));
  assert.doesNotMatch(files(bookToEpub(book, F, null))['OEBPS/nav.xhtml'], /><\/a>/);
  const back = await createDoc(p, '참고문헌', 'folder', { section: 'back' });
  await createDoc(p, '국내', 'text', { parentId: back });
  assert.deepEqual(show((await collectBook(p, 'all', F)).blocks).slice(-3), ['|#0/1 참고문헌', '|#1/2 국내', '홍길동, 『잉크 & 역사』, 두잇, 2020.']);
  const inResearch = await createDoc(p, '참고문헌', 'text', { parentId: idOf(p, '참고자료') });
  await writeDoc(p, inResearch, `메모[@${REF}]\n`);
  assert.deepEqual(show((await collectBook(p, { docId: inResearch }, F)).blocks), ['#1/1 참고문헌', '메모', '|#0/1 참고문헌', '홍길동, 『잉크 & 역사』, 두잇, 2020.']);
});
