// 작업 창: 바인더 | 에디터 | 인스펙터 (스크리브너 배치, 패널은 크기 조절·접기)
import { useCallback, useEffect, useRef, useState } from 'react';
import { flushSync } from 'react-dom';
import { Banner } from '@astryxdesign/core/Banner';
import { Button } from '@astryxdesign/core/Button';
import { Icon } from '@astryxdesign/core/Icon';
import { HStack, Layout, LayoutContent, LayoutPanel } from '@astryxdesign/core/Layout';
import { SegmentedControl, SegmentedControlItem } from '@astryxdesign/core/SegmentedControl';
import { ResizeHandle, useResizable } from '@astryxdesign/core/Resizable';
import { Text } from '@astryxdesign/core/Text';
import { ChevronDoubleRightIcon, XMarkIcon } from '@heroicons/react/24/outline';
import { stockOf, unitCount } from '../../core/episodes';
import { findInDoc, type FindOptions } from '../../core/findText';
import { locateText, locateToFix, type Issue, type ProofKind } from '../../core/proof';
import type { ReplaceResult } from '../../core/projectSearch';
import type { BinderNode, Collection, ProjectFile, Target } from '../../core/schema';
import type { DocMetaPatch, MoveTarget } from '../../core/binder';
import type { FormatCommand, ImportPreview, MenuCommand, NewDocWhere, OpenedProject, Result } from '../../electron/api';
import { Binder } from './Binder';
import { BoardView, type ViewMode } from './BoardView';
import { EditorPane, viewStyle, type EditorHandle } from './EditorPane';
import { dayKey, TodayButton } from './TodayButton';
import { Inspector } from './Inspector';
import { ViewSettingsButton } from './ViewSettingsButton';
import { isMac, MOD } from '../platform';
import { DEFAULT_VIEW, normalizeView, type ViewSettings } from '../../core/viewSettings';
import { ExportDialog } from './ExportDialog';
import { ImportDialog } from './ImportDialog';
import { RefsDialog } from './RefsDialog';
import { ComparePane, type Comparing } from './ComparePane';
import { ProofPanel } from './ProofPanel';
import { SidePane } from './SidePane';
import { SearchPanel } from './SearchPanel';
import { commitTargetDraft, sameTarget } from './TargetField';
import { findLoc, firstDoc, newDocPlace, subtree, type Loc } from './tree';
import { docOfRow } from './docMenu';

const api = window.inkbread;
const stopKey = (e: KeyboardEvent) => e.preventDefault();
const FORMATS: FormatCommand[] = ['bold', 'italic', 'h1', 'h2', 'body', 'quote', 'scene', 'note', 'link', 'undo', 'redo'];

interface Props {
  opened: OpenedProject;
  onClosed(): void;
  onReopen(dir: string): Promise<void>;
  /** 메뉴에서 다른 프로젝트를 열었다 */
  onOpened(project: OpenedProject): void;
}

export function Workspace({ opened, onClosed, onReopen, onOpened }: Props) {
  const { session } = opened;
  const [data, setData] = useState<ProjectFile>(opened.data);
  const [selected, setSelected] = useState<string | null>(() => {
    const last = opened.place.doc && findLoc(opened.data, opened.place.doc);
    return last && last.section !== 'trash' ? opened.place.doc : firstDoc(opened.data);
  });
  const [renaming, setRenaming] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [discard, setDiscard] = useState(false);
  const [projectChanged, setProjectChanged] = useState(false);
  const [snapVersion, setSnapVersion] = useState(0);
  const editor = useRef<EditorHandle>(null);
  // 인스펙터에서 아직 확정하지 않은 입력(시놉시스·메모)을 저장하는 함수
  const metaFlush = useRef<(() => Promise<boolean>) | null>(null);
  const [frozen, setFrozen] = useState(false);
  const frozenRef = useRef(false);
  // 보기 설정 (앱 전체 하나, 원고 파일과 따로 저장)
  const [view, setView] = useState<ViewSettings>(DEFAULT_VIEW);
  // 화면에서 바꿀 때마다(미리보기 포함) 1씩. 늦게 온 응답(처음 읽기·앞선 저장)이 그사이 바꾼 값을 되돌리지 않게 한다
  const viewSeq = useRef(0);
  useEffect(() => {
    void api.settings.get().then((r) => r.ok && viewSeq.current === 0 && setView(r.value.view));
  }, []);
  const previewView = (patch: Partial<ViewSettings>) => {
    viewSeq.current++;
    setView((v) => normalizeView({ ...v, ...patch }, v));
  };
  const commitView = async (patch: Partial<ViewSettings>) => {
    previewView(patch);
    const seq = viewSeq.current;
    const r = await api.settings.updateView(patch);
    if (!r.ok) {
      setError(`보기 설정을 저장하지 못했습니다: ${r.error}`);
      // 화면을 실제로 저장된 값으로 되돌린다 (저장된 줄 알고 쓰다가 다음에 켜면 바뀌어 있지 않게)
      const disk = await api.settings.get();
      if (disk.ok && seq === viewSeq.current) setView(disk.value.view);
      return;
    }
    if (seq === viewSeq.current) setView(r.value.view);
  };
  const selectedRef = useRef(selected);
  selectedRef.current = selected;
  // 다시 열 때 이어 가게 보던 문서와 접은 폴더를 기억한다. 못 저장해도 쓰는 데는 지장이 없어 알리지 않는다
  const [collapsed] = useState(() => {
    const set = new Set(opened.place.collapsed);
    // 처음 여는 문서가 접힌 폴더 안에 있으면 바인더에서 어디인지 보이게 그 길만 편다
    for (let loc = selected ? findLoc(opened.data, selected) : null; loc; loc = loc.parentId ? findLoc(opened.data, loc.parentId) : null) {
      if (loc.parentId) set.delete(loc.parentId);
      else set.delete(loc.section);
    }
    return set;
  });
  const placeSaved = useRef<Promise<unknown>>(Promise.resolve());
  const savePlace = () => void (placeSaved.current = api.project.savePlace(session, { doc: selectedRef.current, collapsed: [...collapsed].filter((id) => dataRef.current.docs[id] || id in dataRef.current.binder) }));
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(savePlace, [selected]);
  // 방금 한 일을 알리고 되돌리거나 확인받는 띠. 잠시 뒤 사라진다
  const [notice, setNotice] = useState<{ text: string; action: string; run(): void } | null>(null);
  useEffect(() => {
    if (!notice) return;
    const t = setTimeout(() => setNotice(null), 8000);
    return () => clearTimeout(t);
  }, [notice]);

  const startPanel = useResizable({ defaultSize: 260, minSize: 180, maxSize: 420, collapsible: true, collapsedSize: 50 });
  const endPanel = useResizable({ defaultSize: 300, minSize: 220, maxSize: 480, collapsible: true, collapsedSize: 50 });

  // 전체 원고 목표: 화면 값을 따로 들고 있어, 저장에 실패하면 flush 때 다시 저장한다
  const [target, setTarget] = useState(opened.data.target);
  const targetRef = useRef(target);
  const dataRef = useRef(data);
  dataRef.current = data;
  const saveTarget = async () =>
    sameTarget(targetRef.current, dataRef.current.target) || (await apply(api.binder.setTarget(session, targetRef.current), (d) => d)) !== null;
  const changeTarget = (t: Target | null) => {
    targetRef.current = t;
    setTarget(t);
    void saveTarget();
  };

  // 프로젝트 이름도 저장에 실패하면 flush 때 다시 저장한다. 잇달아 바꿔도 마지막 이름이 남게 한 번에 하나씩
  const titleRef = useRef(opened.data.title);
  const savedTitle = useRef(opened.data.title);
  const titleQueue = useRef<Promise<boolean>>(Promise.resolve(true));
  const saveTitle = () =>
    (titleQueue.current = titleQueue.current.then(async () => {
      const next = titleRef.current;
      if (next === savedTitle.current) return true;
      if (!(await apply(api.binder.setTitle(session, next), (d) => d))) return false;
      savedTitle.current = next;
      return true;
    }));

  // 작성 기록: 저장할 때마다 project.json까지 쓰지 않게 모았다가 1분마다, 그리고 남은 글을 저장할 때 같이 쓴다
  const written = useRef<Record<string, number>>({});
  const [, showWritten] = useState(0);
  const addWritten = (chars: number) => {
    const day = dayKey();
    written.current[day] = (written.current[day] ?? 0) + chars;
    showWritten((n) => n + 1);
  };
  const saveWritten = async () => {
    const batch = written.current;
    if (!Object.keys(batch).length) return;
    written.current = {};
    if (await apply(api.binder.addWritten(session, batch), (d) => d)) return;
    // 못 썼으면 다음에 다시. 기록 때문에 닫기를 막지는 않는다
    for (const [day, n] of Object.entries(batch)) written.current[day] = (written.current[day] ?? 0) + n;
  };
  useEffect(() => {
    const t = setInterval(() => void saveWritten(), 60_000);
    return () => clearInterval(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const history = { ...data.writingHistory };
  for (const [day, n] of Object.entries(written.current)) history[day] = (history[day] ?? 0) + n;

  // 카드에서 고친 시놉시스가 저장되지 않았으면 flush 때 다시 저장한다
  const boardPending = useRef(new Map<string, DocMetaPatch>());
  const updateFromBoard = async (id: string, patch: DocMetaPatch) => {
    const all: DocMetaPatch = { ...boardPending.current.get(id), ...patch };
    boardPending.current.set(id, all);
    const ok = await update(id, all);
    if (ok && boardPending.current.get(id) === all) boardPending.current.delete(id);
    return ok;
  };

  const collectionQueue = useRef<Promise<void>>(Promise.resolve());
  // 내보내기 창에서 아직 저장하지 않은 책 정보를 저장하는 함수
  const exportFlush = useRef<(() => Promise<boolean>) | null>(null);

  // 화면에 남은 글(인스펙터 입력 + 목표 + 본문)을 저장한다. 다 저장했으면 true
  const flush = useCallback(async () => {
    commitTargetDraft();
    const targetSaved = await saveTarget();
    const titleSaved = await saveTitle();
    await collectionQueue.current;
    const metaSaved = metaFlush.current ? await metaFlush.current() : true;
    const bookSaved = exportFlush.current ? await exportFlush.current() : true;
    let boardSaved = true;
    for (const [id, patch] of [...boardPending.current]) if (dataRef.current.docs[id] && !(await updateFromBoard(id, patch))) boardSaved = false;
    await editor.current?.flush();
    await saveWritten();
    await Promise.race([placeSaved.current, new Promise((r) => setTimeout(r, 1000))]); // 이것 때문에 닫기가 늦어지지 않게
    // 본문은 맨 마지막에 한 번 더: 위에서 기다리는 동안 친 글을 두고 문서를 바꾸거나 닫지 않게
    const bodySaved = (await editor.current?.flush()) ?? true;
    return targetSaved && titleSaved && metaSaved && bookSaved && bodySaved && boardSaved;
  }, []);
  /** 닫기 직전: 다 저장한 뒤로는 입력을 막는다 (닫히기 전까지 친 글은 저장할 곳이 없다) */
  const freeze = useCallback(() => {
    if (frozenRef.current) return;
    (document.activeElement as HTMLElement | null)?.blur?.();
    editor.current?.freeze();
    // Tab으로 인스펙터 입력칸에 들어가 쓰는 것도 막는다
    window.addEventListener('keydown', stopKey, true);
    frozenRef.current = true;
    setFrozen(true);
  }, []);
  const closingProject = useRef(false); // 프로젝트를 닫는 중에 막은 것은 풀지 않는다
  const thaw = useCallback(() => {
    if (!frozenRef.current || closingProject.current) return;
    window.removeEventListener('keydown', stopKey, true);
    editor.current?.thaw();
    frozenRef.current = false;
    setFrozen(false);
  }, []);
  // 프로젝트만 닫고 앱은 계속 쓸 수 있으므로 막은 자판을 푼다
  useEffect(() => () => window.removeEventListener('keydown', stopKey, true), []);
  const mustFlush = async (what: string) => {
    if (await flush()) return true;
    setError(`저장하지 못한 글이 있어 ${what} 않았습니다. 위의 안내를 먼저 처리하세요.`);
    return false;
  };

  // 바인더 조작 결과를 받아 반영한다. project.json 충돌이면 다시 열기를 권한다
  const apply = async <T,>(p: Promise<Result<T>>, pick: (v: T) => ProjectFile): Promise<T | null> => {
    const r = await p;
    if (!r.ok) {
      if (r.code === 'conflict') setProjectChanged(true);
      else setError(r.error);
      return null;
    }
    setData(pick(r.value));
    return r.value;
  };

  const selectSeq = useRef(0);
  /** 그 문서가 열렸으면(이미 열려 있으면) true */
  const select = async (id: string): Promise<boolean> => {
    const seq = ++selectSeq.current;
    if (id === selected) return true;
    // 남은 글을 저장하지 못하면(충돌·오류) 다른 문서로 넘어가지 않는다
    if (!(await mustFlush('다른 문서를 열지'))) return false;
    // 전체 바꾸기 중에 열면 바꾸기 전 글을 읽어 와, 나중에 바뀐 글을 덮을 수 있다
    if (replacing.current) return false;
    // 저장하는 동안 다른 문서를 골랐거나 이 문서를 아주 지웠다
    if (seq !== selectSeq.current || !dataRef.current.docs[id]) return false;
    // 바로 바꾼다: 화면이 바뀌기를 기다리는 사이에 친 글이 이전 문서와 함께 사라지지 않게
    flushSync(() => setSelected(id));
    return true;
  };

  // ---- 찾기·바꾸기 ----
  const [searchKey, setSearchKey] = useState(0); // 0이면 닫힘, 열거나 다시 부를 때마다 1씩
  const replacing = useRef(false);
  const [isReplacing, setIsReplacing] = useState(false);
  // 보는 방식. 원고 화면은 감추기만 하고 없애지 않는다 (저장·불러오기를 맡고 있다)
  const [mode, setMode] = useState<ViewMode>('write');
  const openForWriting = async (id: string) => {
    if (await select(id)) setMode('write');
  };
  // 집중 모드: 원고만 남긴다. Cmd+Shift+F로 켜고 끄고, Esc로도 나온다
  const [focusMode, setFocusMode] = useState(false);
  const focusToggledAt = useRef(0);
  const toggleFocus = () => {
    // 같은 단축키가 메뉴와 화면 양쪽에 와도 한 번만 바꾼다
    if (Date.now() - focusToggledAt.current < 200) return;
    focusToggledAt.current = Date.now();
    commitTargetDraft(); // 카드에서 쓰던 시놉시스
    setMode('write');
    setFocusMode((on) => !on);
  };
  // 나란히 보기: 원고 옆에 다른 문서(설정집 등)를 읽기 전용으로 띄운다
  const [comparing, setComparing] = useState<Comparing | null>(null);
  const [sideOpen, setSideOpen] = useState(false);
  const [sideId, setSideId] = useState<string | null>(null);
  const sidePanel = useResizable({ defaultSize: 360, minSize: 240, maxSize: 720 });
  // 다른 문서로 가면 수정 표시를 닫는다
  useEffect(() => setComparing((c) => (c?.docId === selected ? c : null)), [selected]);
  const toggleSide = () => {
    setComparing(null);
    if (!sideOpen && !(sideId && data.docs[sideId])) setSideId(firstDoc(data, 'research'));
    setSideOpen(!sideOpen);
  };
  /** 옆 문서를 고치는 쪽으로, 고치던 문서를 옆으로 */
  const swapSide = async () => {
    const before = selected;
    if (sideId && (await select(sideId))) setSideId((now) => (now === sideId ? before : now));
  };
  const openLink = (id: string, jump: boolean) => {
    if (!data.docs[id]) return setError('이 링크가 가리키는 문서가 이 프로젝트에 없습니다. 아주 지웠거나 다른 프로젝트에서 복사한 글일 수 있습니다.');
    if (jump) return void openForWriting(id);
    if (focusMode) return; // 집중 모드에는 원고만 둔다
    setComparing(null);
    setSideId(id);
    setSideOpen(true);
  };
  const openSearch = () => {
    setFocusMode(false);
    if (startPanel.isCollapsed) startPanel.expand();
    setProofOpen(false);
    setSearchKey((k) => k + 1);
  };
  const openSearchRef = useRef(openSearch);
  openSearchRef.current = openSearch;
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      // 한글 조합 중 Esc는 조합 취소이고, 열린 메뉴가 쓴 Esc는 그 메뉴 것이다
      // (원고 안에서는 에디터가 하는 일 없이도 Esc를 막아 두므로 그 표시를 보지 않는다)
      if (e.key === 'Escape' && !e.isComposing && (!e.defaultPrevented || (e.target as Element).closest?.('.tiptap'))) setFocusMode(false);
      if (!(e.metaKey || e.ctrlKey) || e.altKey || e.code !== 'KeyF') return;
      // 내보내기·참고문헌·각주 창이 떠 있으면 뒤 화면을 바꾸지 않는다
      if (document.querySelector('dialog[open]')) return;
      // 맥의 Ctrl+F는 커서를 한 글자 옮기는 키라 그대로 둔다
      if (isMac && !e.metaKey) return;
      e.preventDefault();
      if (e.shiftKey) {
        toggleFocus();
      }
      else openSearchRef.current();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);
  const find = async (options: FindOptions) => {
    // 저장된 글에서 찾으므로 남은 글을 먼저 저장한다. 저장하지 못했어도(충돌) 찾기는 한다
    await flush();
    const r = await api.search.find(session, options);
    if (r.ok) return r.value;
    setError(r.error);
    return null;
  };
  const replaceAll = async (ids: string[], options: FindOptions, replacement: string): Promise<ReplaceResult | null> => {
    const pane = editor.current;
    if (!pane || replacing.current) return null;
    replacing.current = true;
    setIsReplacing(true);
    try {
      return await pane.whileBusy(async () => {
        if (!(await mustFlush('바꾸지'))) return null;
        const openId = selectedRef.current;
        const r = await api.search.replace(session, ids, options, replacement, openId);
        if (!r.ok) {
          setError(r.error);
          return null;
        }
        if (openId && r.value.open !== null) pane.replace(openId, r.value.open);
        setSnapVersion((v) => v + 1);
        return r.value;
      });
    } finally {
      replacing.current = false;
      setIsReplacing(false);
    }
  };
  // 바꾸는 동안에는 덮개로 막힌 마우스뿐 아니라 키보드로도 다른 작업(되돌리기 등)을 못 하게 한다
  useEffect(() => {
    if (!isReplacing) return;
    const stop = (e: KeyboardEvent) => {
      e.preventDefault();
      e.stopPropagation();
    };
    window.addEventListener('keydown', stop, true);
    return () => window.removeEventListener('keydown', stop, true);
  }, [isReplacing]);
  const openHit = async (docId: string, options: FindOptions, index: number) => {
    if (!(await select(docId))) return;
    setMode('write');
    editor.current?.reveal({ docId, locate: (doc) => findInDoc(doc, options)[index] });
  };

  /** 찾기·교정을 닫고 쓰던 자리로 */
  const closePanel = () => {
    setSearchKey(0);
    setProofOpen(false);
    document.querySelector<HTMLElement>('.editor-pane .tiptap')?.focus();
  };

  // ---- 교정 ----
  const [proofOpen, setProofOpen] = useState(false);
  const toggleProof = () => {
    if (!proofOpen && startPanel.isCollapsed) startPanel.expand();
    setSearchKey(0);
    setProofOpen(!proofOpen);
  };
  const checkProof = async (kind: ProofKind) => {
    // 저장된 글에서 찾으므로 남은 글을 먼저 저장한다. 저장하지 못했어도(충돌) 찾기는 한다
    await flush();
    const r = await api.proof.check(session, kind);
    if (r.ok) return r.value;
    setError(r.error);
    return null;
  };
  const hitOf = (docId: string, issue: Issue) => ({ docId, locate: (doc: Parameters<typeof locateText>[0]) => locateText(doc, issue) });
  const openIssue = async (docId: string, issue: Issue) => {
    if (!(await select(docId))) return false;
    setMode('write');
    editor.current?.reveal(hitOf(docId, issue));
    return true;
  };
  const fixIssue = async (docId: string, issue: Issue, text: string) => {
    if (!(await openIssue(docId, issue))) return false;
    // 문서를 막 열었으면 다 불러온 뒤에
    await editor.current?.whileBusy(async () => {});
    if (editor.current?.fix({ docId, locate: (doc) => locateToFix(doc, issue) }, text)) return true;
    setError('찾은 뒤 글이 바뀌었거나 저장이 멈춰 있어 바꾸지 않았습니다. 교정에서 다시 찾아 주세요.');
    return false;
  };

  // ---- 참고문헌 ----
  const [refsOpen, setRefsOpen] = useState(false);

  // ---- 내보내기 ----
  const [exporting, setExporting] = useState(false);

  const creating = useRef(false); // 잇달아 누르면 같은 이름의 권이 둘 생기지 않게
  const create = async (kind: 'text' | 'folder', where: NewDocWhere = newDocPlace(data, selected), title?: string) => {
    if (creating.current || replacing.current || frozenRef.current) return;
    creating.current = true;
    try {
      await createNow(kind, where, title);
    } finally {
      creating.current = false;
    }
  };
  const createNow = async (kind: 'text' | 'folder', where: NewDocWhere, title?: string) => {
    // 조합하던 글자를 확정한 다음에 저장한다
    (document.activeElement as HTMLElement | null)?.blur?.();
    await new Promise((r) => setTimeout(r, 60));
    if (!(await mustFlush('새로 만들지'))) return;
    const v = await apply(api.binder.create(session, title ?? (kind === 'folder' ? '새 폴더' : '새 문서'), kind, where), (v) => v.data);
    // 만드는 동안 쓴 글(조합하던 글자까지)이 있을 수 있으므로 넘어가기 전에 한 번 더 저장한다
    if (document.activeElement?.closest('.tiptap')) {
      (document.activeElement as HTMLElement).blur();
      await new Promise((r) => setTimeout(r, 60));
    }
    if (v && (await mustFlush('새 문서를 열지')) && !replacing.current && !frozenRef.current) {
      selectSeq.current++; // 앞서 고르던 문서가 늦게 열리지 않게
      flushSync(() => setSelected(v.id)); // 바뀌기 전에 친 글이 이전 문서와 함께 사라지지 않게 (select와 같음)
      setMode('write');
      if (title === undefined) setRenaming(v.id);
    }
  };

  // ---- 가져오기 ----
  const [importing, setImporting] = useState<ImportPreview | null>(null);
  const picking = useRef(false);
  const pickImport = async () => {
    if (picking.current) return;
    picking.current = true;
    const r = await api.import.pick(session);
    picking.current = false;
    if (!r.ok) setError(r.error);
    else if (r.value) setImporting(r.value);
  };
  // 창에 끌어다 놓은 파일. 에디터가 먼저 받지 않게 창에서 가로챈다
  const [isDropping, setIsDropping] = useState(false);
  const importDropped = async (files: File[]) => {
    if (picking.current || frozenRef.current || replacing.current || document.querySelector('dialog[open]')) return;
    if (files.length !== 1) return setError('파일은 한 번에 하나씩 가져옵니다.');
    if (files[0].size > 300 * 1024 * 1024) return setError('파일이 너무 큽니다'); // 메모리에 올리기 전에 본다
    picking.current = true;
    try {
      const r = await api.import.dropped(session, files[0].name, new Uint8Array(await files[0].arrayBuffer()));
      // 읽는 동안 다른 창을 열었거나 모두 바꾸기를 시작했으면 겹쳐 띄우지 않는다
      if (frozenRef.current || replacing.current || document.querySelector('dialog[open]')) return void api.import.drop();
      if (r.ok) setImporting(r.value);
      else setError(r.error);
    } catch {
      setError('끌어다 놓은 것을 읽지 못했습니다. 폴더가 아니라 워드·한글 파일을 놓으세요.');
    } finally {
      picking.current = false;
    }
  };
  const importDroppedRef = useRef(importDropped);
  importDroppedRef.current = importDropped;
  useEffect(() => {
    const isFile = (e: DragEvent) => !!e.dataTransfer?.types.includes('Files');
    const over = (e: DragEvent) => {
      if (!isFile(e)) return;
      e.preventDefault();
      e.stopPropagation();
      setIsDropping(!document.querySelector('dialog[open]'));
    };
    const leave = (e: DragEvent) => !e.relatedTarget && setIsDropping(false);
    const drop = (e: DragEvent) => {
      if (!isFile(e)) return;
      e.preventDefault();
      e.stopPropagation();
      setIsDropping(false);
      void importDroppedRef.current([...e.dataTransfer!.files]);
    };
    window.addEventListener('dragover', over, true);
    window.addEventListener('dragleave', leave, true);
    window.addEventListener('drop', drop, true);
    return () => {
      window.removeEventListener('dragover', over, true);
      window.removeEventListener('dragleave', leave, true);
      window.removeEventListener('drop', drop, true);
    };
  }, []);
  const endImport = () => {
    setImporting(null);
    void api.import.drop();
  };
  const runImport = async (split: boolean) => {
    // 다 넣은 뒤 그 글을 열므로 남은 글을 먼저 저장한다
    const v = (await mustFlush('가져오지')) ? await apply(api.import.run(session, split), (v) => v.data) : null;
    if (v && (await mustFlush('가져온 글을 열지'))) {
      selectSeq.current++; // 앞서 고르던 문서가 늦게 열리지 않게
      setSelected(v.id);
      setMode('write');
    }
    endImport();
  };

  const rename = async (id: string, title: string) => {
    setRenaming(null);
    await apply(api.binder.update(session, id, { title }), (d) => d);
  };
  /** 이름을 적을 수 있게 바인더를 보인다 */
  const showBinder = () => {
    setSearchKey(0);
    setProofOpen(false);
    if (startPanel.isCollapsed) startPanel.expand();
  };
  const startRename = (id: string) => {
    showBinder();
    setRenaming(id);
  };
  /** 조합하던 글자를 원고에 확정한다 */
  const settle = async () => {
    (document.activeElement as HTMLElement | null)?.blur?.();
    await new Promise((r) => setTimeout(r, 60));
  };
  const duplicate = async (id: string) => {
    if (creating.current || replacing.current || frozenRef.current) return;
    creating.current = true;
    try {
      // 저장된 글을 베끼므로 조합하던 글자를 확정하고 남은 글부터 저장한다
      await settle();
      if (!(await mustFlush('복제하지'))) return;
      const v = await apply(api.binder.duplicate(session, id), (v) => v.data);
      // 만드는 동안 친 글이 있을 수 있으므로 넘어가기 전에 한 번 더 저장한다 (createNow와 같음)
      await settle();
      if (v && (await mustFlush('사본을 열지')) && !replacing.current && !frozenRef.current) {
        selectSeq.current++;
        flushSync(() => setSelected(v.id));
      }
    } finally {
      creating.current = false;
    }
  };
  const openSide = (id: string) => {
    setFocusMode(false);
    setMode('write');
    setComparing(null);
    setSideId(id);
    setSideOpen(true);
  };
  const addAndName = (kind: 'text' | 'folder', where?: NewDocWhere) => {
    showBinder();
    void create(kind, where);
  };
  const update = async (id: string, patch: DocMetaPatch) => (await apply(api.binder.update(session, id, patch), (d) => d)) !== null;
  // 옮기기·휴지통은 열린 문서를 읽기 전용으로 바꿀 수 있으므로 남은 글을 먼저 저장한다
  const move = async (id: string, target: MoveTarget) => {
    const to = 'section' in target ? target.section : findLoc(dataRef.current, target.parentId)?.section;
    if (to === 'trash' && findLoc(dataRef.current, id)?.section !== 'trash') return void (await trash(id, target));
    if (!(await mustFlush('옮기지'))) return;
    await apply(api.binder.move(session, id, target), (d) => d);
  };
  const trash = async (id: string, target: MoveTarget = { section: 'trash' }) => {
    if (!(await mustFlush('휴지통으로 옮기지'))) return null;
    const from = findLoc(dataRef.current, id);
    if (from?.section === 'trash') return null; // 잇달아 눌러 이미 버렸다. 되돌릴 자리를 덮지 않는다
    const after = await apply(api.binder.move(session, id, target), (d) => d);
    if (after && from) setNotice({ text: `‘${after.docs[id].title}’ 휴지통으로 옮겼습니다.`, action: '되돌리기', run: () => void untrash(id, from) });
    return after;
  };
  /** 버리기 전의 자리로. 그 폴더도 버렸으면 원고 끝으로 */
  const untrash = async (id: string, from: Loc) => {
    if (findLoc(dataRef.current, id)?.section !== 'trash') return;
    if (from.parentId && (findLoc(dataRef.current, from.parentId)?.section ?? 'trash') === 'trash') return void (await restore(id));
    // 그사이 순서가 바뀌었을 수 있으므로 옆에 있던 문서를 찾아 그 옆에 둔다
    const beside = (n: BinderNode | undefined, add: number) => {
      const at = n && findLoc(dataRef.current, n.id);
      return at && at.section === from.section && at.parentId === from.parentId ? at.index + add : undefined;
    };
    const index = beside(from.siblings[from.index - 1], 1) ?? beside(from.siblings[from.index + 1], 0) ?? from.index;
    await apply(api.binder.move(session, id, { ...(from.parentId ? { parentId: from.parentId } : { section: from.section }), index }), (d) => d);
  };
  const askPurge = (id: string) => {
    const loc = findLoc(dataRef.current, id);
    if (!loc) return;
    const ids = subtree(loc.node);
    setNotice({
      text: `‘${dataRef.current.docs[id].title}’${ids.length > 1 ? `와 안에 든 문서 ${(ids.length - 1).toLocaleString()}개를` : ''} 아주 지울까요? 스냅샷도 같이 지웁니다.`,
      action: '아주 지우기',
      run: async () => {
        // 지우기 전에 남기는 백업에 방금 친 글까지 담는다
        if (!(await mustFlush('지우지'))) return;
        const seq = selectSeq.current;
        leaveDeleted(await apply(api.binder.purge(session, id, ids), (d) => d), seq);
      },
    });
  };
  /** 보던 문서를 아주 지웠으면 첫 문서로. 지우는 동안 다른 문서로 옮겼을 수 있으므로 끝난 시점에 본다 */
  const leaveDeleted = (d: ProjectFile | null, seq = selectSeq.current) => {
    const now = selectedRef.current;
    // 지우는 동안 다른 문서를 눌렀으면 그 문서가 열린다
    if (!d || !now || d.docs[now]) return;
    if (seq !== selectSeq.current) {
      // 누른 문서도 같이 지워졌으면 열리지 않으므로 잠시 뒤 다시 본다
      setTimeout(() => selectedRef.current === now && leaveDeleted(d), 500);
    } else {
      selectSeq.current++;
      setSelected(firstDoc(d));
    }
  };
  /** 보던 카드를 버리면 휴지통 대신 그 옆의 카드를 이어 보인다 */
  const trashFromBoard = async (id: string) => {
    const loc = findLoc(dataRef.current, id);
    const after = await trash(id);
    const rest = loc ? [...loc.siblings.slice(loc.index + 1), ...loc.siblings.slice(0, loc.index).reverse()] : [];
    // 아래가 있는 폴더를 고르면 보는 범위가 그 폴더 안으로 바뀐다
    const next = rest.find((n) => !n.children.length)?.id ?? loc?.parentId ?? rest[0]?.id;
    const now = selectedRef.current;
    // 하나뿐인 문서를 버렸으면 원고의 첫 문서로
    const to = next ?? (after && firstDoc(after));
    if (after && to && now && findLoc(after, now)?.section === 'trash') await select(to);
  };
  // 컬렉션은 목록을 통째로 저장한다. 잇달아 바꿔도 앞의 변경이 남게 한 번에 하나씩, 앞의 결과에서 고친다
  const collections = useRef(data.collections);
  useEffect(() => void (collections.current = data.collections), [data.collections]);
  const changeCollections = (change: (now: Collection[]) => Collection[]) => {
    collectionQueue.current = collectionQueue.current.then(async () => {
      const d = await apply(api.binder.setCollections(session, change(collections.current)), (d) => d);
      if (d) collections.current = d.collections;
    });
  };
  const collect = (collectionId: string, id: string, on: boolean) =>
    changeCollections((now) => now.map((c) => (c.id === collectionId ? { ...c, docIds: on ? [...c.docIds, id] : c.docIds.filter((d) => d !== id) } : c)));
  const restore = (id: string) => apply(api.binder.restore(session, id), (d) => d);
  const emptyTrash = async () => {
    setNotice(null);
    leaveDeleted(await apply(api.binder.emptyTrash(session), (d) => d));
  };

  const close = async () => {
    if (!(await mustFlush('닫지'))) return;
    closingProject.current = true;
    freeze();
    await api.project.close();
    onClosed();
  };

  const closing = useRef(0);
  // 창을 닫기 전에 메인이 부른다
  useEffect(
    () =>
      api.events.onFlushRequest(async () => {
        const mine = ++closing.current;
        const saved = await flush();
        if (saved && mine === closing.current) freeze();
        return saved;
      }),
    [flush, freeze],
  );
  useEffect(
    () =>
      api.events.onStay(() => {
        closing.current++; // 아직 저장하는 중이면 끝난 뒤에도 막지 않는다
        thaw();
      }),
    [thaw],
  );

  // 앱 밖에서 바뀐 파일
  useEffect(
    () =>
      api.events.onExternalChange((change) => {
        if (change.kind === 'project') setProjectChanged(true);
        else if (change.kind === 'doc' && change.id === selected) editor.current?.externalChange();
      }),
    [selected],
  );

  const canFormat = mode === 'write' && !!selected && !!data.docs[selected] && findLoc(data, selected)?.section !== 'trash';
  useEffect(() => void api.menu.setFormat(canFormat), [canFormat]);

  /** 다른 프로젝트로 바꾼다. 남은 글을 저장하지 못하면 바꾸지 않는다 */
  const openOther = async (open: () => Promise<Result<OpenedProject | null>>) => {
    // 저장한 뒤에 고친 것은 잃으므로, 바뀔 때까지 화면 전체를 막는다 (모두 바꾸기와 같은 덮개)
    replacing.current = true;
    setIsReplacing(true);
    try {
      await editor.current?.whileBusy(async () => {
        if (!(await mustFlush('다른 프로젝트를 열지'))) return;
        const r = await open();
        if (!r.ok) setError(r.error);
        else if (r.value) onOpened(r.value);
      });
    } finally {
      replacing.current = false;
      setIsReplacing(false);
    }
  };

  // 메뉴 막대
  const leaving = useRef(false); // 잇달아 누른 명령이 겹치지 않게
  const onMenu = async (command: MenuCommand, arg?: string) => {
    // 창이 떠 있거나 닫는 중·바꾸는 중에는 뒤 화면을 바꾸지 않는다
    if (frozen || replacing.current || document.querySelector('dialog[open]')) return;
    if ((FORMATS as MenuCommand[]).includes(command)) {
      // 인스펙터 등 다른 입력칸에 쓰는 중이면 원고를 건드리지 않는다
      const at = document.activeElement;
      if (at?.matches('input, textarea')) return;
      // 바인더 등에 있을 때 실행 취소를 눌러 보고 있지 않던 원고가 바뀌지 않게
      if ((command === 'undo' || command === 'redo') && at !== document.body && !at?.closest('.tiptap')) return;
      if (canFormat) editor.current?.format(command as FormatCommand);
      return;
    }
    if (command === 'search') return openSearch();
    if (command === 'focus') return toggleFocus();
    commitTargetDraft();
    if (command === 'rename' || command === 'duplicate') {
      // 바인더에서 자판으로 고른 줄, 없으면 보고 있는 문서
      const line = document.activeElement?.closest('.binder-tree [role=treeitem]');
      const id = line ? docOfRow(line) : selected;
      if (!id || (findLoc(data, id)?.section ?? 'trash') === 'trash') return;
      setFocusMode(false);
      return command === 'rename' ? startRename(id) : void duplicate(id);
    }
    if (command === 'proof') {
      setFocusMode(false);
      return toggleProof();
    }
    if (command === 'side') {
      setFocusMode(false);
      if (mode === 'write' && !focusMode) return toggleSide();
      setMode('write');
      return sideOpen ? undefined : toggleSide();
    }
    // 아래는 원고를 떠나는 명령이다. 조합하던 글자와 입력칸의 글을 확정한 다음에 한다
    if (leaving.current) return;
    leaving.current = true;
    (document.activeElement as HTMLElement | null)?.blur?.();
    await new Promise((r) => setTimeout(r, 60));
    leaving.current = false;
    if (command === 'new-doc' || command === 'new-folder') {
      // 이름을 바로 적을 수 있게 바인더를 보인다
      setFocusMode(false);
      showBinder();
      return create(command === 'new-doc' ? 'text' : 'folder');
    }
    if (command === 'write' || command === 'read' || command === 'cards' || command === 'table') {
      setFocusMode(false);
      return setMode(command);
    }
    if (command === 'import') return pickImport();
    if (command === 'export') return setExporting(true);
    if (command === 'close-project') return close();
    if (command === 'open-project') return openOther(() => api.project.open());
    if (command === 'open-recent' && arg) return openOther(() => api.project.openRecent(arg));
  };
  const onMenuRef = useRef(onMenu);
  onMenuRef.current = onMenu;
  useEffect(() => api.events.onMenu((command, arg) => void onMenuRef.current(command, arg)), []);

  const stock = stockOf(data);
  const units = unitCount(data);
  const selectedMeta = selected ? data.docs[selected] : undefined;
  const readOnly = selected ? findLoc(data, selected)?.section === 'trash' : false;

  return (
    <>
      {notice && (
        <div className="notice" role="status">
          <span>{notice.text}</span>
          <Button
            label={notice.action}
            variant="secondary"
            size="sm"
            onClick={() => {
              setNotice(null);
              notice.run();
            }}
          />
          <Button label="알림 닫기" isIconOnly icon={<Icon icon={XMarkIcon} size="sm" />} variant="ghost" size="sm" onClick={() => setNotice(null)} />
        </div>
      )}
      {isDropping && <div className="drop-here">놓으면 워드·한글 파일을 원고로 가져옵니다</div>}
      {(frozen || isReplacing) && <div className="workspace-frozen" aria-hidden />}
      {refsOpen && <RefsDialog session={session} references={data.references} onData={setData} flush={flush} onConflict={() => setProjectChanged(true)} onClose={() => setRefsOpen(false)} />}
      {importing && <ImportDialog file={importing} isWebnovel={data.template === 'webnovel'} onRun={runImport} onClose={endImport} />}
      {exporting && (
        <ExportDialog
          session={session}
          data={data}
          selectedId={selected && !readOnly ? selected : null}
          onData={setData}
          flush={flush}
          registerFlush={(fn) => (exportFlush.current = fn)}
          onConflict={() => setProjectChanged(true)}
          onClose={() => setExporting(false)}
        />
      )}
      <Layout
        height="fill"
        start={
          focusMode ? undefined : <>
            {!startPanel.isCollapsed && (
              <LayoutPanel width={startPanel.size} hasDivider={false} padding={0} label="바인더">
                {searchKey > 0 ? (
                  <SearchPanel data={data} focusKey={searchKey} onFind={find} onReplace={replaceAll} onOpen={openHit} onOpenDoc={(id) => void openForWriting(id)} onClose={closePanel} />
                ) : proofOpen ? (
                  <ProofPanel
                    data={data}
                    onCheck={checkProof}
                    onOpen={(id, issue) => void openIssue(id, issue)}
                    onFix={fixIssue}
                    onSetProofing={async (patch) => (await apply(api.proof.setProofing(session, patch), (d) => d)) !== null}
                    onClose={closePanel}
                  />
                ) : (
                  <Binder
                    data={data}
                    selectedId={selected}
                    renamingId={renaming}
                    onSelect={select}
                    onStartRename={setRenaming}
                    onRename={rename}
                    onCreate={create}
                    onImport={() => void pickImport()}
                    onMove={move}
                    onTrash={(id) => void trash(id)}
                    onRestore={restore}
                    onPurge={askPurge}
                    onDuplicate={(id) => void duplicate(id)}
                    onSide={openSide}
                    onToggleBookmark={(id) => void apply(api.binder.toggleBookmark(session, id), (d) => d)}
                    onLeaveCollection={(c, id) => collect(c, id, false)}
                    collapsed={collapsed}
                    onFold={savePlace}
                    onReveal={() => void api.project.reveal(opened.dir).then((r) => !r.ok && setError(r.error))}
                    onEmptyTrash={emptyTrash}
                    onSetTemplate={(id) => void apply(api.binder.setTemplate(session, id), (d) => d)}
                    onSetTitle={(title) => {
                      titleRef.current = title;
                      void saveTitle();
                    }}
                    onSearch={openSearch}
                    onCollapse={startPanel.collapse}
                    onClose={close}
                  />
                )}
              </LayoutPanel>
            )}
            <ResizeHandle direction="horizontal" isAlwaysVisible={false} resizable={startPanel.props} label="바인더 크기 조절" />
          </>
        }
        content={
          <LayoutContent padding={0}>
            <div className="workspace-main">
              {projectChanged && (
                <Banner
                  status="warning"
                  title="프로젝트 정보가 다른 곳에서 바뀌었습니다"
                  description="다른 기기나 프로그램이 project.json을 고쳤습니다. 덮어쓰지 않도록 바인더 저장을 멈췄습니다. 다시 열어 바뀐 내용을 불러오세요."
                  endContent={
                    <Button
                      label={discard ? '저장 못 한 정보는 버리고 다시 열기' : '다시 열기'}
                      size="sm"
                      onClick={() => editor.current?.whileBusy(async () => {
                        // 문서 정보는 이 충돌 때문에 저장될 수 없으므로, 한 번 알린 뒤에는 버리고 열 수 있게 한다. 본문은 꼭 저장한다
                        const saved = await flush();
                        if (!((await editor.current?.flush()) ?? true)) return setError('저장하지 못한 본문이 있어 다시 열지 않았습니다. 위의 안내를 먼저 처리하세요.');
                        if (!saved && !discard) return setDiscard(true);
                        await onReopen(opened.dir);
                      })}
                    />
                  }
                />
              )}
              {opened.conflicts.length > 0 && (
                <Banner
                  status="warning"
                  title={`클라우드 동기화 충돌 사본이 ${opened.conflicts.length}개 있습니다`}
                  description={`프로젝트 폴더에서 확인하세요: ${opened.conflicts.map((c) => c.file).join(', ')}`}
                  isDismissable
                />
              )}
              {error && <Banner status="error" title="하지 못했습니다" description={error} isDismissable onDismiss={() => setError(null)} />}
              {!focusMode && (
                <div className="view-switch">
                  <HStack gap={1} vAlign="center">
                    {startPanel.isCollapsed && <Button label="바인더 펴기" isIconOnly tooltip="바인더 펴기" icon={<Icon icon={ChevronDoubleRightIcon} size="sm" />} variant="ghost" size="sm" onClick={startPanel.expand} />}
                    <SegmentedControl label="보는 방식" size="sm" value={mode} onChange={(v) => setMode(v as ViewMode)}>
                      <SegmentedControlItem value="write" label="원고" />
                      <SegmentedControlItem value="read" label="이어 보기" />
                      <SegmentedControlItem value="cards" label="카드" />
                      <SegmentedControlItem value="table" label="표" />
                    </SegmentedControl>
                  </HStack>
                  <HStack gap={1} wrap="wrap">
                    <Button label="교정" tooltip="맞춤법·표기·문장부호·반복·긴 문장 찾기" variant={proofOpen ? 'secondary' : 'ghost'} size="sm" aria-pressed={proofOpen} onClick={toggleProof} />
                    {mode === 'write' && (
                      <>
                        <Button label="나란히" tooltip="옆에 다른 문서를 띄워 놓고 쓰기" variant={sideOpen ? 'secondary' : 'ghost'} size="sm" aria-pressed={sideOpen} onClick={toggleSide} />
                        <Button label="집중" tooltip={`원고만 보기 (${MOD}+Shift+F, 나올 때는 Esc)`} variant="ghost" size="sm" onClick={() => setFocusMode(true)} />
                      </>
                    )}
                    <Button label="참고문헌" tooltip="출처 목록과 인용 양식" variant="ghost" size="sm" onClick={() => setRefsOpen(true)} />
                    <Button label="내보내기" tooltip="워드·한글·PDF·전자책 파일로 만들기" variant="ghost" size="sm" onClick={() => setExporting(true)} />
                    <ViewSettingsButton view={view} onPreview={previewView} onCommit={commitView} />
                  </HStack>
                </div>
              )}
              {mode !== 'write' && (
                <BoardView
                  mode={mode}
                  session={session}
                  data={data}
                  selectedId={selected}
                  textStyle={viewStyle(view)}
                  version={snapVersion}
                  flush={flush}
                  onOpen={openForWriting}
                  onOpenLink={(id) => openLink(id, true)}
                  readOnly={readOnly}
                  onUpdate={updateFromBoard}
                  onMove={move}
                  menu={{
                    onCreate: addAndName,
                    onStartRename: startRename,
                    onDuplicate: (id) => void duplicate(id),
                    onSide: openSide,
                    onTrash: (id) => void trashFromBoard(id),
                    onRestore: (id) => void restore(id),
                    onPurge: askPurge,
                  }}
                />
              )}
              <div className="view-pane" style={mode === 'write' ? undefined : { display: 'none' }}>
              <div className="split">
              <EditorPane
                ref={editor}
                session={session}
                data={data}
                docId={selected && selectedMeta ? selected : null}
                readOnly={readOnly}
                onSnapshotsChanged={() => setSnapVersion((v) => v + 1)}
                target={target}
                onSetTarget={changeTarget}
                view={view}
                isBookmarked={!!selected && data.bookmarks.includes(selected)}
                onToggleBookmark={() => selected && void apply(api.binder.toggleBookmark(session, selected), (d) => d)}
                onOpenLink={openLink}
                onManageRefs={() => setRefsOpen(true)}
                onLeaveFocus={() => setFocusMode(false)}
                onWritten={addWritten}
                statusExtra={
                  <>
                    {units && (
                      <Text type="supporting" color="secondary" data-testid="units">
                        {units}
                      </Text>
                    )}
                    {stock && (
                      <Text type="supporting" color="secondary" data-testid="stock">
                        비축 {stock.stock.toLocaleString()}화 · 연재 {stock.published.toLocaleString()}화
                      </Text>
                    )}
                    <TodayButton history={history} target={data.sessionTarget} onSetTarget={(t) => void apply(api.binder.setSessionTarget(session, t), (d) => d)} />
                  </>
                }
                isFocusMode={focusMode}
                guide={
                  // 빈 프로젝트를 막 만들었을 때만
                  data.template === 'blank' && Object.keys(data.docs).length === 1 ? (
                    <div className="start-guide">
                      <p>글이 길어지면 이렇게 정리할 수 있습니다.</p>
                      <Button label="문서 더하기" variant="secondary" size="sm" onClick={() => addAndName('text')} />
                      <span>장이나 장면마다 문서를 따로 두면 순서를 바꾸기 쉽습니다.</span>
                      <Button label="폴더 더하기" variant="secondary" size="sm" onClick={() => addAndName('folder')} />
                      <span>부나 권을 만들고, 문서를 끌어다 넣어 묶습니다.</span>
                      <Button label="쓰던 원고 가져오기" variant="secondary" size="sm" onClick={() => void pickImport()} />
                      <span>워드·한글 파일을 골라 장이나 회차로 나눠 넣습니다.</span>
                    </div>
                  ) : undefined
                }
              />
              {(sideOpen || comparing) && !focusMode && <ResizeHandle direction="horizontal" isReversed isAlwaysVisible={false} resizable={sidePanel.props} label="옆 문서 크기 조절" />}
              {/* 수정 표시는 그 문서를 고치는 동안만 옆 문서 자리에 뜬다 */}
              {comparing && !focusMode && <ComparePane key={comparing.snapId} session={session} refs={data.references.items} comparing={comparing} width={sidePanel.size} textStyle={viewStyle(view)} onClose={() => setComparing(null)} />}
              {sideOpen && !comparing && !focusMode && (
                  <SidePane
                    session={session}
                    data={data}
                    docId={sideId && data.docs[sideId] ? sideId : null}
                    width={sidePanel.size}
                    textStyle={viewStyle(view)}
                    onPick={setSideId}
                    onSwap={() => void swapSide()}
                    canSwap={sideId !== selected}
                    onOpenLink={openLink}
                    onClose={() => setSideOpen(false)}
                  />
              )}
              </div>
              </div>
            </div>
          </LayoutContent>
        }
        end={
          focusMode ? undefined : <>
            <ResizeHandle className="inspector-side" direction="horizontal" isReversed isAlwaysVisible={false} resizable={endPanel.props} label="인스펙터 크기 조절" />
            {!endPanel.isCollapsed && (
              <LayoutPanel className="inspector-side" width={endPanel.size} hasDivider={false} padding={4} label="인스펙터">
                <Inspector
                  session={session}
                  data={data}
                  docId={selected && selectedMeta ? selected : null}
                  readOnly={readOnly}
                  snapVersion={snapVersion}
                  onUpdate={update}
                  onCollect={collect}
                  // 이름·더하기·지우기만 바꾼다. 담긴 문서는 지금 것을 쓴다
                  onSetCollections={(items) => changeCollections((now) => items.map((i) => ({ ...i, docIds: now.find((c) => c.id === i.id)?.docIds ?? [] })))}
                  onSetList={(kind, items) => void apply(api.binder.setList(session, kind, items), (d) => d)}
                  flush={flush}
                  onRestored={(id, md) => editor.current?.replace(id, md)}
                  whileBusy={(fn) => (editor.current ? editor.current.whileBusy(fn) : fn())}
                  registerFlush={(fn) => (metaFlush.current = fn)}
                  onCompare={(s) => {
                    if (!selected) return;
                    setMode('write');
                    // 저장된 글과 견주므로 남은 글부터 저장한다
                    void flush().then(() => selectedRef.current === selected && setComparing({ docId: selected, snapId: s.id, name: s.name }));
                  }}
                  onSnapshotRemoved={(id) => setComparing((c) => (c?.snapId === id ? null : c))}
                  onError={setError}
                />
              </LayoutPanel>
            )}
          </>
        }
      />
    </>
  );
}
