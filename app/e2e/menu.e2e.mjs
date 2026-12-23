// 메뉴 막대와 업데이트 알림. 단축키는 실제 자판으로만 확인할 수 있어 메뉴 항목을 직접 누른다
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { setup } from './harness.mjs';

const isMac = process.platform === 'darwin';
// 새 버전이 있다고 답하는 가짜 업데이트 서버
let version = '9.9.9';
let asked = 0;
const server = createServer((req, res) => {
  if (!req.url.startsWith(isMac ? '/latest-mac.yml' : '/latest.yml')) return res.writeHead(404).end();
  asked++;
  const file = `InkBread-${version}-${isMac ? 'mac-arm64.zip' : 'windows-x64.exe'}`;
  res.end(`version: ${version}\nfiles:\n  - url: ${file}\n    sha512: AAAA\n    size: 10\npath: ${file}\nsha512: AAAA\nreleaseDate: '2026-12-22T00:00:00.000Z'\n`);
});
await new Promise((r) => server.listen(0, '127.0.0.1', r));
process.env.INKBREAD_UPDATE_URL = `http://127.0.0.1:${server.address().port}`;

const { readJson, idOf, body, sleep, until, check, launch, shot, editor, row, saved, finish } = await setup('메뉴 소설');
const { app, page } = await launch();
const click = (id) => app.evaluate(({ Menu }, id) => Menu.getApplicationMenu().getMenuItemById(id).click(), id);
const enabled = (id) => app.evaluate(({ Menu }, id) => Menu.getApplicationMenu().getMenuItemById(id).enabled, id);
const titles = () => app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].getTitle());
const create = async (name) => {
  await page.getByLabel('새 프로젝트 이름').fill(name);
  await page.getByRole('combobox', { name: '템플릿' }).click();
  await page.getByRole('option', { name: '빈 프로젝트' }).click();
  await page.getByRole('button', { name: '새 프로젝트 만들기' }).click();
  await until(async () => (await editor(page).getAttribute('contenteditable')) === 'true', '에디터 편집 가능');
};

try {
  await check('켜자마자 업데이트를 확인하고 시작 화면에 알린다', async () => {
    await page.getByText('새 버전 9.9.9').waitFor();
    assert.equal(asked, 1);
    await shot(page, 'update-welcome');
  });

  await check('메뉴가 한국어이고, 프로젝트를 열기 전에는 쓸 수 없는 항목이 꺼져 있다', async () => {
    const labels = await app.evaluate(({ Menu }) => Menu.getApplicationMenu().items.map((i) => i.label));
    assert.deepEqual(labels, isMac ? ['InkBread', '파일', '편집', '서식', '보기', '윈도우', '도움말'] : ['파일', '편집', '서식', '보기', '창', '도움말']);
    const roles = await app.evaluate(({ Menu }) => Menu.getApplicationMenu().items.flatMap((i) => i.submenu.items.map((s) => s.role)));
    assert.ok(!roles.includes('reload') && !roles.includes('forcereload'));
    for (const id of ['new-doc', 'export', 'bold', 'cards', 'close-project']) assert.equal(await enabled(id), false, id);
    assert.equal(await enabled('open-project'), true);
  });

  await check('서식 메뉴가 원고에 적용되고, 실행 취소 메뉴로 되돌린다', async () => {
    await create('메뉴 소설');
    await until(() => enabled('bold'), '서식 메뉴 켜짐');
    await editor(page).click();
    await page.keyboard.insertText('빵집 앞에서');
    await page.keyboard.press('ControlOrMeta+a');
    await click('bold');
    await saved(page);
    await until(async () => (await body('제목 없음')) === '**빵집 앞에서**\n', '굵게');
    await click('undo');
    await until(async () => (await body('제목 없음')) === '빵집 앞에서\n', '되돌림');
    await click('redo');
    await until(async () => (await body('제목 없음')) === '**빵집 앞에서**\n', '다시 실행');
  });

  await check('인스펙터에 쓰는 중에는 서식 메뉴가 원고를 바꾸지 않는다', async () => {
    await page.getByRole('textbox', { name: '메모' }).click();
    await click('h1');
    await sleep(300);
    assert.equal(await editor(page).locator('h1').count(), 0);
    await page.keyboard.insertText('지울 말');
    await click('undo'); // 입력칸에서는 그 칸만 되돌린다
    await until(async () => (await page.getByRole('textbox', { name: '메모' }).inputValue()) === '', '메모 되돌림');
    assert.equal(await editor(page).textContent(), '빵집 앞에서');
  });

  await check('새 문서 메뉴: 찾기 패널을 닫고 이름을 바로 적는다. 치던 글과 메모는 저장된다', async () => {
    await page.keyboard.insertText('메모를 쓰던 중');
    await click('search');
    await page.getByLabel('찾을 말').waitFor();
    await click('new-doc');
    await page.locator('.binder-rename').fill('2장');
    await page.locator('.binder-rename').press('Enter');
    await row(page, '2장').waitFor();
    const data = await readJson();
    assert.equal(data.docs[await idOf('제목 없음')].notes, '메모를 쓰던 중');
  });

  await check('보기 메뉴로 화면을 바꾸고, 카드 화면에서는 서식이 꺼진다', async () => {
    await click('cards');
    await page.locator('.board-cards').waitFor();
    await until(async () => !(await enabled('bold')), '서식 꺼짐');
    await click('side');
    await page.getByRole('complementary', { name: '옆 문서' }).waitFor();
    await click('focus');
    await page.locator('.editor-pane.is-focus').waitFor();
    await click('write');
    await until(async () => !(await page.locator('.editor-pane.is-focus').count()), '집중 모드 끝');
  });

  await check('내보내기 창이 떠 있으면 다른 메뉴가 뒤 화면을 바꾸지 않는다', async () => {
    await click('export');
    await page.getByRole('dialog').waitFor();
    await click('table');
    await sleep(300);
    assert.equal(await page.locator('.board-table').count(), 0);
    await page.keyboard.press('Escape');
    await until(async () => !(await page.getByRole('dialog').count()), '창 닫힘');
  });

  await check('작업 창에서는 바인더 아래에 작게 알리고, 받지 못하면 이유를 보인다', async () => {
    await page.getByRole('button', { name: '새 버전 9.9.9' }).click();
    await shot(page, 'update-workspace');
    await page.getByRole('button', { name: '업데이트', exact: true }).click();
    await page.getByRole('button', { name: '업데이트하지 못했습니다' }).waitFor();
  });

  await check('최근 프로젝트 메뉴로 바꿀 때 막 친 글이 저장된다', async () => {
    await click('close-project');
    await page.getByText('시작하기').waitFor();
    assert.equal(await enabled('new-doc'), false);
    // 닫을 때 막은 자판이 풀려 있어야 한다
    await page.getByLabel('새 프로젝트 이름').click();
    await page.keyboard.type('abc');
    assert.equal(await page.getByLabel('새 프로젝트 이름').inputValue(), '메뉴 소설abc');
    await create('다른 소설');
    const openRecent = (title) => app.evaluate(({ Menu }, t) => Menu.getApplicationMenu().getMenuItemById('recent').submenu.items.find((i) => i.label === t).click(), title);
    await openRecent('메뉴 소설');
    await until(async () => (await titles()).startsWith('메뉴 소설'), '메뉴 소설로 바뀜');
    await row(page, '2장').click();
    await until(async () => (await editor(page).textContent()) === '' && (await editor(page).getAttribute('contenteditable')) === 'true', '2장 열림');
    await editor(page).click();
    await page.keyboard.insertText('닫기 직전에 친 글');
    await openRecent('다른 소설');
    await until(async () => (await titles()).startsWith('다른 소설'), '다른 소설로 바뀜');
    assert.equal(await body('2장'), '닫기 직전에 친 글\n');
  });

  await check('다른 프로젝트를 여는 동안에는 메모를 고칠 수 없고, 취소하면 다시 쓸 수 있다', async () => {
    await app.evaluate(({ dialog }) => {
      dialog.showOpenDialog = () => new Promise((r) => (globalThis.pick = () => r({ canceled: true, filePaths: [] })));
    });
    await click('open-project');
    await until(() => app.evaluate(() => !!globalThis.pick), '폴더 고르는 창');
    assert.equal(await page.locator('.workspace-frozen').count(), 1);
    await app.evaluate(() => globalThis.pick());
    await until(async () => !(await page.locator('.workspace-frozen').count()), '덮개 사라짐');
    await page.getByRole('textbox', { name: '메모' }).click();
    await page.keyboard.type('ok');
    assert.equal(await page.getByRole('textbox', { name: '메모' }).inputValue(), 'ok');
  });

  await check('업데이트 확인 메뉴는 최신이어도 결과를 알린다', async () => {
    version = '0.0.1';
    await app.evaluate(({ dialog }) => {
      globalThis.shown = [];
      dialog.showMessageBox = async (_w, o) => (globalThis.shown.push(o.message), { response: 0 });
    });
    await click('check-update');
    await until(() => app.evaluate(() => globalThis.shown.includes('최신 버전입니다')), '최신 버전 안내');
  });
} finally {
  await finish(app);
  server.close();
}
