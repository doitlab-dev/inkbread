// TC.md의 회차·씬 번호, 대본 붙여넣기, 긴 원고의 속도, 자정 넘기기
import assert from 'node:assert/strict';
import path from 'node:path';
import { createDoc } from '../build/core/project.js';
import { setup } from './harness.mjs';
import { openSeed, seed } from './seed.mjs';

const { projectDir, readJson, body, sleep, until, check, launch, editor, row, saved, finish } = await setup('TC 웹소설');
const at = (name) => path.join(path.dirname(projectDir), name);
await seed(projectDir, [], { template: 'webnovel' });
await seed(at('TC 대본'), [], { template: 'screenplay' });
// 문서 120개, 한 편은 2만 자가 넘는다
const line = (i) => `${i}번째 문장은 빵집 앞에서 시작해 골목 끝에서 끝난다. 윤재는 고개를 들고 한참을 걸었다.`;
const long = Array.from({ length: 500 }, (_, i) => line(i)).join('\n\n');
await seed(at('TC 긴 원고'), Array.from({ length: 120 }, (_, i) => [`${i + 1}장`, i ? Array.from({ length: 30 }, (_, j) => line(j)).join('\n\n') : long]));

const { app, page } = await launch();
const k = page.keyboard;
const titles = () => page.locator('.binder-row').evaluateAll((rows) => rows.map((r) => r.textContent));
const recent = async (dir) => {
  await app.evaluate(({ dialog }, dir) => { dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [dir] }); }, dir);
  await app.evaluate(({ Menu }) => Menu.getApplicationMenu().getMenuItemById('open-project').click());
  await until(() => app.evaluate(({ BrowserWindow }, t) => BrowserWindow.getAllWindows()[0].getTitle().startsWith(t), path.basename(dir)), '프로젝트 바뀜');
  await page.locator('.binder .binder-title', { hasText: path.basename(dir) }).waitFor();
};
const p95 = (xs) => [...xs].sort((a, b) => a - b)[Math.floor(xs.length * 0.95)];
/** 글자를 하나씩 치고 화면에 나올 때까지 걸린 시간 */
const typing = async (n = 60) => {
  await page.evaluate(() => {
    window.T = [];
    document.querySelector('.tiptap').addEventListener('beforeinput', () => {
      const t = performance.now();
      requestAnimationFrame(() => setTimeout(() => T.push(performance.now() - t)));
    });
  });
  for (let i = 0; i < n; i++) {
    await k.insertText('가');
    await sleep(20);
  }
  return page.evaluate(() => T);
};

try {
  await check('P4 회차 순서를 바꾸고 새 회차를 끼우면 번호가 다시 매겨진다', async () => {
    await openSeed(app, page, projectDir);
    const nums = async () => (await titles()).filter((t) => /^\d+화/.test(t));
    assert.deepEqual(await nums(), ['1화', '2화', '3화']);
    await row(page, '3화').click();
    await until(async () => (await page.getByLabel('제목', { exact: true }).count()) === 1, '열림');
    await page.getByLabel('제목', { exact: true }).fill('마지막');
    await k.press('Enter');
    await row(page, '3화 마지막').waitFor();
    await row(page, '3화 마지막').dragTo(row(page, '1화'), { targetPosition: { x: 40, y: 2 } });
    await until(async () => (await nums()).join() === '1화 마지막,2화,3화', `맨 앞으로 (${await nums()})`);
    await row(page, '1화 마지막').click();
    await page.getByRole('button', { name: '새 문서', exact: true }).click();
    await page.locator('.binder-rename').fill('끼운 회차');
    await k.press('Enter');
    await until(async () => (await nums()).join() === '1화 마지막,2화 끼운 회차,3화,4화', `끼움 (${await nums()})`);
    await page.getByRole('radio', { name: '표', exact: true }).click();
    await page.locator('.board-table').getByText('2화 끼운 회차').waitFor();
    await page.getByRole('radio', { name: '원고', exact: true }).click();
  });

  await check('대본 S4 씬을 다른 회로 옮기면 번호가 회마다 1부터 / S5 붙여 넣은 대본을 알아본다', async () => {
    await recent(at('TC 대본'));
    const scenes = async () => (await titles()).join('|');
    const before = await scenes();
    assert.match(before, /S#1.*S#2/, before);
    await page.getByRole('button', { name: '새 폴더', exact: true }).click();
    await page.locator('.binder-rename').fill('다음 회');
    await k.press('Enter');
    await row(page, '다음 회').waitFor();
    // 새 폴더는 고른 문서 뒤에 생긴다. 맨 윗단이 아니면 원고 끝으로 옮긴다
    await row(page, '다음 회').dragTo(page.locator('.binder-section[data-section="body"]'));
    await sleep(400);
    const count = (await scenes()).match(/S#\d+/g);
    await page.locator('.binder-row', { hasText: 'S#2' }).first().dragTo(row(page, '다음 회'));
    await sleep(600);
    const after = (await scenes()).match(/S#\d+|다음 회/g);
    assert.equal(after.filter((x) => x === 'S#1').length, count.filter((x) => x === 'S#1').length + 1, `${await scenes()}`);
    await page.locator('.binder-row', { hasText: 'S#1' }).first().click();
    await until(async () => (await editor(page).getAttribute('contenteditable')) === 'true', '편집 가능');
    await editor(page).click();
    await page.evaluate(() => {
      const d = new DataTransfer();
      d.setData('text/plain', 'S#1 카페 / 낮\n\n지우가 창가에 앉아 있다. 시계는 세 시: 약속보다 이르다.\n\n지우: 왔어?\n\n민호\t응, 버스가 늦었어.');
      document.querySelector('.tiptap').dispatchEvent(new ClipboardEvent('paste', { clipboardData: d, bubbles: true, cancelable: true }));
    });
    await sleep(200);
    const kinds = await editor(page).locator('p').evaluateAll((ps) => ps.filter((p) => p.textContent.trim()).map((p) => p.className.match(/script-(\w+)/)?.[1] ?? '지문'));
    assert.deepEqual(kinds, ['scene', '지문', 'speech', 'speech']);
    await saved(page);
  });

  await check('G5·H1 2만 자가 넘는 글에서 밑줄·수정 표시를 켜고 쳐도 밀리지 않는다', async () => {
    await recent(at('TC 긴 원고'));
    await row(page, '1장').click();
    await until(async () => (await editor(page).textContent()).length > 20_000, '긴 글');
    await until(async () => (await editor(page).getAttribute('contenteditable')) === 'true', '편집 가능');
    await editor(page).click();
    await k.press('Meta+ArrowDown');
    await sleep(1500);
    const plain = await typing();
    await saved(page);
    await page.getByRole('tab', { name: '스냅샷' }).click();
    await page.getByRole('button', { name: '지금 글을 스냅샷으로' }).click();
    await page.getByRole('button', { name: '수정 표시', exact: true }).first().click();
    await page.getByRole('complementary', { name: '수정 표시' }).waitFor();
    await editor(page).first().click();
    await k.press('Meta+ArrowDown');
    const diff = await typing();
    console.log(`   글자 하나(95%): 보통 ${p95(plain).toFixed(1)}ms, 수정 표시 ${p95(diff).toFixed(1)}ms`);
    assert.ok(p95(plain) < 50 && p95(diff) < 100, `${p95(plain)} / ${p95(diff)}`);
    await page.getByRole('button', { name: '수정 표시 닫기' }).click();
    await page.getByRole('tab', { name: '정보' }).click();
  });

  await check('D10 문서 120개를 이어 보기로 내려도 버벅이지 않는다', async () => {
    const t = Date.now();
    await page.getByRole('radio', { name: '이어 보기', exact: true }).click();
    await page.locator('.read-doc .tiptap').nth(100).waitFor({ state: 'attached' });
    const opened = Date.now() - t;
    const frames = await page.locator('.board-read').evaluate(
      (el) =>
        new Promise((done) => {
          const out = [];
          let last = performance.now();
          let n = 0;
          const step = (now) => {
            out.push(now - last);
            last = now;
            el.scrollTop += 400;
            if (++n < 150) requestAnimationFrame(step);
            else done(out);
          };
          requestAnimationFrame(step);
        }),
    );
    console.log(`   여는 데 ${opened}ms, 스크롤 한 장면(95%) ${p95(frames).toFixed(1)}ms`);
    assert.ok(opened < 4000 && p95(frames) < 50, `${opened} / ${p95(frames)}`);
    await page.getByRole('radio', { name: '원고', exact: true }).click();
  });

  await check('C4 자정을 넘겨 쓰면 날짜별로 나뉜다', async () => {
    await row(page, '2장').click();
    await until(async () => (await page.getByLabel('제목', { exact: true }).inputValue()) === '2장', '2장');
    await until(async () => (await editor(page).getAttribute('contenteditable')) === 'true', '편집 가능');
    await editor(page).click();
    await k.insertText('어제');
    await saved(page);
    await page.evaluate(() => {
      const Real = Date;
      const day = 86_400_000;
      window.Date = class extends Real {
        constructor(...a) {
          super(...(a.length ? a : [Real.now() + day]));
        }
        static now() {
          return Real.now() + day;
        }
      };
    });
    await k.insertText('오늘아침');
    await saved(page);
    await until(async () => /^오늘 4자/.test(await page.getByRole('button', { name: /^오늘 / }).textContent()), '새 날은 4자부터');
  });
} finally {
  await finish(app);
}
