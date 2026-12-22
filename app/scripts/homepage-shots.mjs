// 홈페이지용 화면 캡처: 예시 원고가 든 프로젝트를 임시로 만들어 앱을 띄우고 찍는다.
//   npm run build && node scripts/homepage-shots.mjs     → docs/homepage/screenshots/
// 화면 디자인을 바꾸면 다시 돌린다.
import { _electron as electron } from 'playwright';
import { mkdir, mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { makeSample } from './sample-project.mjs';

const appDir = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const out = path.join(appDir, '..', 'docs', 'homepage', 'screenshots');
const root = await mkdtemp(path.join(os.tmpdir(), 'inkbread-shots-'));
await mkdir(out, { recursive: true });

const dir = await makeSample(root);
const app = await electron.launch({ args: ['.', '--force-device-scale-factor=2'], cwd: appDir, env: { ...process.env, INKBREAD_USER_DATA: path.join(root, 'user') } });
try {
  const page = await app.firstWindow();
  await app.evaluate(({ dialog, BrowserWindow }, dir) => {
    dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [dir] });
    BrowserWindow.getAllWindows()[0].setContentSize(1440, 900);
  }, dir);
  page.setDefaultTimeout(6000);
  const menu = (id) => app.evaluate(({ Menu }, id) => Menu.getApplicationMenu().getMenuItemById(id).click(), id);
  const shot = async (name) => {
    await page.evaluate(() => document.fonts.ready);
    await page.mouse.move(5, 895);
    await page.waitForTimeout(500);
    await page.screenshot({ path: path.join(out, `${name}.png`) });
    console.log(name);
  };
  await page.getByRole('button', { name: '프로젝트 열기' }).click();
  await page.locator('.binder-row', { hasText: '1장 불 켜진 골목' }).click();
  await page.getByText('새벽 네 시').waitFor();
  await shot('01-write');
  await menu('cards');
  await shot('02-cards');
  await menu('table');
  await shot('03-table');
  await menu('write');
  await menu('side');
  await shot('04-side-by-side');
  await page.getByRole('button', { name: '옆 문서 닫기' }).click();
  await menu('focus');
  await shot('05-focus');
  await page.waitForTimeout(300);
  await menu('focus');
  await page.getByRole('button', { name: /^오늘 / }).click();
  await shot('06-progress');
  await page.keyboard.press('Escape');
  await menu('export');
  await page.getByRole('dialog').waitFor();
  await shot('07-export');
} finally {
  await app.close();
  await rm(root, { recursive: true, force: true });
}
