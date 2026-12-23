// 종단 테스트: 대본 자동 서식, 템플릿 바꾸기 (다른 E2E 파일과 동시에 돌릴 수 있다)
import assert from 'node:assert/strict';
import { setup } from './harness.mjs';

const { readJson, idOf, projectDir, until, check, launch, shot, editor, row, saved, finish } = await setup('E2E 대본');
import { readFile, readdir } from 'node:fs/promises';
import path from 'node:path';

const { app, page } = await launch();
const lines = () => editor(page).locator('p').evaluateAll((ps) => ps.map((p) => [p.className.replace(/.*script-(\w+).*/, '$1'), p.textContent]));
try {
  await check('씬 번호가 저절로 붙고, S#과 Tab으로 대본을 쓴다', async () => {
    await page.getByLabel('새 프로젝트 이름').fill('E2E 대본');
    await page.getByRole('combobox', { name: '템플릿' }).click();
    await page.getByRole('option', { name: /대본/ }).click();
    await page.getByRole('button', { name: '새 프로젝트 만들기' }).click();
    await row(page, 'S#2').waitFor();
    assert.match(await page.getByTestId('units').textContent(), /1회 · 3씬/);
    await until(async () => (await editor(page).getAttribute('contenteditable')) === 'true', '편집 가능');
    await editor(page).click();
    const k = page.keyboard;
    await k.type('S# ');
    await k.insertText('카페 / 낮');
    await k.press('Enter');
    await k.insertText('지우가 창가에 앉아 있다.');
    for (const [who, say] of [['지우', '왔어?'], ['민호', '응. 오래 기다렸지. 버스가 안 와서 한참을 서 있다가 결국 걸어왔어. 비까지 오더라고, 정말 긴 하루였어.']]) {
      await k.press('Enter');
      await k.insertText(who);
      await k.press('Tab');
      await k.insertText(say);
    }
    // 빈 줄에서 Tab: 앞 사람의 상대, 한 번 더 누르면 다음 사람
    await k.press('Enter');
    await k.press('Tab');
    assert.equal((await lines()).at(-1)[1], '지우\t');
    await k.press('Tab');
    assert.equal((await lines()).at(-1)[1], '민호\t');
    await k.press('Tab');
    // 새로 친 이름은 Tab을 또 눌러도 바뀌지 않는다
    await k.press('ControlOrMeta+a');
    await k.press('ArrowRight');
    await k.press('Enter');
    await k.insertText('철수');
    await k.press('Tab');
    await k.press('Tab');
    assert.equal((await lines()).at(-1)[1], '철수\t');
    for (let i = 0; i < 4; i++) await k.press('Backspace');
    await k.insertText('괜찮아.');
    assert.deepEqual((await lines()).map(([c, t]) => [c, t.slice(0, 9)]), [['scene', 'S#1. 카페 /'], ['', '지우가 창가에 앉'], ['speech', '지우\t왔어?'], ['speech', '민호\t응. 오래 '], ['speech', '지우\t괜찮아.']]);
    await saved(page);
    await shot(page, 'script');
    // 말의 왼쪽 끝이 이름 길이와 상관없이 맞고, 둘째 줄도 거기서 시작한다
    const left = await editor(page).locator('p.script-speech').evaluateAll((ps) => ps.map((p) => { const t = p.firstChild; const at = t.data.indexOf('\t') + 1; const r = document.createRange(); r.setStart(t, at); r.setEnd(t, at + 1); const a = r.getBoundingClientRect().left; r.setStart(t, t.length - 2); r.setEnd(t, t.length - 1); return [Math.round(a), p.getClientRects()[0].height]; }));
    assert.equal(new Set(left.map((x) => x[0])).size, 1, JSON.stringify(left));
  });

  await check('저장된 글은 평범한 글자이고, 이어 보기에도 서식이 보인다', async () => {
    const files = await readdir(path.join(projectDir, 'docs'));
    const all = await Promise.all(files.map((f) => readFile(path.join(projectDir, 'docs', f), 'utf8')));
    assert.ok(all.some((t) => /^S#1\. 카페 \/ 낮\n\n지우가 창가에/.test(t) && /\n지우\t괜찮아\.\n$/.test(t)));
    await page.getByRole('radio', { name: '이어 보기' }).click();
    await page.locator('.board-read p.script-speech').nth(2).waitFor();
    await page.getByRole('radio', { name: '원고' }).click();
  });

  await check('템플릿을 소설로 바꾸면 번호와 서식이 사라지고 글은 그대로, 되돌리면 돌아온다', async () => {
    const before = await editor(page).innerText();
    const set = async (name) => {
      await page.getByRole('button', { name: '프로젝트 설정' }).click();
      await page.getByRole('combobox', { name: '템플릿' }).click();
      await page.getByRole('option', { name }).waitFor();
      await new Promise((r) => setTimeout(r, 400)); // 창이 다 뜬 모습을 찍는다
      await shot(page, 'template');
      await page.getByRole('option', { name }).click();
      await page.keyboard.press('Escape');
    };
    await set('장편 소설');
    await until(async () => (await readJson()).template === 'novel', '템플릿 저장');
    await until(async () => (await editor(page).locator('.script-speech').count()) === 0, '서식 없음');
    assert.equal(await page.getByTestId('units').count(), 0);
    assert.equal(await editor(page).innerText(), before);
    await set(/대본/);
    await until(async () => (await editor(page).locator('.script-speech').count()) === 3, '서식 돌아옴');
    // 자료 문서에는 대본 서식을 입히지 않는다
    await row(page, '기획 의도').click();
    await until(async () => (await editor(page).innerText()).trim() === '', '자료 문서');
    await editor(page).click();
    await page.keyboard.insertText('지우: 주인공');
    assert.equal(await editor(page).locator('.script-speech').count(), 0);
    await saved(page);
    assert.ok(await idOf('기획 의도'));
  });
} finally {
  await finish(app);
}
