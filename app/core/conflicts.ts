// 클라우드 동기화(iCloud·Dropbox·Google Drive·OneDrive)가 만든 충돌 사본 찾기
// 우리 파일 이름은 고정이라(project.json, docs/<12자 ID>.md) 그 이름에 뭔가 덧붙은 파일은 충돌 사본으로 본다.
//   Dropbox:  abc123def456 (홍길동's conflicted copy 2026-12-19).md
//   iCloud:   abc123def456 2.md        Google Drive: abc123def456 (1).md
//   OneDrive: abc123def456-DESKTOP-1A2B.md
import { readdir } from 'node:fs/promises';
import path from 'node:path';
import { DOCS_DIR, PROJECT_FILE, type Project } from './project.js';

export interface ConflictFile {
  /** 충돌한 원본: 문서 ID 또는 'project.json' */
  target: string;
  /** 프로젝트 폴더 기준 경로 */
  file: string;
}

const DOC_COPY = /^([a-z0-9]{12})[ _\-(].*\.md$/i;
const PROJECT_COPY = /^project[ _\-(].*\.json$/i;

export async function findConflictFiles(project: Project): Promise<ConflictFile[]> {
  const out: ConflictFile[] = [];
  for (const name of await readdir(project.dir).catch(() => [] as string[])) {
    if (name !== PROJECT_FILE && PROJECT_COPY.test(name) && !name.endsWith('.bak')) out.push({ target: PROJECT_FILE, file: name });
  }
  for (const name of await readdir(path.join(project.dir, DOCS_DIR)).catch(() => [] as string[])) {
    const m = DOC_COPY.exec(name);
    if (m && Object.hasOwn(project.data.docs, m[1].toLowerCase())) out.push({ target: m[1].toLowerCase(), file: `${DOCS_DIR}/${name}` });
  }
  return out;
}
