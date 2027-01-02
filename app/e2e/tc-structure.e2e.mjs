// TC.md의 문서 정보·구조, 나란히 보기, 분량, 저장, 화면 통일 항목
import assert from 'node:assert/strict';
import { readdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { toggleBookmark, updateDocMeta } from '../build/core/binder.js';
import { DOC_END, DOC_START, setup } from './harness.mjs';
import { openSeed, seed } from './seed.mjs';

const { userData, projectDir, readJson, idOf, body, sleep, until, check, launch, editor, row, saved, finish } = await setup('TC 구조');
const ids = await seed(projectDir, [['가', '가의 글'], ['나', '나의 글'], ['다', '다의 글'], ['인용문', '> 첫 줄\n>\n> 둘째 줄\n\n밖의 글'], ['링크 글', '']], {
  edit: async (p, ids) => {
    await toggleBookmark(p, ids['다']);
    await updateDocMeta(p, ids['나'], { synopsis: '옛 시놉시스' });
  },
});
let { app, page } = await launch();
await openSeed(app, page, projectDir);
let k = page.keyboard;
const mode = (name) => page.getByRole('radio', { name, exact: true }).click();
const open = async (title) => {
  await row(page, title).click();
  await until(async () => (await page.getByLabel('제목', { exact: true }).inputValue()) === title, `${title} 열림`);
  await sleep(200); // 앞 문서의 편집 상태를 보고 넘어가지 않게
  await until(async () => (await editor(page).first().getAttribute('contenteditable')) === 'true', '편집 가능');
};
const meta = async (title) => (await readJson()).docs[ids[title]];
const popover = async (name, fn) => {
  await page.getByRole('button', { name }).click();
  await fn();
  await k.press('Escape');
  await sleep(150);
};
const pick = async (combo, option) => {
  await combo.click();
  await page.getByRole('option', { name: option, exact: true }).click();
};
const emptyTrash = async () => {
  await page.getByRole('button', { name: '휴지통 비우기' }).click();
  await page.getByRole('button', { name: '한 번 더 누르면 아주 지웁니다' }).click();
};

try {
  await check('F1 인용문이 든 문서를 고쳐 저장해도 인용문이 그대로', async () => {
    await open('인용문');
    await editor(page).click();
    await k.press(DOC_END);
    await k.insertText(' 끝');
    await saved(page);
    assert.equal(await body('인용문'), '> 첫 줄\n>\n> 둘째 줄\n\n밖의 글 끝\n');
  });

  await check('D1·D2 라벨 더하기·이름·색·지우기가 바인더와 카드에 따라온다', async () => {
    await open('가');
    await popover('라벨 고치기', async () => {
      await page.getByRole('button', { name: '라벨 더하기' }).click();
      await page.getByRole('button', { name: '라벨 더하기' }).click();
      const names = page.getByRole('textbox', { name: '라벨 이름' });
      await names.nth(0).fill('복선');
      // 이름을 고치고 바로 다른 라벨을 지운다 (D2)
      await page.getByRole('button', { name: '새 라벨 지우기' }).last().click();
      await until(async () => (await readJson()).labels.map((l) => l.name).join() === '복선', '복선만 남음');
      await page.locator('.label-color').first().evaluate((el) => {
        Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(el, '#123456');
        el.dispatchEvent(new Event('input', { bubbles: true }));
        el.focus();
        el.blur();
      });
      await until(async () => (await readJson()).labels[0].color === '#123456', '색');
    });
    await pick(page.getByRole('combobox', { name: '라벨', exact: true }), '복선');
    await until(async () => (await row(page, '가').locator('.label-dot').evaluate((e) => getComputedStyle(e).backgroundColor)) === 'rgb(18, 52, 86)', '바인더 점');
    await mode('카드');
    const card = page.getByRole('article', { name: '가', exact: true });
    await until(async () => (await card.evaluate((e) => getComputedStyle(e).borderTopColor)) === 'rgb(18, 52, 86)', '카드 색');
    await popover('라벨 고치기', () => page.getByRole('button', { name: '복선 지우기' }).click());
    await until(async () => (await readJson()).labels.length === 0 && (await meta('가')).label === null, "지우면 '없음'");
    assert.equal(await row(page, '가').locator('.label-dot').count(), 0);
  });

  await check('D8 표에서 상태를 바꾸면 인스펙터와 같다', async () => {
    await mode('표');
    await pick(page.locator('tr', { hasText: '가' }).first().getByRole('combobox', { name: '상태' }), '완료');
    await until(async () => (await meta('가')).status === 'done', '저장');
    await until(async () => (await page.getByRole('combobox', { name: '상태' }).last().textContent()).includes('완료'), '인스펙터');
  });

  await check('D5 카드 시놉시스를 고친 뒤 메모를 고쳐도 옛값으로 돌아가지 않는다', async () => {
    await open('나');
    await mode('카드');
    await page.getByLabel('나 시놉시스').fill('새 시놉시스');
    await page.getByRole('textbox', { name: '메모' }).click();
    await k.insertText('메모 한 줄');
    await page.getByLabel('키워드').click();
    await until(async () => (await meta('나')).notes === '메모 한 줄', '메모');
    assert.equal((await meta('나')).synopsis, '새 시놉시스');
    assert.equal(await page.getByRole('textbox', { name: '시놉시스', exact: true }).inputValue(), '새 시놉시스');
  });

  await check('D7 카드를 끌면 바인더 순서도 바뀐다', async () => {
    const order = async () => (await readJson()).binder.body.map((n) => n.id);
    const box = await page.getByRole('article', { name: '가', exact: true }).boundingBox();
    await page.getByRole('article', { name: '다', exact: true }).locator('.card-title').dragTo(page.getByRole('article', { name: '가', exact: true }), { targetPosition: { x: 10, y: box.height / 2 } });
    await until(async () => (await order()).indexOf(ids['다']) < (await order()).indexOf(ids['가']), '다가 가 앞으로');
  });

  await check('D9 이어 보기에서 제목을 누르면 그 원고가 열린다', async () => {
    await mode('이어 보기');
    await page.locator('.read-title', { hasText: '인용문' }).click();
    await until(async () => (await page.getByLabel('제목', { exact: true }).inputValue()) === '인용문', '열림');
    await page.locator('.format-bold').waitFor();
  });

  await check('D4 컬렉션을 만들어 문서를 넣고 뺀다', async () => {
    await open('가');
    await popover('컬렉션 고치기', async () => {
      await page.getByRole('button', { name: '컬렉션 더하기' }).click();
      await page.getByRole('textbox', { name: '컬렉션 이름' }).fill('회수할 복선');
      await k.press('Enter');
    });
    const box = page.getByRole('checkbox', { name: '회수할 복선' });
    await box.click();
    await until(async () => (await readJson()).collections[0].docIds.join() === ids['가'], '넣음');
    await page.locator('.binder').getByText('회수할 복선').waitFor();
    await box.click();
    await until(async () => (await readJson()).collections[0].docIds.length === 0, '뺌');
  });

  await check('L2 Cmd+클릭으로 링크 문서 열기 / L4 전체 바꾸기 뒤에도 링크가 남는다', async () => {
    await writeFile(path.join(projectDir, 'docs', `${ids['링크 글']}.md`), `[지우개](doc:${ids['가']})와 [연필](doc:${ids['다']})\n`);
    await open('링크 글');
    await editor(page).locator('.doc-link', { hasText: '지우개' }).click({ modifiers: ['ControlOrMeta'] });
    await until(async () => (await page.getByLabel('제목', { exact: true }).inputValue()) === '가', '가로 감');
    await open('링크 글');
    await k.press('ControlOrMeta+f');
    await page.getByLabel('찾을 말', { exact: true }).fill('지우개');
    await page.getByLabel('바꿀 말', { exact: true }).fill('고무');
    await page.getByRole('button', { name: '모두 바꾸기' }).click();
    await page.getByRole('button', { name: /한 번 더 누르면/ }).click();
    await until(async () => (await body('링크 글')) === `[고무](doc:${ids['가']})와 [연필](doc:${ids['다']})\n`, '링크 남음');
    await page.getByRole('button', { name: '찾기 닫기' }).click();
  });

  await check('D3·L3·L5 책갈피·링크·옆 화면에 있던 문서를 아주 지운다', async () => {
    await open('링크 글');
    await editor(page).locator('.doc-link', { hasText: '연필' }).click();
    await page.locator('.side-body').getByText('다의 글').waitFor();
    assert.equal(await page.locator('.binder').getByText('책갈피').count(), 1);
    await page.locator('.binder-row', { hasText: '다' }).last().click();
    await until(async () => (await page.getByLabel('제목', { exact: true }).inputValue()) === '다', '다');
    await page.getByRole('button', { name: '휴지통으로' }).click();
    await emptyTrash();
    await until(async () => !(await readJson()).docs[ids['다']], '아주 지움');
    assert.deepEqual((await readJson()).bookmarks, []);
    await until(async () => (await page.locator('.binder').getByText('책갈피').count()) === 0, '바인더에서도 책갈피 빠짐');
    await page.locator('.side-body').getByText('옆에 볼 문서를 고르세요').waitFor();
    await page.getByRole('button', { name: '옆 문서 닫기' }).click();
    await open('링크 글');
    const before = await body('링크 글');
    await editor(page).locator('.doc-link', { hasText: '연필' }).click();
    await page.getByText('이 링크가 가리키는 문서가 이 프로젝트에 없습니다').waitFor();
    assert.equal(await body('링크 글'), before);
    await page.locator('.astryx-banner').getByRole('button').last().click();
  });

  await check('C1·C2 100자 쓰고 20자 지우면 80자. 되돌리기·전체 바꾸기는 세지 않는다', async () => {
    const today = async () => (await page.getByRole('button', { name: /^오늘 / }).textContent()).match(/오늘 ([\d,]+)/)[1];
    const start = Number((await today()).replaceAll(',', ''));
    await open('가');
    await editor(page).click();
    await k.press(DOC_END);
    await k.insertText('글'.repeat(100));
    for (let i = 0; i < 20; i++) await k.press('Backspace');
    await saved(page);
    await until(async () => Number(await today()) === start + 80, `80자 (${await today()})`);
    await k.press('ControlOrMeta+f');
    await page.getByLabel('찾을 말', { exact: true }).fill('가의');
    await page.getByLabel('바꿀 말', { exact: true }).fill('아주 긴 말로 바꾼 가의');
    await page.getByRole('button', { name: '모두 바꾸기' }).click();
    await page.getByRole('button', { name: /한 번 더 누르면/ }).click();
    await until(async () => (await body('가')).startsWith('아주 긴'), '바뀜');
    await page.getByRole('button', { name: '찾기 닫기' }).click();
    await page.getByRole('tab', { name: '스냅샷' }).click();
    await page.getByRole('button', { name: '되돌리기', exact: true }).first().click();
    await page.getByRole('button', { name: '정말 되돌리기' }).click();
    await until(async () => (await body('가')).startsWith('가의'), '되돌림');
    await page.getByRole('tab', { name: '정보' }).click();
    assert.equal(Number(await today()), start + 80);
  });

  await check('S1 스냅샷 되돌리기와 전체 바꾸기를 겹쳐도 화면과 파일이 같다', async () => {
    await open('가');
    await page.getByRole('tab', { name: '스냅샷' }).click();
    await k.press('ControlOrMeta+f');
    await page.getByLabel('찾을 말', { exact: true }).fill('글');
    await page.getByLabel('바꿀 말', { exact: true }).fill('말');
    await until(async () => /문서 \d/.test(await page.getByTestId('search-summary').textContent()), '찾음');
    await page.getByRole('button', { name: '되돌리기', exact: true }).first().click();
    await page.getByRole('button', { name: '모두 바꾸기' }).click();
    await page.getByRole('button', { name: /한 번 더 누르면/ }).waitFor();
    await page.getByRole('button', { name: '정말 되돌리기' }).waitFor();
    await page.evaluate(() => {
      const by = (t) => [...document.querySelectorAll('button')].find((b) => b.textContent.includes(t));
      by('정말 되돌리기').click();
      by('한 번 더 누르면').click();
    });
    await sleep(1500);
    await saved(page);
    assert.equal(`${await editor(page).textContent()}\n`, await body('가'));
    await page.getByRole('button', { name: '찾기 닫기' }).click();
    await page.getByRole('tab', { name: '정보' }).click();
  });

  await check('C5 집중 모드에 들어갔다 나와도 커서와 글이 그대로', async () => {
    await open('나');
    await editor(page).click();
    await k.press(DOC_START);
    await k.press('ArrowRight');
    await k.press('ControlOrMeta+Shift+f');
    await page.locator('.editor-pane.is-focus').waitFor();
    await sleep(250);
    await k.press('Escape');
    await until(async () => !(await page.locator('.editor-pane.is-focus').count()), '나옴');
    await k.insertText('X');
    await saved(page);
    assert.equal(await body('나'), '나X의 말\n');
  });

  await check('U1·U4·C6·L6 종이의 양 끝이 같고, 작은 창에서도 잘리지 않는다', async () => {
    await page.getByRole('textbox', { name: '메모' }).fill('접히기 직전의 메모');
    const edges = async (sel) => page.locator(sel).first().evaluate((e) => [Math.round(e.getBoundingClientRect().left), Math.round(e.getBoundingClientRect().right)]);
    const paper = await edges('.editor-scroll');
    await mode('이어 보기');
    assert.deepEqual(await edges('.board-read'), paper);
    await mode('표');
    assert.deepEqual(await edges('.board-table'), paper);
    await mode('카드');
    assert.equal((await edges('.board-card'))[0], paper[0]);
    await mode('원고');
    await page.setViewportSize({ width: 800, height: 560 });
    await page.getByRole('button', { name: '나란히' }).click();
    await sleep(300);
    const bad = await page.evaluate(() => {
      const out = [];
      scrollTo(50, 0);
      if (scrollX) out.push('가로로 밀림');
      const [a, b] = ['.editor-scroll', '.side-body'].map((s) => document.querySelector(s).getBoundingClientRect());
      if (a.right > b.left) out.push('두 원고가 겹침');
      if (Math.min(a.width, b.width) < 120) out.push(`너무 좁음 ${Math.round(a.width)}/${Math.round(b.width)}`);
      const main = document.querySelector('.workspace-main').getBoundingClientRect();
      for (const el of document.querySelectorAll('.view-switch button, .editor-status > *')) {
        const r = el.getBoundingClientRect();
        if (r.width && (r.right > main.right + 1 || r.left < main.left - 1 || r.bottom > innerHeight + 1)) out.push(`잘림: ${el.textContent.slice(0, 12)}`);
      }
      return out;
    });
    assert.deepEqual(bad, []);
    await page.setViewportSize({ width: 1280, height: 560 });
    const last = page.getByText('만든 날');
    await last.waitFor(); // 감췄던 인스펙터가 다시 보이고 치던 글이 남아 있다
    assert.equal(await page.getByRole('textbox', { name: '메모' }).inputValue(), '접히기 직전의 메모');
    await last.scrollIntoViewIfNeeded();
    assert.ok((await last.boundingBox()).y + 10 < 560, '인스펙터 끝까지');
    await page.getByRole('button', { name: '옆 문서 닫기' }).click();
    await page.setViewportSize({ width: 1280, height: 820 });
  });

  await check('D11 project.json이 밖에서 바뀌면 멈추고, 다시 열면 본문은 남는다', async () => {
    await open('나');
    await editor(page).click();
    await k.press(DOC_END);
    await k.insertText(' 충돌 중에 쓴 글');
    const data = await readJson();
    data.docs[ids['가']].synopsis = '다른 기기에서';
    await writeFile(path.join(projectDir, 'project.json'), JSON.stringify(data, null, 2));
    await page.getByText('프로젝트 정보가 다른 곳에서 바뀌었습니다').waitFor();
    await page.getByRole('textbox', { name: '메모' }).fill('버려질 메모');
    await page.getByRole('button', { name: '다시 열기' }).click();
    const again = page.getByRole('button', { name: '저장 못 한 정보는 버리고 다시 열기' });
    await again.waitFor();
    await again.click();
    await until(async () => !(await page.getByText('프로젝트 정보가 다른 곳에서 바뀌었습니다').count()), '다시 열림');
    assert.ok((await body('나')).includes('충돌 중에 쓴 글'));
    assert.equal((await meta('가')).synopsis, '다른 기기에서');
  });

  await check('D6·C3 카드 시놉시스를 치다가 창을 닫아도 저장되고, 오늘 쓴 양도 남는다', async () => {
    await open('가');
    await mode('카드');
    await page.getByLabel('가 시놉시스').fill('닫기 직전');
    const closed = page.waitForEvent('close');
    await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].close());
    await closed;
    assert.equal((await meta('가')).synopsis, '닫기 직전');
    assert.ok(Object.values((await readJson()).writingHistory)[0] >= 80);
  });

  await check('S2 모두 바꾸는 중에 끝내도 글이 온전하다', async () => {
    await app.close().catch(() => {});
    ({ app, page } = await launch());
    k = page.keyboard;
    await openSeed(app, page, projectDir);
    await k.press('ControlOrMeta+f');
    await page.getByLabel('찾을 말', { exact: true }).fill('의 말');
    await page.getByLabel('바꿀 말', { exact: true }).fill('의 원고');
    await page.getByRole('button', { name: '모두 바꾸기' }).click();
    await page.getByRole('button', { name: /한 번 더 누르면/ }).waitFor();
    const closed = page.waitForEvent('close');
    await page.evaluate(() => [...document.querySelectorAll('button')].find((b) => b.textContent.includes('한 번 더 누르면')).click());
    await app.evaluate(({ app }) => app.quit()).catch(() => {});
    await closed;
    for (const t of ['나', '인용문']) assert.ok(!(await body(t)).includes('의 말') && (await body(t)).includes('의 원고'), `${t}: ${await body(t)}`);
  });

  await check('G6·F2 형식 1·2로 만든 옛 프로젝트를 열면 올리고 원본을 남긴다', async () => {
    for (const v of [2, 1]) {
      const data = await readJson();
      delete data.references;
      delete data.book;
      delete data.terms;
      delete data.words;
      if (v === 1) {
        delete data.target;
        for (const d of Object.values(data.docs)) d.target = d.target ? d.target.value : 0;
        data.docs[ids['가']].target = 5000;
      }
      data.formatVersion = v;
      await writeFile(path.join(projectDir, 'project.json'), JSON.stringify(data));
      await app.close().catch(() => {});
      ({ app, page } = await launch());
      await openSeed(app, page, projectDir);
      await row(page, '나').click();
      await until(async () => (await editor(page).textContent()).startsWith('나'), '본문');
      assert.ok((await readdir(projectDir)).includes(`project.json.v${v}.bak`));
      assert.equal(JSON.parse(await readFile(path.join(projectDir, `project.json.v${v}.bak`), 'utf8')).formatVersion, v);
      if (v === 1) {
        await row(page, '가').click();
        await until(async () => (await page.getByLabel('목표 분량', { exact: true }).first().inputValue()).replace(',', '') === '5000', '글자 수 목표');
      }
    }
  });
} finally {
  await finish(app);
}
