// 화면을 거치지 않고 시험용 프로젝트를 만들어 연다 (문서가 많거나 정보가 미리 있어야 하는 테스트)
import path from 'node:path';
import { flushWrites } from '../build/core/atomicWrite.js';
import { createDoc, createProject, idle, writeDoc } from '../build/core/project.js';

/** docs: [제목, 본문][] → 원고 구역에 만든다. 제목 → ID를 돌려준다 */
export async function seed(projectDir, docs, { template = 'blank', edit } = {}) {
  const p = await createProject(path.dirname(projectDir), path.basename(projectDir), template);
  const ids = {};
  for (const [title, text] of docs) {
    ids[title] = await createDoc(p, title, 'text', { section: 'body' });
    if (text) await writeDoc(p, ids[title], text);
  }
  await edit?.(p, ids);
  await idle(p);
  await flushWrites();
  return ids;
}

export async function openSeed(app, page, projectDir) {
  await app.evaluate(({ dialog }, dir) => {
    dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [dir] });
  }, projectDir);
  await page.getByRole('button', { name: '프로젝트 열기' }).click();
  await page.locator('.binder-row').first().waitFor();
}
