// 원고 에디터: 문서를 불러오고, 입력이 멈추면 자동 저장하고, 다른 곳에서 바뀌면 충돌을 알린다.
//
// 자동 저장 규칙
// - 입력이 1초 멈추면 저장, 계속 입력해도 8초마다는 저장
// - 문서를 바꾸거나 창을 닫기 전에는 flush()로 남은 글을 저장 (Workspace가 부른다)
// - 저장이 실패하면 5초 뒤 다시 시도. 충돌이면 사용자가 고를 때까지 자동 저장을 멈춘다
// - 문서를 못 읽었으면(본문 파일 없음 등) 편집과 저장을 막는다: 빈 화면을 저장해 원고를 덮지 않게
import { useCallback, useEffect, useImperativeHandle, useRef, useState, type CSSProperties, type ReactNode, type Ref } from 'react';
import { flushSync } from 'react-dom';
import { EditorContent, useEditor, useEditorState } from '@tiptap/react';
import type { Node as PMNode } from '@tiptap/pm/model';
import { EditorState, TextSelection } from '@tiptap/pm/state';
import { Banner } from '@astryxdesign/core/Banner';
import { Button } from '@astryxdesign/core/Button';
import { Icon } from '@astryxdesign/core/Icon';
import { HStack } from '@astryxdesign/core/Layout';
import { Popover } from '@astryxdesign/core/Popover';
import { ProgressBar } from '@astryxdesign/core/ProgressBar';
import { Text } from '@astryxdesign/core/Text';
import { Toolbar } from '@astryxdesign/core/Toolbar';
import { NibIcon, NoteIcon } from '../icons';
import { countDoc, progress, toPages, ZERO, type Counts } from '../../core/counts';
import { editorExtensions, type NoteAttrs } from '../../core/editorSchema';
import { marksFor } from '../../core/findText';
import { jsonToMarkdown, markdownToJson } from '../../core/markdown';
import type { ProjectFile, Target } from '../../core/schema';
import { LINE_WIDTHS, type ViewSettings } from '../../core/viewSettings';
import type { FormatCommand } from '../../electron/api';
import { CopyButton } from './CopyButton';
import { DocLinkButton, linkAt } from './DocLinkButton';
import { NoteDialog } from './NoteDialog';
import { SpeakButton } from './SpeakButton';
import { useSpellUnderline } from './useSpellUnderline';
import { useScriptFormat } from './useScriptFormat';
import { isScript } from '../../core/script';
import { defaultUnit } from '../../core/episodes';
import { findLoc } from './tree';
import { TargetField } from './TargetField';
import { useManuscriptTotal } from './useManuscriptTotal';

const api = window.inkbread;
const IDLE_MS = 1000;
const MAX_WAIT_MS = 8000;
const RETRY_MS = 5000;

export type SaveStatus = 'idle' | 'saved' | 'dirty' | 'saving' | 'error' | 'conflict' | 'load-error';

export interface EditorHandle {
  /** 남은 글을 저장한다. 충돌·오류로 저장하지 못했으면 false */
  flush(): Promise<boolean>;
  /** 화면의 글을 마크다운으로 */
  markdown(): string | null;
  /** 저장된 글로 화면을 바꾼다 (스냅샷 되돌리기 뒤). 지금 그 문서가 열려 있을 때만 */
  replace(docId: string, markdown: string): void;
  /** 그 자리의 글을 바꾼다 (실행 취소할 수 있다). 그 문서가 아니거나 자리를 못 찾으면 false */
  fix(hit: Hit, text: string): boolean;
  /** 그 문서에서 찾은 곳을 고르고 보이게 한다. 아직 불러오는 중이면 불러온 뒤에 */
  reveal(hit: Hit): void;
  /** 서식 메뉴. 고칠 수 없는 문서면 아무것도 하지 않는다 */
  format(command: FormatCommand): void;
  /** 작업하는 동안 입력을 막는다 (스냅샷 되돌리기) */
  whileBusy<T>(fn: () => Promise<T>): Promise<T>;
  /** 창·프로젝트를 닫는 중: 다 저장한 뒤 더 입력하지 못하게 막는다 (풀지 않는다) */
  freeze(): void;
  /** freeze로 막은 것을 푼다 */
  thaw(): void;
  /** 앱 밖에서 이 문서가 바뀌었다는 알림 */
  externalChange(): Promise<void>;
}

export interface Hit {
  docId: string;
  /** 찾은 뒤 글을 고쳤을 수 있으므로 지금 글에서 다시 찾는다 */
  locate(doc: PMNode): { from: number; to: number } | null | undefined;
}

interface Props {
  ref?: Ref<EditorHandle>;
  session: string;
  data: ProjectFile;
  docId: string | null;
  readOnly: boolean;
  onSnapshotsChanged(): void;
  /** 전체 원고의 목표 분량 (저장 전이면 data보다 새것) */
  target: Target | null;
  onSetTarget(target: Target | null): void;
  /** 원고 화면 보기 설정 (글꼴·크기·줄간격·들여쓰기) */
  view: ViewSettings;
  isBookmarked: boolean;
  onToggleBookmark(): void;
  /** 본문의 문서 링크를 누름. jump면 옆에 띄우지 않고 그 문서로 간다 (Cmd+클릭) */
  onOpenLink(id: string, jump: boolean): void;
  /** 참고문헌 창을 연다 */
  onManageRefs(): void;
  /** 도구줄에 뜨는 창을 열려고 집중 모드에서 나온다 */
  onLeaveFocus(): void;
  /** 저장할 때마다 지난 저장보다 늘거나 준 글자 수 */
  onWritten(chars: number): void;
  /** 상태 줄에 둘 것 (오늘 쓴 양) */
  statusExtra?: ReactNode;
  /** 집중 모드: 서식 도구 막대를 감춘다 */
  isFocusMode: boolean;
  /** 원고가 비어 있는 동안 첫 줄 아래에 보일 안내 */
  guide?: ReactNode;
}

export function EditorPane({ ref, session, data, docId, readOnly, onSnapshotsChanged, target, onSetTarget, view, isBookmarked, onToggleBookmark, onOpenLink, onManageRefs, onLeaveFocus, onWritten, statusExtra, isFocusMode, guide }: Props) {
  const [status, setStatusState] = useState<SaveStatus>('idle');
  const [message, setMessage] = useState<string | null>(null);
  const statusRef = useRef<SaveStatus>('idle');
  const setStatus = (s: SaveStatus) => {
    statusRef.current = s;
    setStatusState(s);
  };
  const loaded = useRef<string | null>(null); // 지금 화면에 불러온 문서 (저장 대상)
  const [shownId, setShownId] = useState<string | null>(null); // loaded와 같은 값. 문서가 바뀌면 분량을 꼭 다시 세게 상태로도 둔다
  const [failedId, setFailedId] = useState<string | null>(null); // 열지 못한 문서
  const version = useRef(0); // 글이 바뀔 때마다 1씩: 비동기 작업 사이에 사용자가 입력했는지 본다
  const savedVersion = useRef(0); // 디스크와 같은 화면 글의 version
  const savedChars = useRef(0); // 마지막으로 저장하거나 불러온 글의 글자 수 (작성 기록용)
  const blocked = useRef(false); // 충돌·읽기 실패: 자동 저장 멈춤 (입력은 계속 추적)
  const busy = useRef(0); // 되돌리기·충돌 해결·닫기 중: 입력과 서식 버튼을 막는다 (겹칠 수 있어 개수로 센다)
  const [isBusy, setIsBusy] = useState(false);
  const readOnlyRef = useRef(readOnly);
  readOnlyRef.current = readOnly;
  const idleTimer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const maxTimer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const retryTimer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const saving = useRef<Promise<boolean>>(Promise.resolve(true));
  const loadSeq = useRef(0);
  const docIdRef = useRef(docId);
  docIdRef.current = docId;
  const loading = useRef<{ id: string | null; done: Promise<void> }>({ id: null, done: Promise.resolve() });
  const [notePos, setNotePos] = useState<number | null>(null); // 창에서 고치는 각주의 자리
  const isDirty = () => version.current !== savedVersion.current;

  const editor = useEditor({
    extensions: editorExtensions,
    content: '',
    editable: false,
    onUpdate: () => {
      if (!loaded.current) return;
      version.current++;
      if (blocked.current) return; // 충돌 중에는 입력만 추적하고 저장하지 않는다
      setStatus('dirty');
      schedule();
    },
  });

  const applyEditable = useCallback(() => {
    if (!editor) return;
    const can = !!loaded.current && !readOnlyRef.current && busy.current === 0 && statusRef.current !== 'load-error';
    editor.setEditable(can, false);
  }, [editor]);

  const clearTimers = () => {
    clearTimeout(idleTimer.current);
    clearTimeout(maxTimer.current);
    clearTimeout(retryTimer.current);
    maxTimer.current = undefined;
  };

  // 저장은 한 번에 하나씩, 들어온 순서대로
  const save = useCallback((): Promise<boolean> => {
    saving.current = saving.current.then(() => saveNow().catch((e: unknown) => {
      // 변환 오류 등 예상 못 한 실패도 저장 대기열을 막지 않게 한다
      setStatus('error');
      setMessage(e instanceof Error ? e.message : String(e));
      return false;
    }));
    return saving.current;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [editor, session]);

  const saveNow = async (): Promise<boolean> => {
    {
      const id = loaded.current;
      if (!editor || !id || !isDirty()) return true;
      if (blocked.current) return false;
      clearTimers();
      const v = version.current;
      const md = jsonToMarkdown(editor.getJSON());
      const chars = countDoc(editor.state.doc).withSpaces;
      const before = savedChars.current;
      setStatus('saving');
      const r = await api.doc.write(session, id, md);
      if (r.ok && chars !== before) onWritten(chars - before);
      if (loaded.current !== id) return r.ok; // 저장하는 동안 다른 문서로 바뀜
      if (r.ok) {
        savedVersion.current = v;
        savedChars.current = chars;
        if (isDirty()) {
          setStatus('dirty');
          schedule();
        } else setStatus('saved');
        return true;
      }
      if (r.code === 'conflict') {
        blocked.current = true;
        setStatus('conflict');
      } else {
        setStatus('error');
        setMessage(r.error);
        retryTimer.current = setTimeout(() => void save(), RETRY_MS);
      }
      return false;
    }
  };

  const schedule = () => {
    clearTimeout(idleTimer.current);
    idleTimer.current = setTimeout(() => void save(), IDLE_MS);
    maxTimer.current ??= setTimeout(() => void save(), MAX_WAIT_MS);
  };

  /**
   * 디스크의 글로 화면을 바꾼다. 에디터 상태를 새로 만들어 실행 취소 기록도 비운다:
   * 기록이 남으면 다른 문서에서 Cmd+Z를 눌러 이전 문서의 글이 이 문서에 섞여 저장된다.
   */
  const show = useCallback(
    (md: string) => {
      if (!editor) return;
      // 글이 통째로 바뀌면 각주 자리도 달라진다. 열어 둔 각주 창이 다른 각주를 고치지 않게 닫는다
      setNotePos(null);
      const doc = editor.schema.nodeFromJSON(markdownToJson(md));
      editor.view.updateState(EditorState.create({ schema: editor.schema, doc, plugins: editor.state.plugins }));
      // 글자 수 등 화면 상태를 새로 고치게 빈 변경을 한 번 보낸다 (글은 그대로라 저장되지 않는다)
      editor.view.dispatch(editor.state.tr.setMeta('addToHistory', false));
      // 화면 글이 바뀌었으니 version도 올린다: 늦게 도착한 다른 불러오기가 이 글을 덮지 못하게
      version.current++;
      savedVersion.current = version.current;
      savedChars.current = countDoc(doc).withSpaces;
      blocked.current = false;
      setStatus('saved');
      setMessage(null);
    },
    [editor],
  );

  const pendingHit = useRef<Hit | null>(null);
  const reveal = useCallback(
    (hit: Hit) => {
      if (!editor) return;
      if (loaded.current !== hit.docId) return void (pendingHit.current = hit);
      const m = hit.locate(editor.state.doc);
      if (m) editor.view.dispatch(editor.state.tr.setSelection(TextSelection.create(editor.state.doc, m.from, m.to)).scrollIntoView());
      editor.view.focus();
    },
    [editor],
  );

  // 문서 불러오기 (Workspace가 바꾸기 전에 flush를 마친다)
  useEffect(() => {
    if (!editor) return;
    const seq = ++loadSeq.current;
    const alive = () => seq === loadSeq.current && !editor.isDestroyed;
    clearTimers();
    loaded.current = null;
    setShownId(null);
    setFailedId(null);
    blocked.current = false;
    editor.setEditable(false, false);
    if (!docId) {
      show('');
      setStatus('idle');
      loading.current = { id: null, done: Promise.resolve() };
      return;
    }
    const done = api.doc.read(session, docId).then((r) => {
      if (!alive()) return; // 그사이 다른 문서를 골랐거나 닫힘
      if (!r.ok) {
        show('');
        pendingHit.current = null;
        blocked.current = true;
        setStatus('load-error');
        setFailedId(docId);
        setMessage(r.error);
        return;
      }
      loaded.current = docId;
      show(r.value);
      setShownId(docId);
      applyEditable();
      // 이전 문서에서 내려 둔 스크롤이 남으면 커서(맨 앞)가 화면 밖에 있게 된다
      editor.view.dom.closest('.editor-scroll')?.scrollTo(0, 0);
      // 이름 입력칸 등을 쓰는 중이면 포커스를 빼앗지 않는다 (새 문서 이름 짓기가 닫혀 버린다)
      // commands.focus는 한 프레임 뒤에 포커스를 옮겨, 그사이 누른 시놉시스 칸의 글이 원고에 들어간다. 바로 옮긴다 (커서는 새 상태라 이미 맨 앞)
      const active = document.activeElement;
      if (!readOnlyRef.current && !(active instanceof HTMLInputElement || active instanceof HTMLTextAreaElement)) editor.view.focus();
      const hit = pendingHit.current;
      pendingHit.current = null;
      if (hit?.docId === docId) reveal(hit);
    });
    loading.current = { id: docId, done };
    return () => {
      loadSeq.current++;
    };
  }, [editor, session, docId, show, applyEditable, reveal]);

  // 휴지통에 들어가거나 나오면 읽기 전용만 바꾼다 (다시 불러오지 않는다)
  useEffect(() => applyEditable(), [readOnly, applyEditable]);

  useEffect(() => () => clearTimers(), []);

  /** 디스크의 글을 다시 불러온다. 읽는 동안 사용자가 입력했으면 덮지 않고 충돌로 돌린다 */
  // 한 번에 하나씩: 겹쳐 읽으면 충돌 판정 기준은 나중 글, 화면은 먼저 온 옛 글이 되어 다음 저장이 새 글을 덮는다
  const reloading = useRef<Promise<void>>(Promise.resolve());
  const reloadFromDisk = useCallback((): Promise<void> => {
    reloading.current = reloading.current.catch(() => {}).then(() => reloadNow());
    return reloading.current;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [session, show]);
  const reloadNow = async () => {
    const id = loaded.current;
    if (!id) return;
    const v = version.current;
    // 읽는 동안에는 저장하지 않는다: 읽기가 충돌 판정 기준을 바뀐 글로 옮기므로, 그사이 저장이 바뀐 글을 덮을 수 있다
    blocked.current = true;
    const r = await api.doc.read(session, id);
    if (loaded.current !== id || !editor || editor.isDestroyed) return;
    if (!r.ok) {
      if (statusRef.current !== 'conflict') blocked.current = false;
      return setMessage(r.error);
    }
    if (isDirty()) {
      // 읽는 동안 사용자가 입력했다: 덮지 않고 고르게 한다
      setStatus('conflict');
      return;
    }
    blocked.current = false;
    // 그사이 다른 불러오기(되돌리기 등)가 화면을 이미 새 글로 바꿨으면 이 옛 결과는 버린다
    if (version.current !== v) return;
    show(r.value);
  };

  /** 되돌리기·충돌 해결처럼 화면 글을 바꾸는 작업 동안 입력을 막는다 */
  const whileBusy = useCallback(
    async <T,>(fn: () => Promise<T>): Promise<T> => {
      busy.current++;
      setIsBusy(true);
      applyEditable();
      try {
        // 문서를 불러오거나 다시 읽는 중이면 끝난 뒤에 한다: 작업 뒤에 도착한 옛 글이 화면에 남으면 다음 저장이 새 글을 덮는다
        for (let i = 0; i < 100 && loading.current.id !== docIdRef.current; i++) await new Promise((r) => setTimeout(r, 10));
        await loading.current.done;
        await reloading.current.catch(() => {});
        return await fn();
      } finally {
        busy.current--;
        setIsBusy(busy.current > 0);
        applyEditable();
      }
    },
    [applyEditable],
  );

  const formatRef = useRef<(command: FormatCommand) => void>(() => {});
  useImperativeHandle(
    ref,
    () => ({
      flush: async () => {
        clearTimeout(idleTimer.current);
        // 저장하는 동안 더 친 글이 있으면 그것까지 저장한다
        for (let i = 0; i < 5; i++) {
          if (!(await save())) return false;
          if (!isDirty()) return true;
        }
        return !isDirty();
      },
      markdown: () => (editor && loaded.current ? jsonToMarkdown(editor.getJSON()) : null),
      replace: (id, md) => {
        if (loaded.current === id) show(md);
      },
      reveal,
      format: (command) => formatRef.current(command),
      fix: (hit, text) => {
        // 충돌 중에는 고쳐도 저장되지 않으므로 충돌부터 풀게 한다
        if (!editor?.isEditable || blocked.current || loaded.current !== hit.docId || editor.view.composing) return false;
        const m = hit.locate(editor.state.doc);
        if (!m) return false;
        const marks = marksFor(editor.state.doc, m.from, m.to);
        editor.view.dispatch(editor.state.tr.replaceWith(m.from, m.to, editor.schema.text(text, marks)).scrollIntoView());
        return true;
      },
      whileBusy,
      freeze: () => {
        busy.current++;
        setIsBusy(true);
        applyEditable();
      },
      thaw: () => {
        busy.current--;
        setIsBusy(busy.current > 0);
        applyEditable();
      },
      externalChange: async () => {
        // 진행 중인 저장을 기다린 뒤 판단한다
        await saving.current;
        if (!loaded.current || !editor || editor.isDestroyed) return;
        // 되돌리기·충돌 해결 중에는 그 작업이 화면을 정리한다. 진짜 바깥 변경이면 다음 저장에서 충돌로 잡힌다
        if (busy.current > 0) return;
        // 한글 조합 중에 화면을 바꾸면 조합이 끊기므로 사용자에게 고르게 한다
        if (editor.view.composing) {
          blocked.current = true;
          setStatus('conflict');
          return;
        }
        // 저장 안 한 글이 없으면 바뀐 글을 그대로 불러오고, 있으면 사용자에게 고르게 한다
        if (!isDirty()) await reloadFromDisk();
        else {
          blocked.current = true;
          setStatus('conflict');
        }
      },
    }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [editor, save, show, reveal, reloadFromDisk, whileBusy],
  );

  // 충돌 해결: 내 글로 덮기
  const keepMine = () =>
    whileBusy(async () => {
      // 앞서 보낸 저장의 응답이 이 결과를 뒤집지 않게 저장 대기열이 빈 뒤에 쓴다
      await saving.current;
      const id = loaded.current;
      if (!editor || !id) return;
      const v = version.current;
      const chars = countDoc(editor.state.doc).withSpaces;
      const r = await api.doc.write(session, id, jsonToMarkdown(editor.getJSON()), true);
      if (r.ok && chars !== savedChars.current) onWritten(chars - savedChars.current);
      if (loaded.current !== id) return;
      if (!r.ok) return setMessage(r.error);
      savedChars.current = chars;
      savedVersion.current = v;
      blocked.current = false;
      setStatus('saved');
      setMessage(null);
    });
  // 충돌 해결: 바뀐 글 불러오기 (화면의 내 글은 스냅샷으로 남긴다)
  const takeTheirs = () =>
    whileBusy(async () => {
      const id = loaded.current;
      if (!editor || !id) return;
      const snap = await api.snapshot.create(session, id, '충돌 때 화면에 있던 글', jsonToMarkdown(editor.getJSON()));
      if (!snap.ok) return setMessage(snap.error);
      onSnapshotsChanged();
      const r = await api.doc.read(session, id);
      if (loaded.current !== id) return;
      if (!r.ok) return setMessage(r.error);
      show(r.value);
    });

  const counts = useEditorState({
    editor,
    selector: ({ editor }) => (editor ? countDoc(editor.state.doc) : ZERO),
  });

  const whole = useManuscriptTotal(session, data, shownId === loaded.current ? shownId : null, counts ?? ZERO, failedId);
  const docTarget = docId ? data.docs[docId].target : null;

  useScriptFormat(editor, isScript(data) && !!docId && findLoc(data, docId)?.section === 'body');
  useSpellUnderline(editor, view.spellcheck && !!shownId, data.words);
  const isInLink = useEditorState({ editor, selector: ({ editor }) => !!editor?.isActive('docLink') });
  const [linkOpen, setLinkOpen] = useState(false);
  const unlink = () => cmd()?.extendMarkRange('docLink').unsetMark('docLink').run();
  // 한글을 조합하기 시작하면 바로 글이 생겨 사라진다. 에디터 안쪽은 건드리지 않고 위에 겹쳐 보인다
  const isEmpty = useEditorState({ editor, selector: ({ editor }) => editor?.state.doc.childCount === 1 && editor.state.doc.firstChild!.type.name === 'paragraph' && editor.state.doc.firstChild!.content.size === 0 });
  const linkTo = (id: string) => {
    const chain = cmd();
    if (!chain || !editor) return;
    // 고른 글이 없으면 문서 이름을 넣어 링크로 만든다
    if (editor.state.selection.empty) chain.insertContent({ type: 'text', text: data.docs[id].title || '제목 없음', marks: [{ type: 'docLink', attrs: { id } }] }).run();
    // 커서를 링크 끝에 둔다: 고른 채로 두면 이어서 치는 글(조사 등)이 고른 글을 지운다
    else chain.setMark('docLink', { id }).setTextSelection(editor.state.selection.to).run();
  };

  // 각주 고치기: 창을 연 동안 고치는 대로 원고에 넣는다. 따로 들고 있으면 앱을 닫을 때 잃는다
  const noteAt = useEditorState({ editor, selector: ({ editor }) => (!editor || notePos === null || notePos >= editor.state.doc.content.size ? null : editor.state.doc.nodeAt(notePos)) });
  const openNote = noteAt?.type.name === 'note' ? (noteAt.attrs as NoteAttrs) : null;
  // 다른 문서로 가면 각주 창과 링크 고르는 창을 닫는다
  useEffect(() => {
    setNotePos(null);
    setLinkOpen(false);
  }, [docId]);
  const addNote = () => {
    if (editor?.view.composing) {
      // 조합하던 글자를 확정한 다음에 넣는다
      editor.view.dom.blur();
      const id = loaded.current;
      return void setTimeout(() => loaded.current === id && addNote(), 60);
    }
    if (!editor || !cmd()) return;
    // 고른 글을 지우지 않고 그 뒤에 넣는다
    const at = editor.state.selection.to;
    if (!editor.state.doc.resolve(at).parent.isTextblock) return;
    editor.view.dispatch(editor.state.tr.insert(at, editor.schema.nodes.note.create()));
    setNotePos(at);
  };
  const changeNote = (patch: Partial<NoteAttrs>) => {
    if (!editor?.isEditable || notePos === null || !openNote) return;
    editor.view.dispatch(editor.state.tr.setNodeMarkup(notePos, undefined, { ...openNote, ...patch }));
  };
  const closeNote = (remove: boolean) => {
    if (editor && notePos !== null && openNote) {
      const empty = !openNote.text.trim() && !openNote.ref;
      const tr = editor.state.tr;
      if ((remove || empty) && editor.isEditable) tr.delete(notePos, notePos + 1);
      const at = tr.mapping.map(notePos + 1);
      editor.view.dispatch(tr.setSelection(TextSelection.create(tr.doc, at)));
    }
    // 창이 떠 있는 동안에는 뒤 화면에 포커스를 줄 수 없다. 창부터 없애고 바로 옮겨, 이어 치는 글이 원고에 들어가게 한다
    flushSync(() => setNotePos(null));
    editor?.view.focus();
  };

  const cmd = () => (busy.current > 0 ? null : editor?.chain().focus());
  const editable = !readOnly && !isBusy && status !== 'load-error' && status !== 'idle';
  const format = (command: FormatCommand) => {
    if (!editable) return;
    if (command === 'note') return addNote();
    if (editor?.view.composing) {
      // 조합하던 글자를 확정한 다음에 한다
      editor.view.dom.blur();
      const id = loaded.current; // 그사이 다른 문서를 열었으면 하지 않는다
      return void setTimeout(() => loaded.current === id && formatRef.current(command), 60);
    }
    if (command === 'link') {
      if (editor?.isActive('docLink')) return void unlink();
      onLeaveFocus();
      return setLinkOpen(true);
    }
    const c = cmd();
    if (command === 'bold') c?.toggleBold().run();
    else if (command === 'italic') c?.toggleItalic().run();
    else if (command === 'h1') c?.toggleHeading({ level: 1 }).run();
    else if (command === 'h2') c?.toggleHeading({ level: 2 }).run();
    else if (command === 'body') c?.setParagraph().run();
    else if (command === 'quote') c?.toggleBlockquote().run();
    else if (command === 'undo') c?.undo().run();
    else if (command === 'redo') c?.redo().run();
    else c?.setHorizontalRule().run();
  };
  formatRef.current = format;

  return (
    <div className={isFocusMode ? 'editor-pane is-focus' : 'editor-pane'}>
      <div hidden={isFocusMode}>
        <Toolbar
          label="서식"
          startContent={
            <HStack gap={1} wrap="wrap">
              {/* 서식 버튼을 눌러도 에디터가 포커스를 잃지 않게 (커서 위치·한글 조합 유지). 서식 버튼에만 건다:
                  문서 링크 팝오버의 검색칸 등은 눌러서 포커스가 들어가야 한다 */}
              <div className="format-buttons" onMouseDown={(e) => e.preventDefault()}>
                <Button label="굵게" isIconOnly tooltip="굵게" icon={<span aria-hidden className="format-bold">가</span>} variant="ghost" size="sm" isDisabled={!editable} onClick={() => format('bold')} />
                <Button label="기울임" isIconOnly tooltip="기울임" icon={<span aria-hidden className="format-italic">가</span>} variant="ghost" size="sm" isDisabled={!editable} onClick={() => format('italic')} />
                <Button label="큰 제목" variant="ghost" size="sm" isDisabled={!editable} onClick={() => format('h1')} />
                <Button label="작은 제목" variant="ghost" size="sm" isDisabled={!editable} onClick={() => format('h2')} />
                <Button label="본문" variant="ghost" size="sm" isDisabled={!editable} onClick={() => format('body')} />
                <Button label="인용" variant="ghost" size="sm" isDisabled={!editable} onClick={() => format('quote')} />
                <Button label="장면 구분" isIconOnly width={44} tooltip="장면 구분" icon={<span aria-hidden className="format-scene">***</span>} variant="ghost" size="sm" isDisabled={!editable} onClick={() => format('scene')} />
              </div>
              <DocLinkButton data={data} docId={docId} isInLink={!!isInLink} isDisabled={!editable} isOpen={linkOpen} onOpenChange={setLinkOpen} onLink={linkTo} onUnlink={unlink} />
              <Button label="각주" isIconOnly tooltip="각주·인용 넣기" icon={<Icon icon={NoteIcon} size="sm" />} variant="ghost" size="sm" isDisabled={!editable} onMouseDown={(e) => e.preventDefault()} onClick={addNote} />
              <CopyButton references={data.references} getDoc={() => editor?.state.doc ?? null} isDisabled={!shownId} />
              <SpeakButton editor={editor} docId={shownId} isDisabled={!shownId} />
            </HStack>
          }
        />
      </div>
      {status === 'conflict' && (
        <Banner
          status="warning"
          title="이 문서가 다른 곳에서 바뀌었습니다"
          description={
            message
              ? `처리하지 못했습니다: ${message}`
              : '다른 기기나 프로그램에서 고친 것 같습니다. 어느 쪽을 쓸지 고르세요. 바뀐 글을 불러오면 지금 화면의 글은 스냅샷으로 남습니다.'
          }
          endContent={
            <HStack gap={2}>
              <Button label="바뀐 글 불러오기" size="sm" isDisabled={isBusy} onClick={takeTheirs} />
              <Button label="내 글로 덮기" size="sm" variant="secondary" isDisabled={isBusy} onClick={keepMine} />
            </HStack>
          }
        />
      )}
      {status === 'load-error' && <Banner status="error" title="문서를 열 수 없습니다" description={message ?? ''} />}
      {readOnly && status !== 'load-error' && docId && <Banner status="info" title="휴지통에 있는 문서입니다" description="고치려면 바인더에서 되돌리세요." />}
      {/* 원고 폭 바깥 여백을 눌러도 에디터 끝으로 커서를 보낸다 */}
      <div
        className="editor-scroll"
        style={viewStyle(view)}
        onClick={(e) => {
          const id = linkAt(e);
          if (id) onOpenLink(id, e.metaKey || e.ctrlKey);
          const mark = (e.target as Element).closest('.note');
          if (mark && editor) setNotePos(editor.view.posAtDOM(mark, 0) - (editor.state.doc.nodeAt(editor.view.posAtDOM(mark, 0))?.type.name === 'note' ? 0 : 1));
        }}
        onCopy={(e) => cleanCopied(e.clipboardData)}
        onCut={(e) => cleanCopied(e.clipboardData)}
        onDragStart={(e) => cleanCopied(e.dataTransfer)}
        onMouseDownCapture={(e) => {
          // 에디터는 Cmd+클릭으로 문단을 통째로 고른다. 링크에서는 그 문서로 가기만 한다
          if ((e.metaKey || e.ctrlKey) && (e.target as Element).closest('.doc-link')) {
            if (editor?.view.composing) editor.view.dom.blur(); // 조합하던 글자를 확정한다
            e.preventDefault();
            e.stopPropagation();
          }
        }}
        onMouseDown={(e) => {
          if (e.target === e.currentTarget && editable) {
            e.preventDefault();
            editor?.commands.focus('end');
          }
        }}
      >
        {docId && (
          <button type="button" className="bookmark" aria-label="책갈피" aria-pressed={isBookmarked} title={isBookmarked ? '책갈피 빼기' : '책갈피 꽂기'} onClick={onToggleBookmark} />
        )}
        {isEmpty && editable && shownId === docId && (
          <div className="start-hint">
            <p className="start-hint-line">여기에 쓰세요. 저절로 저장됩니다.</p>
            {!isFocusMode && guide}
          </div>
        )}
        {docId ? <EditorContent editor={editor} /> : <p className="empty is-center">바인더에서 문서를 고르세요.</p>}
      </div>
      {openNote && <NoteDialog key={notePos} note={openNote} references={data.references} readOnly={!editable} onChange={changeNote} onManageRefs={onManageRefs} onClose={() => closeNote(false)} onDelete={() => closeNote(true)} />}
      <div className="editor-status">
        <HStack gap={2} vAlign="center" wrap="wrap">
          <Text type="supporting" color="secondary" data-testid="counts">
            원고지 {pages(counts?.lines ?? 0)}매 · 공백 포함 {(counts?.withSpaces ?? 0).toLocaleString()}자 · 공백 제외 {(counts?.withoutSpaces ?? 0).toLocaleString()}자
          </Text>
          {docTarget && <Progress label="이 문서 진행률" counts={counts ?? ZERO} target={docTarget} />}
        </HStack>
        {whole && (
          <HStack gap={2} vAlign="center" wrap="wrap">
            <Text type="supporting" color="secondary" data-testid="total">
              전체 원고지 {pages(whole.total.lines)}매{whole.missing > 0 ? ` (못 읽은 문서 ${whole.missing}개 빼고)` : ''}
            </Text>
            {data.target && <Progress label="전체 진행률" counts={whole.total} target={data.target} />}
            <Popover label="전체 원고 목표" placement="above" width={260} content={<TargetField key={`unit:${data.template}`} unit={defaultUnit(data.template)} label="전체 목표 분량" target={target} onChange={onSetTarget} />}>
              <Button label="전체 목표" className="status-button" variant="ghost" size="sm" />
            </Popover>
          </HStack>
        )}
        {statusExtra}
        <HStack gap={1} vAlign="center">
          {status === 'saved' && <Icon icon={NibIcon} size="sm" color="secondary" />}
          <Text type="supporting" color={status === 'error' || status === 'conflict' ? 'primary' : 'secondary'} data-testid="save-status">
            {STATUS_TEXT[status]}
            {status === 'error' && message ? ` — ${message}` : ''}
          </Text>
        </HStack>
      </div>
    </div>
  );
}

/** 각주 표시에 넣은 폭 없는 글자(editorSchema.ts)가 다른 앱에 붙지 않게 뺀다 */
function cleanCopied(data: DataTransfer) {
  for (const type of ['text/html', 'text/plain']) {
    const text = data.getData(type);
    if (text.includes('\u200b')) data.setData(type, text.replaceAll('\u200b', ''));
  }
}

/** 목표 대비 진행률 막대 */
function Progress({ label, counts, target }: { label: string; counts: Counts; target: Target }) {
  const percent = progress(counts, target);
  return (
    <HStack gap={2} vAlign="center">
      <ProgressBar label={label} isLabelHidden value={Math.min(percent, 100)} style={{ width: 40 }} />
      <Text type="supporting" color="secondary" data-testid={label}>
        {percent.toLocaleString()}% / {target.value.toLocaleString()}
        {target.unit === 'pages' ? '매' : '자'}
      </Text>
    </HStack>
  );
}

const pages = (lines: number) => toPages(lines).toLocaleString('ko-KR', { minimumFractionDigits: 1 });

const STATUS_TEXT: Record<SaveStatus, string> = {
  idle: '',
  saved: '저장됨',
  dirty: '고치는 중',
  saving: '저장 중…',
  error: '저장 못 함 · 곧 다시 시도',
  conflict: '저장 멈춤 · 충돌',
  'load-error': '열 수 없음',
};

/** 보기 설정을 원고 화면의 CSS 변수로 (style.css의 .tiptap이 쓴다) */
export function viewStyle(view: ViewSettings): CSSProperties {
  const chars = LINE_WIDTHS[view.lineWidth];
  return {
    '--ms-font': view.fontFamily ? `"${view.fontFamily}", ${DEFAULT_FONT_STACK}` : DEFAULT_FONT_STACK,
    '--ms-size': `${view.fontSize}px`,
    '--ms-line': String(view.lineHeight),
    // 글자를 키우면 너비도 같이 늘어 한 줄 글자 수가 그대로다. 64px는 양옆 안쪽 여백
    '--ms-width': chars === null ? 'none' : `${chars * view.fontSize + 64}px`,
    '--ms-indent': view.firstLineIndent ? '1em' : '0',
  } as CSSProperties;
}

// 기본 원고 글꼴: 명조 계열 (맥·윈도우 기본 글꼴까지)
const DEFAULT_FONT_STACK = "'Noto Serif KR Variable', 'Noto Serif KR', 'AppleMyungjo', 'Batang', serif";
