import assert from 'node:assert/strict';
import { readdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { test } from 'node:test';
import { strToU8, zipSync } from 'fflate';
import { collectBook } from './book.js';
import { bookToDocx } from './docx.js';
import { PRESETS } from './exportFormat.js';
import { bookToHwpx } from './hwpx.js';
import { addImported, readManuscript, splitDocs, wholeDoc, type NewDoc } from './importFile.js';
import { createDoc, createProject, openProject, peekDoc, writeDoc } from './project.js';
import { tmpDir } from './testutil.js';
import { parseXml } from './xmlRead.js';

const zip = (files: Record<string, string>) => zipSync(Object.fromEntries(Object.entries(files).map(([k, v]) => [k, strToU8(v)])));
const docx = (body: string, extra: Record<string, string> = {}) => zip({ 'word/document.xml': `<?xml version="1.0"?><w:document xmlns:w="w"><w:body>${body}</w:body></w:document>`, ...extra });
const p = (text: string, pr = '') => `<w:p>${pr && `<w:pPr>${pr}</w:pPr>`}<w:r><w:t xml:space="preserve">${text}</w:t></w:r></w:p>`;
const whole = (body: string, extra?: Record<string, string>) => wholeDoc(readManuscript('글.docx', docx(body, extra))).markdown();
const outline = (docs: NewDoc[] | null, depth = 0): string[] => (docs ?? []).flatMap((d) => ['  '.repeat(depth) + d.title, ...outline(d.children, depth + 1)]);
const lines = (...texts: string[]) => splitDocs(readManuscript('글.docx', docx(texts.map((t) => p(t)).join(''))));
const rels = (items: Record<string, string>) => `<Relationships>${Object.entries(items).map(([t, f], i) => `<Relationship Id="r${i}" Type="http://x/${t}" Target="${f}"/>`).join('')}</Relationships>`;
const hwpx = (paras: string, header = '') => zip({ 'Contents/header.xml': `<hh:head xmlns:hh="h">${header}</hh:head>`, 'Contents/section0.xml': `<hs:sec xmlns:hs="s" xmlns:hp="p">${paras}</hs:sec>` });

test('XML: 이름공간·엔티티·CDATA·주석을 읽고, 깨진 것은 거절한다', () => {
  const n = parseXml(strToU8('\ufeff<?xml version="1.0"?><!-- <x> --><w:a w:v="1 &gt; &quot;0&quot;" b=\'2\'>가&amp;&#xB098;<![CDATA[<다>]]><c/></w:a>'));
  const a = n.kids[0];
  assert.ok(typeof a !== 'string');
  assert.deepEqual([a.name, a.attrs.get('v'), a.attrs.get('b')], ['a', '1 > "0"', '2']);
  assert.equal(a.kids.filter((k) => typeof k === 'string').join(''), '가&나<다>');
  for (const bad of ['<a><b></a>', '<a>', '</a>', '<a b=1>', '<a']) assert.throws(() => parseXml(strToU8(bad)), bad);
});

test('InkBread가 내보낸 워드·한글 파일을 다시 가져오면 제목 단계와 글이 그대로다', async () => {
  const project = await createProject(await tmpDir(), '책', 'blank');
  const add = async (title: string, text: string, parentId?: string) => {
    const id = await createDoc(project, title, parentId ? 'text' : 'folder', parentId ? { parentId } : { section: 'body' });
    await writeDoc(project, id, text);
    return id;
  };
  const text = '첫 **굵은** 글과 *기운* 글, <꺾쇠> \\& 탭\t끝\n\n\u00a0\n\n둘째 줄\\\n줄바꿈^[각주 글 \\& 둘]이다\n\n* * *\n\n# 안 제목\n\n## 작은 제목\n\n끝\n';
  const part = await add('1부 겨울', '');
  await add('1장 불 켜진 골목', text, part);
  await add('2장 신문지', '다음\n', part);
  await add('2부 봄', '여는 글\n');
  const f = { ...PRESETS[0], titlePage: false };
  const book = await collectBook(project, 'body', f);
  for (const [name, data] of [['책.docx', bookToDocx(book, f)], ['책.hwpx', bookToHwpx(book, f)]] as const) {
    const docs = splitDocs(readManuscript(name, data))!;
    assert.deepEqual(outline(docs), ['1부 겨울', '  1장 불 켜진 골목', '  2장 신문지', '2부 봄'], name);
    assert.equal(docs[0].children[0].markdown(), text, name);
    assert.equal(docs[1].markdown(), '여는 글\n', name);
  }
});

test('워드: 스타일에서 물려받은 서식, 관계 파일로 찾는 이름, 인용', () => {
  const styles = `<w:styles xmlns:w="w"><w:style w:type="paragraph" w:default="1" w:styleId="a"><w:name w:val="Normal"/></w:style>
    <w:style w:type="paragraph" w:styleId="s1"><w:name w:val="heading 1"/><w:basedOn w:val="a"/></w:style><w:style w:type="paragraph" w:styleId="my"><w:name w:val="내 제목"/><w:basedOn w:val="s1"/></w:style>
    <w:style w:type="paragraph" w:styleId="q"><w:name w:val="Quote"/><w:rPr><w:i/></w:rPr></w:style><w:style w:type="character" w:styleId="st"><w:name w:val="Strong"/><w:rPr><w:b/></w:rPr></w:style></w:styles>`;
  const body = p('장', '<w:pStyle w:val="my"/>') + p('인용 하나', '<w:pStyle w:val="q"/>') + p('인용 둘', '<w:pStyle w:val="q"/>') + '<w:p><w:r><w:rPr><w:rStyle w:val="st"/></w:rPr><w:t>굵게</w:t></w:r><w:r><w:rPr><w:rStyle w:val="st"/><w:b w:val="0"/></w:rPr><w:t>아님</w:t></w:r></w:p>';
  const data = zip({ '_rels/.rels': rels({ officeDocument: '/word/document2.xml' }), 'word/_rels/document2.xml.rels': rels({ styles: 'styles9.xml' }), 'word/styles9.xml': styles, 'word/document2.xml': `<w:document xmlns:w="w"><w:body>${body}</w:body></w:document>` });
  assert.equal(wholeDoc(readManuscript('a.docx', data)).markdown(), '# 장\n\n> *인용 하나*\n>\n> *인용 둘*\n\n**굵게**&#50500;님\n'.replace('&#50500;', '아'));
});

test('워드: 변경 추적에서 지운 글은 빼고, 링크·입력 칸·글상자·표 안의 글은 남긴다', () => {
  const box = '<w:r><mc:AlternateContent><mc:Choice><w:drawing><w:txbxContent>' + p('상자 글') + '</w:txbxContent></w:drawing></mc:Choice><mc:Fallback><w:pict><w:txbxContent>' + p('상자 글') + '</w:txbxContent></w:pict></mc:Fallback></mc:AlternateContent></w:r>';
  const body =
    '<w:p><w:r><w:t>가</w:t></w:r><w:del><w:r><w:delText>지움</w:delText></w:r></w:del><w:ins><w:r><w:t>나</w:t></w:r></w:ins><w:hyperlink><w:r><w:t>다</w:t></w:r></w:hyperlink><w:r><w:instrText>PAGE</w:instrText></w:r><w:r><w:br w:type="page"/><w:t>라</w:t></w:r></w:p>' +
    `<w:p><w:r><w:t>앞</w:t></w:r>${box}<w:r><w:t>뒤</w:t></w:r></w:p>` +
    `<w:tbl><w:tr><w:tc>${p('칸1')}</w:tc><w:tc>${p('칸2')}</w:tc></w:tr></w:tbl><w:p><w:r><w:drawing><a:blip/></w:drawing></w:r></w:p>` +
    p('목록', '<w:numPr><w:numId w:val="3"/></w:numPr>') +
    `<w:sdt><w:sdtPr><w:docPartObj><w:docPartGallery w:val="Table of Contents"/></w:docPartObj></w:sdtPr><w:sdtContent>${p('1장 ... 3')}</w:sdtContent></w:sdt>`;
  const file = readManuscript('a.docx', docx(body));
  assert.equal(wholeDoc(file).markdown(), '가나다\n\n라\n\n앞뒤\n\n상자 글\n\n칸1\n\n칸2\n\n\u00a0\n\n목록\n');
  assert.deepEqual(file.lost, { images: 1, tables: 1, numbering: true, toc: true, embedded: false, tracked: false });
});

test('워드 각주·미주', () => {
  const note = (tag: string) => `<w:${tag}s xmlns:w="w"><w:${tag} w:id="-1"><w:p/></w:${tag}><w:${tag} w:id="2"><w:p><w:r><w:${tag}Ref/></w:r><w:r><w:t xml:space="preserve"> ${tag}</w:t></w:r></w:p>${p('둘째')}</w:${tag}></w:${tag}s>`;
  const md = whole('<w:p><w:r><w:t>글</w:t></w:r><w:r><w:footnoteReference w:id="2"/></w:r><w:r><w:endnoteReference w:id="2"/></w:r></w:p>', {
    'word/_rels/document.xml.rels': rels({ footnotes: 'footnotes.xml', endnotes: 'endnotes.xml' }),
    'word/footnotes.xml': note('footnote'),
    'word/endnotes.xml': note('endnote'),
  });
  assert.equal(md, '글^[footnote&#10;둘째]^[endnote&#10;둘째]\n');
});

test('한글: 지운 글, 특수 공백, 덧말, 표와 글상자, 차례', () => {
  const run = (inner: string, id = 0) => `<hp:run charPrIDRef="${id}">${inner}</hp:run>`;
  const hp = (inner: string, attrs = '') => `<hp:p paraPrIDRef="0" styleIDRef="0" ${attrs}>${inner}<hp:linesegarray><hp:lineseg/></hp:linesegarray></hp:p>`;
  const list = (t: string) => `<hp:subList>${hp(run(`<hp:t>${t}</hp:t>`))}</hp:subList>`;
  const file = readManuscript(
    'a.hwpx',
    hwpx(
      hp(run('<hp:secPr><hp:x/></hp:secPr><hp:ctrl><hp:colPr/></hp:ctrl><hp:t>가<hp:deleteBegin/>지움</hp:t>') + run('<hp:t>이것도<hp:deleteEnd/>나<hp:fwSpace/>다<hp:markpenBegin/>라</hp:t>', 1)) +
        hp(run('<hp:dutmal><hp:mainText>漢</hp:mainText><hp:subText>한</hp:subText></hp:dutmal><hp:t>자</hp:t>')) +
        hp(run(`<hp:tbl><hp:tr><hp:tc>${list('칸')}</hp:tc></hp:tr></hp:tbl><hp:rect><hp:drawText>${list('상자')}</hp:drawText></hp:rect><hp:pic/><hp:t>끝</hp:t>`)) +
        hp(run('<hp:ctrl><hp:header><hp:subList><hp:p><hp:run><hp:t>머리말</hp:t></hp:run></hp:p></hp:subList></hp:header></hp:ctrl><hp:t/>')) +
        `<hp:p paraPrIDRef="0" styleIDRef="7">${run('<hp:t>1장 3</hp:t>')}</hp:p>`,
      '<hh:charPr id="0"/><hh:charPr id="1"><hh:bold/></hh:charPr><hh:paraPr id="0"><hh:heading type="NONE" level="0"/></hh:paraPr><hh:style id="0" name="바탕글"/><hh:style id="7" name="차례 1"/>',
    ),
  );
  assert.equal(wholeDoc(file).markdown(), '가**나\u3000다라**\n\n漢(한)자\n\n끝\n\n칸\n\n상자\n');
  assert.deepEqual(file.lost, { images: 1, tables: 1, numbering: false, toc: true, embedded: false, tracked: false });
});

test('제목 스타일이 없으면 화·장·부 줄로 나누고, 본문은 나누지 않는다', () => {
  assert.deepEqual(outline(lines('머리글', '프롤로그', '글', '1부 겨울', '제1장', '1장 분량의 편지를 썼다.', '〈2장〉 밤', '3부작 영화', '2부', '12화. 넌 누구야?', '에필로그')), ['시작 부분', '프롤로그', '1부 겨울', '  제1장', '  〈2장〉 밤', '2부', '  12화. 넌 누구야?', '  에필로그']);
  assert.deepEqual(outline(lines('「1화」 밤', '1화. 나는 그날 죽었다.', '2화.', '■ 프롤로그', '제삼장', '3화 넌 누구야?')), ['「1화」 밤', '1화. 나는 그날 죽었다.', '2화.', '■ 프롤로그', '제삼장', '3화 넌 누구야?']);
  assert.equal(lines('1장', '글'), null);
  assert.equal(lines('일부 사람들', '이부 자리', '삼권 분립', '일화 하나', '3장 남았어?', '1회 더!', '(1회 호흡 후)', '(2회 호흡 후)'), null);
  assert.equal(lines('글', '100회나 전화했다', '2권을 읽었다', '3화면을 봤다'), null);
});

test('나눠도 글이 빠지지 않는다: 제목의 각주, 너무 긴 제목, 넷째 단', () => {
  const h = (n: number, t: string) => p(t, `<w:outlineLvl w:val="${n - 1}"/>`);
  const long = '긴'.repeat(120);
  const body = '<w:p><w:pPr><w:outlineLvl w:val="0"/></w:pPr><w:r><w:t>하나</w:t></w:r><w:r><w:footnoteReference w:id="1"/></w:r></w:p>' + p('글') + h(1, long) + h(4, '안') + h(1, '둘');
  const docs = splitDocs(readManuscript('a.docx', docx(body, { 'word/_rels/document.xml.rels': rels({ footnotes: 'f.xml' }), 'word/f.xml': `<w:footnotes xmlns:w="w"><w:footnote w:id="1">${p('주')}</w:footnote></w:footnotes>` })))!;
  assert.deepEqual(docs.map((d) => [d.title, d.markdown()]), [['하나', `^[주]\n\n글\n\n# ${long}\n\n# 안\n`], ['둘', '']]);
});

test('읽지 못하는 파일은 까닭을 알린다', () => {
  const ole = new Uint8Array([0xd0, 0xcf, 0x11, 0xe0]);
  assert.throws(() => readManuscript('a.hwp', ole), /손상/);
  assert.throws(() => readManuscript('a.docx', ole), /암호/);
  assert.throws(() => readManuscript('a.doc', ole), /DOCX/);
  assert.throws(() => readManuscript('a.docx', strToU8('글')), /읽을 수 없는/);
  assert.throws(() => readManuscript('a.docx', zip({ 'xl/a.xml': '<a/>' })), /DOCX나 HWPX 파일이 아닙니다/);
  assert.throws(() => readManuscript('a.docx', docx('<w:p>')), /손상/);
  assert.throws(() => readManuscript('a.docx', docx('<w:p/>')), /글을 찾지/);
  assert.throws(() => readManuscript('a.hwpx', zip({ 'META-INF/manifest.xml': '<odf:manifest><odf:file-entry><odf:encryption-data/></odf:file-entry></odf:manifest>', 'Contents/section0.xml': 'xx' })), /암호/);
});

test('원고 끝에 넣고, 다시 열어도 그대로다. 웹소설은 적힌 회차 번호를 뗀다', async () => {
  const project = await createProject(await tmpDir(), '웹', 'webnovel');
  const before = project.data.binder.body.length;
  const id = await addImported(project, [{ title: '옛 원고', markdown: () => '', children: [{ title: '제1화. 밤', markdown: () => '글\n', children: [] }, { title: '2화', markdown: () => '', children: [] }, { title: '3화려한 날', markdown: () => '', children: [] }] }]);
  const again = await openProject(project.dir);
  assert.equal(again.data.binder.body.length, before + 1);
  const folder = again.data.binder.body.at(-1)!;
  assert.equal(again.data.docs[folder.id].kind, 'folder');
  assert.deepEqual(folder.children.map((c) => again.data.docs[c.id].title), ['밤', '제목 없음', '3화려한 날']);
  assert.equal(folder.children[0].id, id);
  assert.equal(await peekDoc(again, id), '글\n');
  await writeDoc(project, id, '이어 쓴 글\n'); // 충돌로 보지 않는다
});

test('project.json을 저장하지 못하면 아무것도 넣지 않는다', async () => {
  const project = await createProject(await tmpDir(), '책', 'blank');
  const files = await readdir(path.join(project.dir, 'docs'));
  const json = path.join(project.dir, 'project.json');
  await writeFile(json, (await readFile(json, 'utf8')) + ' '); // 다른 곳에서 고침
  const data = structuredClone(project.data);
  await assert.rejects(addImported(project, [{ title: '글', markdown: () => '가\n', children: [] }]), { name: 'ConflictError' });
  assert.deepEqual(project.data, data);
  assert.deepEqual(await readdir(path.join(project.dir, 'docs')), files);
});

// ---- [리뷰] Codex·Antigravity가 찾은 것 ----

test('한글: 끝 표시가 없거나 차례에서 끝나는 지운 글이 뒤의 본문을 지우지 않는다', () => {
  const hp = (inner: string, style = 0) => `<hp:p styleIDRef="${style}"><hp:run><hp:t>${inner}</hp:t></hp:run></hp:p>`;
  const read = (paras: string) => wholeDoc(readManuscript('a.hwpx', hwpx(paras, '<hh:style id="0" name="바탕글"/><hh:style id="7" name="차례 1"/>'))).markdown();
  assert.equal(read(hp('가<hp:deleteBegin Id="1"/>나') + hp('다')), '가나\n\n다\n');
  assert.equal(read(hp('가<hp:deleteBegin Id="1"/>나') + hp('차례<hp:deleteEnd Id="1"/>', 7) + hp('다')), '가\n\n다\n');
});

test('글자처럼 놓인 표·글상자는 글의 차례를 지키고, 떠 있는 것은 문장을 끊지 않는다', () => {
  const tbl = (inline: number) => `<hp:tbl><hp:pos treatAsChar="${inline}"/><hp:tr><hp:tc><hp:subList><hp:p><hp:run><hp:t>칸</hp:t></hp:run></hp:p></hp:subList></hp:tc></hp:tr></hp:tbl>`;
  const read = (inline: number) => wholeDoc(readManuscript('a.hwpx', hwpx(`<hp:p><hp:run><hp:t>앞</hp:t>${tbl(inline)}<hp:t>뒤</hp:t></hp:run></hp:p>`))).markdown();
  assert.equal(read(1), '앞\n\n칸\n\n뒤\n');
  assert.equal(read(0), '앞뒤\n\n칸\n');
  const box = (kind: string) => whole(`<w:p><w:r><w:t>앞</w:t><w:drawing><wp:${kind}><w:txbxContent>${p('상자')}</w:txbxContent></wp:${kind}></w:drawing><w:t>뒤</w:t></w:r></w:p>`);
  assert.equal(box('inline'), '앞\n\n상자\n\n뒤\n');
  assert.equal(box('anchor'), '앞뒤\n\n상자\n');
  assert.equal(whole('<w:p><w:r><w:t>끝</w:t><w:br w:type="page"/><w:t>시작</w:t></w:r></w:p>'), '끝\n\n시작\n');
});

test('같은 내용을 두 번 적어 둔 것은 한 번만 읽고, 옛 방식만 있어도 읽는다', () => {
  const box = `<w:txbxContent>${p('상자')}</w:txbxContent>`;
  assert.equal(whole(`<w:p><w:r><w:drawing><mc:AlternateContent><mc:Choice>${box}</mc:Choice><mc:Fallback>${box}</mc:Fallback></mc:AlternateContent></w:drawing></w:r></w:p>`), '상자\n');
  assert.equal(whole(`<mc:AlternateContent><mc:Fallback>${p('옛 방식')}</mc:Fallback></mc:AlternateContent>`), '옛 방식\n');
  const list = '<hp:subList><hp:p><hp:run><hp:t>상자</hp:t></hp:run></hp:p></hp:subList>';
  assert.equal(wholeDoc(readManuscript('a.hwpx', hwpx(`<hp:p><hp:run><hp:rect><hp:switch><hp:case>${list}</hp:case><hp:default>${list}</hp:default></hp:switch></hp:rect></hp:run></hp:p>`))).markdown(), '상자\n');
});

test('서로 가리키는 각주, 겹겹의 글상자, 끝없이 깊은 표에도 멈추지 않는다', () => {
  const note = (id: number, to: number) => `<w:footnote w:id="${id}"><w:p><w:r><w:t>주${id}</w:t></w:r><w:r><w:footnoteReference w:id="${to}"/></w:r></w:p></w:footnote>`;
  assert.equal(whole('<w:p><w:r><w:t>글</w:t><w:footnoteReference w:id="1"/></w:r></w:p>', { 'word/_rels/document.xml.rels': rels({ footnotes: 'f.xml' }), 'word/f.xml': `<w:footnotes>${note(1, 2)}${note(2, 1)}</w:footnotes>` }), '글^[주1]\n');
  const n = 40;
  assert.equal(whole(`${'<w:p><w:r><w:drawing><w:txbxContent>'.repeat(n)}${p('속')}${'</w:txbxContent></w:drawing></w:r></w:p>'.repeat(n)}`), '속\n');
  assert.throws(() => whole('<w:tbl><w:tr><w:tc>'.repeat(20000) + p('가') + '</w:tc></w:tr></w:tbl>'.repeat(20000)), /너무 깊어/);
});

test('표 안의 줄은 나누지 않고, 부에만 제목 스타일이 있으면 화도 찾고, 제목 뒤에 이어 쓴 본문은 본문에 둔다', () => {
  const split = (body: string) => splitDocs(readManuscript('a.docx', docx(body)));
  assert.equal(split(`<w:tbl><w:tr><w:tc>${p('1회')}</w:tc><w:tc>${p('2회')}</w:tc></w:tr></w:tbl>`), null);
  const h1 = (t: string) => p(t, '<w:outlineLvl w:val="0"/>');
  assert.deepEqual(outline(split(h1('1부') + p('1화') + p('글') + p('2화') + h1('2부') + p('3화'))), ['1부', '  1화', '  2화', '2부', '  3화']);
  const soft = (t: string) => `<w:p><w:r><w:t>${t}</w:t><w:br/><w:t>본문</w:t></w:r></w:p>`;
  assert.deepEqual(split(soft('1화') + soft('2화'))!.map((d) => [d.title, d.markdown()]), [['1화', '본문\n'], ['2화', '본문\n']]);
});
