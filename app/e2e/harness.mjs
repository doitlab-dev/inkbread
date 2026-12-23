// E2E 공용 도구: 파일마다 자기 설정 폴더와 프로젝트를 써서 동시에 돌려도 섞이지 않는다
import { _electron as electron } from 'playwright';
import assert from 'node:assert/strict';
import { mkdir, mkdtemp, readFile, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

/** 글의 맨 끝·맨 앞으로 가는 키 */
export const DOC_END = process.platform === 'darwin' ? 'Meta+ArrowDown' : 'Control+End';
export const DOC_START = process.platform === 'darwin' ? 'Meta+ArrowUp' : 'Control+Home';

const appDir = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');

/** projectName: readJson·body 등이 볼 프로젝트 이름 */
export async function setup(projectName) {
  const root = await mkdtemp(path.join(os.tmpdir(), 'inkbread-e2e-'));
  const userData = path.join(root, 'userData');
  const parent = path.join(root, 'projects');
  const shots = process.env.E2E_SHOTS ? path.join(process.env.E2E_SHOTS, projectName) : path.join(root, 'shots');
  await mkdir(parent, { recursive: true });
  await mkdir(shots, { recursive: true });

  const projectDir = path.join(parent, projectName);
  const readJson = async () => JSON.parse(await readFile(path.join(projectDir, 'project.json'), 'utf8'));
  const idOf = async (title) => {
    const data = await readJson();
    const hit = Object.entries(data.docs).find(([, d]) => d.title === title);
    assert.ok(hit, `문서 '${title}' 없음`);
    return hit[0];
  };
  const body = async (title) => readFile(path.join(projectDir, 'docs', `${await idOf(title)}.md`), 'utf8');
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  async function until(fn, what, ms = 8000) {
    const end = Date.now() + ms;
    let last;
    while (Date.now() < end) {
      try {
        if (await fn()) return;
      } catch (e) {
        last = e;
      }
      await sleep(100);
    }
    throw new Error(`기다렸지만 안 됨: ${what}${last ? ` (${last.message})` : ''}`);
  }

  let step = 0;
  let current; // 지금 떠 있는 앱의 화면 (실패했을 때 찍는다)
  const results = [];
  async function check(name, fn) {
    step++;
    const t = Date.now();
    try {
      await fn();
      results.push(`✔ ${step}. ${name} (${Date.now() - t}ms)`);
      console.log(results.at(-1));
    } catch (e) {
      results.push(`✖ ${step}. ${name}: ${e.message}`);
      await shot(current, 'FAILED').catch(() => {});
      console.log(results.at(-1));
      throw e;
    }
  }

  async function launch() {
    const app = await electron.launch({ args: ['.'], cwd: appDir, env: { ...process.env, INKBREAD_USER_DATA: userData } });
    // 폴더 고르는 창 대신 테스트 폴더를 돌려준다
    await app.evaluate(({ dialog }, dir) => {
      dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [dir] });
    }, parent);
    const page = await app.firstWindow();
    current = page;
    page.setDefaultTimeout(8000);
    // 실패 원인을 볼 수 있게 앱 로그와 화면 충돌을 남긴다
    if (process.env.E2E_LOG) {
      const { appendFileSync } = await import('node:fs');
      const log = (m) => appendFileSync(process.env.E2E_LOG, `[${new Date().toISOString()}] ${m}\n`);
      app.process().stdout?.on('data', (d) => log(`main: ${d}`));
      app.process().stderr?.on('data', (d) => log(`main-err: ${d}`));
      page.on('crash', () => log('RENDERER CRASH'));
      page.on('close', () => log('page close'));
      page.on('console', (m) => m.type() === 'error' && log(`console: ${m.text()}`));
      page.on('pageerror', (e) => log(`pageerror: ${e.message}`));
    }
    await page.setViewportSize({ width: 1280, height: 820 }).catch(() => {});
    return { app, page };
  }

  function shot(page, name) {
    return page.screenshot({ path: path.join(shots, `${String(step).padStart(2, '0')}-${name}.png`) });
  }
  const editor = (page) => page.locator('.tiptap');
  const row = (page, title) => page.locator(`.binder-row`, { hasText: title }).first();
  const saved = (page) => until(async () => (await page.getByTestId('save-status').textContent()) === '저장됨', '저장됨 표시');

  async function finish(app) {
    await app.close().catch(() => {});
    console.log(`\n스크린샷: ${shots}`);
    console.log(results.filter((r) => r.startsWith('✔')).length + '/' + results.length + ' 통과');
    if (!process.env.E2E_SHOTS) await rm(root, { recursive: true, force: true }).catch(() => {});
    else await rm(path.join(root, 'userData'), { recursive: true, force: true }).catch(() => {});
  }

  return { userData, projectDir, readJson, idOf, body, sleep, until, check, launch, shot, editor, row, saved, finish };
}
