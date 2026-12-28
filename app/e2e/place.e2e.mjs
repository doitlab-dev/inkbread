// 종단 테스트: 다시 열 때 이어 가기, 휴지통 되돌리기·하나만 지우기, 책갈피·컬렉션에서 빼기, 폴더에서 보기
import assert from 'node:assert/strict';
import { readdir, rename } from 'node:fs/promises';
import path from 'node:path';
import { setup } from './harness.mjs';

const { projectDir, readJson, idOf, until, check, launch, shot, row, finish } = await setup('E2E 자리');

let { app, page } = await launch();
const stub = () =>
  app.evaluate(({ Menu, shell }) => {
    Menu.prototype.popup = function ({ callback } = {}) {
      globalThis.lastMenu = this.items.map((i) => i.label).filter(Boolean).join();
      setTimeout(() => {
        this.items.find((i) => i.label === globalThis.pick)?.click();
        callback?.();
      }, 60);
    };
    shell.showItemInFolder = (p) => void (globalThis.revealed = p);
  });
const pickAt = async (target, item) => {
  await app.evaluate((_e, item) => (globalThis.pick = item), item);
  await target.click({ button: 'right' });
};
const shape = async (section = 'body') => {
  const d = await readJson();
  const walk = (nodes) => nodes.map((n) => d.docs[n.id].title + (n.children.length ? `(${walk(n.children)})` : '')).join();
  return walk(d.binder[section]);
};
const item = (t) => page.getByRole('treeitem').filter({ has: page.locator('.binder-row', { hasText: t }) }).last();
const title = () => page.getByLabel('제목', { exact: true }).inputValue();
try {
  await stub();
  await check('준비: 시집', async () => {
    await page.getByLabel('새 프로젝트 이름').fill('E2E 자리');
    await page.getByRole('combobox', { name: '템플릿' }).click();
    await page.getByRole('option', { name: '시집' }).click();
    await page.getByRole('button', { name: '새 프로젝트 만들기' }).click();
    await row(page, '1부').waitFor();
    assert.equal(await shape(), '1부(첫 번째 시,두 번째 시),2부(첫 번째 시)');
  });

  await check('앱을 껐다 켜도 마지막에 보던 문서가 열리고 접은 폴더는 접혀 있다', async () => {
    await row(page, '두 번째 시').click();
    await until(async () => (await title()) === '두 번째 시', '두 번째 시 열림');
    await item('2부').locator('button[aria-expanded]').first().click();
    await until(async () => (await item('2부').getAttribute('aria-expanded')) === 'false', '접힘');
    await page.waitForTimeout(300);
    await app.close();
    ({ app, page } = await launch());
    await stub();
    await page.getByRole('button', { name: /^E2E 자리/ }).first().click();
    await until(async () => (await title()) === '두 번째 시', '보던 문서');
    assert.equal(await item('2부').getAttribute('aria-expanded'), 'false');
    assert.equal(await item('1부').getAttribute('aria-expanded'), 'true');
    // 찾기를 열었다 닫아도 접은 것이 그대로다
    await page.getByRole('button', { name: '찾기·바꾸기' }).click();
    await page.getByRole('button', { name: '찾기 닫기' }).click();
    await row(page, '2부').waitFor();
    assert.equal(await item('2부').getAttribute('aria-expanded'), 'false');
  });

  await check('휴지통으로 보낸 뒤 되돌리기: 있던 자리로 돌아온다', async () => {
    await pickAt(row(page, '첫 번째 시'), '휴지통으로');
    await page.locator('.notice', { hasText: '휴지통으로 옮겼습니다' }).waitFor();
    assert.equal(await shape(), '1부(두 번째 시),2부(첫 번째 시)');
    await shot(page, 'notice');
    await page.locator('.notice').getByRole('button', { name: '되돌리기' }).click();
    await until(async () => (await shape()) === '1부(첫 번째 시,두 번째 시),2부(첫 번째 시)', '제자리');
    assert.equal(await page.locator('.notice').count(), 0);
  });

  await check('휴지통의 문서 하나만 아주 지운다. 확인을 누르기 전에는 지우지 않는다', async () => {
    await pickAt(row(page, '2부'), '휴지통으로');
    await until(async () => (await shape('trash')) === '2부(첫 번째 시)', '2부 버림');
    await pickAt(row(page, '두 번째 시'), '휴지통으로');
    await until(async () => (await shape('trash')) === '2부(첫 번째 시),두 번째 시', '시 버림');
    await item('1부').waitFor();
    const trash = page.getByRole('treeitem').filter({ has: page.locator('[data-section=trash]') }).last();
    if ((await trash.getAttribute('aria-expanded')) === 'false') await trash.locator('button[aria-expanded]').first().click();
    const gone = await idOf('두 번째 시');
    await pickAt(row(page, '두 번째 시'), '아주 지우기…');
    await page.locator('.notice', { hasText: '아주 지울까요' }).waitFor();
    assert.ok((await readdir(path.join(projectDir, 'docs'))).includes(`${gone}.md`));
    await shot(page, 'purge');
    await page.locator('.notice').getByRole('button', { name: '아주 지우기' }).click();
    await until(async () => (await shape('trash')) === '2부(첫 번째 시)', '하나만 지움');
    await until(async () => !(await readdir(path.join(projectDir, 'docs'))).includes(`${gone}.md`), '본문 파일도 지움');
    // 보던 문서를 지웠으므로 남은 문서로 간다
    await until(async () => (await title()) !== '두 번째 시', '다른 문서');
  });

  await check('[리뷰] 아주 지우기를 물은 뒤 그 폴더에 원고가 들어오면 지우지 않는다. 끌어 버려도 되돌린다', async () => {
    await pickAt(row(page, '2부'), '아주 지우기…');
    await page.locator('.notice', { hasText: '안에 든 문서 1개를' }).waitFor();
    // 그사이 다른 원고를 폴더 안에 넣는다 (알림은 그대로 둔 채)
    const [memo, folder] = [await idOf('시작 메모'), await idOf('2부')];
    const { button, r } = await page.evaluate(async ([memo, folder]) => {
      const button = [...document.querySelectorAll('.notice button')].find((b) => b.textContent.includes('아주 지우기'));
      window.purge = () => button.click();
      return { button: !!button, r: [memo, folder] };
    }, [memo, folder]);
    assert.ok(button && r);
    await row(page, '시작 메모').evaluate((from, folder) => {
      const to = document.querySelector(`.binder-row[data-doc-id="${folder}"]`);
      const { x, y, height } = to.getBoundingClientRect();
      const data = new DataTransfer();
      const fire = (el, type) => el.dispatchEvent(new DragEvent(type, { bubbles: true, cancelable: true, dataTransfer: data, clientX: x + 5, clientY: y + height / 2 }));
      fire(from, 'dragstart');
      fire(to, 'dragover');
      fire(to, 'drop');
      window.purge();
    }, folder);
    await until(async () => (await shape('trash')).includes('시작 메모') || (await shape('trash')) === '', '넣거나 지움');
    await page.waitForTimeout(500);
    // 지우기가 먼저였으면 2부만 없고, 넣기가 먼저였으면 모두 남는다. 어느 쪽이든 메모는 남는다
    assert.ok((await readdir(path.join(projectDir, 'docs'))).includes(`${memo}.md`));
    if ((await shape('trash')).includes('시작 메모')) {
      await page.locator('.notice', { hasText: '휴지통으로 옮겼습니다' }).getByRole('button', { name: '되돌리기' }).click();
      await until(async () => (await shape('research')) === '시작 메모', '자료로 돌아옴');
    }
  });

  await check('책갈피·컬렉션 목록에서 우클릭으로 뺀다. 문서는 그대로다', async () => {
    await row(page, '첫 번째 시').click();
    await until(async () => (await title()) === '첫 번째 시', '열림');
    await page.getByRole('button', { name: '책갈피' }).click();
    const ref = (g) => page.locator(`[data-ref-id][data-group${g}]`);
    await ref('=bookmarks').waitFor();
    await page.getByRole('button', { name: '컬렉션 고치기' }).click();
    await page.getByRole('button', { name: '컬렉션 더하기' }).click();
    await page.keyboard.press('Escape');
    await page.getByRole('checkbox', { name: '새 컬렉션' }).click();
    await until(async () => (await readJson()).collections[0]?.docIds.length === 1, '컬렉션에 넣음');
    await pickAt(ref('=bookmarks'), '책갈피 빼기');
    await until(async () => (await readJson()).bookmarks.length === 0, '책갈피 빠짐');
    const group = page.getByRole('treeitem', { name: '새 컬렉션' }).first();
    if ((await group.getAttribute('aria-expanded')) === 'false') await group.locator('button[aria-expanded]').first().click();
    await pickAt(page.locator('[data-ref-id]').first(), '‘새 컬렉션’에서 빼기');
    await until(async () => (await readJson()).collections[0].docIds.length === 0, '컬렉션에서 빠짐');
    assert.equal(await shape(), '1부(첫 번째 시)');
  });

  await check('폴더에서 보기: 프로젝트 설정과 최근 목록. 없는 폴더면 알린다', async () => {
    await page.getByRole('button', { name: '프로젝트 설정' }).click();
    await page.getByRole('button', { name: '폴더에서 보기' }).click();
    await until(async () => (await app.evaluate(() => globalThis.revealed))?.normalize('NFC').endsWith('E2E 자리'), '폴더 보임');
    await page.getByRole('button', { name: '프로젝트 닫기' }).click();
    const button = page.getByRole('button', { name: 'E2E 자리 폴더에서 보기' });
    await button.waitFor();
    await page.waitForTimeout(300);
    await shot(page, 'recent');
    await app.evaluate(() => (globalThis.revealed = null));
    await rename(projectDir, `${projectDir} 옮김`);
    await button.click();
    await page.getByText('폴더를 찾을 수 없습니다').waitFor();
    assert.equal(await app.evaluate(() => globalThis.revealed), null);
  });
} finally {
  await finish(app);
}
