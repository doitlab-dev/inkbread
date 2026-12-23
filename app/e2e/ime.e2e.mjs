// 한글 조합 중의 동작. Chromium의 입력기 명령(imeSetComposition)으로 조합 중인 상태를 만든다.
// 실제 맥 입력기와 똑같지는 않으므로 TC의 '사람' 확인을 대신하지 않는다. 글자가 빠지거나 겹치는 회귀를 잡는다.
import assert from 'node:assert/strict';
import { DOC_END, setup } from './harness.mjs';
import { openSeed, seed } from './seed.mjs';

const { projectDir, readJson, idOf, body, sleep, until, check, launch, editor, row, saved, finish } = await setup('조합 소설');
const ids = await seed(projectDir, [['가', ''], ['나', ''], ['인용', ''], ['링크', ''], ['각주', ''], ['지우', '열아홉 살'], ['바꾸기', ''], ['서식', ''], ['되돌리기', ''], ['메뉴', ''], ['밑줄', '']]);
const { app, page } = await launch();
await openSeed(app, page, projectDir);
const cdp = await page.context().newCDPSession(page);
const k = page.keyboard;
/** 조합 중인 글자를 화면에 둔다 (확정하지 않음) */
const compose = async (...steps) => {
  for (const text of steps) await cdp.send('Input.imeSetComposition', { text, selectionStart: text.length, selectionEnd: text.length });
};
const commit = (text) => cdp.send('Input.insertText', { text });
const menu = (id) => app.evaluate(({ Menu }, id) => Menu.getApplicationMenu().getMenuItemById(id).click(), id);
const open = async (title) => {
  await row(page, title).click();
  await until(async () => (await page.getByLabel('제목', { exact: true }).inputValue()) === title, `${title} 열림`);
  await until(async () => (await editor(page).first().getAttribute('contenteditable')) === 'true', '편집 가능');
  await editor(page).first().click();
};
const tool = (name) => page.getByRole('toolbar', { name: '서식' }).getByRole('button', { name, exact: true });
const text = () => editor(page).first().evaluate((el) => [...el.querySelectorAll('p, h1, h2')].map((p) => p.textContent).join('\n'));
const is = (title, md, what = md) =>
  until(async () => (await body(title)) === md, what).catch(async (e) => {
    throw new Error(`${e.message} / 파일 ${JSON.stringify(await body(title))} / 화면 ${JSON.stringify(await text())} / ${await page.getByTestId('save-status').textContent()}`);
  });

try {
  await check('조합 상태가 만들어지고, 확정하면 한 번만 들어간다', async () => {
    await open('가');
    await compose('ㅎ', '하', '한');
    assert.equal(await text(), '한');
    await commit('한');
    await compose('ㄱ', '그', '글');
    await commit('글');
    await saved(page);
    await is('가', '한글\n');
  });

  await check('H2 인용문 안에서 쓰고 Enter 두 번으로 나온다', async () => {
    await open('인용');
    await tool('인용').click();
    await compose('ㅁ', '마', '말');
    await commit('말');
    await k.press('Enter');
    await k.press('Enter');
    await compose('바', '밖');
    await commit('밖');
    await saved(page);
    await is('인용', '> 말\n\n밖\n');
  });

  await check('H3 찾을 말 칸에서 조합해도 온전하다 / H7 조합 중 찾기를 열어도 글자가 남는다', async () => {
    await open('나');
    await commit('빵집 ');
    await compose('ㅂ', '부', '불');
    await k.press('ControlOrMeta+f');
    const query = page.getByLabel('찾을 말', { exact: true });
    await until(() => query.evaluate((el) => el === document.activeElement), '찾을 말 칸');
    await compose('ㅃ', '빠', '빵');
    await commit('빵');
    assert.equal(await query.inputValue(), '빵');
    await is('나', '빵집 불\n');
    await page.getByRole('button', { name: '찾기 닫기' }).click();
  });

  await check('H7 조합 중 집중 모드로 가도 글자가 남는다 / H6 조합 중 Esc는 집중 모드를 끝내지 않는다', async () => {
    await open('나');
    await k.press(DOC_END);
    await compose('ㅋ', '켜', '켠');
    await k.press('ControlOrMeta+Shift+f');
    await page.locator('.editor-pane.is-focus').waitFor();
    await commit('켠');
    await compose('ㄱ', '고');
    // 입력기가 Esc를 쓰는 동안의 keydown
    await page.evaluate(() => window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', isComposing: true, bubbles: true })));
    await sleep(150);
    assert.equal(await page.locator('.editor-pane.is-focus').count(), 1);
    await commit('곳');
    await k.press('Escape');
    await until(async () => !(await page.locator('.editor-pane.is-focus').count()), '집중 모드 끝');
    await is('나', '빵집 불켠곳\n');
  });

  await check('H4 조합 중에 모두 바꾸기: 마지막 글자까지 남고 바뀐다', async () => {
    await open('바꾸기');
    await commit('메세지 하나, 메세지 ');
    await k.press('ControlOrMeta+f');
    await page.getByLabel('찾을 말', { exact: true }).fill('메세지');
    await page.getByLabel('바꿀 말', { exact: true }).fill('메시지');
    await until(async () => (await page.getByTestId('search-summary').textContent()).includes('2곳'), '2곳');
    await editor(page).click();
    await k.press(DOC_END);
    await compose('ㄷ', '두', '둘');
    await page.getByRole('button', { name: '모두 바꾸기' }).click();
    await page.getByRole('button', { name: /한 번 더 누르면/ }).click();
    await is('바꾸기', '메시지 하나, 메시지 둘\n');
    assert.equal(await text(), '메시지 하나, 메시지 둘');
    await page.getByRole('button', { name: '찾기 닫기' }).click();
  });

  await check('H5 시놉시스·키워드·라벨 이름에서 조합하고 칸을 벗어나면 저장된다', async () => {
    await open('가');
    await page.getByRole('textbox', { name: '시놉시스' }).click();
    await compose('ㅅ', '새', '샙');
    await compose('새벽');
    await page.getByRole('textbox', { name: '키워드' }).click();
    await compose('ㅃ', '빵');
    await page.getByRole('button', { name: '라벨 고치기' }).click();
    await page.getByRole('button', { name: '라벨 더하기' }).click();
    const name = page.getByRole('textbox', { name: '라벨 이름' });
    await name.fill('');
    await compose('ㅎ', '해', '해수');
    await k.press('Tab');
    await k.press('Escape');
    await until(async () => {
      const d = await readJson();
      return d.docs[ids['가']].synopsis === '새벽' && d.docs[ids['가']].keywords.join() === '빵' && d.labels[0]?.name === '해수';
    }, '셋 다 저장');
  });

  await check('H8·H9 문서 링크 뒤에 이어 치면 링크가 아니고, 가운데를 고치면 링크가 이어진다', async () => {
    await open('링크');
    await commit('지우');
    await k.press('Shift+ArrowLeft');
    await k.press('Shift+ArrowLeft');
    await page.getByRole('button', { name: '문서 링크' }).click();
    await page.getByLabel('이어 둘 문서').first().click();
    await page.getByRole('option', { name: /^지우/ }).click();
    await until(() => editor(page).evaluate((el) => el === document.activeElement), '원고로 돌아옴');
    await compose('ㄴ', '느', '는');
    await commit('는');
    await is('링크', `[지우](doc:${ids['지우']})는\n`);
    await k.press('ArrowLeft');
    await k.press('ArrowLeft');
    await compose('ㅎ', '혜');
    await commit('혜');
    await is('링크', `[지혜우](doc:${ids['지우']})는\n`);
  });

  await check('H10 조합 중 나란히·자리 바꾸기·복사를 눌러도 글자가 남는다', async () => {
    await open('서식');
    await compose('ㄱ', '강');
    await page.getByRole('button', { name: '나란히' }).click();
    await is('서식', '강\n');
    await editor(page).first().click();
    await k.press(DOC_END);
    await compose('ㅁ', '물');
    await page.getByRole('button', { name: '연재처용 복사' }).click();
    await k.press('Escape');
    await is('서식', '강물\n');
    await page.getByRole('combobox', { name: '옆에 볼 문서' }).or(page.locator('.side-head button').first()).first().click();
    await page.getByRole('option', { name: /^지우/ }).click();
    await editor(page).first().click();
    await k.press(DOC_END);
    await compose('ㅇ', '이');
    await page.getByRole('button', { name: '자리 바꾸기' }).click();
    await until(async () => (await page.getByLabel('제목', { exact: true }).inputValue()) === '지우', '자리 바뀜');
    await is('서식', '강물이\n');
    await page.getByRole('button', { name: '옆 문서 닫기' }).click();
  });

  await check('H11 조합 중 큰 제목·인용·장면 구분을 눌러도 글자가 한 번만 들어간다', async () => {
    for (const [name, md] of [['큰 제목', '# 달\n'], ['인용', '> 달\n'], ['장면 구분', null]]) {
      await open('되돌리기');
      await k.press('ControlOrMeta+a');
      await k.press('Backspace');
      await tool('본문').click();
      await compose('ㄷ', '다', '달');
      await tool(name).click();
      await sleep(200);
      if (md) await is('되돌리기', md);
      else await until(async () => ((await body('되돌리기')).match(/달/g) ?? []).length === 1, '달 한 번');
      if (name === '인용') await tool('인용').click();
    }
  });

  await check('M3 조합 중 메뉴 단축키: 서식·실행 취소·새 문서·화면 바꾸기', async () => {
    await open('메뉴');
    await commit('밤 ');
    await compose('ㅂ', '비');
    await menu('bold');
    await sleep(250);
    await commit('굵');
    await until(async () => (await text()) === '밤 비굵', '글자 그대로');
    await compose('ㄴ', '눈');
    await menu('cards');
    await page.locator('.board-cards').waitFor();
    await is('메뉴', '밤 비**굵눈**\n');
    await menu('write');
    await editor(page).click();
    await k.press(DOC_END);
    await compose('ㄱ', '길');
    await menu('new-doc');
    await page.locator('.binder-rename').fill('새로 만든 문서');
    await k.press('Enter');
    assert.equal(((await body('메뉴')).match(/길/g) ?? []).length, 1);
    await open('메뉴');
    await k.press(DOC_END);
    const before = await text();
    await compose('ㄲ', '끝');
    await menu('undo');
    await sleep(300);
    const after = await text();
    assert.ok([before, `${before}끝`].includes(after), `실행 취소 뒤: ${after}`);
  });

  await check('N1·N2 각주 바로 앞뒤와 각주 창에서 조합한다', async () => {
    await open('각주');
    await commit('빵');
    await tool('각주').click();
    const note = page.getByRole('dialog').getByRole('textbox').first();
    await until(() => note.evaluate((el) => el === document.activeElement), '각주 칸');
    await compose('ㅈ', '주', '주석');
    await commit('주석');
    await page.getByRole('dialog').getByRole('button', { name: '닫기', exact: true }).last().click();
    await compose('ㅇ', '이');
    await commit('이');
    await is('각주', '빵^[주석]이\n');
    await k.press('ArrowLeft');
    await k.press('ArrowLeft');
    await compose('ㅈ', '집');
    await commit('집');
    await is('각주', '빵집^[주석]이\n');
    await k.press('ArrowRight');
    await k.press('Backspace');
    await is('각주', '빵집이\n', '각주만 지움');
  });

  await check('N1 각주·줄바꿈·굵은 글 둘레 여덟 자리에서 조합해도 겹치거나 각주가 사라지지 않는다', async () => {
    const note = async () => {
      await tool('각주').click();
      await page.getByRole('dialog').getByRole('textbox').first().waitFor();
      await commit('주');
      await page.getByRole('dialog').getByRole('button', { name: '닫기', exact: true }).last().click();
      await sleep(100);
    };
    const cases = [
      ['빵*한글', async () => { await commit('빵'); await note(); }],
      ['*한글', note],
      ['한글*', async () => { await note(); await k.press('ArrowLeft'); }],
      ['빵*한글*', async () => { await commit('빵'); await note(); await note(); await k.press('ArrowLeft'); }],
      ['빵*한글집', async () => { await commit('빵'); await note(); await commit('집'); await k.press('ArrowLeft'); }],
      ['빵한글*', async () => { await commit('빵'); await note(); await k.press('ArrowLeft'); }],
      ['빵/한글', async () => { await commit('빵'); await k.press('Shift+Enter'); }],
      ['빵한글', async () => { await k.press('ControlOrMeta+b'); await commit('빵'); await k.press('ControlOrMeta+b'); }],
    ];
    await open('각주');
    for (const [want, put] of cases) {
      await editor(page).click();
      await k.press('ControlOrMeta+a');
      await k.press('Backspace');
      await tool('본문').click();
      await put();
      await compose('ㅎ', '하', '한');
      await commit('한');
      await compose('ㄱ', '그');
      await commit('글');
      const got = await editor(page).evaluate((el) => el.editor.getJSON().content[0].content.map((n) => n.text ?? (n.type === 'note' ? '*' : '/')).join(''));
      assert.equal(got, want);
    }
  });

  await check('각주를 복사하면 폭 없는 글자가 섞이지 않는다', async () => {
    await open('각주');
    await k.press(DOC_END);
    await tool('각주').click();
    await page.getByRole('dialog').getByRole('textbox').first().waitFor();
    await commit('복사할 주');
    await page.getByRole('dialog').getByRole('button', { name: '닫기', exact: true }).last().click();
    await k.press('ControlOrMeta+a');
    // 사용자의 클립보드를 건드리지 않게 이벤트만 보낸다
    const html = await editor(page).evaluate((el) => {
      const e = new ClipboardEvent('copy', { clipboardData: new DataTransfer(), bubbles: true, cancelable: true });
      el.dispatchEvent(e);
      return e.clipboardData.getData('text/html');
    });
    assert.ok(html.includes('data-note') && !html.includes('\u200b'), html);
    assert.ok(!(await body('각주')).includes('\u200b'));
  });

  await check('G1 맞춤법 밑줄이 그어진 말의 뒤와 가운데에서 조합해도 온전하고, 조합 중에는 밑줄을 다시 그리지 않는다', async () => {
    const underlined = () => page.evaluate(() => [...(CSS.highlights.get('misspelled') ?? [])].map(String).join());
    await open('밑줄');
    await commit('이제 됬다 그리고 끝');
    await until(async () => (await underlined()) === '됬다', '밑줄');
    // 밑줄 그어진 말 바로 뒤
    await k.press('Home');
    for (let i = 0; i < 5; i++) await k.press('ArrowRight');
    await compose('ㄱ', '고');
    await page.evaluate(() => {
      window.draws = 0;
      const set = CSS.highlights.set.bind(CSS.highlights);
      CSS.highlights.set = (...a) => (window.draws++, set(...a));
    });
    await sleep(1000); // 다시 그리는 간격(0.4초)을 넘겨 조합 상태로 둔다
    assert.equal(await page.evaluate(() => window.draws), 0);
    assert.equal(await text(), '이제 됬다고 그리고 끝');
    await commit('고');
    await k.press('End');
    await until(async () => (await underlined()) === '됬다고', '뒤에 붙인 말의 밑줄');
    // 밑줄 그어진 말 가운데
    await k.press('Home');
    for (let i = 0; i < 4; i++) await k.press('ArrowRight');
    await compose('ㅇ', '었', '었');
    await sleep(1000);
    await commit('었');
    await compose('ㄴ', '느', '는');
    await commit('는');
    await saved(page);
    await is('밑줄', '이제 됬었는다고 그리고 끝\n');
  });

  await check('G1 밑줄을 켠 채 틀린 말을 섞어 길게 조합해도 빠지거나 겹치지 않는다', async () => {
    await open('밑줄');
    await k.press('ControlOrMeta+a');
    await k.press('Backspace');
    const words = ['메세지가', '됬다', '창문을', '열었다', '않된다', '그리고', '몇일', '동안'];
    let want = '';
    for (let i = 0; i < 400; i++) {
      const w = words[i % words.length];
      for (const c of w) {
        await compose(c);
        await commit(c);
      }
      await commit(' ');
      want += `${w} `;
      if (i % 40 === 39) await sleep(500); // 가끔 쉬어 밑줄이 그려지게 한다
    }
    const got = await text();
    const at = [...want].findIndex((c, i) => c !== got[i]);
    assert.ok(got === want, `${at}번째부터 다름 (길이 ${got.length}/${want.length}): ${JSON.stringify(got.slice(Math.max(0, at - 15), at + 15))} / ${JSON.stringify(want.slice(Math.max(0, at - 15), at + 15))}`);
    assert.ok(await page.evaluate(() => CSS.highlights.get('misspelled').size > 50));
    await saved(page);
    await is('밑줄', `${want.trim()}&#32;\n`); // 글 끝의 띄어쓰기는 이렇게 저장된다
  });

  await check('조합 중에 창을 닫아도 마지막 글자가 저장된다', async () => {
    await open('나');
    await k.press(DOC_END);
    await compose('ㄲ', '끝');
    const closed = page.waitForEvent('close');
    await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].close());
    await closed;
    await is('나', '빵집 불켠곳끝\n');
  });
} finally {
  await finish(app);
}
