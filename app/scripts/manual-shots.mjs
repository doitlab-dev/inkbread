// 사용 설명서용 화면 캡처. 설명할 자리에 번호를 붙여 찍는다.
//   npm run build && node scripts/manual-shots.mjs     → docs/homepage/manual/
import { _electron as electron } from 'playwright';
import { mkdir, mkdtemp, readdir, rm, unlink, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { strToU8, zipSync } from 'fflate';
import { makeSample } from './sample-project.mjs';

const appDir = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const out = path.join(appDir, '..', 'docs', 'homepage', 'manual');
const root = await mkdtemp(path.join(os.tmpdir(), 'inkbread-manual-'));
await mkdir(out, { recursive: true });
for (const f of await readdir(out)) if (f.endsWith('.png')) await unlink(path.join(out, f));
const dir = await makeSample(root);

const app = await electron.launch({ args: ['.', '--force-device-scale-factor=2'], cwd: appDir, env: { ...process.env, INKBREAD_USER_DATA: path.join(root, 'user') } });
const page = await app.firstWindow();
page.setDefaultTimeout(4000);
const k = page.keyboard;
const POP = ':popover-open:not(.manual-mark)';
const menu = (id) => app.evaluate(({ Menu }, id) => Menu.getApplicationMenu().getMenuItemById(id).click(), id);
const size = (w, h) => app.evaluate(({ BrowserWindow }, [w, h]) => BrowserWindow.getAllWindows()[0].setContentSize(w, h), [w, h]);
const wait = (ms) => page.waitForTimeout(ms);
const btn = (name) => page.getByRole('button', { name, exact: true }).first();
const openFolder = (d) => app.evaluate(({ dialog }, d) => { dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [d] }); }, d);
const ready = () => page.locator('.tiptap[contenteditable=true]').first().waitFor();
/**
 * marks: 번호를 붙일 자리들. area: 찍을 자리(없으면 창 전체), pad: 그 둘레 여백
 * 번호는 자리의 왼쪽 위 모서리에 붙는다
 */
const failed = [];
const shot = (name, options) => capture(name, options).catch((e) => failed.push(`${name}: ${e.message.split('\n')[0]} ${e.message.match(/waiting for .*/)?.[0] ?? ''}`));
async function capture(name, { area, pad = 12, marks = [], maxHeight = Infinity } = {}) {
  await page.evaluate(() => document.fonts.ready);
  await page.addStyleTag({ content: '[role=tooltip] { visibility: hidden !important; }' }); // 마우스 말풍선이 끼어들지 않게
  await wait(350);
  const boxes = [];
  for (const m of marks)
    boxes.push(
      await (typeof m === 'string' ? page.locator(m).first() : m).evaluate((el) => {
        // 글자를 가리지 않는 자리: 입력칸은 이름표 줄의 오른쪽 끝, 바인더의 줄은 오른쪽 끝, 큰 자리는 안쪽 구석, 단추는 위 가운데
        const field = el.closest('.astryx-field')?.getBoundingClientRect();
        if (field && el.matches('input, textarea, [role=combobox], button')) return { x: field.right - 22, y: field.top - 4 };
        const r = el.getBoundingClientRect();
        if (el.matches('textarea')) return { x: r.right - 24, y: r.bottom - 24 };
        // 위에 글자가 있는 단추(바인더, 스냅샷 목록)는 아래에 붙인다
        if (el.matches('button') && el.closest('.binder, .inspector-body li')) return { x: r.left + r.width / 2 - 11, y: r.bottom - 4 };
        if (el.closest('.binder-row')) return { x: el.closest('.binder').getBoundingClientRect().right - 34, y: r.top + r.height / 2 - 11 };
        if (r.width > 150 && r.height > 60) return { x: r.left + 8, y: r.top + 8 };
        if (r.width > 200) return { x: r.right - 26, y: r.top + r.height / 2 - 11 };
        return { x: r.left + r.width / 2 - 11, y: r.top - 19 };
      }),
    );
  await page.evaluate((boxes) => {
    boxes.forEach((b, i) => {
      const e = document.createElement('div');
      e.className = 'manual-mark';
      e.textContent = i + 1;
      e.popover = 'manual';
      Object.assign(e.style, { position: 'fixed', inset: 'auto', margin: 0, left: `${Math.max(2, b.x)}px`, top: `${Math.max(2, b.y)}px`, width: '22px', height: '22px', padding: 0, border: '2px solid #fff', borderRadius: '50%', background: '#c1121f', color: '#fff', font: '700 12px/18px -apple-system, sans-serif', textAlign: 'center', boxSizing: 'border-box' });
      (document.querySelector('dialog[open]') ?? document.body).append(e);
      e.showPopover();
    });
  }, boxes);
  let clip;
  if (area) {
    const list = await Promise.all([area].flat().map((a) => (typeof a === 'string' ? page.locator(a).first() : a).boundingBox()));
    const [w, h] = await page.evaluate(() => [innerWidth, innerHeight]);
    const x = Math.max(0, Math.min(...list.map((b) => b.x)) - pad);
    const y = Math.max(0, Math.min(...list.map((b) => b.y)) - pad);
    clip = { x, y, width: Math.min(w, Math.max(...list.map((b) => b.x + b.width)) + pad) - x, height: Math.min(h, Math.max(...list.map((b) => b.y + b.height)) + pad) - y };
  }
  if (clip) clip.height = Math.min(clip.height, maxHeight);
  await page.screenshot({ path: path.join(out, `${name}.png`), clip });
  await page.evaluate(() => document.querySelectorAll('.manual-mark').forEach((e) => e.remove()));
  console.log(name);
}

try {
  await size(1180, 760);
  await page.getByText('시작하기').waitFor();
  await page.getByLabel('새 프로젝트 이름').fill('새벽 빵집');
  const template = page.getByRole('combobox', { name: '템플릿' });
  await shot('start', { area: [page.getByRole('heading', { name: '시작하기' }), page.getByLabel('새 프로젝트 이름'), page.locator('.empty')], pad: 32, marks: [page.getByLabel('새 프로젝트 이름'), template, btn('새 프로젝트 만들기'), btn('프로젝트 열기')] });

  // 웹소설과 대본은 따로 만들어 찍는다
  await openFolder(root);
  await page.getByLabel('새 프로젝트 이름').fill('골목의 마법사');
  await template.click();
  await page.getByRole('option', { name: '웹소설' }).click();
  await btn('새 프로젝트 만들기').click();
  await ready();
  for (const [from, to, status] of [['1화', '문이 열리는 시간', '연재됨'], ['2화', '두 번째 손님', '완료'], ['3화', '비밀 재료', '초안']]) {
    await page.locator('.binder-row', { hasText: from }).click();
    await wait(400);
    await page.getByLabel('제목', { exact: true }).fill(to);
    await k.press('Enter');
    await page.getByRole('combobox', { name: '상태', exact: true }).click();
    await page.getByRole('option', { name: status, exact: true }).click();
    await wait(300);
  }
  await page.locator('.binder-row', { hasText: '2화' }).click();
  await wait(400);
  await page.locator('.tiptap').first().click();
  for (const t of ['“여기, 아직 열었어요?”', '문틈으로 들어온 바람에 등불이 한 번 흔들렸다.', '마법사는 대답 대신 찻잔을 하나 더 꺼냈다.']) {
    await k.insertText(t);
    await k.press('Enter');
  }
  await wait(1500);
  await shot('webnovel', { marks: [page.locator('.binder-row', { hasText: '2화' }), page.getByTestId('stock')] });
  await btn('연재처용 복사').click();
  await shot('copy', { area: ['.editor-pane .astryx-toolbar', POP], pad: 16 });
  await k.press('Escape');
  await menu('close-project');
  await page.getByText('시작하기').waitFor();

  await page.getByLabel('새 프로젝트 이름').fill('막차');
  await template.click();
  await page.getByRole('option', { name: /대본/ }).click();
  await btn('새 프로젝트 만들기').click();
  await ready();
  await page.locator('.tiptap').first().click();
  await k.type('S# ');
  await k.insertText('버스 정류장 / 밤');
  await k.press('Enter');
  await k.insertText('지우가 시계를 본다. 열한 시 오십 분.');
  for (const [who, say] of [['지우', '막차 갔어요?'], ['민호', '방금요. 저도 놓쳤어요.'], ['지우', '걸어가면 얼마나 걸려요?']]) {
    await k.press('Enter');
    await k.insertText(who);
    await k.press('Tab');
    await k.insertText(say);
  }
  await wait(1500);
  await shot('script', { area: ['.editor-scroll'], pad: 0, maxHeight: 270, marks: ['.script-scene', '.script-speech'] });
  await menu('close-project');
  await page.getByText('시작하기').waitFor();

  await openFolder(dir);
  await btn('프로젝트 열기').click();
  await page.locator('.binder-row', { hasText: '1장 불 켜진 골목' }).click();
  await page.getByText('새벽 네 시').waitFor();
  await ready();
  await shot('tour', { marks: ['.binder-tree', '.view-switch .astryx-segmented-control', btn('교정'), '.format-bold', '.tiptap', '.inspector-side .astryx-tab-list', '.editor-status'] });
  await shot('format', { area: '.editor-pane .astryx-toolbar', pad: 18, maxHeight: 50, marks: ['.format-bold', '.format-italic', btn('큰 제목'), btn('인용'), btn('장면 구분'), btn('문서 링크'), btn('각주'), btn('연재처용 복사'), page.locator('.editor-pane .astryx-toolbar button').last()] });
  await shot('binder', { area: '.binder', pad: 0, maxHeight: 620, marks: [btn('새 문서'), btn('새 폴더'), btn('찾기·바꾸기'), btn('휴지통으로'), page.locator('.binder-row', { hasText: '1부 겨울' })] });
  // 가져오기: 고르기만 하고 넣지 않는다
  const old = path.join(root, '옛 원고.docx');
  const lines = ['프롤로그', '글', '1부 겨울', '1장 불 켜진 골목', '글', '2장 신문지에 싼 원고', '글', '2부 봄', '3장 문을 닫는 날', '글'];
  await writeFile(old, zipSync({ 'word/document.xml': strToU8(`<w:document><w:body>${lines.map((t) => `<w:p><w:r><w:t>${t}</w:t></w:r></w:p>`).join('')}</w:body></w:document>`) }));
  await openFolder(old);
  await btn('파일 가져오기').click();
  const importing = page.getByRole('dialog');
  await importing.waitFor();
  await shot('import', { area: importing, pad: 0, marks: [importing.getByRole('radiogroup'), importing.getByRole('listitem').first(), btn('원고 끝에 넣기')] });
  await btn('취소').click();
  await openFolder(dir);
  await shot('inspector', { area: '.inspector-side[style*="width"], .inspector-body', pad: 14, marks: [page.getByLabel('제목', { exact: true }), page.getByRole('textbox', { name: '시놉시스' }), page.getByRole('textbox', { name: '메모' }), page.getByRole('combobox', { name: '상태', exact: true }), page.getByRole('combobox', { name: '라벨', exact: true }), page.getByLabel('목표 분량', { exact: true })] });
  await shot('status', { area: '.editor-status', pad: 6 });

  await btn('보기').click();
  await shot('view', { area: [btn('보기'), POP], pad: 16 });
  await k.press('Escape');
  await menu('read');
  await shot('read');
  await menu('cards');
  await shot('cards', { marks: ['.card-title', '.card-synopsis'] });
  await menu('table');
  await shot('table');
  await menu('write');
  await menu('side');
  await wait(500);
  await shot('side', { marks: ['.side-head button', btn('자리 바꾸기'), btn('옆 문서 닫기')] });
  await btn('옆 문서 닫기').click();
  await menu('focus');
  await shot('focus');
  await wait(300);
  await menu('focus');

  await page.getByRole('button', { name: /^오늘 / }).click();
  await shot('today', { area: [page.locator('.status-button').last(), POP], pad: 16 });
  await k.press('Escape');

  // 스냅샷과 수정 표시
  await page.getByRole('tab', { name: '스냅샷' }).click();
  await page.getByRole('textbox', { name: '스냅샷 이름' }).fill('초고');
  await btn('지금 글을 스냅샷으로').click();
  await page.getByRole('listitem').filter({ hasText: '초고' }).waitFor();
  await page.locator('.tiptap p', { hasText: '아직 안 열었어요' }).click();
  await k.press('Meta+ArrowRight');
  await k.insertText(' 문 앞에서 한 번 더 망설였다.');
  await wait(1500);
  await shot('snapshot', { area: '.inspector-body', pad: 14, marks: [page.getByRole('textbox', { name: '스냅샷 이름' }), btn('지금 글을 스냅샷으로'), btn('수정 표시'), btn('되돌리기')] });
  await btn('수정 표시').click();
  await wait(400);
  await shot('diff');
  await btn('수정 표시 닫기').click();
  await page.getByRole('tab', { name: '정보' }).click();

  await menu('search');
  await page.getByLabel('찾을 말', { exact: true }).fill('원고');
  await page.getByLabel('바꿀 말', { exact: true }).fill('원고지');
  await page.locator('.search-hit').first().waitFor();
  await shot('search', { area: '.search-panel', pad: 0, maxHeight: 420, marks: [page.getByLabel('찾을 말', { exact: true }), page.getByLabel('바꿀 말', { exact: true }), btn('모두 바꾸기'), '.search-hit:not([aria-label="이름으로 찾은 문서"] *)'] });
  await btn('찾기 닫기').click();

  await page.locator('.tiptap').first().click();
  await k.press('Meta+ArrowDown');
  await k.press('Enter');
  await k.insertText('윤재는 메세지를 읽었다. 오랫만에 받은 연락이었다.');
  await wait(1500);
  await btn('교정').click();
  await page.locator('.search-hit').first().waitFor();
  await page.locator('.search-hit').first().click();
  await wait(900);
  await shot('proof', { area: '.search-panel', pad: 0, maxHeight: 420, marks: [page.getByRole('combobox', { name: '찾을 것' }), '.search-hit', page.getByLabel('맞는 말로 더하기')] });
  await btn('교정 닫기').click();

  await page.locator('.tiptap').first().click();
  await k.press('Meta+ArrowDown');
  await page.getByRole('toolbar', { name: '서식' }).getByRole('button', { name: '각주' }).click();
  await page.getByRole('dialog').getByRole('textbox').first().fill('1990년대 골목 빵집은 보통 새벽 세 시에 반죽을 시작했다.');
  await shot('note', { area: page.getByRole('dialog'), pad: 0 });
  await page.getByRole('dialog').getByRole('button', { name: '닫기', exact: true }).last().click();

  await menu('export');
  const dialog = page.getByRole('dialog');
  await dialog.waitFor();
  await shot('export', { area: dialog, pad: 0, marks: [dialog.getByRole('radiogroup').first(), dialog.getByRole('combobox', { name: '범위' }), dialog.getByRole('combobox', { name: '서식' }), dialog.getByLabel('지은이'), page.getByRole('button', { name: /파일로 내보내기/ })] });
  await page.getByRole('radio', { name: '전자책' }).click();
  await btn('서점에 올리는 방법').click();
  await wait(500);
  await shot('stores', { area: dialog, pad: 0 });
  await btn('돌아가기').click();
  await k.press('Escape');

  // 내 서식: 기본 서식을 복사해서 고치는 화면 (저장하지 않는다)
  await menu('export');
  await dialog.waitFor();
  await btn('복사해서 고치기').click();
  await wait(500);
  await shot('layout', { area: dialog, pad: 0, marks: [page.getByLabel('서식 이름'), page.getByRole('combobox', { name: '판형' }), btn('서식 저장')] });
  await btn('취소').click();
  await k.press('Escape');
  await dialog.waitFor({ state: 'hidden' });

  // 참고문헌
  await btn('참고문헌').click();
  await dialog.waitFor();
  for (const [title, who, year] of [['골목 빵집의 사계절', '한지우', '2019'], ['새벽 노동의 기록', '오민서', '2022']]) {
    await btn('출처 더하기').click();
    await dialog.getByLabel('제목', { exact: true }).fill(title);
    await dialog.getByLabel(/저자/).first().fill(who);
    await dialog.getByLabel(/연도/).first().fill(year);
    await btn('저장').click();
    await dialog.getByText(title).first().waitFor();
  }
  await shot('refs', { area: dialog, pad: 0, marks: [dialog.getByRole('combobox', { name: '인용 양식' }), btn('출처 더하기'), btn('RIS 파일 가져오기'), btn('Zotero에서 가져오기'), dialog.getByLabel('목록에서 찾기')] });
  await k.press('Escape');
  await dialog.waitFor({ state: 'hidden' });

  // 책갈피와 컬렉션
  await page.locator('.bookmark').click();
  await page.locator('.inspector-body').getByRole('button', { name: /컬렉션/ }).click();
  await btn('컬렉션 더하기').click();
  await page.locator(POP).getByRole('textbox').last().fill('해수의 비밀');
  await k.press('Enter');
  await wait(300);
  await k.press('Escape');
  await page.getByRole('checkbox', { name: '해수의 비밀' }).click();
  await page.locator('.binder [data-ref-id]').first().waitFor();
  await shot('bookmark', { marks: ['.bookmark', page.locator('.binder [data-ref-id]').first(), page.locator('.inspector-body').getByRole('button', { name: /컬렉션/ })] });

  // 다른 기기에서 같은 문서를 고쳤을 때의 안내
  await wait(500);
  const docs = path.join(dir, 'docs');
  const { readFile } = await import('node:fs/promises');
  for (const f of await readdir(docs)) if ((await readFile(path.join(docs, f), 'utf8')).startsWith('새벽 네 시') && (await readFile(path.join(docs, f), 'utf8')).includes('메세지')) {
    await page.locator('.tiptap').first().click();
    await k.insertText(' ');
    await writeFile(path.join(docs, f), '다른 기기에서 고친 글\n');
  }
  await page.getByText('이 문서가 다른 곳에서 바뀌었습니다').waitFor();
  await shot('conflict', { area: '.editor-pane .astryx-banner', pad: 5 });
} finally {
  if (failed.length) console.log(`못 찍은 것:\n${failed.join('\n')}`);
  await app.evaluate(({ app }) => app.exit(0)).catch(() => {});
  await rm(root, { recursive: true, force: true }).catch(() => {});
}
