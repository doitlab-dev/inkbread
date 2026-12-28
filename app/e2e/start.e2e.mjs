// 종단 테스트: 처음 쓰는 사람의 길 (이름 없이 시작, 빈 원고의 안내, 원고·카드·표의 우클릭)
import assert from 'node:assert/strict';
import { setup } from './harness.mjs';

const { readJson, idOf, body, until, check, launch, shot, editor, row, saved, finish } = await setup('제목 없는 글');

const { app, page } = await launch();
const hint = page.getByText('여기에 쓰세요. 저절로 저장됩니다.');
const guide = page.locator('.start-guide');
const titles = async () => {
  const d = await readJson();
  return d.binder.body.map((n) => d.docs[n.id].title).join();
};
const name = async (text) => {
  await page.getByLabel('문서 이름').fill(text);
  await page.keyboard.press('Enter');
};
const pickAt = async (target, item) => {
  await app.evaluate((_e, item) => (globalThis.pick = item), item);
  await target.click({ button: 'right' });
};
try {
  // 운영체제 메뉴는 테스트가 누를 수 없으므로, 뜨려는 메뉴에서 바로 고른다
  await app.evaluate(({ Menu }) => {
    Menu.prototype.popup = function ({ callback } = {}) {
      globalThis.lastMenu = this.items.map((i) => i.label).filter(Boolean).join();
      // 사람은 메뉴가 뜬 뒤에 고른다: 우클릭으로 옮겨진 커서가 에디터에 닿을 틈을 둔다
      setTimeout(() => {
        this.items.find((i) => i.label === globalThis.pick)?.click();
        callback?.();
      }, 100);
    };
  });

  await check('이름 없이 시작한다. 템플릿은 설명과 같이 보이고 빈 프로젝트가 맨 위다', async () => {
    await page.getByRole('combobox', { name: '템플릿' }).click();
    await page.getByText('빈 문서 하나로 시작').waitFor();
    assert.match(await page.getByRole('option').first().textContent(), /빈 프로젝트/);
    await page.waitForTimeout(300);
    await shot(page, 'templates');
    await page.getByRole('option', { name: '빈 프로젝트' }).click();
    await shot(page, 'start');
    await page.getByRole('button', { name: '새 프로젝트 만들기' }).click();
    await page.locator('.binder-title', { hasText: '제목 없는 글' }).waitFor();
  });

  await check('빈 원고의 안내: 안내를 눌러도 원고가 눌리고, 치면 사라지고, 지우면 다시 보인다', async () => {
    await hint.waitFor();
    await guide.waitFor();
    await shot(page, 'blank');
    const at = await hint.boundingBox();
    await page.mouse.click(at.x + 40, at.y + at.height / 2);
    // 한글 첫 자음을 조합하는 순간부터 사라진다
    const cdp = await page.context().newCDPSession(page);
    await cdp.send('Input.imeSetComposition', { text: 'ㅊ', selectionStart: 1, selectionEnd: 1 });
    await hint.waitFor({ state: 'detached' });
    await cdp.send('Input.imeSetComposition', { text: '첫', selectionStart: 1, selectionEnd: 1 });
    await cdp.send('Input.insertText', { text: '첫' });
    await page.keyboard.insertText(' 문장');
    await saved(page);
    assert.equal(await body('제목 없음'), '첫 문장\n');
    await page.keyboard.press('ControlOrMeta+a');
    await page.keyboard.press('Backspace');
    await hint.waitFor();
    await saved(page);
  });

  await check('안내의 단추로 문서를 더하면, 다음부터는 쓰라는 말만 보인다', async () => {
    // [리뷰] 바인더를 접어 두었어도 이름 칸이 보인다
    await page.getByRole('button', { name: '바인더 접기' }).click();
    await guide.getByRole('button', { name: '문서 더하기' }).click();
    await name('둘째');
    await until(async () => (await titles()) === '제목 없음,둘째', '둘째 문서');
    await hint.waitFor();
    assert.equal(await guide.count(), 0);
  });

  await check('프로젝트 설정에서 이름을 바꾼다 (폴더는 그대로)', async () => {
    await page.getByRole('button', { name: '프로젝트 설정' }).click();
    await page.getByLabel('프로젝트 이름').fill('잉크 냄새');
    await shot(page, 'title');
    await page.keyboard.press('Enter');
    // [리뷰] 저장이 끝나기 전에 잇달아 바꿔도 마지막 이름이 남는다
    for (const t of ['제목 없는 글', '잉크 냄새']) {
      await page.getByLabel('프로젝트 이름').fill(t);
      await page.keyboard.press('Enter');
    }
    await page.waitForTimeout(400);
    await until(async () => (await readJson()).title === '잉크 냄새', '새 이름');
    await until(() => app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].getTitle() === '잉크 냄새 — InkBread'), '창 제목');
    await page.keyboard.press('Escape');
  });

  await check('원고 우클릭: 굵게, 각주, 문서 링크', async () => {
    await editor(page).click();
    await page.keyboard.insertText('빵집');
    await page.keyboard.press('ControlOrMeta+a');
    const word = editor(page).locator('p').first();
    const right = async (item) => {
      await app.evaluate((_e, item) => (globalThis.pick = item), item);
      await word.click({ button: 'right', position: { x: 12, y: 14 } });
    };
    await right('굵게');
    await until(async () => (await editor(page).locator('strong').textContent()) === '빵집', '굵게');
    await right('문서 링크 걸기·빼기');
    await page.getByLabel('이어 둘 문서').first().waitFor();
    await shot(page, 'link');
    await page.getByLabel('이어 둘 문서').first().click();
    await page.getByRole('option', { name: /^제목 없음/ }).click();
    await editor(page).locator('.doc-link', { hasText: '빵집' }).waitFor();
    await right('문서 링크 걸기·빼기');
    await editor(page).locator('.doc-link').waitFor({ state: 'detached' });
    await right('각주');
    await page.getByRole('dialog').waitFor();
    await page.keyboard.press('Escape');
    await saved(page);
    // [리뷰] 다른 입력칸에 있다가 원고를 바로 우클릭해도 된다
    await page.getByLabel('메모', { exact: true }).click();
    // (맥은 우클릭한 낱말이 골라지고 윈도우는 커서만 옮겨지므로, 고른 글이 없어도 되는 인용으로 본다)
    await right('인용');
    await editor(page).locator('blockquote').waitFor();
    // 입력칸에는 서식이 없다
    await pickAt(page.getByLabel('시놉시스', { exact: true }), '없음');
    await until(async () => (await app.evaluate(() => globalThis.lastMenu)) === '잘라내기,복사,붙여넣기,서식 없이 붙여넣기,모두 선택', '입력칸 메뉴');
  });

  await check('카드·표 우클릭: 더하기, 이름 바꾸기, 버리기, 빈 곳', async () => {
    const cards = () => page.getByRole('radio', { name: '카드' }).click();
    const card = (t) => page.locator('.board-card', { hasText: t });
    await cards();
    await pickAt(card('둘째').locator('.card-title'), '아래에 새 문서');
    await name('셋째');
    await until(async () => (await titles()) === '제목 없음,둘째,셋째', '셋째');
    await cards();
    // 바인더를 접어 두었어도 이름 칸이 보인다
    await page.getByRole('button', { name: '바인더 접기' }).click();
    await pickAt(card('셋째').locator('.card-title'), '이름 바꾸기');
    await name('끝');
    await until(async () => (await titles()) === '제목 없음,둘째,끝', '이름');
    // 보고 있던 카드를 버려도 남은 카드가 보인다
    await pickAt(card('끝').locator('.card-title'), '휴지통으로');
    await until(async () => (await titles()) === '제목 없음,둘째', '버림');
    await card('둘째').waitFor();
    assert.equal(await page.locator('.board-card').count(), 2);
    await shot(page, 'cards');
    await pickAt(page.locator('.board-title'), '새 문서');
    await name('넷째');
    await until(async () => (await titles()) === '제목 없음,둘째,넷째', '빈 곳에서');
    await page.getByRole('radio', { name: '표' }).click();
    await pickAt(page.locator('tr', { hasText: '넷째' }).locator('.card-title'), '휴지통으로');
    await until(async () => (await titles()) === '제목 없음,둘째', '표에서 버림');
    assert.ok(await idOf('넷째'));
    await row(page, '둘째').waitFor();
  });

  await check('최근 프로젝트의 X: 목록에서만 빠지고 열리지 않으며, 폴더는 그대로다', async () => {
    await page.getByRole('button', { name: '프로젝트 설정' }).click();
    await page.getByRole('button', { name: '프로젝트 닫기' }).click();
    const x = page.getByRole('button', { name: '잉크 냄새 목록에서 빼기' });
    await x.waitFor();
    await page.waitForTimeout(300);
    await shot(page, 'recent');
    await x.click();
    await page.getByText('아직 연 프로젝트가 없습니다').waitFor();
    await until(() => app.evaluate(({ Menu }) => !Menu.getApplicationMenu().getMenuItemById('recent').enabled), '메뉴에서도 빠짐');
    assert.equal((await readJson()).title, '잉크 냄새');
  });
} finally {
  await finish(app);
}
