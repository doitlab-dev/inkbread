// 설치한 윈도우 앱의 업데이트 시험 (GitHub의 윈도우에서만 돌린다: .github/workflows/windows-update-test.yml)
//   node e2e/update-windows.mjs <restart|quit> <새 버전 파일이 있는 폴더> <새 버전>
// 게시자 확인과 설치까지 진짜로 한다. 업데이트를 받는 주소만 이 컴퓨터로 바꾼다.
import { _electron as electron } from 'playwright';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createReadStream, existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { mkdtemp } from 'node:fs/promises';
import { createServer } from 'node:http';
import os from 'node:os';
import path from 'node:path';

const [mode, feed, next] = process.argv.slice(2);
const exe = path.join(process.env.LOCALAPPDATA, 'Programs', 'InkBread', 'InkBread.exe');
const ps = (command) => execFileSync('powershell', ['-NoProfile', '-Command', command], { encoding: 'utf8' }).trim();
const installed = () => (existsSync(exe) ? ps(`(Get-Item '${exe}').VersionInfo.ProductVersion`) : '없음');
const running = () => Number(ps('@(Get-Process InkBread -ErrorAction SilentlyContinue).Count'));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function until(fn, what, ms) {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    if (await Promise.resolve().then(fn).catch(() => false)) return;
    await sleep(500);
  }
  throw new Error(`기다렸지만 안 됨: ${what}`);
}

const asked = [];
const server = createServer((req, res) => {
  const name = path.basename(new URL(req.url, 'http://x').pathname);
  const file = path.join(feed, name);
  asked.push(`${name} ${req.headers.range ?? ''}`.trim());
  if (!existsSync(file)) return res.writeHead(404).end();
  const { size } = statSync(file);
  const range = /^bytes=(\d+)-(\d*)$/.exec(req.headers.range ?? '');
  if (!range) {
    res.writeHead(200, { 'content-length': size, 'accept-ranges': 'bytes' });
    return createReadStream(file).pipe(res);
  }
  const start = Number(range[1]);
  const end = range[2] ? Number(range[2]) : size - 1;
  res.writeHead(206, { 'content-length': end - start + 1, 'content-range': `bytes ${start}-${end}/${size}` });
  createReadStream(file, { start, end }).pipe(res);
});
await new Promise((r) => server.listen(0, '127.0.0.1', r));

const before = installed();
console.log(`설치된 버전 ${before}`);
assert.notEqual(before, next);
const parent = await mkdtemp(path.join(os.tmpdir(), 'inkbread-update-'));
const app = await electron.launch({ executablePath: exe, env: { ...process.env, INKBREAD_UPDATE_URL: `http://127.0.0.1:${server.address().port}` } });
const page = await app.firstWindow();
page.setDefaultTimeout(20_000);
try {
  await app.evaluate(({ dialog }, dir) => {
    dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [dir] });
  }, parent);
  await page.getByLabel('새 프로젝트 이름').fill('업데이트 소설');
  await page.getByRole('combobox', { name: '템플릿' }).click();
  await page.getByRole('option', { name: '빈 프로젝트' }).click();
  await page.getByRole('button', { name: '새 프로젝트 만들기' }).click();
  const editor = page.locator('.tiptap[contenteditable=true]').first();
  await editor.click();
  await page.keyboard.insertText('업데이트 전에 쓴 글.');

  await page.getByRole('button', { name: `새 버전 ${next}` }).click();
  await page.getByRole('button', { name: '업데이트', exact: true }).click();
  const ready = page.getByRole('button', { name: '업데이트 준비됨' });
  const failed = page.getByRole('button', { name: '업데이트하지 못했습니다' });
  await ready.or(failed).waitFor({ timeout: 240_000 });
  if (await failed.count()) throw new Error(`받지 못함: ${JSON.stringify(await page.evaluate(() => window.inkbread.update.state()))}`);
  console.log('받고 게시자를 확인함');

  // 저장되기 전의 글까지 남는지 보려고 치자마자 닫는다
  if (!(await page.getByRole('button', { name: '다시 시작' }).isVisible())) await ready.click();
  await page.getByRole('button', { name: '다시 시작' }).waitFor();
  await page.evaluate(() => document.querySelector('.tiptap').editor.commands.insertContent(' 닫기 직전에 쓴 글.'));
  const closed = app.waitForEvent('close', { timeout: 60_000 });
  if (mode === 'restart') await page.getByRole('button', { name: '다시 시작' }).click();
  else await app.evaluate(({ BrowserWindow }) => setTimeout(() => BrowserWindow.getAllWindows()[0].close(), 50));
  await closed;
  console.log('앱이 닫힘');
} catch (e) {
  await page.screenshot({ path: path.join(process.env.SHOTS ?? '.', `${mode}.png`) }).catch(() => {});
  console.log(asked.slice(-15).join('\n'));
  throw e;
}

await until(() => installed().startsWith(next), `${next} 설치`, 120_000);
console.log(`설치된 버전 ${installed()}`);
if (mode === 'restart') {
  await until(() => running() > 0, '새 앱이 저절로 켜짐', 60_000);
  await sleep(5000);
  assert.ok(running() > 0, '켜진 앱이 살아 있음');
  console.log('새 앱이 저절로 켜짐');
}
const docs = path.join(parent, '업데이트 소설', 'docs');
assert.ok(readdirSync(docs).some((f) => readFileSync(path.join(docs, f), 'utf8').includes('업데이트 전에 쓴 글. 닫기 직전에 쓴 글.')), '글이 남음');
console.log('글이 모두 저장됨');
const backups = path.join(process.env.APPDATA, 'InkBread', 'backups');
assert.ok(readdirSync(backups).length > 0);
console.log(`백업 위치 ${backups}`);
console.log(ps(`$s = Get-AuthenticodeSignature '${exe}'; "$($s.Status) $($s.SignerCertificate.Subject)"`));
server.close();
process.exit(0);
