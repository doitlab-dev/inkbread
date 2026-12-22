// 종단 테스트: 내보내기 (다른 E2E 파일과 동시에 돌릴 수 있다)
import assert from 'node:assert/strict';
import { readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { strFromU8, unzipSync } from 'fflate';
import { setup } from './harness.mjs';

const { projectDir, userData, readJson, until, check, launch, shot, editor, row, saved, finish } = await setup('E2E 내보내기');
const outDir = path.dirname(userData);

const { app, page } = await launch();
const dialog = page.getByRole('dialog');
// 저장할 곳을 묻는 창 대신 시험 폴더로
const saveAs = (name) =>
  app.evaluate(({ dialog }, file) => {
    dialog.showSaveDialog = async (_w, opts) => ((globalThis.lastSave = opts), file ? { canceled: false, filePath: file } : { canceled: true, filePath: '' });
  }, name && path.join(outDir, name));
const read = async (name) => readFile(path.join(outDir, name));
const zipText = async (name) => Object.fromEntries(Object.entries(unzipSync(new Uint8Array(await read(name)))).map(([k, v]) => [k, strFromU8(v)]));
const type = (label) => dialog.getByRole('radio', { name: label, exact: true }).click();
const pick = async (label, option) => {
  await dialog.getByRole('combobox', { name: label, exact: true }).click();
  await page.getByRole('option', { name: option }).click();
};
const exportAs = async (label, file) => {
  await type(label);
  await saveAs(file);
  await dialog.getByRole('button', { name: `${label} 파일로 내보내기` }).click();
  await dialog.getByText(`‘${file}’ 파일을 만들었습니다.`).waitFor({ timeout: 20_000 });
};

try {
  await check('글을 쓰자마자 워드로 내보내면 방금 친 글까지 들어간다', async () => {
    await page.getByLabel('새 프로젝트 이름').fill('E2E 내보내기');
    await page.getByRole('button', { name: '새 프로젝트 만들기' }).click();
    await row(page, '1절').waitFor();
    await until(async () => (await editor(page).getAttribute('contenteditable')) === 'true', '편집 가능');
    await editor(page).click();
    await page.keyboard.insertText('방금 친 글이다.');
    await page.getByRole('button', { name: '내보내기', exact: true }).click();
    await dialog.getByLabel('지은이').fill('김작가');
    await exportAs('워드', 'a.docx');
    const doc = (await zipText('a.docx'))['word/document.xml'];
    assert.match(doc, /방금 친 글이다\./);
    assert.match(doc, /김작가/);
    assert.equal((await readJson()).book.author, '김작가');
    await shot(page, 'dialog');
  });

  await check('한글·전자책·PDF', async () => {
    await exportAs('한글', 'a.hwpx');
    assert.match((await zipText('a.hwpx'))['Contents/section0.xml'], /방금 친 글이다\./);
    await exportAs('전자책', 'a.epub');
    assert.match((await zipText('a.epub'))['OEBPS/content.opf'], /<dc:creator>김작가</);
    await shot(page, 'epub');
    await exportAs('PDF', 'a.pdf');
    const pdf = await read('a.pdf');
    assert.equal(pdf.subarray(0, 5).toString(), '%PDF-');
    assert.match(pdf.toString('latin1'), /\/FontName \/[A-Z]{6}\+NotoSerif|NotoSerif/);
  });

  await check('취소하면 아무것도 안 만들고, ISBN이 틀리면 전자책을 막는다', async () => {
    await type('워드');
    await saveAs(null);
    await dialog.getByRole('button', { name: '워드 파일로 내보내기' }).click();
    await until(() => dialog.getByRole('button', { name: '워드 파일로 내보내기' }).isEnabled(), '다시 누를 수 있음');
    assert.equal(await dialog.getByText('파일을 만들었습니다').count(), 0);
    await type('전자책');
    await dialog.getByLabel('ISBN').fill('978-1');
    assert.equal(await dialog.getByRole('button', { name: '전자책 파일로 내보내기' }).isEnabled(), false);
    await dialog.getByLabel('ISBN').fill('');
  });

  await check('표지를 고르면 프로젝트에 복사되고 전자책에 들어간다', async () => {
    await app.evaluate(({ dialog }, file) => {
      dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [file] });
    }, path.resolve(import.meta.dirname, '../resources/icon.png'));
    await dialog.getByRole('button', { name: '표지 고르기' }).click();
    await dialog.getByRole('button', { name: '표지 빼기' }).waitFor();
    const { cover } = (await readJson()).book;
    assert.ok((await readFile(path.join(projectDir, cover))).length > 1000);
    await exportAs('전자책', 'b.epub');
    assert.ok((await zipText('b.epub'))['OEBPS/cover.png']);
  });

  await check('서점 안내: 이 책의 준비 상태를 보고, 적어 둔 주소만 연다', async () => {
    await dialog.getByRole('button', { name: '서점에 올리는 방법' }).click();
    const checks = () => page.getByTestId('store-checks').textContent();
    await until(async () => /표지 1,024×1,024/.test(await checks()), '구글 표지 확인');
    await shot(page, 'stores');
    await dialog.getByRole('button', { name: /애플 북스/ }).click();
    assert.match(await checks(), /짧은 변이 1,400픽셀 이상/);
    await dialog.getByRole('button', { name: /교보문고/ }).click();
    await dialog.getByText(/사업자만 등록할 수 있습니다/).waitFor();
    await shot(page, 'store-kyobo');
    await app.evaluate(({ shell }) => {
      globalThis.opened = [];
      shell.openExternal = async (u) => void globalThis.opened.push(u);
    });
    await dialog.getByRole('button', { name: '신규 거래 안내' }).click();
    await until(() => app.evaluate(() => globalThis.opened.length === 1), '브라우저로 열기');
    const bad = await page.evaluate(() => window.inkbread.export.openLink('file:///etc/passwd'));
    assert.equal(bad.ok, false);
    assert.deepEqual(await app.evaluate(() => globalThis.opened), ['https://www.kyobobook.co.kr/partners/ebook-new-guide']);
    await page.keyboard.press('Escape');
    await dialog.getByRole('button', { name: '전자책 파일로 내보내기' }).waitFor();
  });

  await check('서식을 복사해서 고치고, 지금 문서만 내보낸다', async () => {
    await dialog.getByRole('button', { name: '복사해서 고치기' }).click();
    await dialog.getByLabel('서식 이름').fill('내 서식');
    await pick('판형', /46판 \(B6\)/);
    await dialog.getByRole('switch', { name: /속표지/ }).click();
    await dialog.getByLabel('장면 구분 글자').fill('◇');
    await shot(page, 'format');
    await dialog.getByRole('button', { name: '서식 저장' }).click();
    await pick('범위', /지금 문서: 1절/);
    await exportAs('워드', 'c.docx');
    const doc = (await zipText('c.docx'))['word/document.xml'];
    assert.match(doc, /<w:pgSz w:w="7257"/);
    assert.doesNotMatch(doc, /김작가|1부/);
    assert.match(await app.evaluate(() => globalThis.lastSave.defaultPath), /E2E 내보내기 - 1절\.docx$/);
    const settings = JSON.parse(await readFile(path.join(userData, 'settings.json'), 'utf8'));
    assert.deepEqual([settings.exports.formats[0].name, settings.exports.formats[0].page, settings.exports.formats[0].scene], ['내 서식', 'b6', '◇']);
  });

  await check('만든 서식을 지우고, 창을 닫으면 원고가 그대로다', async () => {
    await dialog.getByRole('button', { name: '고치기', exact: true }).click();
    await dialog.getByRole('button', { name: '이 서식 지우기' }).click();
    await dialog.getByRole('button', { name: '정말 지우기' }).click();
    await dialog.getByRole('button', { name: '복사해서 고치기' }).waitFor();
    assert.deepEqual(JSON.parse(await readFile(path.join(userData, 'settings.json'), 'utf8')).exports.formats, []);
    await page.keyboard.press('Escape');
    await dialog.waitFor({ state: 'hidden' });
    assert.equal(await editor(page).innerText(), '방금 친 글이다.');
    await saved(page);
  });
  await check('[리뷰] 프로젝트 정보가 충돌해도 창에 갇히지 않고, 충돌 안내가 뜬다', async () => {
    await page.getByRole('button', { name: '내보내기', exact: true }).click();
    const file = path.join(projectDir, 'project.json');
    const before = await readFile(file, 'utf8');
    await writeFile(file, before.replace('"김작가"', '"다른 곳에서"'));
    await dialog.getByLabel('지은이').fill('이작가');
    await page.keyboard.press('Escape');
    await dialog.getByText(/한 번 더 닫으면/).waitFor();
    await page.keyboard.press('Escape');
    await dialog.waitFor({ state: 'hidden' });
    await page.getByText('프로젝트 정보가 다른 곳에서 바뀌었습니다').waitFor();
    await writeFile(file, before);
  });

  await check('[리뷰] 치던 책 정보를 저장하지 못하면 앱을 닫기 전에 묻고, 저장할 수 있으면 저장하고 닫는다', async () => {
    await page.getByRole('button', { name: '내보내기', exact: true }).click();
    await type('전자책');
    const file = path.join(projectDir, 'project.json');
    const before = await readFile(file, 'utf8');
    await writeFile(file, before.replace('"김작가"', '"다른 곳에서"'));
    await dialog.getByLabel('책 소개').fill('치다 만 소개');
    const closeWindow = () => app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].close());
    await app.evaluate(({ dialog }) => {
      globalThis.asked = 0;
      dialog.showMessageBox = async () => (globalThis.asked++, { response: 0 }); // 돌아가기
    });
    await closeWindow();
    await until(() => app.evaluate(() => globalThis.asked === 1), '저장하지 못했다고 물음');
    await writeFile(file, before);
    await closeWindow();
    await until(async () => (await readJson()).book.description === '치다 만 소개', '소개 저장');
  });
} finally {
  await finish(app);
}
