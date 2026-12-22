// 자동 백업: 프로젝트 폴더 전체를 zip 하나로 묶어 프로젝트 밖(앱 설정 폴더)에 남긴다.
// 프로젝트 폴더가 통째로 지워지거나 클라우드 동기화가 망가져도 되살릴 수 있게 하려는 것이라 같은 폴더에 두지 않는다.
// 위치: <백업 폴더>/<프로젝트ID>/<시각>.zip, 개수가 넘으면 오래된 것부터 지운다.
import { mkdir, readdir, readFile, rm, stat } from 'node:fs/promises';
import path from 'node:path';
import { zipSync, type Zippable } from 'fflate';
import { atomicWrite } from './atomicWrite.js';
import type { Project } from './project.js';
import { COVER_PATTERN } from './schema.js';

export const DEFAULT_KEEP = 20;

// 임시 파일·OS 파일은 넣지 않는다
const SKIP = (name: string) => name.startsWith('.inkbread-tmp-') || name === '.DS_Store' || name === 'Thumbs.db' || name === 'desktop.ini';

async function collect(dir: string, base = ''): Promise<Zippable> {
  const out: Zippable = {};
  for (const entry of await readdir(dir, { withFileTypes: true })) {
    if (SKIP(entry.name)) continue;
    const rel = base ? `${base}/${entry.name}` : entry.name;
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) Object.assign(out, await collect(full, rel));
    else if (entry.isFile()) {
      const data = new Uint8Array(await readFile(full));
      // 표지 그림은 이미 압축돼 있어 다시 압축해도 느려지기만 한다
      out[rel] = COVER_PATTERN.test(rel) ? [data, { level: 0 }] : data;
    }
  }
  return out;
}

const stampOf = (d: Date) => d.toISOString().replace(/[:.]/g, '-');

/** 백업을 만들고 오래된 것을 정리한다. 만든 zip 경로를 돌려준다 */
export async function backupProject(project: Project, backupRoot: string, keep = DEFAULT_KEEP, now = new Date()): Promise<string> {
  const dir = path.join(backupRoot, project.data.id);
  const zip = zipSync(await collect(project.dir), { level: 6 });
  const file = path.join(dir, `${stampOf(now)}.zip`);
  await mkdir(dir, { recursive: true });
  await atomicWrite(file, zip);
  const all = (await listBackups(project, backupRoot)).map((b) => b.file);
  for (const old of all.slice(keep)) await rm(old, { force: true });
  return file;
}

export async function listBackups(project: Project, backupRoot: string): Promise<{ file: string; size: number; created: string }[]> {
  const dir = path.join(backupRoot, project.data.id);
  const names = (await readdir(dir).catch(() => [] as string[])).filter((n) => n.endsWith('.zip')).sort().reverse();
  return Promise.all(
    names.map(async (n) => {
      const st = await stat(path.join(dir, n));
      return { file: path.join(dir, n), size: st.size, created: st.mtime.toISOString() };
    }),
  );
}
