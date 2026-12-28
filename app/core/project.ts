// 프로젝트 폴더 만들기·열기·저장, 문서 본문 읽고 쓰기
// 폴더 구조:  <프로젝트>/project.json  +  <프로젝트>/docs/<문서ID>.md
// 문서 본문은 열 때 읽지 않고 필요할 때 하나씩 읽는다 (회차 300개 이상 대비).
// 문서를 만들 때 빈 본문 파일부터 만든다. 그래서 본문 파일이 없으면 '빈 문서'가 아니라 '파일을 못 찾음'이다.
//
// 충돌 막기: 마지막으로 읽거나 쓴 내용의 해시를 기억해 두고, 저장하기 직전 디스크 파일이 그 내용과 다르면
// (다른 기기·다른 프로그램이 고침) 덮어쓰지 않고 ConflictError를 낸다. 어느 쪽 글도 잃지 않게 사용자가 고른다.
import { createHash } from 'node:crypto';
import { constants, copyFile, lstat, mkdir, readdir, readFile, rm, rmdir } from 'node:fs/promises';
import path from 'node:path';
import { atomicWrite, cleanTempFiles } from './atomicWrite.js';
import { migrate } from './migrate.js';
import { applyTemplate, TEMPLATES } from './templates.js';
import { emptyProject, ID_PATTERN, newDocMeta, newId, ProjectFormatError, validateProject, type BinderNode, type DocKind, type ProjectFile, type Section } from './schema.js';

export const PROJECT_FILE = 'project.json';
export const DOCS_DIR = 'docs';

export interface Project {
  dir: string;
  data: ProjectFile;
  /** 파일별(project.json, 문서 ID) 마지막으로 읽거나 쓴 내용의 해시 */
  known: Map<string, string>;
  /** 파일별 확인+쓰기를 하나씩 하기 위한 줄 */
  locks: Map<string, Promise<unknown>>;
}

/** 디스크 파일이 마지막으로 읽거나 쓴 내용과 달라서 저장을 멈췄다 */
export class ConflictError extends Error {
  constructor(
    public target: string,
    message: string,
  ) {
    super(message);
    this.name = 'ConflictError';
  }
}

export const hashOf = (text: string) => createHash('sha256').update(text).digest('hex');

async function diskHash(file: string): Promise<string | null> {
  try {
    return hashOf(await readFile(file, 'utf8'));
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code === 'ENOENT') return null;
    throw e;
  }
}

/** key별로 작업을 하나씩 들어온 순서대로 돌린다 */
export function withLock<T>(project: Project, key: string, fn: () => Promise<T>): Promise<T> {
  const next = (project.locks.get(key) ?? Promise.resolve()).catch(() => {}).then(fn);
  project.locks.set(key, next);
  return next;
}

/** 지금 대기 중인 모든 잠금 작업이 끝날 때까지 (닫기 전에) */
export async function idle(project: Project): Promise<void> {
  for (;;) {
    const waiting = [...project.locks.values()];
    await Promise.allSettled(waiting);
    const now = [...project.locks.values()];
    if (now.length === waiting.length && now.every((p, i) => p === waiting[i])) return;
  }
}

/** 바인더(project.json)를 바꾸는 작업 전체(복사→변경→저장→실패 시 되돌림)를 하나씩 돌리는 열쇠 */
export const BINDER_LOCK = 'binder:mutate';

/** 디스크가 마지막으로 읽거나 쓴 내용 그대로일 때만 쓴다 (force면 확인하지 않음) */
function guardedWrite(project: Project, key: string, file: string, text: string, force: boolean, what: string): Promise<void> {
  return withLock(project, key, async () => {
    const check = async () => {
      if (!force && (await diskHash(file)) !== (project.known.get(key) ?? null)) {
        throw new ConflictError(key, `${what}이(가) 다른 곳에서 바뀌어 저장을 멈췄습니다`);
      }
    };
    await check();
    // 쓰는 동안 바뀌는 경우까지 줄이려고 바꿔치기 직전에 한 번 더 본다
    await atomicWrite(file, text, check);
    project.known.set(key, hashOf(text));
  });
}

const newProjectObject = (dir: string, data: ProjectFile): Project => ({ dir, data, known: new Map(), locks: new Map() });

export class ProjectError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'ProjectError';
  }
}

// 맥·윈도우 둘 다에서 폴더 이름으로 쓸 수 있는지
export function checkProjectName(name: string): string | null {
  const n = name.trim();
  if (!n) return '이름을 입력하세요';
  if (/[<>:"/\\|?*\u0000-\u001f]/.test(n)) return '이름에 < > : " / \\ | ? * 는 쓸 수 없습니다';
  if (/[. ]$/.test(name)) return '이름 끝에 점이나 공백은 쓸 수 없습니다';
  if (/^(con|prn|aux|nul|com\d|lpt\d)(\..*)?$/i.test(n)) return '윈도우에서 쓸 수 없는 이름입니다';
  if (n.length > 120) return '이름이 너무 깁니다';
  return null;
}

// OS가 빈 폴더에 알아서 만드는 파일
const OS_JUNK = new Set(['.DS_Store', 'desktop.ini', 'Thumbs.db']);

/** 이름을 정하지 않고 만들 때 쓸, 그 자리에 없는 이름 */
export async function untitledName(parentDir: string): Promise<string> {
  const taken = new Set((await readdir(parentDir)).map((f) => f.normalize('NFC')));
  let name = '제목 없는 글';
  for (let i = 2; taken.has(name); i++) name = `제목 없는 글 ${i}`;
  return name;
}

/** template을 주면 그 뼈대대로 문서까지 만든다. 없으면 문서가 하나도 없는 프로젝트 */
export async function createProject(parentDir: string, name: string, template?: string): Promise<Project> {
  const problem = checkProjectName(name);
  if (problem) throw new ProjectError(problem);
  const chosen = TEMPLATES.find((t) => t.id === template);
  if (template !== undefined && !chosen) throw new ProjectError(`없는 템플릿입니다: ${template}`);
  const dir = path.join(parentDir, name.trim());
  const existing = await readdir(dir).catch((e: NodeJS.ErrnoException) => (e.code === 'ENOENT' ? null : Promise.reject(e)));
  if (existing && existing.some((f) => !OS_JUNK.has(f))) throw new ProjectError(`이미 내용이 있는 폴더입니다: ${dir}`);
  const project = newProjectObject(dir, emptyProject(name.trim(), template ?? 'blank'));
  if (chosen) applyTemplate(project.data, chosen);
  await mkdir(path.join(dir, DOCS_DIR), { recursive: true });
  try {
    // createDoc과 같은 순서: 본문 파일을 먼저 다 만든 뒤 project.json을 쓴다
    for (const id of Object.keys(project.data.docs)) {
      await atomicWrite(path.join(dir, DOCS_DIR, `${id}.md`), '');
      project.known.set(id, hashOf(''));
    }
    await saveProject(project);
  } catch (e) {
    // 반쪽 폴더가 남으면 같은 이름으로 다시 만들 수 없다. 방금 만든 빈 본문들만 치운다 (폴더는 비었을 때만 지워진다)
    for (const id of Object.keys(project.data.docs)) await rm(path.join(dir, DOCS_DIR, `${id}.md`), { force: true }).catch(() => {});
    await rmdir(path.join(dir, DOCS_DIR)).catch(() => {});
    if (!existing) await rmdir(dir).catch(() => {});
    throw e;
  }
  return project;
}

export async function openProject(dir: string): Promise<Project> {
  const file = path.join(dir, PROJECT_FILE);
  let text: string;
  try {
    text = await readFile(file, 'utf8');
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code === 'ENOENT') throw new ProjectError(`InkBread 프로젝트 폴더가 아닙니다 (${PROJECT_FILE} 없음): ${dir}`);
    throw e;
  }
  let raw: unknown;
  try {
    // 윈도우 메모장이 붙이는 BOM은 떼고 읽는다
    raw = JSON.parse(text.replace(/^\uFEFF/, ''));
  } catch {
    throw new ProjectFormatError([`${PROJECT_FILE}을 읽을 수 없습니다 (JSON 문법 오류)`]);
  }
  const { project: data, migrated, from } = migrate(raw);
  // docs·snapshots가 다른 폴더로 가는 링크면 열지 않는다: 프로젝트 밖 파일을 쓰고 지우게 된다
  // (프로젝트 폴더 자체가 링크인 것은 괜찮다)
  for (const sub of [DOCS_DIR, 'snapshots']) {
    const st = await lstat(path.join(dir, sub)).catch(() => null);
    if (st?.isSymbolicLink()) throw new ProjectError(`프로젝트 안의 ${sub} 폴더가 다른 곳을 가리키는 링크라 열지 않습니다: ${dir}`);
  }
  await cleanTempFiles(dir);
  await cleanTempFiles(path.join(dir, DOCS_DIR));
  await mkdir(path.join(dir, DOCS_DIR), { recursive: true });
  const project = newProjectObject(dir, data);
  project.known.set(PROJECT_FILE, hashOf(text));
  if (migrated) {
    // 새 형식으로 덮기 전에 원본을 그대로 남긴다
    await backupBeforeMigration(file, from);
    await saveProject(project);
  }
  return project;
}

// 이미 있는 백업은 덮지 않는다 (마이그레이션을 다시 시도해도 처음 원본이 남게)
async function backupBeforeMigration(file: string, from: number) {
  const base = `${file}.v${from}.bak`;
  for (let i = 0; ; i++) {
    try {
      return await copyFile(file, i === 0 ? base : `${base}.${i}`, constants.COPYFILE_EXCL);
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code !== 'EEXIST' || i >= 99) throw e;
    }
  }
}

/** 저장 전에 형식을 검증한다. 코드 버그로 잘못된 상태가 생겨도 멀쩡한 파일을 덮지 않는다 */
export async function saveProject(project: Project, opts: { force?: boolean } = {}): Promise<void> {
  validateProject(project.data);
  await guardedWrite(project, PROJECT_FILE, path.join(project.dir, PROJECT_FILE), JSON.stringify(project.data, null, 2) + '\n', !!opts.force, '프로젝트 정보(project.json)');
}

function docPath(project: Project, id: string): string {
  // ID 형식을 먼저 확인해서 화면에서 온 값으로 프로젝트 밖 파일을 건드리지 못하게 한다
  if (!ID_PATTERN.test(id) || !Object.hasOwn(project.data.docs, id)) throw new ProjectError(`없는 문서입니다: ${id}`);
  return path.join(project.dir, DOCS_DIR, `${id}.md`);
}

/**
 * 문서 본문(마크다운). 본문 파일이 없으면 빈 문자열로 넘기지 않고 오류를 낸다:
 * 클라우드 동기화가 덜 된 상태에서 빈 화면을 띄우고 자동 저장하면 원고를 빈 파일로 덮게 된다.
 */
export function readDoc(project: Project, id: string): Promise<string> {
  // 저장·충돌 판정과 같은 열쇠로 돌려, 읽은 내용과 기준 해시가 어긋나지 않게 한다
  return withLock(project, id, async () => {
    const text = await peekDoc(project, id);
    project.known.set(id, hashOf(text));
    return text;
  });
}

/**
 * 본문을 읽기만 한다. 충돌 판정 기준(known)은 바꾸지 않는다:
 * 화면에 불러오지 않는 읽기(스냅샷 등)가 기준을 바꾸면, 화면의 옛 글이 다른 곳에서 바뀐 글을 충돌 없이 덮는다.
 */
export async function peekDoc(project: Project, id: string): Promise<string> {
  const file = docPath(project, id);
  try {
    return await readFile(file, 'utf8');
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code === 'ENOENT') throw new ProjectError(`본문 파일을 찾을 수 없습니다. 클라우드 동기화 중이면 끝난 뒤 다시 여세요: ${file}`);
    throw e;
  }
}

function findNode(nodes: BinderNode[], id: string): BinderNode | null {
  for (const n of nodes) {
    if (n.id === id) return n;
    const found = findNode(n.children, id);
    if (found) return found;
  }
  return null;
}

/**
 * 문서를 만든다. 빈 본문 파일을 먼저 쓰고 project.json을 저장한다:
 * 중간에 죽으면 바인더에 안 보이는 빈 파일만 남고, 바인더에 있는데 본문이 없는 문서는 생기지 않는다.
 */
export async function createDoc(
  project: Project,
  title: string,
  kind: DocKind,
  where: ({ section: Section } | { parentId: string }) & { index?: number } = { section: 'body' },
): Promise<string> {
  return withLock(project, BINDER_LOCK, () => createDocNow(project, title, kind, where));
}

async function createDocNow(project: Project, title: string, kind: DocKind, where: ({ section: Section } | { parentId: string }) & { index?: number }): Promise<string> {
  let siblings: BinderNode[];
  if ('parentId' in where) {
    const parent = Object.values(project.data.binder).map((roots) => findNode(roots, where.parentId)).find(Boolean);
    if (!parent) throw new ProjectError(`없는 문서입니다: ${where.parentId}`);
    siblings = parent.children;
  } else {
    if (!Object.hasOwn(project.data.binder, where.section)) throw new ProjectError(`없는 구역입니다: ${where.section}`);
    siblings = project.data.binder[where.section];
  }

  const id = newId();
  await atomicWrite(path.join(project.dir, DOCS_DIR, `${id}.md`), '');
  project.known.set(id, hashOf(''));
  project.data.docs[id] = newDocMeta(title, kind);
  const at = typeof where.index !== 'number' || !Number.isFinite(where.index) ? siblings.length : Math.max(0, Math.min(siblings.length, Math.trunc(where.index)));
  siblings.splice(at, 0, { id, children: [] });
  try {
    await saveProject(project);
  } catch (e) {
    // 메모리 상태를 저장된 파일과 맞춰 되돌린다
    delete project.data.docs[id];
    siblings.splice(siblings.findIndex((n) => n.id === id), 1);
    throw e;
  }
  return id;
}

/** 본문을 저장한다. 마지막으로 읽은 뒤 다른 곳에서 바뀌었으면 ConflictError (force면 덮어쓴다) */
export async function writeDoc(project: Project, id: string, markdown: string, opts: { force?: boolean } = {}): Promise<void> {
  await guardedWrite(project, id, docPath(project, id), markdown, !!opts.force, `문서 '${project.data.docs[id]?.title ?? id}'`);
}

/**
 * 화면을 거치지 않고 본문을 고친다 (전체 바꾸기). 고치기 전에 읽은 글(before)이 디스크에 그대로일 때만 쓴다.
 * 충돌 판정 기준은 쓰기에 성공했을 때만 옮긴다: 실패했는데 옮기면 화면의 옛 글이 다른 곳에서 바뀐 글을 덮을 수 있다.
 */
export function rewriteDoc(project: Project, id: string, before: string, after: string): Promise<void> {
  const file = docPath(project, id);
  return withLock(project, id, async () => {
    await atomicWrite(file, after, async () => {
      if ((await diskHash(file)) !== hashOf(before)) throw new ConflictError(id, `문서 '${project.data.docs[id]?.title ?? id}'이(가) 그사이 다른 곳에서 바뀌었습니다`);
    });
    project.known.set(id, hashOf(after));
  });
}

/** 디스크의 본문이 마지막으로 읽거나 쓴 내용과 다른지 (다른 곳에서 바뀜) */
export function changedOnDisk(project: Project, key: string): Promise<boolean> {
  const file = key === PROJECT_FILE ? path.join(project.dir, PROJECT_FILE) : docPath(project, key);
  // 저장 도중에 읽어 자기 저장을 남의 변경으로 오해하지 않게 같은 열쇠로 돌린다
  return withLock(project, key, async () => (await diskHash(file)) !== (project.known.get(key) ?? null));
}
