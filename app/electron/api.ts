// 화면(src/)과 메인 프로세스가 주고받는 형식. preload와 화면이 같이 쓴다.
import type { BookInfo, Collection, DocKind, Label, NamedItem, ProjectFile, Ref, References, Section, Target, Term } from '../core/schema.js';
import type { Place, RecentEntry } from '../core/recent.js';
import type { DocMetaPatch, MoveTarget } from '../core/binder.js';
import type { SnapshotInfo } from '../core/snapshots.js';
import type { ConflictFile } from '../core/conflicts.js';
import type { AppSettings } from '../core/settings.js';
import type { Counts } from '../core/counts.js';
import type { FindOptions } from '../core/findText.js';
import type { ReplaceResult, SearchResult } from '../core/projectSearch.js';
import type { ProofResult } from '../core/projectProof.js';
import type { ProofKind } from '../core/proof.js';
import type { ExportScope } from '../core/book.js';
import type { Lost } from '../core/importPara.js';
import type { ExportChoice, ExportFormat, ExportType } from '../core/exportFormat.js';
import type { CoverInfo } from '../core/stores.js';
import type { ViewSettings } from '../core/viewSettings.js';

export type FormatCommand = 'bold' | 'italic' | 'h1' | 'h2' | 'body' | 'quote' | 'scene' | 'note' | 'link' | 'undo' | 'redo';
/** 메뉴 막대에서 화면으로 보내는 명령 */
export type MenuCommand =
  | FormatCommand
  | 'new-doc'
  | 'new-folder'
  | 'rename'
  | 'duplicate'
  | 'open-project'
  | 'open-recent'
  | 'import'
  | 'export'
  | 'close-project'
  | 'search'
  | 'write'
  | 'read'
  | 'cards'
  | 'table'
  | 'side'
  | 'focus'
  | 'proof';

export interface UpdateState {
  phase: 'none' | 'available' | 'downloading' | 'ready' | 'error';
  current: string;
  version: string | null;
  percent: number;
  error: string | null;
}

/**
 * 실패해도 화면에 알아듣는 문장을 보여줄 수 있게 예외 대신 결과로 돌려준다.
 * code가 'conflict'면 디스크 파일이 다른 곳에서 바뀌어 저장을 멈춘 것이다.
 */
export type Result<T> = { ok: true; value: T } | { ok: false; error: string; code?: 'conflict' };

export interface OpenedProject {
  dir: string;
  data: ProjectFile;
  /**
   * 이번에 연 프로젝트를 가리키는 표. 프로젝트에 대한 요청에 같이 보낸다.
   * 프로젝트를 바꾼 뒤 늦게 도착한 저장 요청이 다른 프로젝트(복사본이면 문서 ID까지 같다)를 덮지 않게 한다.
   */
  session: string;
  /** 지난번에 보던 자리 */
  place: Place;
  /** 클라우드 동기화가 만든 충돌 사본 */
  conflicts: ConflictFile[];
}

/**
 * 앱 밖에서 프로젝트 파일이 바뀜.
 * doc-file은 본문 파일이 쓰였다는 것뿐이다 (우리 저장도 포함, 분량을 다시 셀 때만 쓴다)
 */
export type ExternalChange = { kind: 'doc'; id: string } | { kind: 'doc-file'; id: string } | { kind: 'project' };

export type NewDocWhere = ({ section: Section } | { parentId: string }) & { index?: number };

export interface ExportOptions {
  type: ExportType;
  scope: ExportScope;
  format: ExportFormat;
}

/** 가져오려고 고른 파일 */
export interface ImportPreview {
  name: string;
  /** 제목마다 나누면 생길 문서들. depth는 0부터. 나눌 곳이 없으면 null */
  parts: { title: string; depth: number }[] | null;
  lost: Lost;
}

export interface InkBreadApi {
  /** 앱 설정 (원고와 따로 저장) */
  settings: {
    get(): Promise<Result<AppSettings>>;
    /** 보기 설정 일부를 바꾼다. 고쳐진 전체 설정을 돌려준다 */
    updateView(patch: Partial<ViewSettings>): Promise<Result<AppSettings>>;
    /** 마지막에 고른 파일 형식·서식 */
    updateExports(patch: ExportChoice): Promise<Result<AppSettings>>;
    /** 서식 한 건을 더하거나 고치고 고른다 */
    saveFormat(format: ExportFormat): Promise<Result<AppSettings>>;
    removeFormat(id: string): Promise<Result<AppSettings>>;
  };
  project: {
    recent(): Promise<Result<RecentEntry[]>>;
    /** 최근 목록에서만 뺀다 (프로젝트 폴더는 그대로). 남은 목록을 돌려준다 */
    forgetRecent(dir: string): Promise<Result<RecentEntry[]>>;
    /** 상위 폴더를 고르는 창을 띄운 뒤 그 아래에 name 폴더로 만든다. 취소하면 value가 null */
    create(name: string, template: string): Promise<Result<OpenedProject | null>>;
    /** 폴더를 고르는 창을 띄워 연다. 취소하면 value가 null */
    open(): Promise<Result<OpenedProject | null>>;
    /** 최근 목록에 있는 프로젝트만 열 수 있다 */
    openRecent(dir: string): Promise<Result<OpenedProject>>;
    close(): Promise<Result<null>>;
    savePlace(session: string, place: Place): Promise<Result<null>>;
    /** 프로젝트 폴더를 파인더·탐색기에서 보인다 */
    reveal(dir: string): Promise<Result<null>>;
  };
  /** 바인더 조작. 바뀐 프로젝트 정보를 돌려준다 */
  binder: {
    create(session: string, title: string, kind: DocKind, where: NewDocWhere): Promise<Result<{ id: string; data: ProjectFile }>>;
    update(session: string, id: string, patch: DocMetaPatch): Promise<Result<ProjectFile>>;
    move(session: string, id: string, target: MoveTarget): Promise<Result<ProjectFile>>;
    trash(session: string, id: string): Promise<Result<ProjectFile>>;
    restore(session: string, id: string): Promise<Result<ProjectFile>>;
    emptyTrash(session: string): Promise<Result<ProjectFile>>;
    /** 휴지통의 문서 하나를 아래까지 아주 지운다. confirmed에 없는 문서가 들어 있으면 지우지 않는다 */
    purge(session: string, id: string, confirmed: string[]): Promise<Result<ProjectFile>>;
    /** 아래까지 베껴 바로 뒤에 둔다. id는 베낀 문서 */
    duplicate(session: string, id: string): Promise<Result<{ id: string; data: ProjectFile }>>;
    /** 상태·라벨 목록을 통째로 바꾼다. 빠진 것을 쓰던 문서는 '없음'이 된다 */
    setList(session: string, kind: 'statuses' | 'labels', items: (NamedItem | Label)[]): Promise<Result<ProjectFile>>;
    /** 컬렉션 목록을 통째로 바꾼다 */
    setCollections(session: string, items: Collection[]): Promise<Result<ProjectFile>>;
    toggleBookmark(session: string, id: string): Promise<Result<ProjectFile>>;
    /** 날짜(YYYY-MM-DD)별로 쓴 글자 수를 더한다 */
    addWritten(session: string, byDay: Record<string, number>): Promise<Result<ProjectFile>>;
    /** 오늘 목표 글자 수 */
    setSessionTarget(session: string, target: number | null): Promise<Result<ProjectFile>>;
    /** 전체 원고의 목표 분량. null이면 없앤다 */
    setTarget(session: string, target: Target | null): Promise<Result<ProjectFile>>;
    /** 템플릿을 바꾼다. 문서는 그대로 */
    setTemplate(session: string, id: string): Promise<Result<ProjectFile>>;
    /** 프로젝트 이름 바꾸기. 폴더 이름은 그대로 둔다 */
    setTitle(session: string, title: string): Promise<Result<ProjectFile>>;
  };
  doc: {
    read(session: string, id: string): Promise<Result<string>>;
    /** 여러 문서를 보기만 한다 (충돌 판정 기준을 바꾸지 않는다). 못 읽은 문서는 null */
    peek(session: string, ids: string[]): Promise<Result<Record<string, string | null>>>;
    /** force면 다른 곳에서 바뀌었어도 덮어쓴다 (사용자가 '내 글로 덮기'를 고른 경우만) */
    write(session: string, id: string, markdown: string, force?: boolean): Promise<Result<null>>;
    /** 저장된 글의 분량. id가 없으면 모든 문서. 본문을 읽지 못한 문서는 null */
    counts(session: string, id?: string): Promise<Result<Record<string, Counts | null>>>;
  };
  /** 프로젝트 전체 찾기·바꾸기 (저장된 본문만, 휴지통 제외) */
  search: {
    find(session: string, options: FindOptions): Promise<Result<SearchResult>>;
    /** 문서마다 바꾸기 전 글을 스냅샷으로 남긴다. openId는 화면에 열려 있는 문서 */
    replace(session: string, ids: string[], options: FindOptions, replacement: string, openId: string | null): Promise<Result<ReplaceResult>>;
  };
  /** 교정 도구 */
  proof: {
    /** 원고 전체(자료·휴지통 제외)의 저장된 본문에서 찾는다 */
    check(session: string, kind: ProofKind): Promise<Result<ProofResult>>;
    /** 표기 통일 사전, 맞는 말로 볼 낱말을 통째로 바꾼다 */
    setProofing(session: string, patch: { terms?: Term[]; words?: string[] }): Promise<Result<ProjectFile>>;
    /** 사전에 없는 낱말만 돌려준다 */
    misspelled(words: string[]): Promise<Result<string[]>>;
    suggest(word: string): Promise<Result<string[]>>;
  };
  /** 참고문헌 */
  refs: {
    setCiting(session: string, patch: Partial<Pick<References, 'style' | 'list'>>): Promise<Result<ProjectFile>>;
    /** 한 건을 더하거나(id 없음) 고친다 */
    save(session: string, ref: Omit<Ref, 'id'> & { id?: string }): Promise<Result<{ id: string; data: ProjectFile }>>;
    /** 인용한 문서가 있으면 지우지 않고 오류 */
    remove(session: string, id: string): Promise<Result<ProjectFile>>;
    /** 파일을 고르는 창을 띄운다. 취소하면 null */
    importRis(session: string): Promise<Result<{ found: number; added: number; data: ProjectFile } | null>>;
    /** 이 컴퓨터의 Zotero에서 찾는다 (최근 고친 것부터 50개) */
    searchZotero(query: string): Promise<Result<Omit<Ref, 'id'>[]>>;
  };
  /** 워드·한글 파일 가져오기 */
  import: {
    /** 파일을 고르는 창을 띄워 읽는다. 원고에는 아직 넣지 않는다. 취소하면 null */
    pick(session: string): Promise<Result<ImportPreview | null>>;
    /** 창에 끌어다 놓은 파일을 읽는다 */
    dropped(session: string, name: string, data: Uint8Array): Promise<Result<ImportPreview>>;
    /** 고른 파일을 원고 끝에 넣는다. id는 처음 글 문서 */
    run(session: string, split: boolean): Promise<Result<{ id: string; data: ProjectFile }>>;
    /** 고른 파일을 잊는다 */
    drop(): Promise<Result<null>>;
  };
  export: {
    setBook(session: string, patch: Partial<Omit<BookInfo, 'cover'>>): Promise<Result<ProjectFile>>;
    /** 그림을 고르는 창을 띄워 프로젝트 폴더에 복사한다. 취소하면 null */
    pickCover(session: string): Promise<Result<ProjectFile | null>>;
    removeCover(session: string): Promise<Result<ProjectFile>>;
    /** 표지 그림의 크기. 표지가 없으면 null, 못 읽으면 오류 */
    coverInfo(session: string): Promise<Result<CoverInfo | null>>;
    /** 서점 안내에 적은 주소만 브라우저로 연다 */
    openLink(url: string): Promise<Result<null>>;
    /** 저장할 곳을 묻고 만든다. 만든 파일 이름을 돌려준다. 취소하면 null */
    run(session: string, options: ExportOptions): Promise<Result<string | null>>;
    /** 마지막으로 내보낸 파일을 폴더에서 보여 준다 */
    reveal(): Promise<Result<null>>;
    /** 마지막으로 내보낸 파일을 그 형식의 프로그램으로 연다 */
    open(): Promise<Result<null>>;
  };
  snapshot: {
    list(session: string, id: string): Promise<Result<SnapshotInfo[]>>;
    /** body를 주면 그 글로, 없으면 저장된 본문으로 */
    create(session: string, id: string, name: string, body?: string): Promise<Result<SnapshotInfo>>;
    read(session: string, id: string, snapId: string): Promise<Result<string>>;
    /** 되돌린 본문(마크다운)을 돌려준다 */
    restore(session: string, id: string, snapId: string): Promise<Result<string>>;
    remove(session: string, id: string, snapId: string): Promise<Result<null>>;
  };
  menu: {
    /** 서식 메뉴를 쓸 수 있는지 메인에 알린다 */
    setFormat(enabled: boolean): Promise<Result<null>>;
    /** 마우스 자리에 메뉴를 띄운다. null은 줄. 고른 것의 차례를 돌려주고, 안 고르면 null */
    popup(labels: (string | null)[]): Promise<Result<number | null>>;
  };
  update: {
    state(): Promise<Result<UpdateState>>;
    download(): Promise<Result<null>>;
    /** 남은 글을 저장하고 새 버전으로 다시 시작한다 */
    install(): Promise<Result<null>>;
    /** 바뀐 점이 적힌 홈페이지를 연다 */
    openNotes(): Promise<Result<null>>;
  };
  events: {
    /** arg: open-recent의 프로젝트 폴더 */
    onMenu(fn: (command: MenuCommand, arg?: string) => void): () => void;
    onUpdate(fn: (state: UpdateState) => void): () => void;
    onExternalChange(fn: (change: ExternalChange) => void): () => void;
    /** 닫으려다 그만뒀다: 막은 입력을 푼다 */
    onStay(fn: () => void): () => void;
    /** 창을 닫기 전에 메인이 부른다. 화면에 남은 글을 저장하고, 다 저장했으면 true (충돌·오류로 못 했으면 false) */
    onFlushRequest(fn: () => Promise<boolean>): () => void;
  };
}
