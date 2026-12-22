// 앱 설정 (원고와 따로, 앱 설정 폴더의 settings.json). 원고 화면 보기 설정과 내보내기 서식.
// 원고 파일에는 저장하지 않는다 (SPEC 4장: 보기 설정은 작가 화면의 취향이라 원고를 바꾸지 않는다).
import { mkdir, readFile } from 'node:fs/promises';
import path from 'node:path';
import { atomicWrite } from './atomicWrite.js';
import { DEFAULT_EXPORTS, normalizeExports, normalizeFormat, type ExportSettings } from './exportFormat.js';
import { DEFAULT_VIEW, normalizeView, type ViewSettings } from './viewSettings.js';

export { cleanFontFamily, normalizeView, VIEW_LIMITS, type ViewSettings } from './viewSettings.js';

export interface AppSettings {
  view: ViewSettings;
  exports: ExportSettings;
}

export const DEFAULT_SETTINGS: AppSettings = { view: DEFAULT_VIEW, exports: DEFAULT_EXPORTS };

type RawSettings = Record<string, unknown>;

/**
 * 설정 파일을 원래 모양 그대로 읽는다. 없으면 {}. JSON이 깨졌으면 {}(읽을 수 없는 내용은 지킬 수도 없다).
 * 그 밖의 읽기 오류(잠김·권한 등)는 던진다: 기본값으로 덮어 저장하면 작가의 설정이 사라진다
 */
async function readRaw(file: string): Promise<RawSettings> {
  let text: string;
  try {
    text = await readFile(file, 'utf8');
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code === 'ENOENT') return {};
    throw e;
  }
  try {
    const raw = JSON.parse(text.replace(/^\uFEFF/, ''));
    return typeof raw === 'object' && raw !== null && !Array.isArray(raw) ? raw : {};
  } catch {
    return {};
  }
}

let queue: Promise<unknown> = Promise.resolve();
// 설정 읽기·쓰기는 모두 이 줄에 서서 하나씩 (쓰는 중에 읽어 옛 값을 받지 않게)
function enqueue<T>(fn: () => Promise<T>): Promise<T> {
  const next = queue.then(fn);
  queue = next.catch(() => {});
  return next;
}

const toSettings = (raw: RawSettings): AppSettings => ({ view: normalizeView(raw.view), exports: normalizeExports(raw.exports) });

/** 설정을 읽는다. 어떤 이유로든 못 읽으면 기본값 (설정 때문에 앱이 안 열리면 안 된다) */
export function loadSettings(file: string): Promise<AppSettings> {
  return enqueue(async () => {
    try {
      return toSettings(await readRaw(file));
    } catch {
      return structuredClone(DEFAULT_SETTINGS);
    }
  });
}

/**
 * 설정 한 칸을 바꿔 저장하고, 고쳐진 전체 설정을 돌려준다. 여러 번 겹쳐 와도 순서대로.
 * 파일의 다른 항목(나중 버전이 넣은 설정 등)은 그대로 둔다
 */
function update(file: string, change: (cur: AppSettings) => Partial<AppSettings>): Promise<AppSettings> {
  return enqueue(async () => {
    const raw = await readRaw(file); // 못 읽으면 저장하지 않고 오류
    const cur = toSettings(raw);
    const changed = change(cur);
    await mkdir(path.dirname(file), { recursive: true });
    await atomicWrite(file, JSON.stringify({ ...raw, ...changed }, null, 2) + '\n');
    return { ...cur, ...changed };
  });
}

const objOf = (v: unknown) => (typeof v === 'object' && v ? v : {});

export const updateView = (file: string, patch: unknown) => update(file, ({ view }) => ({ view: normalizeView({ ...view, ...objOf(patch) }, view) }));

/** 마지막에 고른 파일 형식·서식 */
export const updateExports = (file: string, patch: unknown) => update(file, ({ exports }) => ({ exports: normalizeExports({ ...exports, ...objOf(patch), formats: exports.formats }) }));

/**
 * 서식 한 건을 더하거나 고치고 고른다. 목록을 통째로 받지 않는다:
 * 화면이 설정을 잠깐 못 읽어 빈 목록을 들고 있으면 작가가 만든 서식을 모두 지우게 된다
 */
export const saveFormat = (file: string, value: unknown) =>
  update(file, ({ exports }) => {
    const f = normalizeFormat(value);
    const has = exports.formats.some((x) => x.id === f.id);
    return { exports: normalizeExports({ ...exports, formats: has ? exports.formats.map((x) => (x.id === f.id ? f : x)) : [...exports.formats, f], formatId: f.id }) };
  });

export const removeFormat = (file: string, id: string) => update(file, ({ exports }) => ({ exports: normalizeExports({ ...exports, formats: exports.formats.filter((f) => f.id !== id) }) }));

/** 앱을 끄기 전에: 줄 서 있는 설정 저장을 모두 마친다 */
export function flushSettings(): Promise<void> {
  return enqueue(async () => {});
}
