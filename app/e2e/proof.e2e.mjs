// 종단 테스트: 교정 도구 (다른 E2E 파일과 동시에 돌릴 수 있다)
import assert from 'node:assert/strict';
import { DOC_END, setup } from './harness.mjs';

const { readJson, body, until, check, launch, shot, editor, row, saved, finish } = await setup('E2E 교정');

const { app, page } = await launch();
const panel = page.locator('.search-panel');
const kind = async (name) => {
  await panel.getByLabel('찾을 것').first().click();
  await page.getByRole('option', { name }).click();
};
const summary = (text) => until(async () => (await page.getByTestId('proof-summary').textContent()) === text, `교정 결과 ${text}`);
const underlined = () => page.evaluate(() => [...(CSS.highlights.get('misspelled') ?? [])].map(String));
try {
  await check('새 프로젝트에 글 쓰기', async () => {
    await page.getByLabel('새 프로젝트 이름').fill('E2E 교정');
    await page.getByRole('combobox', { name: '템플릿' }).click();
    await page.getByRole('option', { name: '빈 프로젝트' }).click();
    await page.getByRole('button', { name: '새 프로젝트 만들기' }).click();
    await row(page, '제목 없음').waitFor();
    await until(async () => (await editor(page).getAttribute('contenteditable')) === 'true', '편집 가능');
    await editor(page).click();
    for (const [i, t] of ['서연이가 창문을 열었다. 창문은 낡았고 창문 너머로 메세지가 됬다.', '“안녕. 그가 말했다... 글쎄… 그래…', '끝'].entries()) {
      if (i) await page.keyboard.press('Enter');
      await page.keyboard.insertText(t);
    }
    await saved(page);
  });

  await check('맞춤법 밑줄: 틀린 낱말에만, 원고 DOM은 그대로. 보기에서 끌 수 있다', async () => {
    await until(async () => (await underlined()).join() === '서연이가,됬다', '밑줄');
    assert.equal(await editor(page).locator('p').first().evaluate((p) => p.childNodes.length), 1);
    await shot(page, 'underline');
    await page.getByRole('button', { name: '보기', exact: true }).click();
    await page.getByRole('switch', { name: '맞춤법 밑줄' }).click();
    await until(async () => (await underlined()).length === 0, '밑줄 꺼짐');
    await page.getByRole('switch', { name: '맞춤법 밑줄' }).click();
    await page.keyboard.press('Escape');
  });

  await check('교정 패널 맞춤법: 이름을 사전에 넣으면 빠지고, 추천으로 바꾸면 저장되고, Cmd+Z로 되돌린다', async () => {
    await page.getByRole('button', { name: '교정', exact: true }).click();
    await summary('2곳');
    await panel.locator('.search-hit', { hasText: '서연이가' }).click();
    await panel.getByLabel('맞는 말로 더하기').fill('서연');
    await panel.getByRole('button', { name: '더하기' }).click();
    await summary('1곳');
    assert.deepEqual((await readJson()).words, ['서연']);
    await panel.locator('.search-hit', { hasText: '됬다' }).click();
    await shot(page, 'spell-panel');
    await panel.getByRole('button', { name: '→ 됐다' }).click();
    await summary('찾은 곳이 없습니다');
    assert.match(await body('제목 없음'), /메세지가 됐다\./);
    await editor(page).focus();
    await page.keyboard.press('ControlOrMeta+z');
    await saved(page);
    await until(async () => /됬다/.test(await body('제목 없음')), '실행 취소');
  });

  await check('표기 통일·문장부호·반복 표현', async () => {
    await kind('표기 통일');
    await panel.getByLabel('틀린 표기').fill('메세지');
    await panel.getByLabel('맞는 표기').fill('메시지');
    await panel.getByRole('button', { name: '더하기' }).click();
    await summary('1곳');
    await panel.locator('.search-hit').click();
    await panel.getByRole('button', { name: '→ 메시지' }).click();
    await summary('찾은 곳이 없습니다');
    assert.match(await body('제목 없음'), /메시지가/);
    await kind('문장부호');
    await summary('2곳'); // 닫지 않은 따옴표, 혼자 다르게 쓴 말줄임표
    await kind('반복 표현');
    await summary('1곳');
    await kind(/^긴 문장/);
    await summary('찾은 곳이 없습니다');
    await page.getByRole('button', { name: '교정 닫기' }).click();
  });

  await check('소리 내어 읽기: 문장마다 읽고, 고치면 멈춘다', async () => {
    // 소리는 내지 않고 넘어온 문장만 모은다. 셋째 문장에서 멈춰 있게 한다
    await page.evaluate(() => {
      window.spoken = [];
      speechSynthesis.speak = (u) => {
        window.spoken.push(u.text);
        if (window.spoken.length < 3) setTimeout(() => u.onend(), 10);
      };
    });
    await editor(page).click(); // 글 끝에 커서: 처음부터 읽는다
    await page.getByRole('button', { name: '소리 내어 읽기' }).click();
    await until(async () => (await page.evaluate(() => window.spoken.length)) === 3, '세 문장');
    assert.equal(await page.evaluate(() => window.spoken[0]), '서연이가 창문을 열었다.');
    assert.equal(await page.evaluate(() => [...CSS.highlights.get('speaking')].map(String).join()), await page.evaluate(() => window.spoken[2]));
    await editor(page).focus();
    await page.keyboard.insertText('앞');
    await page.getByRole('button', { name: '소리 내어 읽기' }).waitFor();
    await page.keyboard.press('ControlOrMeta+z');
    await saved(page);
  });

  await check('수정 표시: 스냅샷 뒤로 고친 곳이 색으로 보이고 쓰는 대로 따라온다', async () => {
    await page.getByRole('tab', { name: '스냅샷' }).click();
    await page.getByLabel('스냅샷 이름').fill('초고');
    await page.getByRole('button', { name: '지금 글을 스냅샷으로' }).click();
    await page.getByRole('button', { name: '수정 표시', exact: true }).click();
    await page.getByText('초고 → 지금 글 · 고친 문단 0').waitFor();
    await editor(page).first().click();
    await page.keyboard.press(DOC_END);
    await page.keyboard.insertText(' 덧붙임');
    await page.locator('.diff ins', { hasText: '덧붙임' }).waitFor();
    await shot(page, 'compare');
    await page.getByRole('button', { name: '수정 표시 닫기' }).click();
  });
  const rewrite = async (text) => {
    await editor(page).first().click();
    await page.keyboard.press('ControlOrMeta+a');
    await page.keyboard.insertText(text);
    await saved(page);
  };

  await check('[리뷰] 교정 결과가 낡았으면 같은 말이 있는 다른 곳을 고치지 않는다', async () => {
    await rewrite('메세지 하나 메세지 둘');
    await page.getByRole('button', { name: '교정', exact: true }).click();
    await kind('표기 통일');
    await summary('2곳');
    await panel.locator('.search-hit').first().click();
    await rewrite('쪽지 하나 메세지 둘');
    await panel.getByRole('button', { name: '→ 메시지' }).click();
    await new Promise((r) => setTimeout(r, 1800));
    assert.equal(await body('제목 없음'), '쪽지 하나 메세지 둘\n');
  });

  await check('[리뷰] 늦게 온 추천어가 다른 낱말에 붙지 않는다', async () => {
    await rewrite('됬다 그리고 몇일');
    await app.evaluate(({ ipcMain }) => {
      const real = ipcMain._invokeHandlers.get('proof:suggest');
      ipcMain._invokeHandlers.set('proof:suggest', async (e, word) => {
        if (word === '됬다') await new Promise((f) => setTimeout(f, 700));
        return real(e, word);
      });
    });
    await kind('맞춤법');
    await summary('2곳');
    await panel.locator('.search-hit').nth(0).click();
    await panel.locator('.search-hit').nth(1).click();
    await panel.getByRole('button', { name: '→ 며칠' }).waitFor();
    await new Promise((r) => setTimeout(r, 1000));
    assert.equal(await panel.getByRole('button', { name: '→ 됐다' }).count(), 0);
    await page.getByRole('button', { name: '교정 닫기' }).click();
  });

  await check('[리뷰] 읽는 중에 스냅샷으로 되돌리면 멈춘다', async () => {
    await page.evaluate(() => (speechSynthesis.speak = () => {}));
    await page.getByRole('button', { name: '소리 내어 읽기' }).click();
    await page.getByRole('button', { name: '읽기 멈추기' }).waitFor();
    await page.getByRole('button', { name: '되돌리기', exact: true }).last().click();
    await page.getByRole('button', { name: '정말 되돌리기' }).click();
    await until(async () => (await body('제목 없음')).includes('창문'), '되돌림');
    await page.getByRole('button', { name: '소리 내어 읽기' }).waitFor();
  });
} finally {
  await finish(app);
}
