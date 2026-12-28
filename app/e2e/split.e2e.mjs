// 종단 테스트: 문서 링크·나란히 보기·연재처용 복사·템플릿 (app.e2e.mjs와 동시에 돌릴 수 있다)
import assert from 'node:assert/strict';
import { readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { DOC_END, setup } from './harness.mjs';

const { projectDir, readJson, idOf, body, until, check, launch, shot, editor, row, saved, finish } = await setup('E2E 링크');

const { app, page } = await launch();
try {
  await check('새 프로젝트', async () => {
    await page.getByLabel('새 프로젝트 이름').fill('E2E 링크');
    await page.getByRole('combobox', { name: '템플릿' }).click();
    await page.getByRole('option', { name: '빈 프로젝트' }).click();
    await page.getByRole('button', { name: '새 프로젝트 만들기' }).click();
    await row(page, '제목 없음').waitFor();
  });

  await check('문서 링크: 고른 글에 걸고, 누르면 옆에 열리고, 이어 친 조사는 링크가 아니다', async () => {
    for (const t of ['인물 지우', '링크 회차']) {
      await page.getByRole('button', { name: '새 문서', exact: true }).click();
      await page.locator('.binder-rename').fill(t);
      await page.locator('.binder-rename').press('Enter');
      await until(async () => (await page.getByLabel('제목', { exact: true }).inputValue()) === t, '새 문서 열림');
      await until(async () => (await editor(page).getAttribute('contenteditable')) === 'true', '편집 가능');
      await editor(page).click();
      await page.keyboard.insertText(t === '인물 지우' ? '열아홉 살. 빵집 딸.' : '그날 지우');
    }
    for (let i = 0; i < 2; i++) await page.keyboard.press('Shift+ArrowLeft');
    await page.getByRole('button', { name: '문서 링크' }).click();
    await page.getByLabel('이어 둘 문서').first().click();
    await page.getByRole('option', { name: /^인물 지우/ }).click();
    await editor(page).locator('.doc-link', { hasText: '지우' }).waitFor();
    await until(() => editor(page).evaluate((el) => el === document.activeElement), '원고로 돌아온 커서');
    await page.keyboard.insertText('는 웃었다.');
    const id = await idOf('인물 지우');
    await until(async () => (await body('링크 회차')) === `그날 [지우](doc:${id})는 웃었다.\n`, '링크 저장');
    await editor(page).locator('.doc-link').click();
    await page.locator('.side-body').getByText('빵집 딸').waitFor();
    assert.equal(await page.getByLabel('제목', { exact: true }).inputValue(), '링크 회차');
    await shot(page, 'split');
  });

  await check('나란히 보기: 자리 바꾸기로 고치면 저장되고, 옆 문서는 밖에서 바뀌어도 따라온다', async () => {
    await page.getByRole('button', { name: '자리 바꾸기' }).click();
    await until(async () => (await page.getByLabel('제목', { exact: true }).inputValue()) === '인물 지우', '자리 바뀜');
    await page.locator('.side-body').getByText('는 웃었다').waitFor();
    await until(async () => (await editor(page).first().getAttribute('contenteditable')) === 'true', '편집 가능');
    await editor(page).first().click();
    await page.keyboard.press(DOC_END);
    await page.keyboard.insertText(' 말수가 적다.');
    await saved(page);
    assert.equal(await body('인물 지우'), '열아홉 살. 빵집 딸. 말수가 적다.\n');
    await writeFile(path.join(projectDir, 'docs', `${await idOf('링크 회차')}.md`), '밖에서 고친 글\n');
    await page.locator('.side-body').getByText('밖에서 고친 글').waitFor();
    await page.getByRole('button', { name: '옆 문서 닫기' }).click();
  });

  await check('연재처용 복사: 서식 없이, 문단 사이를 고른 대로', async () => {
    // 사용자의 클립보드를 건드리지 않게 쓰기만 가로챈다
    await page.evaluate(() => (navigator.clipboard.writeText = async (t) => void (window.copied = t)));
    await editor(page).click();
    await page.keyboard.press(DOC_END);
    await page.keyboard.press('Enter');
    await page.keyboard.insertText('둘째 문단');
    await page.getByRole('button', { name: '연재처용 복사' }).click();
    await shot(page, 'copy');
    await page.getByRole('button', { name: '복사', exact: true }).click();
    await page.getByText('복사했습니다').waitFor();
    assert.equal(await page.evaluate(() => window.copied), '열아홉 살. 빵집 딸. 말수가 적다.\n\n둘째 문단');
    await page.getByRole('radio', { name: '붙이기' }).click();
    await page.getByRole('button', { name: '복사', exact: true }).click();
    await until(async () => (await page.evaluate(() => window.copied)) === '열아홉 살. 빵집 딸. 말수가 적다.\n둘째 문단', '붙여서 복사');
    await page.keyboard.press('Escape');
  });

  // 메인의 응답을 늦춘다 (디스크가 느린 상황)
  const slow = (channel, ms) =>
    app.evaluate(({ ipcMain }, [channel, ms]) => {
      const real = ipcMain._invokeHandlers.get(channel);
      ipcMain._invokeHandlers.set(channel, async (...a) => {
        const r = await real(...a);
        await new Promise((f) => setTimeout(f, ms));
        return r;
      });
      (globalThis.__real ??= {})[channel] = real;
    }, [channel, ms]);
  const normal = (channel) => app.evaluate(({ ipcMain }, c) => void ipcMain._invokeHandlers.set(c, globalThis.__real[c]), channel);
  const openDoc = async (t) => {
    await row(page, t).click();
    await until(async () => (await page.getByLabel('제목', { exact: true }).inputValue()) === t, `${t} 열림`);
  };

  await check('[리뷰] 문서를 바꾸는 동안(작성 기록 저장을 기다리는 동안) 친 글도 저장된다', async () => {
    await editor(page).click();
    await page.keyboard.press(DOC_END);
    await slow('binder:add-written', 700);
    await page.keyboard.insertText(' 하나');
    await row(page, '제목 없음').click();
    await new Promise((r) => setTimeout(r, 300));
    await editor(page).focus();
    await page.keyboard.insertText(' 마지막입력');
    await until(async () => (await page.getByLabel('제목', { exact: true }).inputValue()) === '제목 없음', '문서 바뀜');
    await normal('binder:add-written');
    assert.match(await body('인물 지우'), /하나/);
    assert.match(await body('인물 지우'), /마지막입력/);
  });

  await check('[리뷰] 문서를 불러오는 중에 모두 바꾸기를 눌러도 옛 글이 새 글을 덮지 않는다', async () => {
    await page.keyboard.press('ControlOrMeta+f');
    await page.getByLabel('찾을 말').fill('빵집');
    await page.getByLabel('바꿀 말').fill('책방');
    const all = page.getByRole('button', { name: /모두 바꾸기|바꿉니다|바꾸기$/ }).last();
    await page.locator('.search-hit').first().waitFor();
    await slow('doc:read', 1500);
    await page.locator('.search-hit').first().click();
    await all.click();
    await all.click();
    await until(async () => (await body('인물 지우')).includes('책방 딸'), '바뀜');
    await until(async () => (await editor(page).textContent()).includes('책방 딸'), '화면도 바뀐 글');
    await normal('doc:read');
    await page.getByRole('button', { name: /닫기/ }).first().click();
  });

  await check('[리뷰] 카드에서 시놉시스를 치다가 집중 모드로 가도 저장된다. 휴지통 문서는 카드에서 못 고친다', async () => {
    await page.getByRole('radio', { name: '카드' }).click();
    await page.getByLabel('인물 지우 시놉시스').fill('빵집에서 자란 아이');
    await page.keyboard.press('ControlOrMeta+Shift+f');
    await until(async () => JSON.stringify(await readJson()).includes('빵집에서 자란 아이'), '시놉시스 저장');
    await page.keyboard.press('Escape');
    await openDoc('링크 회차');
    await page.getByRole('button', { name: '휴지통으로' }).click();
    await page.getByRole('radio', { name: '카드' }).click();
    await until(async () => (await page.getByLabel('링크 회차 시놉시스').getAttribute('readonly')) === '', '휴지통으로 옮겨져 읽기 전용');
    await page.getByRole('radio', { name: '원고' }).click();
  });

  await check('템플릿: 웹소설로 만들면 권·회차와 설정집이 있다', async () => {
    await saved(page);
    // 바인더를 접었다 펴도 보던 글은 그대로다
    const text = await editor(page).textContent();
    await page.getByRole('button', { name: '바인더 접기' }).click();
    await page.locator('.binder').waitFor({ state: 'detached' });
    assert.equal(await editor(page).textContent(), text);
    await shot(page, 'collapsed');
    await page.getByRole('button', { name: '바인더 펴기' }).click();
    await page.locator('.binder').waitFor();
    assert.equal(await page.getByRole('button', { name: '바인더 펴기' }).count(), 0);
    await page.getByRole('button', { name: '프로젝트 설정' }).click();
    await shot(page, 'project-settings');
    await page.getByRole('button', { name: '프로젝트 닫기' }).click();
    await page.getByLabel('새 프로젝트 이름').fill('E2E 웹소설');
    await page.getByRole('combobox', { name: '템플릿' }).click();
    await shot(page, 'templates');
    await page.getByRole('option', { name: '웹소설' }).click();
    await page.getByRole('button', { name: '새 프로젝트 만들기' }).click();
    for (const t of ['1권', '3화', '설정집']) await row(page, t).waitFor();
    assert.equal(await page.getByLabel('제목', { exact: true }).inputValue(), '제목 없음');
    assert.equal(await page.getByTestId('stock').textContent(), '비축 0화 · 연재 0화');
    await page.getByRole('combobox', { name: '상태' }).click();
    await page.getByRole('option', { name: '완료', exact: true }).click();
    await until(async () => (await page.getByTestId('stock').textContent()) === '비축 1화 · 연재 0화', '비축분 늘어남');
    await page.getByRole('button', { name: '나란히' }).click();
    await page.getByText('아직 쓴 글이 없습니다').waitFor();
    await shot(page, 'webnovel');
  });

  await check('우클릭: 바인더에서 권을 더하고 이름을 바꾸고 버린다. 원고에서는 편집 메뉴가 뜬다', async () => {
    const file = path.join(path.dirname(projectDir), 'E2E 웹소설', 'project.json');
    const shape = async () => {
      const d = JSON.parse(await readFile(file, 'utf8'));
      return d.binder.body.map((n) => `${d.docs[n.id].title}:${n.children.length}`).join();
    };
    // 운영체제 메뉴는 테스트가 누를 수 없으므로, 뜨려는 메뉴에서 바로 고른다
    await app.evaluate(({ Menu }) => {
      Menu.prototype.popup = function ({ callback } = {}) {
        globalThis.lastMenu = this.items.map((i) => i.label).filter(Boolean);
        this.items.find((i) => i.label === globalThis.pick)?.click();
        callback?.();
      };
    });
    const pickAt = async (target, item) => {
      await app.evaluate((_e, item) => (globalThis.pick = item), item);
      await target.click({ button: 'right' });
    };
    const choose = (title, item) => pickAt(row(page, title), item);
    const name = async (text) => {
      await page.getByLabel('문서 이름').fill(text);
      await page.keyboard.press('Enter');
    };
    await choose('1권', '아래에 새 폴더');
    await name('2권');
    await until(async () => (await shape()) === '1권:3,2권:0', '2권이 1권 아래에');
    await choose('2권', '안에 새 문서');
    await name('첫 회');
    await until(async () => (await shape()) === '1권:3,2권:1', '2권 안에 회차');
    await choose('2권', '이름 바꾸기');
    await name('둘째 권');
    await until(async () => (await shape()) === '1권:3,둘째 권:1', '이름');
    await choose('둘째 권', '휴지통으로');
    await until(async () => (await shape()) === '1권:3', '휴지통');
    await pickAt(page.locator('.binder-section', { hasText: '원고' }), '새 폴더');
    await name('3권');
    await until(async () => (await shape()) === '1권:3,3권:0', '구역에서 더하기');

    // 보이는 더하기 단추: 다음 번호의 권, 폴더 안의 새 문서
    await page.getByRole('treeitem', { name: '4권 더하기' }).click();
    await until(async () => (await shape()) === '1권:3,3권:0,4권:0', '다음 권');
    await row(page, '4권').hover();
    await page.waitForTimeout(200);
    await shot(page, 'add');
    await page.getByRole('button', { name: '4권 안에 새 문서' }).click();
    await name('첫 회');
    await until(async () => (await shape()) === '1권:3,3권:0,4권:1', '권 안에 회차');
    // [리뷰] 접힌 폴더에 더해도 이름 칸이 보이고, 이름을 고치는 중에 우클릭해도 그 폴더의 메뉴다
    const item = (t) => page.getByRole('treeitem').filter({ has: page.locator('.binder-row', { hasText: t }) }).last();
    await item('4권').locator('button[aria-expanded]').first().click();
    await until(async () => (await item('4권').getAttribute('aria-expanded')) === 'false', '접힘');
    await row(page, '4권').hover();
    await page.getByRole('button', { name: '4권 안에 새 문서' }).click();
    await name('둘째 회');
    await until(async () => (await shape()) === '1권:3,3권:0,4권:2', '접힌 권 안에 회차');
    // [리뷰] 잇달아 눌러도 하나만 생긴다
    await page.getByRole('treeitem', { name: '5권 더하기' }).evaluate((el) => {
      const b = el.querySelector('button') ?? el;
      b.click();
      b.click();
    });
    await until(async () => (await shape()) === '1권:3,3권:0,4권:2,5권:0', '5권 하나');
    await page.waitForTimeout(500);
    assert.equal(await shape(), '1권:3,3권:0,4권:2,5권:0');
    await choose('5권', '휴지통으로');
    await until(async () => (await shape()) === '1권:3,3권:0,4권:2', '5권 버림');
    await row(page, '4권').dblclick();
    await page.getByLabel('문서 이름').waitFor();
    await app.evaluate(() => (globalThis.pick = '휴지통으로'));
    const input = await page.getByLabel('문서 이름').boundingBox();
    await page.mouse.click(input.x - 12, input.y + input.height / 2, { button: 'right' });
    await until(async () => (await shape()) === '1권:3,3권:0', '되돌림');
    // 고르지 않고 닫으면 아무 일도 없다
    await choose('1권', '없는 이름');
    assert.equal(await shape(), '1권:3,3권:0');
    await row(page, '1화').click(); // 휴지통의 글은 고칠 수 없어 메뉴가 없다
    await until(async () => (await editor(page).getAttribute('contenteditable')) === 'true', '편집 가능');
    await editor(page).click({ button: 'right' });
    await until(async () => (await app.evaluate(() => globalThis.lastMenu?.join())) === '잘라내기,복사,붙여넣기,서식 없이 붙여넣기,굵게,기울임,인용,각주,문서 링크 걸기·빼기,모두 선택', '편집 메뉴');
  });
} finally {
  await finish(app);
}
