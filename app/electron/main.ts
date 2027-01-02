// InkBread 메인 프로세스: 창을 띄우고, 프로젝트 파일 읽기·쓰기를 화면 대신 맡는다.
import { app, BrowserWindow, dialog, ipcMain, nativeImage, shell } from 'electron';
import { randomUUID } from 'node:crypto';
import { access, readFile, stat } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { atomicWrite, cleanTempFiles, flushWrites } from '../core/atomicWrite.js';
import { backupProject } from '../core/backup.js';
import { addRefs, addWritten, duplicateDoc, emptyTrash, purgeDoc, imageType, MAX_COVER, moveDoc, readCover, removeRef, restoreDoc, saveRef, setBook, setCiting, setCollections, setTemplate, setTitle, setCover, setNamedList, setProjectTarget, setProofing, setSessionTarget, toggleBookmark, trashDoc, updateDocMeta, type DocMetaPatch, type MoveTarget } from '../core/binder.js';
import { collectBook, type ExportScope } from '../core/book.js';
import { bookToDocx } from '../core/docx.js';
import { bookToEpub } from '../core/epub.js';
import { EXPORT_TYPES, normalizeFormat, type ExportType } from '../core/exportFormat.js';
import { bookToHwpx } from '../core/hwpx.js';
import { addImported, readManuscript, splitDocs, wholeDoc, type Imported, type NewDoc } from '../core/importFile.js';
import { parseRis } from '../core/refImport.js';
import { searchZotero } from './zotero.js';
import { STORE_URLS } from '../core/stores.js';
import { bookToPdf } from './pdf.js';
import { findConflictFiles } from '../core/conflicts.js';
import { BINDER_LOCK, checkProjectName, ConflictError, createDoc, createProject, idle, openProject, peekDoc, readDoc, untitledName, withLock, writeDoc, type Project } from '../core/project.js';
import { countDocs } from '../core/docCounts.js';
import type { FindOptions } from '../core/findText.js';
import { replaceInProject, searchProject } from '../core/projectSearch.js';
import { PROOF_KINDS, type ProofKind } from '../core/proof.js';
import { proofProject } from '../core/projectProof.js';
import { misspelled, suggestions } from './spell.js';
import { addRecent, loadRecent, normalizePlace, removeRecent, updateRecent } from '../core/recent.js';
import { flushSettings, loadSettings, removeFormat, saveFormat, updateExports, updateView } from '../core/settings.js';
import { createSnapshot, deleteSnapshot, listSnapshots, readSnapshot, restoreSnapshot } from '../core/snapshots.js';
import { REF_TEXT, type Collection, type DocKind, type Label, type Ref, type References, type Target } from '../core/schema.js';
import type { NewDocWhere, OpenedProject, Result } from './api.js';
import { HOME, popupMenu, setupEditMenu, setupMenu } from './menu.js';
import { setupUpdater } from './updater.js';
import { watchProject } from './watch.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const appRoot = path.join(here, '..', '..');
const indexHtml = path.join(appRoot, 'dist', 'index.html');
const recentFile = () => path.join(app.getPath('userData'), 'recent.json');
const backupRoot = () => path.join(app.getPath('userData'), 'backups');
const settingsFile = () => path.join(app.getPath('userData'), 'settings.json');
// 글을 쓰는 동안 이 간격으로 백업한다 (바뀐 게 있을 때만). 닫을 때도 백업한다
const BACKUP_EVERY_MS = 30 * 60_000;

// 자동 테스트가 사용자의 최근 목록·백업을 건드리지 않게 설정 폴더를 바꿀 수 있다
if (process.env.INKBREAD_USER_DATA) app.setPath('userData', process.env.INKBREAD_USER_DATA);

// 같은 프로젝트를 두 InkBread가 동시에 쓰지 않게 앱은 하나만 띄운다
// 이미 떠 있으면 바로 끝낸다 (quit은 비동기라 그사이 창이 하나 더 뜰 수 있다)
if (!app.requestSingleInstanceLock()) app.exit(0);

let win: BrowserWindow | null = null;
// 지금은 창 하나에 프로젝트 하나
let current: { project: Project; session: string; stopWatch: () => void; dirty: boolean; backupTimer: NodeJS.Timeout } | null = null;

function createWindow() {
  win = new BrowserWindow({
    width: 1280,
    height: 860,
    minWidth: 800,
    minHeight: 560,
    title: 'InkBread',
    webPreferences: {
      preload: path.join(here, 'preload.cjs'),
      contextIsolation: true,
      sandbox: true,
      nodeIntegration: false,
    },
  });
  // 파일 API가 열린 창이 다른 페이지로 넘어가지 않게 막는다 (끌어다 놓은 HTML, 링크, 새 창, webview)
  const appUrl = pathToFileURL(indexHtml).href;
  win.webContents.on('will-navigate', (e, url) => {
    if (url !== appUrl) e.preventDefault();
  });
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  win.webContents.on('will-attach-webview', (e) => e.preventDefault());
  // 화면이 쓸 수 있는 권한: 내 컴퓨터 글꼴 목록(보기 설정), 클립보드에 쓰기(복사 기능). 우리 창의 맨 위 화면에서 온 요청만
  const ses = win.webContents.session;
  const ALLOWED = new Set(['local-fonts', 'clipboard-sanitized-write']);
  ses.setPermissionRequestHandler((wc, permission, done, details) => done(wc === win?.webContents && details.isMainFrame && ALLOWED.has(permission)));
  ses.setPermissionCheckHandler((wc, permission, _origin, details) => wc === win?.webContents && details.isMainFrame !== false && ALLOWED.has(permission));
  win.on('close', onWindowClose);
  setupEditMenu(
    win,
    () => !!current && canFormat,
    (command) => win?.webContents.send('event:menu', command),
  );
  win.loadFile(indexHtml);
  win.on('closed', () => (win = null));
}

// ---- 창 닫기: 화면에 남은 글을 저장하고, 쓰기를 마치고, 백업한 뒤 닫는다 ----

let shuttingDown: Promise<boolean> | null = null;
/** 만들고 있는 내보내기 파일. 끝내기 전에 기다린다 */
let writingExport: Promise<void> | null = null;
let closeConfirmed = false;

/**
 * 창 닫기와 앱 끝내기(Cmd+Q)가 같이 쓰는 마무리: 화면의 남은 글 저장 → 잠금 작업·쓰기 마치기 → 백업.
 * 화면이 글을 다 저장하지 못했으면(충돌·디스크 오류·화면 멈춤) 사용자에게 묻고, 돌아가기를 고르면 닫지 않는다(false).
 */
function shutdown(): Promise<boolean> {
  shuttingDown ??= (async () => {
    try {
      const saved = await askRendererToFlush();
      if (!saved && win) {
        const { response } = await dialog.showMessageBox(win, {
          type: 'warning',
          message: '저장하지 못한 글이 있습니다',
          detail: '충돌이나 저장 오류로 화면의 글 일부를 저장하지 못했습니다. 지금 닫으면 그 글은 사라집니다. 돌아가서 화면의 안내를 처리하거나 글을 복사해 두세요.',
          buttons: ['돌아가기', '저장하지 않고 닫기'],
          defaultId: 0,
          cancelId: 0,
        });
        if (response === 0) {
          // 늦게라도 다 저장하면 화면이 스스로 입력을 막는다. 닫지 않기로 했으니 풀게 한다
          win?.webContents.send('event:stay');
          return false;
        }
      }
      await writingExport?.catch(() => {});
      await closeCurrent();
      await flushSettings(); // 줄 서 있는 보기 설정 저장까지
      closeConfirmed = true;
      return true;
    } finally {
      shuttingDown = null;
    }
  })();
  return shuttingDown;
}

/** 화면에 남은 글을 저장하게 하고 결과를 받는다. 10초 안에 답이 없으면 저장 못 한 것으로 본다 */
function askRendererToFlush(timeoutMs = 10_000): Promise<boolean> {
  return new Promise((resolve) => {
    if (!win || !current) return resolve(true);
    const token = randomUUID();
    const done = (_e: unknown, t: string, saved: unknown) => {
      if (t !== token) return;
      clearTimeout(timer);
      ipcMain.removeListener('event:flushed', done);
      resolve(saved === true);
    };
    const timer = setTimeout(() => {
      ipcMain.removeListener('event:flushed', done);
      resolve(false);
    }, timeoutMs);
    ipcMain.on('event:flushed', done);
    win.webContents.send('event:flush', token);
  });
}

function onWindowClose(e: Electron.Event) {
  if (closeConfirmed) return;
  e.preventDefault();
  void shutdown().then((ok) => ok && win?.close());
}

/** 바인더 작업과 겹치지 않게 백업한다 (project.json과 본문이 서로 다른 시점으로 담기지 않게) */
const backupLocked = (project: Project) => withLock(project, BINDER_LOCK, () => backupProject(project, backupRoot()));

async function closeCurrent() {
  if (!current) return void (await flushWrites());
  const c = current;
  current = null;
  picked = null;
  c.stopWatch();
  clearInterval(c.backupTimer);
  // 이미 받은 저장·바인더 작업(잠금 대기열)을 끝낸 뒤 파일 쓰기를 마친다
  await idle(c.project);
  await flushWrites();
  if (c.dirty) await backupLocked(c.project).catch((err) => console.error('[backup]', err));
}

// ---- 메뉴 막대·업데이트 ----

const updater = setupUpdater({ getWindow: () => win, shutdown });
let canFormat = false;
let menuSeq = 0;
/** 열린 프로젝트·최근 목록·보는 화면이 바뀔 때마다 메뉴를 다시 만든다 */
async function refreshMenu() {
  const seq = ++menuSeq;
  const recent = await loadRecent(recentFile()).catch(() => []);
  if (seq !== menuSeq) return; // 더 새것이 있다
  setupMenu(
    { project: !!current, format: !!current && canFormat, recent },
    {
      command: (command, arg) => win?.webContents.send('event:menu', command, arg),
      checkUpdate: () => void updater.checkManually(),
      licenses: () => void shell.openPath(app.isPackaged ? path.join(process.resourcesPath, 'licenses.txt') : path.join(appRoot, 'build', 'licenses.txt')),
    },
  );
}

// ---- IPC ----

// 예외를 화면에 보여줄 문장으로 바꾼다. 우리 창에서 온 요청만 받는다
function handle<T>(channel: string, fn: (...args: unknown[]) => Promise<T>) {
  ipcMain.handle(channel, async (e, ...args): Promise<Result<T>> => {
    if (!win || e.sender !== win.webContents) return { ok: false, error: '알 수 없는 요청입니다' };
    try {
      return { ok: true, value: await fn(...args) };
    } catch (err) {
      if (!(err instanceof ConflictError)) console.error(`[${channel}]`, err);
      return { ok: false, error: err instanceof Error ? err.message : String(err), ...(err instanceof ConflictError ? { code: 'conflict' as const } : {}) };
    }
  });
}

function str(v: unknown, what: string): string {
  if (typeof v !== 'string') throw new Error(`${what} 값이 잘못됐습니다`);
  return v;
}

function obj(v: unknown, what: string): Record<string, unknown> {
  if (typeof v !== 'object' || v === null || Array.isArray(v)) throw new Error(`${what} 값이 잘못됐습니다`);
  return v as Record<string, unknown>;
}

async function setCurrent(project: Project): Promise<OpenedProject> {
  await closeCurrent();
  const session = randomUUID();
  const stopWatch = watchProject(project, (change) => win?.webContents.send('event:external-change', change));
  const backupTimer = setInterval(async () => {
    if (!current || current.session !== session || !current.dirty) return;
    current.dirty = false;
    await backupLocked(project).catch((err) => {
      console.error('[backup]', err);
      // 다음 주기나 닫을 때 다시 백업하게 표시를 되돌린다
      if (current?.session === session) current.dirty = true;
    });
  }, BACKUP_EVERY_MS);
  current = { project, session, stopWatch, dirty: false, backupTimer };
  // 최근 목록 저장이 실패해도 프로젝트는 연 상태로 둔다
  const recent = await addRecent(recentFile(), { dir: project.dir, title: project.data.title }).catch((err) => console.error('[recent]', err));
  const known = recent ?? (await loadRecent(recentFile()).catch(() => []));
  win?.setTitle(`${project.data.title} — InkBread`);
  void refreshMenu();
  return { dir: project.dir, data: project.data, session, place: normalizePlace(known.find((e) => path.resolve(e.dir) === path.resolve(project.dir))?.place), conflicts: await findConflictFiles(project).catch(() => []) };
}

/** 이번 세션의 프로젝트. 바꾸는 요청이면 백업할 거리가 생겼다고 표시한다 */
function projectFor(session: unknown, changes = false): Project {
  if (!current) throw new Error('열린 프로젝트가 없습니다');
  if (session !== current.session) throw new Error('이미 닫았거나 바뀐 프로젝트입니다');
  if (changes) current.dirty = true;
  return current.project;
}

async function pickFolder(title: string, buttonLabel: string, canCreate: boolean): Promise<string | null> {
  const properties: ('openDirectory' | 'createDirectory')[] = canCreate ? ['openDirectory', 'createDirectory'] : ['openDirectory'];
  const opts = { title, buttonLabel, properties };
  const r = win ? await dialog.showOpenDialog(win, opts) : await dialog.showOpenDialog(opts);
  return r.canceled || r.filePaths.length === 0 ? null : r.filePaths[0];
}

handle('menu:set-format', async (enabled) => {
  canFormat = enabled === true;
  await refreshMenu();
  return null;
});
handle('menu:popup', async (labels) => {
  if (!Array.isArray(labels)) throw new Error('메뉴 값이 잘못됐습니다');
  return win && popupMenu(win, labels.map((l) => (l === null ? null : str(l, '메뉴'))));
});
handle('update:state', async () => updater.state());
handle('update:download', async () => {
  await updater.download();
  return null;
});
handle('update:install', async () => {
  await updater.install();
  return null;
});
handle('update:open-notes', async () => {
  await shell.openExternal(HOME);
  return null;
});

handle('settings:get', () => loadSettings(settingsFile()));
handle('settings:update-view', (patch) => updateView(settingsFile(), obj(patch, '보기 설정')));

handle('settings:update-exports', (patch) => updateExports(settingsFile(), obj(patch, '내보내기 설정')));
handle('settings:save-format', (format) => saveFormat(settingsFile(), obj(format, '서식')));
handle('settings:remove-format', (id) => removeFormat(settingsFile(), str(id, '서식 ID')));

handle('project:recent', () => loadRecent(recentFile()));
handle('project:forget-recent', async (dir) => {
  const list = await removeRecent(recentFile(), str(dir, '폴더'));
  void refreshMenu();
  return list;
});

handle('project:save-place', async (session, place) => {
  await updateRecent(recentFile(), projectFor(session).dir, { place: normalizePlace(place) });
  return null;
});
handle('project:reveal', async (dir) => {
  // 화면이 임의 경로를 열지 못하게 열린 프로젝트와 최근 목록에 있는 것만
  const target = path.resolve(str(dir, '폴더'));
  const known = [current?.project.dir, ...(await loadRecent(recentFile())).map((e) => e.dir)];
  if (!known.some((d) => d && path.resolve(d) === target)) throw new Error('최근 목록에 없는 프로젝트입니다');
  await access(target).catch(() => Promise.reject(new Error(`폴더를 찾을 수 없습니다. 옮겼거나 지웠을 수 있습니다: ${target}`)));
  shell.showItemInFolder(target);
  return null;
});

handle('project:create', async (name, template) => {
  const n = str(name, '이름');
  const problem = n.trim() ? checkProjectName(n) : null; // 이름은 나중에 정해도 된다
  if (problem) throw new Error(problem);
  const parent = await pickFolder('프로젝트를 만들 위치', '여기에 만들기', true);
  if (!parent) return null;
  return setCurrent(await createProject(parent, n.trim() ? n : await untitledName(parent), str(template, '템플릿')));
});

handle('project:open', async () => {
  const dir = await pickFolder('프로젝트 폴더 열기', '열기', false);
  if (!dir) return null;
  return setCurrent(await openProject(dir));
});

handle('project:open-recent', async (dir) => {
  // 화면이 임의 경로를 열지 못하게 최근 목록에 있는 것만 연다.
  // 열기에 실패해도 목록에서 지우지 않는다 (외장 드라이브가 잠깐 빠졌거나 동기화 중일 수 있다)
  const target = path.resolve(str(dir, '경로'));
  const entry = (await loadRecent(recentFile())).find((e) => path.resolve(e.dir) === target);
  if (!entry) throw new Error('최근 목록에 없는 프로젝트입니다');
  return setCurrent(await openProject(entry.dir));
});

handle('project:close', async () => {
  await closeCurrent();
  win?.setTitle('InkBread');
  canFormat = false;
  void refreshMenu();
  return null;
});

handle('binder:create', async (session, title, kind, where) => {
  const p = projectFor(session, true);
  if (kind !== 'folder' && kind !== 'text') throw new Error('종류 값이 잘못됐습니다');
  const id = await createDoc(p, str(title, '제목'), kind as DocKind, obj(where, '위치') as NewDocWhere);
  return { id, data: p.data };
});
handle('binder:update', async (session, id, patch) => {
  const p = projectFor(session, true);
  await updateDocMeta(p, str(id, '문서 ID'), obj(patch, '문서 정보') as DocMetaPatch);
  return p.data;
});
handle('binder:move', async (session, id, target) => {
  const p = projectFor(session, true);
  await moveDoc(p, str(id, '문서 ID'), obj(target, '옮길 곳') as MoveTarget);
  return p.data;
});
handle('binder:trash', async (session, id) => {
  const p = projectFor(session, true);
  await trashDoc(p, str(id, '문서 ID'));
  return p.data;
});
handle('binder:restore', async (session, id) => {
  const p = projectFor(session, true);
  await restoreDoc(p, str(id, '문서 ID'));
  return p.data;
});
handle('binder:empty-trash', async (session) => {
  const p = projectFor(session, true);
  // 아주 지우기 전에 백업을 남긴다 (실패하면 지우지 않는다)
  await emptyTrash(p, () => backupProject(p, backupRoot()).then(() => {}));
  return p.data;
});
handle('binder:duplicate', async (session, id) => {
  const p = projectFor(session, true);
  const copy = await duplicateDoc(p, str(id, '문서 ID'));
  return { id: copy, data: p.data };
});
handle('binder:purge', async (session, id, confirmed) => {
  if (!Array.isArray(confirmed)) throw new Error('확인한 문서 값이 잘못됐습니다');
  const p = projectFor(session, true);
  await purgeDoc(p, str(id, '문서 ID'), confirmed.map((c) => str(c, '문서 ID')), () => backupProject(p, backupRoot()).then(() => {}));
  return p.data;
});
handle('binder:set-list', async (session, kind, items) => {
  const p = projectFor(session, true);
  if (kind !== 'statuses' && kind !== 'labels') throw new Error('목록 종류가 잘못됐습니다');
  if (!Array.isArray(items)) throw new Error('목록 값이 잘못됐습니다');
  await setNamedList(p, kind, items.map((i) => obj(i, '항목') as unknown as Label));
  return p.data;
});
handle('binder:set-collections', async (session, items) => {
  const p = projectFor(session, true);
  if (!Array.isArray(items)) throw new Error('목록 값이 잘못됐습니다');
  await setCollections(p, items.map((i) => obj(i, '컬렉션') as unknown as Collection));
  return p.data;
});
handle('binder:toggle-bookmark', async (session, id) => {
  const p = projectFor(session, true);
  await toggleBookmark(p, str(id, '문서 ID'));
  return p.data;
});
handle('binder:add-written', async (session, byDay) => {
  const p = projectFor(session, true);
  await addWritten(p, obj(byDay, '작성 기록') as Record<string, number>);
  return p.data;
});
handle('binder:set-session-target', async (session, target) => {
  const p = projectFor(session, true);
  await setSessionTarget(p, target as number | null);
  return p.data;
});
handle('binder:set-template', async (session, id) => {
  const p = projectFor(session, true);
  await setTemplate(p, str(id, '템플릿'));
  return p.data;
});
handle('binder:set-title', async (session, title) => {
  const p = projectFor(session, true);
  await setTitle(p, str(title, '이름'));
  await updateRecent(recentFile(), p.dir, { title: p.data.title }).catch((err) => console.error('[recent]', err));
  // 저장하는 동안 다른 프로젝트를 열었으면 창 제목은 그 프로젝트의 것이다
  if (current?.session === session) win?.setTitle(`${p.data.title} — InkBread`);
  void refreshMenu();
  return p.data;
});
handle('binder:set-target', async (session, target) => {
  const p = projectFor(session, true);
  await setProjectTarget(p, target === null ? null : (obj(target, '목표 분량') as unknown as Target));
  return p.data;
});

handle('doc:read', (session, id) => readDoc(projectFor(session), str(id, '문서 ID')));
handle('doc:peek', async (session, ids) => {
  const p = projectFor(session);
  if (!Array.isArray(ids)) throw new Error('문서 목록 값이 잘못됐습니다');
  const out: Record<string, string | null> = {};
  for (const id of ids) out[str(id, '문서 ID')] = await peekDoc(p, id).catch(() => null);
  return out;
});
handle('doc:write', async (session, id, markdown, force) => {
  await writeDoc(projectFor(session, true), str(id, '문서 ID'), str(markdown, '본문'), { force: force === true });
  return null;
});

handle('doc:counts', (session, id) => countDocs(projectFor(session), id === undefined ? undefined : str(id, '문서 ID')));

function findOptions(v: unknown): FindOptions {
  const o = obj(v, '찾기 조건');
  return { query: str(o.query, '찾을 말'), matchCase: o.matchCase === true };
}
handle('search:find', (session, options) => searchProject(projectFor(session), findOptions(options)));
handle('search:replace', (session, ids, options, replacement, openId) => {
  if (!Array.isArray(ids)) throw new Error('문서 목록 값이 잘못됐습니다');
  return replaceInProject(
    projectFor(session, true),
    ids.map((id) => str(id, '문서 ID')),
    findOptions(options),
    str(replacement, '바꿀 말'),
    openId === null ? null : str(openId, '문서 ID'),
  );
});

const strings = (v: unknown, what: string): string[] => {
  if (!Array.isArray(v)) throw new Error(`${what} 값이 잘못됐습니다`);
  return v.map((s) => str(s, what));
};
handle('proof:check', (session, kind) => {
  if (!PROOF_KINDS.includes(kind as ProofKind)) throw new Error('교정 종류가 잘못됐습니다');
  return proofProject(projectFor(session), kind as ProofKind, misspelled);
});
handle('proof:set-proofing', async (session, patch) => {
  const p = projectFor(session, true);
  const { terms, words } = obj(patch, '교정 사전');
  if (terms !== undefined && !Array.isArray(terms)) throw new Error('표기 목록 값이 잘못됐습니다');
  await setProofing(p, {
    ...(terms ? { terms: (terms as unknown[]).map((t) => ({ wrong: str(obj(t, '표기').wrong, '틀린 표기'), right: str(obj(t, '표기').right, '맞는 표기') })) } : {}),
    ...(words ? { words: strings(words, '낱말') } : {}),
  });
  return p.data;
});
handle('proof:misspelled', async (words) => misspelled(strings(words, '낱말')));
handle('proof:suggest', async (word) => suggestions(str(word, '낱말')));

// ---- 참고문헌 ----

// 형식은 저장할 때 validateProject가 다시 본다. 여기서는 모르는 칸이 섞이지 않게만 한다
function refOf(v: unknown): Omit<Ref, 'id'> & { id?: string } {
  const o = obj(v, '출처');
  return {
    ...(o.id === undefined ? {} : { id: str(o.id, '출처 ID') }),
    type: str(o.type, '종류') as Ref['type'],
    ...(Object.fromEntries(REF_TEXT.map((k) => [k, str(o[k], '출처')])) as Record<(typeof REF_TEXT)[number], string>),
    source: o.source === null ? null : str(o.source, '가져온 곳'),
  };
}
handle('refs:set-citing', async (session, patch) => {
  const p = projectFor(session, true);
  const { style, list } = obj(patch, '인용 설정');
  await setCiting(p, { style: style as References['style'], list: list as References['list'] });
  return p.data;
});
handle('refs:save', async (session, ref) => {
  const p = projectFor(session, true);
  const id = await saveRef(p, refOf(ref));
  return { id, data: p.data };
});
handle('refs:remove', async (session, id) => {
  const p = projectFor(session, true);
  await removeRef(p, str(id, '출처 ID'));
  return p.data;
});
handle('refs:import-ris', async (session) => {
  projectFor(session);
  if (!win) return null;
  const r = await dialog.showOpenDialog(win, { title: 'RIS 파일 가져오기', buttonLabel: '가져오기', properties: ['openFile'], filters: [{ name: 'RIS (참고문헌)', extensions: ['ris', 'txt'] }] });
  if (r.canceled || !r.filePaths[0]) return null;
  if ((await stat(r.filePaths[0])).size > 20 * 1024 * 1024) throw new Error('파일이 너무 큽니다');
  const found = parseRis(await readFile(r.filePaths[0], 'utf8'));
  if (!found.length) throw new Error('이 파일에서 출처를 찾지 못했습니다. RIS 형식인지 확인하세요.');
  const p = projectFor(session, true);
  return { found: found.length, added: await addRefs(p, found), data: p.data };
});
handle('refs:zotero', (query) => searchZotero(str(query, '찾을 말')));

// ---- 가져오기 ----

/** 고른 파일. 넣는 방법을 정할 때까지 여기 둔다 */
let picked: { session: unknown; file: Imported; parts: NewDoc[] | null } | null = null;
const MAX_IMPORT = 300 * 1024 * 1024;
handle('import:pick', async (session) => {
  projectFor(session);
  if (!win) return null;
  const r = await dialog.showOpenDialog(win, { title: '파일 가져오기', buttonLabel: '고르기', properties: ['openFile'], filters: [{ name: '워드·한글 문서', extensions: ['docx', 'hwpx', 'hwp', 'doc'] }] });
  if (r.canceled || !r.filePaths[0]) return null;
  if ((await stat(r.filePaths[0])).size > MAX_IMPORT) throw new Error('파일이 너무 큽니다');
  return preview(session, path.basename(r.filePaths[0]), new Uint8Array(await readFile(r.filePaths[0])));
});
/** 창에 끌어다 놓은 파일. 화면이 읽은 내용을 받는다 (화면에 경로를 주지 않는다) */
handle('import:dropped', async (session, name, data) => {
  projectFor(session);
  if (!(data instanceof Uint8Array) || data.length > MAX_IMPORT) throw new Error('파일이 너무 큽니다');
  return preview(session, path.basename(str(name, '파일 이름')), data);
});
function preview(session: unknown, name: string, data: Uint8Array) {
  const file = readManuscript(name, data);
  const parts = splitDocs(file);
  picked = { session, file, parts };
  const flat = (docs: NewDoc[], depth: number): { title: string; depth: number }[] => docs.flatMap((d) => [{ title: d.title, depth }, ...flat(d.children, depth + 1)]);
  return { name: file.name, parts: parts && flat(parts, 0), lost: file.lost };
}
handle('import:run', async (session, split) => {
  const p = projectFor(session, true);
  if (!picked || picked.session !== session) throw new Error('가져올 파일을 다시 고르세요');
  const { file, parts } = picked;
  const id = await addImported(p, split === true && parts ? [{ title: file.name, markdown: () => '', children: parts }] : [wholeDoc(file)]);
  picked = null;
  return { id, data: p.data };
});
handle('import:drop', async () => {
  picked = null;
  return null;
});

// ---- 내보내기 ----

handle('export:set-book', async (session, patch) => {
  const p = projectFor(session, true);
  const o = obj(patch, '책 정보');
  await setBook(p, Object.fromEntries(['author', 'publisher', 'isbn', 'description'].filter((k) => o[k] !== undefined).map((k) => [k, str(o[k], '책 정보')])));
  return p.data;
});
handle('export:pick-cover', async (session) => {
  projectFor(session);
  const r = await dialog.showOpenDialog(win!, { title: '표지 그림', buttonLabel: '고르기', properties: ['openFile'], filters: [{ name: '그림 (JPG, PNG)', extensions: ['jpg', 'jpeg', 'png'] }] });
  if (r.canceled || !r.filePaths[0]) return null;
  // 큰 파일을 통째로 읽기 전에 크기부터 본다
  if ((await stat(r.filePaths[0])).size > MAX_COVER) throw new Error('표지 그림이 너무 큽니다. 10MB보다 작은 그림을 고르세요.');
  const data = await readFile(r.filePaths[0]);
  const type = imageType(data);
  if (!type || nativeImage.createFromBuffer(data).isEmpty()) throw new Error('읽을 수 없는 그림입니다. JPG나 PNG 파일을 고르세요.');
  const p = projectFor(session, true);
  await setCover(p, { type, data: new Uint8Array(data) });
  return p.data;
});
handle('export:cover-info', async (session) => {
  const cover = await readCover(projectFor(session));
  if (!cover) return null;
  const { width, height } = nativeImage.createFromBuffer(Buffer.from(cover.data)).getSize();
  if (!width || !height) throw new Error('표지 그림을 읽지 못했습니다');
  return { type: cover.type, width, height, bytes: cover.data.length };
});
handle('export:open-link', async (url) => {
  // 화면이 임의 주소를 열지 못하게 서점 안내에 적은 주소만
  if (!STORE_URLS.has(str(url, '주소'))) throw new Error('열 수 없는 주소입니다');
  await shell.openExternal(url as string);
  return null;
});
handle('export:remove-cover', async (session) => {
  const p = projectFor(session, true);
  await setCover(p, null);
  return p.data;
});

const TYPE_NAME: Record<ExportType, string> = { docx: '워드 문서', hwpx: '한글 문서', pdf: 'PDF', epub: '전자책' };
/** 마지막으로 내보낸 파일. 화면이 임의 경로를 열지 못하게 여기서만 기억한다 */
let lastExport: string | null = null;
handle('export:run', async (session, options) => {
  const p = projectFor(session);
  const o = obj(options, '내보내기');
  const type = o.type as ExportType;
  if (!EXPORT_TYPES.includes(type)) throw new Error('파일 형식이 잘못됐습니다');
  const scope: ExportScope = o.scope === 'all' || o.scope === 'body' ? o.scope : { docId: str(obj(o.scope, '범위').docId, '문서 ID') };
  const format = normalizeFormat(o.format);
  const part = typeof scope === 'object' ? ` - ${p.data.docs[scope.docId]?.title ?? ''}` : '';
  const name = `${p.data.title}${part}`.replace(/[<>:"/\\|?*\u0000-\u001f]/g, ' ').trim() || '원고';
  // 고르는 창을 띄우기 전에 다 모은다: 내보낼 수 없으면 바로 알리고, 창이 떠 있는 동안 바뀐 것이 섞이지 않게
  const book = await collectBook(p, scope, format);
  const ready = type === 'docx' ? bookToDocx(book, format) : type === 'hwpx' ? bookToHwpx(book, format) : type === 'epub' ? bookToEpub(book, format, await readCover(p)) : null;
  if (!win) return null;
  const r = await dialog.showSaveDialog(win, { title: '내보내기', buttonLabel: '내보내기', defaultPath: path.join(app.getPath('documents'), `${name}.${type}`), filters: [{ name: TYPE_NAME[type], extensions: [type] }] });
  if (r.canceled || !r.filePath) return null;
  const file = r.filePath;
  writingExport = (async () => atomicWrite(file, ready ?? (await bookToPdf(book, format, appRoot))))();
  await writingExport;
  lastExport = file;
  return path.basename(file);
});
handle('export:open', async () => {
  const problem = lastExport && (await shell.openPath(lastExport));
  if (problem) throw new Error(`파일을 열지 못했습니다. ‘폴더에서 보기’로 찾아 여세요. (${problem})`);
  return null;
});
handle('export:reveal', async () => {
  if (lastExport) shell.showItemInFolder(lastExport);
  return null;
});

handle('snapshot:read', (session, id, snapId) => readSnapshot(projectFor(session), str(id, '문서 ID'), str(snapId, '스냅샷 ID')));
handle('snapshot:list', (session, id) => listSnapshots(projectFor(session), str(id, '문서 ID')));
handle('snapshot:create', (session, id, name, body) =>
  createSnapshot(projectFor(session, true), str(id, '문서 ID'), str(name, '이름'), new Date(), body === undefined ? undefined : str(body, '본문')),
);
handle('snapshot:restore', (session, id, snapId) => restoreSnapshot(projectFor(session, true), str(id, '문서 ID'), str(snapId, '스냅샷 ID')));
handle('snapshot:remove', async (session, id, snapId) => {
  await deleteSnapshot(projectFor(session, true), str(id, '문서 ID'), str(snapId, '스냅샷 ID'));
  return null;
});

app.on('second-instance', () => {
  if (win?.isMinimized()) win.restore();
  win?.focus();
});

// Cmd+Q 등으로 끝낼 때도 창 닫기와 같은 마무리를 거친다
app.on('before-quit', (e) => {
  if (closeConfirmed) return;
  e.preventDefault();
  void shutdown().then((ok) => ok && app.quit());
});

app.whenReady().then(() => {
  // 강제 종료로 남은 설정·최근 목록 임시 파일 정리 (10분 넘은 것만)
  void cleanTempFiles(app.getPath('userData')).catch(() => {});
  void refreshMenu();
  createWindow();
  updater.start();
});
app.on('window-all-closed', () => app.quit());
