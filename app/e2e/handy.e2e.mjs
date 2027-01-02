// 종단 테스트: 1.2.3의 작은 기능 (복제, 옆에 띄우기, 이름으로 찾기, Esc, 자판, 파일 열기, 참고문헌 목록, 끌어다 놓기, 닫기 취소)
import assert from 'node:assert/strict';
import path from 'node:path';
import { strToU8, zipSync } from 'fflate';
import { setup } from './harness.mjs';

const { projectDir, readJson, idOf, body, until, check, launch, shot, editor, row, saved, finish } = await setup('E2E 손');

const { app, page } = await launch();
const menu = (id) => app.evaluate(({ Menu }, id) => Menu.getApplicationMenu().getMenuItemById(id).click(), id);
const pickAt = async (target, item) => {
  await app.evaluate((_e, item) => (globalThis.pick = item), item);
  await target.click({ button: 'right' });
};
const shape = async (section = 'body') => {
  const d = await readJson();
  const walk = (nodes) => nodes.map((n) => d.docs[n.id].title + (n.children.length ? `(${walk(n.children)})` : '')).join();
  return walk(d.binder[section]);
};
const title = () => page.getByLabel('제목', { exact: true }).inputValue();
const open = async (t) => {
  await row(page, t).click();
  await until(async () => (await title()) === t, `${t} 열림`);
  await until(async () => (await editor(page).first().getAttribute('contenteditable')) === 'true', '편집 가능');
};
try {
  await app.evaluate(({ Menu, shell, dialog }, dir) => {
    Menu.prototype.popup = function ({ callback } = {}) {
      setTimeout(() => {
        this.items.find((i) => i.label === globalThis.pick)?.click();
        callback?.();
      }, 60);
    };
    shell.openPath = async (p) => ((globalThis.opened = p), globalThis.openProblem ?? '');
    dialog.showSaveDialog = async () => ({ canceled: false, filePath: `${dir}/내보낸 글.docx` });
  }, path.dirname(projectDir));

  await check('준비: 시집', async () => {
    await page.getByLabel('새 프로젝트 이름').fill('E2E 손');
    await page.getByRole('combobox', { name: '템플릿' }).click();
    await page.getByRole('option', { name: '시집' }).click();
    await page.getByRole('button', { name: '새 프로젝트 만들기' }).click();
    await open('두 번째 시');
    await editor(page).click();
    await page.keyboard.insertText('저장되기 전의 글');
  });

  await check('복제: 방금 친 글까지 베껴 바로 뒤에 두고 연다. 폴더는 안까지', async () => {
    await pickAt(row(page, '두 번째 시'), '복제');
    await until(async () => (await shape()) === '1부(첫 번째 시,두 번째 시,두 번째 시 사본),2부(첫 번째 시)', '사본');
    await until(async () => (await title()) === '두 번째 시 사본', '사본 열림');
    assert.equal(await body('두 번째 시 사본'), '저장되기 전의 글\n');
    await pickAt(row(page, '2부'), '복제');
    await until(async () => (await shape()).endsWith('2부(첫 번째 시),2부 사본(첫 번째 시)'), '폴더 사본');
    await until(async () => (await title()) === '2부 사본', '폴더 사본 열림');
  });

  await check('옆에 띄우기: 카드를 보고 있어도 원고 옆에 뜬다', async () => {
    await open('첫 번째 시');
    await page.getByRole('radio', { name: '카드' }).click();
    await pickAt(row(page, '두 번째 시 사본'), '옆에 띄우기');
    await page.locator('.side-body').getByText('저장되기 전의 글').waitFor();
    assert.equal(await title(), '첫 번째 시');
    await page.getByRole('button', { name: '옆 문서 닫기' }).click();
  });

  await check('찾기: 문서 이름도 찾아 연다. Esc로 닫고 원고로 돌아온다', async () => {
    await menu('search');
    const box = page.getByLabel('찾을 말', { exact: true });
    await box.fill('시인의');
    await page.getByText('본문에는 없습니다').waitFor();
    await page.getByRole('button', { name: /^시인의 말/ }).click();
    await until(async () => (await title()) === '시인의 말', '이름으로 찾은 문서');
    await shot(page, 'titles');
    // 조합을 취소하는 Esc로는 닫히지 않는다
    await box.click();
    await box.evaluate((el) => el.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true, isComposing: true })));
    assert.ok(await box.isVisible());
    await page.keyboard.press('Escape');
    await box.waitFor({ state: 'detached' });
    await until(() => editor(page).first().evaluate((el) => el === document.activeElement), '원고로 돌아온 커서');
    await page.getByRole('button', { name: '교정' }).click();
    const kind = page.getByRole('combobox', { name: '찾을 것' });
    await kind.click();
    await page.keyboard.press('Escape'); // 목록만 닫는다
    await page.waitForTimeout(300);
    assert.ok(await kind.isVisible());
    await kind.focus();
    await page.keyboard.press('Escape');
    await kind.waitFor({ state: 'detached' });
  });

  await check('자판: 메뉴의 이름 바꾸기(F2), 바인더에서 Delete. 원고의 Delete는 글만 지운다', async () => {
    await open('두 번째 시 사본');
    await menu('rename');
    await page.getByLabel('문서 이름').fill('셋째 시');
    await page.keyboard.press('Enter');
    await until(async () => (await shape()).includes('두 번째 시,셋째 시'), '새 이름');
    await editor(page).click();
    await page.keyboard.press('Delete');
    await page.waitForTimeout(300);
    assert.ok((await shape()).includes('셋째 시'));
    const line = page.getByRole('treeitem').filter({ has: page.locator('.binder-row', { hasText: '셋째 시' }) }).last();
    await line.evaluate((el) => (el.matches('[tabindex]') ? el : (el.querySelector('[tabindex], button') ?? el)).focus());
    await page.keyboard.press('Delete');
    await until(async () => (await shape('trash')) === '셋째 시', '버림');
    await page.locator('.notice').getByRole('button', { name: '되돌리기' }).click();
    await until(async () => (await shape()).includes('두 번째 시,셋째 시'), '되돌림');
  });

  await check('내보낸 뒤 파일 열기. 열 프로그램이 없으면 알린다', async () => {
    await menu('export');
    const dialog = page.getByRole('dialog');
    await dialog.getByRole('radio', { name: '워드' }).click();
    await dialog.getByRole('button', { name: '워드 파일로 내보내기' }).click();
    await dialog.getByRole('button', { name: '파일 열기' }).click();
    await until(async () => (await app.evaluate(() => globalThis.opened))?.endsWith('내보낸 글.docx'), '열림');
    await app.evaluate(() => (globalThis.openProblem = 'No application'));
    await dialog.getByRole('button', { name: '파일 열기' }).click();
    await dialog.getByText('파일을 열지 못했습니다').waitFor();
    await page.keyboard.press('Escape');
    await dialog.waitFor({ state: 'detached' });
  });

  await check('참고문헌: 목록에서 찾고, 두 번 눌러 지운다', async () => {
    await page.getByRole('button', { name: '참고문헌' }).click();
    const dialog = page.getByRole('dialog');
    for (const t of ['빵의 역사', '잉크의 역사']) {
      await dialog.getByRole('button', { name: '출처 더하기' }).click();
      await dialog.getByLabel('제목', { exact: true }).fill(t);
      await dialog.getByRole('button', { name: '저장' }).click();
      await dialog.getByRole('button', { name: '출처 더하기' }).waitFor();
    }
    await dialog.getByLabel('목록에서 찾기').fill('잉크');
    await until(async () => (await dialog.locator('.refs-list li').count()) === 1, '하나만');
    await shot(page, 'refs');
    await dialog.getByRole('button', { name: '지우기: 잉크의 역사' }).click();
    assert.equal((await readJson()).references.items.length, 2);
    await dialog.getByRole('button', { name: '정말 지우기: 잉크의 역사' }).click();
    await until(async () => (await readJson()).references.items.map((r) => r.title).join() === '빵의 역사', '하나 지움');
    await page.keyboard.press('Escape');
    await dialog.waitFor({ state: 'detached' });
  });

  await check('파일을 원고 위에 끌어다 놓으면 가져오기 창이 뜬다. 다른 파일이면 까닭을 알린다', async () => {
    const docx = Buffer.from(zipSync({ 'word/document.xml': strToU8('<w:document><w:body><w:p><w:r><w:t>끌어온 글</w:t></w:r></w:p></w:body></w:document>') })).toString('base64');
    const drop = (name, base64) =>
      editor(page).first().evaluate(
        (el, { name, base64 }) => {
          const data = new DataTransfer();
          data.items.add(new File([Uint8Array.from(atob(base64), (c) => c.charCodeAt(0))], name));
          for (const type of ['dragover', 'drop']) el.dispatchEvent(new DragEvent(type, { bubbles: true, cancelable: true, dataTransfer: data }));
        },
        { name, base64 },
      );
    await drop('메모.txt', Buffer.from('그냥 글').toString('base64'));
    await page.getByText('하지 못했습니다').waitFor();
    await drop('끌어온 원고.docx', docx);
    await page.getByRole('dialog').getByRole('button', { name: '원고 끝에 넣기' }).click();
    await until(async () => (await shape()).endsWith('끌어온 원고'), '넣음');
    assert.equal(await body('끌어온 원고'), '끌어온 글\n');
    assert.equal(await page.locator('.drop-here').count(), 0);
  });

  await check('[리뷰] 닫으려다 돌아오면 다시 쓸 수 있다', async () => {
    await until(async () => (await title()) === '끌어온 원고', '가져온 글');
    const send = (...a) => app.evaluate(({ BrowserWindow }, a) => BrowserWindow.getAllWindows()[0].webContents.send(...a), a);
    await send('event:flush', 'test');
    await page.locator('.workspace-frozen').waitFor({ state: 'attached' });
    await send('event:stay');
    await page.locator('.workspace-frozen').waitFor({ state: 'detached' });
    await until(async () => (await editor(page).first().getAttribute('contenteditable')) === 'true', '편집 가능');
    await editor(page).click();
    await page.keyboard.press('ControlOrMeta+a');
    await page.keyboard.insertText('돌아와서 쓴 글');
    await saved(page);
    assert.equal(await body('끌어온 원고'), '돌아와서 쓴 글\n');
    // 저장하는 중에 돌아오면 저장이 끝나도 막지 않는다
    await app.evaluate(({ BrowserWindow }) => {
      const wc = BrowserWindow.getAllWindows()[0].webContents;
      wc.send('event:flush', 'test2');
      wc.send('event:stay');
    });
    await page.waitForTimeout(500);
    assert.equal(await page.locator('.workspace-frozen').count(), 0);
    assert.ok(await idOf('끌어온 원고'));
  });
} finally {
  await finish(app);
}
