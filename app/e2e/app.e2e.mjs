// 맥에서 실제 앱을 띄워 조작하는 종단 테스트 (Playwright + Electron)
// 실행: npm run e2e   (스크린샷은 E2E_SHOTS 폴더, 없으면 임시 폴더)
// 한글은 insertText로 넣는다: 실제 입력기의 조합 과정은 흉내 낼 수 없으므로 조합 검증은 사람이 따로 한다.
import assert from 'node:assert/strict';
import { readFile, readdir, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { setup } from './harness.mjs';

const { userData, projectDir, readJson, idOf, body, sleep, until, check, launch, shot, editor, row, saved, finish } = await setup('E2E 소설');
let { app, page } = await launch();
try {
  await check('시작 화면이 뜬다', async () => {
    await page.getByText('시작하기').waitFor();
    await shot(page, 'welcome');
  });

  await check('새 프로젝트 만들기 → 작업 창, 첫 문서가 열린다', async () => {
    await page.getByLabel('새 프로젝트 이름').fill('E2E 소설');
    await page.getByRole('combobox', { name: '템플릿' }).click();
    await page.getByRole('option', { name: '빈 프로젝트' }).click();
    await page.getByRole('button', { name: '새 프로젝트 만들기' }).click();
    await row(page, '제목 없음').waitFor();
    await until(async () => (await editor(page).getAttribute('contenteditable')) === 'true', '에디터 편집 가능');
    assert.ok((await readdir(projectDir)).includes('project.json'));
  });

  await check('바인더에서 두 번 눌러 이름 바꾸기', async () => {
    await row(page, '제목 없음').dblclick();
    await page.locator('.binder-rename').fill('1장 잉크 냄새');
    await page.locator('.binder-rename').press('Enter');
    await row(page, '1장 잉크 냄새').waitFor();
    await until(async () => (await readJson()).docs[await idOf('1장 잉크 냄새')], 'project.json에 새 이름');
  });

  await check('글쓰기 → 1초 뒤 자동 저장, 서식이 마크다운으로', async () => {
    await editor(page).click();
    await page.keyboard.press('ControlOrMeta+a');
    await page.keyboard.press('Backspace');
    await page.getByRole('button', { name: '큰 제목' }).click();
    await page.keyboard.insertText('1장 잉크 냄새');
    await page.keyboard.press('Enter');
    await page.keyboard.insertText('그날 아침 ');
    await page.keyboard.press('ControlOrMeta+b');
    await page.keyboard.insertText('빵집');
    await page.keyboard.press('ControlOrMeta+b');
    await page.keyboard.insertText(' 앞을 지나던 그는 닭이 앉았다가 읽었습니다.');
    await page.keyboard.press('Enter');
    await page.keyboard.press('Enter');
    await page.keyboard.insertText('  앞에 공백 둘 & <b>태그</b> # 제목아님');
    await saved(page);
    const md = await body('1장 잉크 냄새');
    assert.equal(md, '# 1장 잉크 냄새\n\n그날 아침 **빵집** 앞을 지나던 그는 닭이 앉았다가 읽었습니다.\n\n \n\n&#32;&#32;앞에 공백 둘 \\& <b>태그</b> # 제목아님\n');
    await shot(page, 'writing');
  });

  await check('폴더·문서 추가, 새 문서는 고른 문서 바로 뒤', async () => {
    await page.getByRole('button', { name: '새 폴더', exact: true }).click();
    await page.locator('.binder-rename').fill('1부 빵집');
    await page.locator('.binder-rename').press('Enter');
    await row(page, '1부 빵집').waitFor();
    await page.getByRole('button', { name: '새 문서', exact: true }).click(); // 폴더를 골랐으니 폴더 안에
    await page.locator('.binder-rename').fill('2장 원고 뭉치');
    await page.locator('.binder-rename').press('Enter');
    await row(page, '2장 원고 뭉치').waitFor();
    await until(async () => {
      const d = await readJson();
      const part = d.binder.body.find((n) => d.docs[n.id].title === '1부 빵집');
      return part && part.children.length === 1 && d.docs[part.children[0].id].title === '2장 원고 뭉치';
    }, '1부 안에 2장');
  });

  await check('문서를 오가도 글이 그대로', async () => {
    await editor(page).click();
    await page.keyboard.insertText('오래된 원고 뭉치가 가방 안에서 바스락거렸다.');
    await row(page, '1장 잉크 냄새').click(); // 넘어가기 전에 저장된다
    await until(async () => (await editor(page).textContent()).includes('빵집'), '1장 내용');
    assert.equal(await body('2장 원고 뭉치'), '오래된 원고 뭉치가 가방 안에서 바스락거렸다.\n');
    await row(page, '2장 원고 뭉치').click();
    await until(async () => (await editor(page).textContent()).includes('바스락'), '2장 내용');
  });

  await check('끌어다 놓기: 1장을 1부 폴더 안으로', async () => {
    await row(page, '1장 잉크 냄새').dragTo(row(page, '1부 빵집'));
    await until(async () => {
      const d = await readJson();
      const part = d.binder.body.find((n) => d.docs[n.id].title === '1부 빵집');
      return part?.children.some((c) => d.docs[c.id].title === '1장 잉크 냄새');
    }, '1장이 1부 안으로');
  });

  await check('끌어다 놓기: 1장을 2장 위로 (순서 바꾸기)', async () => {
    const target = row(page, '2장 원고 뭉치');
    const box = await target.boundingBox();
    await row(page, '1장 잉크 냄새').dragTo(target, { targetPosition: { x: 10, y: 2 } });
    await until(async () => {
      const d = await readJson();
      const part = d.binder.body.find((n) => d.docs[n.id].title === '1부 빵집');
      return part?.children.map((c) => d.docs[c.id].title).join('|') === '1장 잉크 냄새|2장 원고 뭉치';
    }, `1장이 2장 위로 (행 높이 ${box?.height})`);
    await shot(page, 'binder-dnd');
  });

  await check('인스펙터: 시놉시스 저장', async () => {
    await row(page, '1장 잉크 냄새').click();
    await until(async () => (await page.getByLabel('제목', { exact: true }).inputValue()) === '1장 잉크 냄새', '인스펙터가 1장으로');
    await page.getByLabel('시놉시스').fill('빵집 앞에서 원고를 떠올린다');
    await page.getByLabel('메모').click(); // 시놉시스 칸을 벗어나면 저장
    await until(async () => (await readJson()).docs[await idOf('1장 잉크 냄새')].synopsis === '빵집 앞에서 원고를 떠올린다', '시놉시스 저장');
  });

  await check('스냅샷 찍기 → 고치기 → 되돌리기, 되돌리기 전 글도 스냅샷으로', async () => {
    await page.getByRole('tab', { name: '스냅샷' }).click();
    await page.getByLabel('스냅샷 이름').fill('초고');
    await page.getByRole('button', { name: '지금 글을 스냅샷으로' }).click();
    await page.getByText('초고', { exact: true }).waitFor();
    await editor(page).click();
    await page.keyboard.press('ControlOrMeta+a');
    await page.keyboard.insertText('망친 글');
    await saved(page);
    const restore = page.getByRole('button', { name: '되돌리기' }).last();
    await restore.click();
    await page.getByRole('button', { name: '정말 되돌리기' }).click();
    await until(async () => (await editor(page).textContent()).includes('빵집'), '되돌린 글이 에디터에');
    assert.match(await body('1장 잉크 냄새'), /\*\*빵집\*\*/);
    await page.getByText(/^되돌리기 전/).waitFor();
    await shot(page, 'snapshots');
  });

  await check('앱 밖에서 바뀌면(저장 안 한 글 없음) 바뀐 글을 그대로 불러온다', async () => {
    const id = await idOf('1장 잉크 냄새');
    await writeFile(path.join(projectDir, 'docs', `${id}.md`), '다른 기기에서 고친 글\n');
    await until(async () => (await editor(page).textContent()).includes('다른 기기에서 고친 글'), '에디터에 바뀐 글');
  });

  await check('[리뷰 H1] 바뀐 글을 읽는 동안 또 바뀌어도 마지막 글을 보여 준다 (옛 글이 새 글을 덮지 않게)', async () => {
    const file = path.join(projectDir, 'docs', `${await idOf('1장 잉크 냄새')}.md`);
    const original = await readFile(file, 'utf8');
    // 본문 읽기 응답을 1초 늦춘다
    await app.evaluate(({ ipcMain }) => {
      const real = ipcMain._invokeHandlers.get('doc:read');
      globalThis.__read = real;
      ipcMain._invokeHandlers.set('doc:read', async (...a) => {
        const r = await real(...a);
        await new Promise((f) => setTimeout(f, 1000));
        return r;
      });
    });
    await writeFile(file, '바깥 글 하나\n');
    await sleep(700);
    await writeFile(file, '바깥 글 둘\n');
    await sleep(2500);
    await app.evaluate(({ ipcMain }) => ipcMain._invokeHandlers.set('doc:read', globalThis.__read));
    assert.equal(await editor(page).textContent(), '바깥 글 둘');
    await writeFile(file, original);
    await until(async () => (await editor(page).textContent()) !== '바깥 글 둘', '원래 글로');
  });

  await check('충돌: 쓰는 중에 밖에서 바뀌면 덮어쓰지 않고 묻는다 → 내 글로 덮기', async () => {
    const id = await idOf('1장 잉크 냄새');
    await editor(page).click();
    await page.keyboard.press('End');
    await page.keyboard.insertText(' 내가 이어 쓴 글');
    await writeFile(path.join(projectDir, 'docs', `${id}.md`), '또 다른 기기의 글\n');
    await page.getByText('이 문서가 다른 곳에서 바뀌었습니다').waitFor({ timeout: 8000 });
    assert.equal(await body('1장 잉크 냄새'), '또 다른 기기의 글\n'); // 덮어쓰지 않았다
    await shot(page, 'conflict');
    await page.getByRole('button', { name: '내 글로 덮기' }).click();
    await until(async () => (await body('1장 잉크 냄새')).includes('내가 이어 쓴 글'), '내 글로 저장');
  });

  await check('충돌: 바뀐 글 불러오기를 고르면 내 글은 스냅샷으로 남는다', async () => {
    const id = await idOf('1장 잉크 냄새');
    await editor(page).click();
    await page.keyboard.press('End');
    await page.keyboard.insertText(' 버려질 뻔한 글');
    await writeFile(path.join(projectDir, 'docs', `${id}.md`), '세 번째 기기의 글\n');
    await page.getByText('이 문서가 다른 곳에서 바뀌었습니다').waitFor({ timeout: 8000 });
    await page.getByRole('button', { name: '바뀐 글 불러오기' }).click();
    await until(async () => (await editor(page).textContent()).includes('세 번째 기기의 글'), '바뀐 글');
    await page.getByText('충돌 때 화면에 있던 글').first().waitFor();
    const index = JSON.parse(await readFile(path.join(projectDir, 'snapshots', id, 'index.json'), 'utf8'));
    const snap = await readFile(path.join(projectDir, 'snapshots', id, `${index[0].id}.md`), 'utf8');
    assert.match(snap, /버려질 뻔한 글/);
  });

  await check('[리뷰 H3] 문서를 열기만 하고 아무것도 안 쓰면 파일이 그대로', async () => {
    const id = await idOf('2장 원고 뭉치');
    const file = path.join(projectDir, 'docs', `${id}.md`);
    // 앱이 쓰는 모양과 다른 마크다운(빈 줄 여러 개, _기울임_): 저장되면 바이트가 바뀐다
    const odd = '_기울임_ 문단\n\n\n\n둘째 문단\n';
    await row(page, '1장 잉크 냄새').click();
    await writeFile(file, odd);
    await row(page, '2장 원고 뭉치').click();
    await until(async () => (await editor(page).textContent()).includes('둘째 문단'), '2장 열림');
    await sleep(2500);
    assert.equal(await readFile(file, 'utf8'), odd);
  });

  await check('[리뷰 H2] 다른 문서로 옮긴 뒤 Cmd+Z를 눌러도 이전 문서 글이 섞이지 않는다', async () => {
    await row(page, '1장 잉크 냄새').click();
    await until(async () => (await editor(page).textContent()).includes('세 번째 기기의 글'), '1장 열림');
    await editor(page).click();
    await page.keyboard.press('End');
    await page.keyboard.insertText(' 1장에 더한 글');
    await row(page, '2장 원고 뭉치').click();
    await until(async () => (await editor(page).textContent()).includes('둘째 문단'), '2장 열림');
    await editor(page).click();
    for (let i = 0; i < 5; i++) await page.keyboard.press('ControlOrMeta+z');
    await sleep(1500);
    assert.ok((await editor(page).textContent()).includes('둘째 문단'));
    assert.ok(!(await editor(page).textContent()).includes('1장에 더한 글'));
    assert.equal(await body('2장 원고 뭉치'), '_기울임_ 문단\n\n\n\n둘째 문단\n');
    assert.match(await body('1장 잉크 냄새'), /1장에 더한 글/);
  });

  await check('[리뷰 H1] 충돌을 풀지 않고 창을 닫으려 하면 묻고, 돌아가기를 고르면 안 닫힌다', async () => {
    await row(page, '1장 잉크 냄새').click();
    await until(async () => (await editor(page).textContent()).includes('1장에 더한 글'), '1장 열림');
    const id = await idOf('1장 잉크 냄새');
    await editor(page).click();
    await page.keyboard.press('End');
    await page.keyboard.insertText(' 닫기 전 충돌 글');
    await writeFile(path.join(projectDir, 'docs', `${id}.md`), '네 번째 기기의 글\n');
    await page.getByText('이 문서가 다른 곳에서 바뀌었습니다').waitFor({ timeout: 8000 });
    await app.evaluate(({ dialog, BrowserWindow }) => {
      globalThis.__asked = 0;
      dialog.showMessageBox = async () => {
        globalThis.__asked++;
        return { response: 0, checkboxChecked: false }; // 돌아가기
      };
      BrowserWindow.getAllWindows()[0].close();
    });
    await until(async () => (await app.evaluate(() => globalThis.__asked)) === 1, '확인 창');
    await sleep(500);
    assert.equal(await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().length), 1);
    await page.getByRole('button', { name: '내 글로 덮기' }).click();
    await until(async () => (await body('1장 잉크 냄새')).includes('닫기 전 충돌 글'), '내 글 저장');
  });

  await check('[리뷰 H7] 쓰자마자 열린 문서를 휴지통으로 끌어다 놓아도 글이 저장된다', async () => {
    await editor(page).click();
    await page.keyboard.press('End');
    await page.keyboard.insertText(' 버리기 직전 글');
    await row(page, '1장 잉크 냄새').dragTo(page.locator('.binder-section[data-section="trash"]'));
    await until(async () => (await readJson()).binder.trash.length === 1, '휴지통으로');
    assert.match(await body('1장 잉크 냄새'), /버리기 직전 글/);
    await page.getByRole('button', { name: '되돌리기' }).first().click(); // 열린 문서는 그대로 선택돼 있다
    await until(async () => (await readJson()).binder.trash.length === 0, '되돌림');
  });

  await check('휴지통으로 → 읽기 전용 → 되돌리기', async () => {
    await row(page, '2장 원고 뭉치').click();
    await page.getByRole('button', { name: '휴지통으로' }).click();
    await until(async () => (await readJson()).binder.trash.length === 1, '휴지통에 1개');
    await page.getByText('휴지통에 있는 문서입니다').waitFor();
    assert.equal(await editor(page).getAttribute('contenteditable'), 'false');
    await page.getByRole('button', { name: '되돌리기' }).first().click();
    await until(async () => (await readJson()).binder.trash.length === 0, '휴지통 비어 있음');
  });

  await check('휴지통 비우기(두 번 눌러야) → 본문 파일까지 지움, 지우기 전 백업', async () => {
    await page.getByRole('button', { name: '새 문서', exact: true }).click();
    await page.locator('.binder-rename').fill('지울 문서');
    await page.locator('.binder-rename').press('Enter');
    await row(page, '지울 문서').click();
    const id = await idOf('지울 문서');
    await page.getByRole('button', { name: '휴지통으로' }).click();
    await page.getByRole('button', { name: '휴지통 비우기' }).click();
    await page.getByRole('button', { name: '한 번 더 누르면 아주 지웁니다' }).click();
    await until(async () => !(await readdir(path.join(projectDir, 'docs'))).includes(`${id}.md`), '본문 파일 지움');
    const data = await readJson();
    const backups = await readdir(path.join(userData, 'backups', data.id));
    assert.ok(backups.length >= 1, '백업 zip');
  });

  await check('문서를 연 직후: 맨 위부터 보이고, 바로 누른 시놉시스 칸의 커서를 뺏지 않는다', async () => {
    await page.getByRole('tab', { name: '정보' }).click();
    for (const t of ['긴 문서 가', '긴 문서 나']) {
      await page.getByRole('button', { name: '새 문서', exact: true }).click();
      await page.locator('.binder-rename').fill(t);
      await page.locator('.binder-rename').press('Enter');
      await until(async () => (await page.getByLabel('제목', { exact: true }).inputValue()) === t, '새 문서 열림');
      await editor(page).click();
      for (let i = 0; i < 40; i++) {
        await page.keyboard.insertText(`${i}번째 줄`);
        await page.keyboard.press('Enter');
      }
      await saved(page);
    }
    const top = () => page.locator('.editor-scroll').evaluate((el) => el.scrollTop);
    assert.ok((await top()) > 100, '아래로 스크롤돼 있어야 한다');
    // 포커스를 다음 프레임으로 미루는 코드가 있으면 드러나게 프레임을 늦춘다
    await page.evaluate(() => {
      const raf = window.requestAnimationFrame.bind(window);
      window.__raf = window.requestAnimationFrame;
      window.requestAnimationFrame = (f) => setTimeout(() => raf(f), 300);
    });
    await row(page, '긴 문서 가').click();
    await until(async () => (await editor(page).evaluate((el) => document.activeElement === el)) && (await top()) === 0, '맨 위에서 커서');
    await row(page, '긴 문서 나').click();
    await until(async () => (await page.getByLabel('제목', { exact: true }).inputValue()) === '긴 문서 나', '긴 문서 나로');
    await page.getByLabel('시놉시스').click();
    await sleep(700);
    assert.ok(await page.getByLabel('시놉시스').evaluate((el) => document.activeElement === el), '시놉시스 칸에 커서가 남아야 한다');
    await page.evaluate(() => (window.requestAnimationFrame = window.__raf));
  });

  await check('원고지 매수: 쓰는 대로 이 문서·전체가 바뀌고, 휴지통·자료는 전체에서 빠진다', async () => {
    const total = async () => Number((await page.getByTestId('total').textContent()).match(/([\d,.]+)매/)[1].replace(/,/g, ''));
    const near = (a, b) => Math.abs(a - b) < 0.01;
    const before = await total();
    assert.ok(before > 0);
    await page.getByRole('button', { name: '새 문서', exact: true }).click();
    await page.locator('.binder-rename').fill('매수 문서');
    await page.locator('.binder-rename').press('Enter');
    await until(async () => (await page.getByLabel('제목', { exact: true }).inputValue()) === '매수 문서', '새 문서 열림');
    await editor(page).click();
    await page.keyboard.insertText('가'.repeat(40)); // 첫 칸 비움 → 3줄
    await until(async () => (await page.getByTestId('counts').textContent()).startsWith('원고지 0.3매 · 공백 포함 40자'), '이 문서 0.3매');
    await until(async () => near(await total(), before + 0.3), '전체에 더해짐');
    await row(page, '1장 잉크 냄새').click();
    await until(async () => (await page.getByLabel('제목', { exact: true }).inputValue()) === '1장 잉크 냄새', '1장으로');
    await until(async () => near(await total(), before + 0.3), '다른 문서로 옮겨도 그대로');
    await row(page, '매수 문서').dragTo(page.locator('.binder-section[data-section="research"]'));
    await until(async () => near(await total(), before), '자료로 옮기면 빠짐');
    await row(page, '매수 문서').click();
    await page.getByRole('button', { name: '휴지통으로' }).click();
    await until(async () => near(await total(), before), '휴지통도 빠짐');
  });

  await check('전체 매수: 열어 본 적 없는 문서가 밖에서 바뀌거나 되돌아오거나 사라져도 맞게 다시 센다', async () => {
    const text = () => page.getByTestId('total').textContent();
    const total = async () => Number((await text()).match(/([\d,.]+)매/)[1].replace(/,/g, ''));
    const near = (a, b) => Math.abs(a - b) < 0.01;
    // 앱을 다시 켜서 1장 말고는 열어 본 적 없는 상태로 만든다
    await app.close();
    ({ app, page } = await launch());
    await page.getByText('E2E 소설', { exact: true }).click();
    await row(page, '1장 잉크 냄새').waitFor();
    await page.getByTestId('total').waitFor();
    const file = path.join(projectDir, 'docs', `${await idOf('긴 문서 가')}.md`);
    const original = await readFile(file, 'utf8');
    const before = await total();
    await writeFile(file, `${original.trimEnd()}\n\n${'가'.repeat(40)}\n`);
    await until(async () => near(await total(), before + 0.3), '밖에서 더한 3줄');
    await writeFile(file, original);
    await until(async () => near(await total(), before), '원래대로');
    await rm(file);
    await until(async () => (await text()).includes('못 읽은 문서 1개'), '사라진 문서는 빠짐');
    await row(page, '긴 문서 가').click();
    await page.getByText('문서를 열 수 없습니다').waitFor();
    assert.match(await text(), /못 읽은 문서 1개/);
    await row(page, '1장 잉크 냄새').click();
    await writeFile(file, original);
    await until(async () => near(await total(), before) && !(await text()).includes('못 읽은'), '돌아오면 다시 셈');
  });

  await check('목표 분량: 문서·전체 목표를 매·자로 정하면 진행률이 보이고 project.json에 저장된다', async () => {
    await row(page, '긴 문서 가').click();
    await until(async () => (await page.getByLabel('제목', { exact: true }).inputValue()) === '긴 문서 가', '긴 문서 가 열림');
    const meta = async () => (await readJson()).docs[await idOf('긴 문서 가')].target;
    const same = async (get, want) => JSON.stringify(await get()) === JSON.stringify(want);
    const field = page.getByLabel('목표 분량', { exact: true });
    // 빈 프로젝트는 글자 수부터 보인다
    await page.getByRole('radiogroup', { name: '목표 분량 단위', exact: true }).getByRole('radio', { name: '매' }).click();
    await field.fill('8');
    await field.press('Enter');
    await until(() => same(meta, { value: 8, unit: 'pages' }), '8매 저장');
    await until(async () => (await page.getByTestId('이 문서 진행률').textContent()) === '50% / 8매', '40줄 = 4매 = 50%');
    await page.getByRole('radiogroup', { name: '목표 분량 단위', exact: true }).getByRole('radio', { name: '자' }).click();
    await until(() => same(meta, { value: 8, unit: 'chars' }), '단위를 자로');
    // 전체 목표: Enter 없이 팝오버 바깥을 눌러 닫아도 저장된다
    await page.getByRole('button', { name: '전체 목표', exact: true }).click();
    await page.getByRole('radiogroup', { name: '전체 목표 분량 단위' }).getByRole('radio', { name: '매' }).click();
    await page.getByLabel('전체 목표 분량', { exact: true }).fill('1000');
    await sleep(300); // 팝오버가 다 나타난 뒤 찍는다
    await shot(page, 'target');
    await editor(page).click();
    await until(() => same(async () => (await readJson()).target, { value: 1000, unit: 'pages' }), '전체 1000매 저장');
    await until(async () => /^\d+% \/ 1,000매$/.test(await page.getByTestId('전체 진행률').textContent()), '전체 진행률');
    // Enter 없이 바로 단위를 눌러도 친 숫자가 남는다
    await field.fill('20');
    await page.getByRole('radiogroup', { name: '목표 분량 단위', exact: true }).getByRole('radio', { name: '매' }).click();
    await until(() => same(meta, { value: 20, unit: 'pages' }), '20매 저장');
    // 비우면 목표가 없어진다
    await field.fill('');
    await field.press('Enter');
    await until(() => same(meta, null), '목표 없앰');
    await until(async () => (await page.getByTestId('이 문서 진행률').count()) === 0, '진행률 사라짐');
  });

  await check('찾기·바꾸기: 전체에서 찾고, 누르면 그 자리로, 고른 문서만 바꾸고, 스냅샷으로 되돌린다', async () => {
    await row(page, '긴 문서 가').click();
    await until(async () => (await page.getByLabel('제목', { exact: true }).inputValue()) === '긴 문서 가', '긴 문서 가 열림');
    const [beforeA, beforeB] = [await body('긴 문서 가'), await body('긴 문서 나')];
    await editor(page).click();
    await page.keyboard.press('ControlOrMeta+f');
    const query = page.getByLabel('찾을 말', { exact: true });
    assert.ok(await query.evaluate((el) => new Promise((f) => setTimeout(() => f(document.activeElement === el), 100))), '찾을 말 칸에 커서');
    await page.keyboard.insertText('번째 줄');
    const summary = () => page.getByTestId('search-summary').textContent();
    await until(async () => (await summary()) === '문서 2개, 80곳', '두 문서에서 80곳');
    // 다른 문서의 31번째 결과로 간다
    await page.getByRole('region', { name: '긴 문서 나' }).locator('.search-hit').nth(30).click();
    await until(async () => (await page.getByLabel('제목', { exact: true }).inputValue()) === '긴 문서 나', '긴 문서 나로');
    await until(async () => (await page.evaluate(() => getSelection().toString())) === '번째 줄', '찾은 글이 골라짐');
    assert.equal(await page.evaluate(() => getSelection().anchorNode.parentElement.closest('p').textContent), '30번째 줄');
    assert.ok((await page.locator('.editor-scroll').evaluate((el) => el.scrollTop)) > 100, '그 자리가 보이게 스크롤');
    // 쓰던 글(저장 전)도 바꾸기에 들어가고, 뺀 문서는 그대로다
    await page.keyboard.press('ArrowRight');
    await page.keyboard.insertText(' 번째 줄');
    await page.getByLabel('바꿀 말', { exact: true }).fill('번 문장');
    await page.getByRole('checkbox', { name: /^긴 문서 가/ }).click();
    await page.getByRole('button', { name: '모두 바꾸기' }).click();
    await shot(page, 'search');
    await page.getByRole('button', { name: '한 번 더 누르면 41곳을 바꿉니다' }).click();
    await until(async () => (await page.getByTestId('replace-result').textContent()).startsWith('문서 1개에서 41곳을 바꿨습니다'), '41곳 바꿈');
    assert.equal(await body('긴 문서 가'), beforeA);
    assert.ok(!(await body('긴 문서 나')).includes('번째 줄'));
    assert.ok((await editor(page).textContent()).startsWith('0번 문장1번 문장'), '열린 문서 화면도 바뀜');
    await until(async () => (await summary()) === '문서 1개, 40곳', '남은 곳 다시 찾음');
    // 바꾼 뒤 이어 써도 충돌 없이 저장된다
    await editor(page).click();
    await page.keyboard.insertText('이어서');
    await saved(page);
    // 스냅샷으로 되돌리기
    await page.getByRole('tab', { name: '스냅샷' }).click();
    const item = page.getByRole('listitem').filter({ hasText: "바꾸기 전 ('번째 줄' → '번 문장')" });
    await item.getByRole('button', { name: '되돌리기' }).click();
    await item.getByRole('button', { name: '정말 되돌리기' }).click();
    await until(async () => (await body('긴 문서 나')) === beforeB.replace('30번째 줄', '30번째 줄 번째 줄'), '바꾸기 전 글로');
    await page.getByRole('tab', { name: '정보' }).click();
    await page.getByRole('button', { name: '찾기 닫기' }).click();
    await row(page, '긴 문서 가').waitFor();
  });

  await check('보기 설정: 들여쓰기·글자 크기·줄간격·글꼴을 바꾸면 화면만 바뀌고 원고 파일은 그대로, 앱 설정에 저장', async () => {
    await row(page, '1장 잉크 냄새').click();
    await until(async () => (await editor(page).textContent()).length > 0, '1장 열림');
    const before = await body('1장 잉크 냄새');
    await page.getByRole('button', { name: '보기', exact: true }).click();
    await page.getByRole('switch', { name: '문단 첫 줄 들여쓰기' }).click();
    const sizeThumb = page.getByRole('slider', { name: '글자 크기' });
    await sizeThumb.focus();
    for (let i = 0; i < 3; i++) await page.keyboard.press('ArrowRight');
    const settingsFile = path.join(userData, 'settings.json');
    await until(async () => {
      const v = JSON.parse(await readFile(settingsFile, 'utf8')).view;
      return v.firstLineIndent === true && v.fontSize === 20;
    }, 'settings.json 저장').catch(async (e) => {
      const v = await readFile(settingsFile, 'utf8').catch(() => '(없음)');
      const ui = await sizeThumb.getAttribute('aria-valuenow');
      throw new Error(`${e.message} / 파일: ${v.replace(/\s+/g, ' ')} / 슬라이더: ${ui}`);
    });
    await until(async () => {
      const style = await page.locator('.editor-scroll').getAttribute('style');
      return /--ms-size: 20px/.test(style) && /--ms-indent: 1em/.test(style);
    }, '화면에 보기 설정 반영');
    assert.equal(await page.locator('.tiptap p').first().evaluate((el) => getComputedStyle(el).textIndent), '20px');
    // 글줄 너비: 글자 크기에 맞춰 늘고, 넓은 창에서 창에 맞출 수 있다
    await page.setViewportSize({ width: 2048, height: 1200 });
    const width = () => editor(page).evaluate((el) => el.clientWidth);
    await until(async () => (await width()) === 50 * 20 + 64, '보통 50자');
    await page.getByRole('radio', { name: '좁게' }).click();
    await until(async () => (await width()) === 36 * 20 + 64, '좁게 36자');
    await page.getByRole('radio', { name: '창에 맞춤' }).click();
    await until(async () => (await width()) > 1300, '창에 맞춤');
    await until(async () => JSON.parse(await readFile(settingsFile, 'utf8')).view.lineWidth === 'full', '너비 저장');
    await page.setViewportSize({ width: 1280, height: 820 });
    // 줄간격
    await page.getByRole('slider', { name: '줄간격' }).focus();
    await page.keyboard.press('ArrowRight');
    await until(async () => JSON.parse(await readFile(settingsFile, 'utf8')).view.lineHeight === 2, '줄간격 2.00 저장');
    // 글꼴: 이 컴퓨터 글꼴 목록에서 검색해 고른다 (검색칸에 마우스로 눌러 입력이 되는지도 본다)
    await page.getByLabel('글꼴').first().click();
    const search = page.locator('input[placeholder^="검색"]').filter({ visible: true });
    await search.click();
    await search.pressSequentially('Times');
    await shot(page, 'view-settings');
    await page.getByRole('option', { name: 'Times New Roman', exact: true }).click();
    await until(async () => JSON.parse(await readFile(settingsFile, 'utf8')).view.fontFamily === 'Times New Roman', '글꼴 저장');
    await until(
      async () => (await page.locator('.tiptap p').first().evaluate((el) => getComputedStyle(el).fontFamily)).startsWith('"Times New Roman"'),
      '원고 문단에 글꼴 적용',
    );
    assert.equal(await page.locator('.tiptap p').first().evaluate((el) => getComputedStyle(el).lineHeight), '40px'); // 20px × 2
    // 기본값으로
    await page.getByRole('button', { name: '기본값으로' }).click();
    await until(async () => JSON.parse(await readFile(settingsFile, 'utf8')).view.fontFamily === null, '기본값으로 저장');
    await page.keyboard.press('Escape');
    assert.equal(await body('1장 잉크 냄새'), before); // 원고는 그대로
  });

  await check('[리뷰 M4] 저장 직후 창을 닫아도 본문·확정 안 한 시놉시스가 저장된다', async () => {
    await row(page, '1장 잉크 냄새').click();
    await page.getByRole('tab', { name: '정보' }).click();
    await until(async () => (await page.getByLabel('제목', { exact: true }).inputValue()) === '1장 잉크 냄새', '인스펙터가 1장으로');
    await page.getByLabel('시놉시스').fill('칸을 벗어나지 않은 시놉시스');
    await editor(page).click();
    await page.keyboard.press('End');
    await page.keyboard.insertText(' 닫기 직전에 쓴 글');
    await page.getByLabel('메모').fill('칸을 벗어나지 않은 메모');
    await page.getByLabel('목표 분량', { exact: true }).fill('77');
    await app.close();
    assert.equal((await readJson()).docs[await idOf('1장 잉크 냄새')].target.value, 77);
    assert.equal((await readJson()).docs[await idOf('1장 잉크 냄새')].notes, '칸을 벗어나지 않은 메모');
    assert.equal((await readJson()).docs[await idOf('1장 잉크 냄새')].synopsis, '칸을 벗어나지 않은 시놉시스');
    assert.match(await body('1장 잉크 냄새'), /닫기 직전에 쓴 글/);
  });

  await check('다시 켜면 최근 목록에서 열리고 글이 그대로, 닫을 때 백업', async () => {
    ({ app, page } = await launch());
    await page.getByText('E2E 소설', { exact: true }).click();
    await row(page, '1장 잉크 냄새').waitFor();
    await until(async () => (await editor(page).textContent()).includes('닫기 직전에 쓴 글'), '글이 그대로');
    const data = await readJson();
    const backups = await readdir(path.join(userData, 'backups', data.id));
    assert.ok(backups.length >= 2, `백업 ${backups.length}개`);
    await shot(page, 'reopened');
  });

  await check('목표를 저장하지 못했으면(프로젝트 정보 충돌) 다른 문서로 넘어가지 않고 친 값이 남는다', async () => {
    const file = path.join(projectDir, 'project.json');
    const original = await readFile(file, 'utf8');
    await writeFile(file, `${original}\n`);
    const field = page.getByLabel('목표 분량', { exact: true });
    await field.fill('88');
    await row(page, '긴 문서 가').click();
    await page.getByText('저장하지 못한 글이 있어').waitFor();
    assert.equal(await page.getByLabel('제목', { exact: true }).inputValue(), '1장 잉크 냄새');
    assert.equal(await field.inputValue(), '88');
    await writeFile(file, original); // 충돌이 풀리면 그대로 저장된다
    await row(page, '긴 문서 가').click();
    await until(async () => (await readJson()).docs[await idOf('1장 잉크 냄새')].target.value === 88, '88 저장');
  });

  await check('[리뷰 H3] 분량이 같은 문서로 옮긴 뒤, 앞 문서가 밖에서 바뀌면 전체 매수에 반영된다', async () => {
    const total = async () => Number((await page.getByTestId('total').textContent()).match(/([\d,.]+)매/)[1].replace(/,/g, ''));
    for (const t of ['빈 문서 가', '빈 문서 나']) {
      await page.getByRole('button', { name: '새 문서', exact: true }).click();
      await page.locator('.binder-rename').fill(t);
      await page.locator('.binder-rename').press('Enter');
      await until(async () => (await page.getByLabel('제목', { exact: true }).inputValue()) === t, '새 문서 열림');
    }
    await sleep(700);
    const before = await total();
    await writeFile(path.join(projectDir, 'docs', `${await idOf('빈 문서 가')}.md`), `${'가'.repeat(40)}\n`);
    await until(async () => Math.abs((await total()) - before - 0.3) < 0.01, '앞 문서의 3줄이 더해짐');
  });
} finally {
  await finish(app);
}
