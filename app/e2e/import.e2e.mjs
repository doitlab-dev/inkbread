// 종단 테스트: 워드·한글 파일 가져오기 (다른 E2E 파일과 동시에 돌릴 수 있다)
import assert from 'node:assert/strict';
import { writeFile } from 'node:fs/promises';
import path from 'node:path';
import { strToU8, zipSync } from 'fflate';
import { setup } from './harness.mjs';
import { openSeed, seed } from './seed.mjs';

const { projectDir, userData, readJson, body, until, check, launch, shot, editor, row, saved, finish } = await setup('E2E 가져오기');
const outDir = path.dirname(userData);
const p = (t) => `<w:p><w:r><w:t>${t}</w:t></w:r></w:p>`;
const docx = async (name, inner) => {
  await writeFile(path.join(outDir, name), zipSync({ 'word/document.xml': strToU8(`<w:document xmlns:w="w"><w:body>${inner}</w:body></w:document>`) }));
  return path.join(outDir, name);
};

await seed(projectDir, [['쓰던 글', '처음 글\n']]);
const { app, page } = await launch();
const dialog = page.getByRole('dialog');
const choose = (file) =>
  app.evaluate(({ dialog }, f) => {
    dialog.showOpenDialog = async () => (f ? { canceled: false, filePaths: [f] } : { canceled: true, filePaths: [] });
  }, file);
const pick = () => page.getByRole('button', { name: '파일 가져오기' }).click();

try {
  await openSeed(app, page, projectDir);

  await check('제목마다 나눠 넣고, 치던 글도 남는다', async () => {
    await row(page, '쓰던 글').click();
    await until(async () => (await editor(page).textContent()) === '처음 글', '문서가 열림');
    await editor(page).click();
    await page.keyboard.insertText('방금 친 글');
    await choose(await docx('옛 원고.docx', p('1부 겨울') + p('1장 골목') + p('골목 글') + p('2장 눈') + p('눈 글') + '<w:tbl><w:tr><w:tc>' + p('칸') + '</w:tc></w:tr></w:tbl>'));
    await pick();
    await dialog.getByText('문서 3개로 나눕니다.').waitFor();
    assert.deepEqual(await dialog.getByRole('list', { name: '나눌 문서' }).getByRole('listitem').allTextContents(), ['1부 겨울', '1장 골목', '2장 눈']);
    await dialog.getByText('표 1개는 칸 안의 글만').waitFor();
    await shot(page, 'split');
    await dialog.getByRole('button', { name: '원고 끝에 넣기' }).click();
    await dialog.waitFor({ state: 'detached' });
    await until(async () => (await editor(page).textContent()) === '골목 글', '처음 글이 열림');
    assert.match(await body('쓰던 글'), /방금 친 글/);
    assert.equal(await body('2장 눈'), '눈 글\n\n칸\n');
    const data = await readJson();
    const folder = data.binder.body.at(-1);
    assert.equal(data.docs[folder.id].title, '옛 원고');
    assert.equal(folder.children[0].children.length, 2);
    await shot(page, 'imported');
  });

  await check('가져온 글을 바로 이어 쓸 수 있다', async () => {
    await editor(page).click();
    await page.keyboard.press('End');
    await page.keyboard.insertText(' 이어서');
    await saved(page);
    await until(async () => (await body('1장 골목')) === '골목 글 이어서\n', '저장됨');
    assert.equal(await page.getByText('다른 곳에서 바뀌').count(), 0);
  });

  await check('문서 하나로 넣기, 메뉴로 열기, 취소', async () => {
    await choose(await docx('통째.docx', p('1화') + p('가') + p('2화') + p('나')));
    await app.evaluate(({ Menu }) => Menu.getApplicationMenu().getMenuItemById('import').click());
    await dialog.getByRole('radio', { name: '문서 하나로' }).click();
    await dialog.getByRole('button', { name: '원고 끝에 넣기' }).click();
    await dialog.waitFor({ state: 'detached' });
    await until(async () => (await body('통째')) === '1화\n\n가\n\n2화\n\n나\n', '문서 하나');
    const before = Object.keys((await readJson()).docs).length;
    await pick();
    await dialog.getByRole('button', { name: '취소' }).click();
    await dialog.waitFor({ state: 'detached' });
    await choose(null);
    await pick();
    assert.equal(await dialog.count(), 0);
    assert.equal(Object.keys((await readJson()).docs).length, before);
  });

  await check('HWP를 고르면 저장하는 법을 알린다. 작은 창에서도 창이 잘리지 않는다', async () => {
    await writeFile(path.join(outDir, '옛.hwp'), 'x');
    await choose(path.join(outDir, '옛.hwp'));
    await pick();
    await page.getByText('HWPX로 골라 저장한 뒤').waitFor();
    await shot(page, 'hwp');
    await page.setViewportSize({ width: 800, height: 560 });
    await choose(await docx('긴 것.docx', Array.from({ length: 60 }, (_, i) => p(`${i + 1}화 제목`) + p('글')).join('')));
    await pick();
    const box = await dialog.getByRole('button', { name: '원고 끝에 넣기' }).boundingBox();
    assert.ok(box && box.y + box.height <= 560, '단추가 보임');
    await shot(page, 'small');
    await dialog.getByRole('button', { name: '취소' }).click();
  });
} finally {
  await finish(app);
}
