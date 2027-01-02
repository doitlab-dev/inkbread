// 종단 테스트: 각주·참고문헌 (다른 E2E 파일과 동시에 돌릴 수 있다)
import assert from 'node:assert/strict';
import { readFile, writeFile } from 'node:fs/promises';
import http from 'node:http';
import path from 'node:path';
import { strFromU8, unzipSync } from 'fflate';
import { DOC_END, setup } from './harness.mjs';

// 가짜 Zotero: 로컬 API와 같은 모양으로 답한다
let blocked = true;
const asked = [];
const server = http.createServer((req, res) => {
  asked.push(req.url);
  if (blocked) return res.writeHead(403).end('Local API is not enabled');
  const items = [{ key: 'ZZ11', data: { key: 'ZZ11', itemType: 'book', title: 'The Ink', creators: [{ creatorType: 'author', lastName: 'Smith', firstName: 'John' }], publisher: 'MIT Press', date: '2018' } }];
  res.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify(items));
});
await new Promise((r) => server.listen(0, '127.0.0.1', r));
process.env.INKBREAD_ZOTERO = `http://127.0.0.1:${server.address().port}`;

const { userData, projectDir, idOf, readJson, body, until, check, launch, shot, editor, row, saved, finish } = await setup('E2E 각주');
const outDir = path.dirname(userData);
const { app, page } = await launch();
const dialog = (name) => page.getByRole('dialog', { name });
const pick = async (scope, label, option) => {
  await scope.getByRole('combobox', { name: label, exact: true }).click();
  await page.getByRole('option', { name: option }).click();
};
const undo = async () => {
  await editor(page).focus();
  await page.keyboard.press('ControlOrMeta+z');
};

try {
  await check('각주를 넣으면 커서 자리에 표시가 생기고 글이 저장된다', async () => {
    await page.getByLabel('새 프로젝트 이름').fill('E2E 각주');
    await page.getByRole('combobox', { name: '템플릿' }).click();
    await page.getByRole('option', { name: '빈 프로젝트' }).click();
    await page.getByRole('button', { name: '새 프로젝트 만들기' }).click();
    await row(page, '제목 없음').waitFor();
    await until(async () => (await editor(page).getAttribute('contenteditable')) === 'true', '편집 가능');
    await editor(page).click();
    await page.keyboard.insertText('비가 내렸다');
    await page.getByRole('button', { name: '각주', exact: true }).click();
    await dialog('각주').getByLabel('각주 글').fill('밤새 [내린] 비');
    await shot(page, 'note');
    await dialog('각주').getByRole('button', { name: '닫기' }).last().click();
    // 창을 닫으면 표시 바로 뒤에서 이어 쓴다
    await page.keyboard.insertText('. 그리고');
    await saved(page);
    assert.equal(await body('제목 없음'), '비가 내렸다^[밤새 \\[내린\\] 비]. 그리고\n');
    assert.match(await page.getByTestId('counts').textContent(), /공백 포함 11자/);
  });

  await check('빈 각주는 닫을 때 사라지고, 지운 각주는 되돌릴 수 있다', async () => {
    await page.getByRole('button', { name: '각주', exact: true }).click();
    await page.keyboard.press('Escape');
    await dialog('각주').waitFor({ state: 'hidden' });
    assert.equal(await editor(page).locator('.note').count(), 1);
    await editor(page).locator('.note').click();
    await dialog('각주').getByRole('button', { name: '각주 지우기' }).click();
    assert.equal(await editor(page).locator('.note').count(), 0);
    await undo();
    assert.equal(await editor(page).locator('.note').count(), 1);
    await editor(page).locator('.note').click();
    assert.equal(await dialog('각주').getByLabel('각주 글').inputValue(), '밤새 [내린] 비');
    await page.keyboard.press('Escape');
  });

  await check('출처를 직접 넣고, RIS 파일과 Zotero에서 가져온다', async () => {
    await page.getByRole('button', { name: '참고문헌', exact: true }).click();
    const refs = dialog('참고문헌');
    await refs.getByRole('button', { name: '출처 더하기' }).click();
    const form = dialog('출처 더하기');
    await form.getByLabel('저자').fill('홍길동');
    await form.getByLabel('제목').fill('잉크의 역사');
    await form.getByLabel('출판사').fill('두잇출판');
    await form.getByLabel('연도').fill('2020');
    await shot(page, 'ref-form');
    await form.getByRole('button', { name: '저장' }).click();
    await refs.getByText('홍길동, 『잉크의 역사』, 두잇출판, 2020.').waitFor();

    const ris = path.join(outDir, 'a.ris');
    await writeFile(ris, 'TY  - JOUR\nAU  - 김, 서연\nTI  - 빵과 원고\nT2  - 한국문학\nVL  - 12\nPY  - 2019\nER  - \nTY  - BOOK\nAU  - 홍길동\nTI  - 잉크의 역사\nPY  - 2020\nER  - \n');
    await app.evaluate(({ dialog }, file) => {
      dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [file] });
    }, ris);
    await refs.getByRole('button', { name: 'RIS 파일 가져오기' }).click();
    await refs.getByText('출처 2개 가운데 1개를 더했습니다. 나머지는 이미 있습니다.').waitFor();

    await refs.getByRole('button', { name: 'Zotero에서 가져오기' }).click();
    const zotero = dialog('Zotero에서 가져오기');
    await zotero.getByText(/Zotero가 연결을 막고 있습니다/).waitFor();
    blocked = false;
    await zotero.getByLabel('제목·저자·연도').fill('잉크 & ink');
    await zotero.getByRole('button', { name: '찾기' }).click();
    await zotero.getByRole('button', { name: '더하기: The Ink' }).click();
    await zotero.getByRole('button', { name: '있음: The Ink' }).waitFor();
    assert.equal(new URL(asked.at(-1), 'http://x').searchParams.get('q'), '잉크 & ink');
    await zotero.getByRole('button', { name: '목록으로' }).click();
    await shot(page, 'refs');
    assert.deepEqual((await readJson()).references.items.map((r) => [r.title, r.source]), [['잉크의 역사', null], ['빵과 원고', null], ['The Ink', 'zotero:ZZ11']]);
    await page.keyboard.press('Escape');
  });

  await check('인용을 넣고, 인용한 출처는 지우지 못한다', async () => {
    await editor(page).focus();
    await page.keyboard.press(DOC_END);
    await page.getByRole('button', { name: '각주', exact: true }).click();
    await dialog('각주').getByLabel('출처', { exact: true }).first().click();
    await page.getByRole('option', { name: /잉크의 역사/ }).click();
    await dialog('각주').getByLabel('쪽').fill('23');
    await until(async () => (await page.getByTestId('note-preview').textContent()) === '각주에: 홍길동, 『잉크의 역사』, 두잇출판, 2020, 23쪽.', '미리보기');
    // 각주 창 위에서 출처를 관리해도 각주가 그대로다
    await dialog('각주').getByRole('button', { name: '출처 관리' }).click();
    await dialog('참고문헌').locator('.ref-open', { hasText: '잉크의 역사' }).click();
    await dialog('출처 고치기').getByRole('button', { name: '출처 지우기' }).click();
    await dialog('출처 고치기').getByText(/인용한 문서가 있어 지우지 않았습니다/).waitFor();
    await page.keyboard.press('Escape');
    await page.keyboard.press('Escape');
    await dialog('참고문헌').waitFor({ state: 'hidden' });
    await dialog('각주').getByRole('button', { name: '닫기' }).last().click();
    await saved(page);
    const id = (await readJson()).references.items[0].id;
    assert.equal(await body('제목 없음'), `비가 내렸다^[밤새 \\[내린\\] 비]. 그리고[@${id}, 23]\n`);
    await shot(page, 'cited');
  });

  await check('APA로 바꿔 워드로 내보내면 본문 인용과 참고문헌이 들어간다', async () => {
    await page.getByRole('button', { name: '참고문헌', exact: true }).click();
    await pick(dialog('참고문헌'), '인용 양식', /APA/);
    await until(async () => (await readJson()).references.style === 'apa', '양식 저장');
    await page.keyboard.press('Escape');
    const file = path.join(outDir, 'a.docx');
    await app.evaluate(({ dialog }, f) => {
      dialog.showSaveDialog = async () => ({ canceled: false, filePath: f });
    }, file);
    await page.getByRole('button', { name: '내보내기', exact: true }).click();
    await dialog('내보내기').getByRole('button', { name: '워드 파일로 내보내기' }).click();
    await dialog('내보내기').getByText('파일을 만들었습니다').waitFor();
    const zip = unzipSync(new Uint8Array(await readFile(file)));
    const text = (n) => strFromU8(zip[n]).replace(/<[^>]+>/g, '');
    assert.match(text('word/document.xml'), /그리고\(홍길동, 2020, p\. 23\).*참고문헌홍길동 \(2020\)\. 잉크의 역사\. 두잇출판\./);
    assert.match(text('word/footnotes.xml'), /밤새 \[내린\] 비/);
    await page.keyboard.press('Escape');
  });

  await check('[리뷰] 각주 창을 연 채 앱 밖에서 글이 바뀌면 창을 닫고, 다른 각주를 고치지 않는다', async () => {
    const file = path.join(projectDir, 'docs', `${await idOf('제목 없음')}.md`);
    const before = await readFile(file, 'utf8');
    await editor(page).locator('.note').last().click();
    await dialog('각주').waitFor();
    // 연 각주의 자리에 다른 각주가 오게, 그다음에는 그 자리가 없어지게
    await writeFile(file, before.replace(/\[@[^\]]+\]/, '^[남의 각주]'));
    await dialog('각주').waitFor({ state: 'hidden' });
    await editor(page).locator('.note').last().click();
    await dialog('각주').waitFor();
    await writeFile(file, '짧다\n');
    await dialog('각주').waitFor({ state: 'hidden' });
    await until(async () => (await editor(page).innerText()) === '짧다', '바뀐 글');
    await writeFile(file, before);
    await until(async () => (await editor(page).locator('.note').count()) === 2, '되돌린 글');
    assert.equal(await body('제목 없음'), before);
  });

  await check('각주를 치던 채로 창을 닫아도 저장된다', async () => {
    await editor(page).locator('.note').first().click();
    await dialog('각주').getByLabel('각주 글').fill('치다 만 각주');
    await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].close());
    await until(async () => (await body('제목 없음')).includes('^[치다 만 각주]'), '각주 저장');
  });
} finally {
  await finish(app);
  server.close();
}
