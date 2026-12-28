// 고른 폴더를 통째로 보는 화면: 이어 보기(연속 읽기) · 카드(코르크보드) · 표(아웃라이너)
import { useEffect, useMemo, useRef, useState, type CSSProperties, type DragEvent, type MouseEvent } from 'react';
import { DOMSerializer } from '@tiptap/pm/model';
import { Selector } from '@astryxdesign/core/Selector';
import { Text } from '@astryxdesign/core/Text';
import { progress, toPages, type Counts } from '../../core/counts';
import { editorSchema } from '../../core/editorSchema';
import { markdownToDoc } from '../../core/markdown';
import type { DocMetaPatch, MoveTarget } from '../../core/binder';
import type { BinderNode, ProjectFile } from '../../core/schema';
import { blockText } from '../../core/blockText';
import { isScript, scriptLine } from '../../core/script';
import { linkAt } from './DocLinkButton';
import { episodeNumbers } from '../../core/episodes';
import type { NewDocWhere } from '../../electron/api';
import { popDocMenu, type DocMenuActions } from './docMenu';
import { docTitle, dropTarget, findLoc, SECTION_LABEL } from './tree';

const api = window.inkbread;

export type ViewMode = 'write' | 'read' | 'cards' | 'table';

interface Props {
  mode: Exclude<ViewMode, 'write'>;
  session: string;
  data: ProjectFile;
  selectedId: string | null;
  /** 원고 글꼴 설정 (이어 보기) */
  textStyle: CSSProperties;
  /** 바뀌면 본문·분량을 다시 읽는다 */
  version: number;
  /** 화면에 남은 글을 저장한다 (저장된 본문을 읽기 전에) */
  flush(): Promise<boolean>;
  /** 휴지통에 있는 문서들 */
  readOnly: boolean;
  onOpen(id: string): void;
  /** 본문의 문서 링크를 누름 */
  onOpenLink(id: string): void;
  onUpdate(id: string, patch: DocMetaPatch): Promise<boolean>;
  onMove(id: string, target: MoveTarget): void;
  /** 카드·표의 우클릭 메뉴 */
  menu: DocMenuActions;
}

/** 볼 범위: 고른 문서 아래. 아래가 없으면 그 문서가 있는 자리의 문서들 */
function scopeOf(data: ProjectFile, id: string | null): { title: string; nodes: BinderNode[]; place: NewDocWhere } {
  const loc = id ? findLoc(data, id) : null;
  if (!loc) return { title: SECTION_LABEL.body, nodes: data.binder.body, place: { section: 'body' } };
  if (loc.node.children.length) return { title: data.docs[loc.node.id].title, nodes: loc.node.children, place: { parentId: loc.node.id } };
  return { title: loc.parentId ? data.docs[loc.parentId].title : SECTION_LABEL[loc.section], nodes: loc.siblings, place: loc.parentId ? { parentId: loc.parentId } : { section: loc.section } };
}

/** 본문 파일이 바뀔 때마다 1씩 (잇따른 변경은 모아서). 저장된 글을 보여 주는 화면이 다시 읽게 한다 */
function useFileChanges(): number {
  const [n, setN] = useState(0);
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout>;
    const stop = api.events.onExternalChange((c) => {
      if (c.kind !== 'doc-file') return;
      clearTimeout(timer);
      timer = setTimeout(() => setN((v) => v + 1), 300);
    });
    return () => {
      clearTimeout(timer);
      stop();
    };
  }, []);
  return n;
}

const flatten = (nodes: BinderNode[], depth = 0): { id: string; depth: number }[] => nodes.flatMap((n) => [{ id: n.id, depth }, ...flatten(n.children, depth + 1)]);

export function BoardView(props: Props) {
  const { title, nodes, place } = scopeOf(props.data, props.selectedId);
  const latest = useRef(props.data);
  latest.current = props.data;
  const onContextMenu = (e: MouseEvent) => {
    const el = e.target as HTMLElement;
    const id = el.closest<HTMLElement>('[data-doc-id]')?.dataset.docId;
    // 시놉시스 칸에서는 잘라내기·붙여넣기 메뉴가, 이어 보기에서는 고른 글의 복사 메뉴가 뜬다
    if (props.mode === 'read' || el.matches('textarea, input') || (!id && props.readOnly)) return;
    e.preventDefault();
    void popDocMenu(() => latest.current, id, place, props.menu);
  };
  return (
    <div className="board" role="region" aria-label={title} onContextMenu={onContextMenu}>
      <Text type="label" className="board-title">
        {title}
      </Text>
      {!nodes.length ? <p className="empty is-center">아직 문서가 없습니다. 바인더의 ‘새 문서’로 더하세요.</p> : props.mode === 'cards' ? <Cards {...props} nodes={nodes} /> : props.mode === 'table' ? <Table {...props} rows={flatten(nodes)} /> : <Read {...props} ids={flatten(nodes).map((r) => r.id)} />}
    </div>
  );
}

function Read({ session, data, ids, textStyle, version, flush, onOpen, onOpenLink }: Props & { ids: string[] }) {
  const [bodies, setBodies] = useState<Record<string, string | null>>({});
  const key = ids.join();
  const episodes = useMemo(() => episodeNumbers(data), [data]);
  const changes = useFileChanges();
  useEffect(() => {
    let alive = true;
    void flush()
      .then(() => api.doc.peek(session, ids))
      .then((r) => alive && r.ok && setBodies(r.value));
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [session, key, version, changes]);
  return (
    <div
      className="board-read"
      style={textStyle}
      onClick={(e) => {
        const id = linkAt(e);
        if (id) onOpenLink(id);
      }}
    >
      {ids.map((id) => (
        <section key={id} className="read-doc" aria-label={data.docs[id].title}>
          <button type="button" className="read-title" title="이 문서 고치기" onClick={() => onOpen(id)}>
            {docTitle(data, id, episodes)}
          </button>
          {bodies[id] === null || bodies[id] === '' ? <p className="read-note">{bodies[id] === null ? '본문을 읽지 못했습니다' : '아직 쓴 글이 없습니다'}</p> : bodies[id] ? <Body markdown={bodies[id]} isScript={isScript(data) && findLoc(data, id)?.section === 'body'} /> : null}
        </section>
      ))}
    </div>
  );
}

/** 에디터와 같은 규칙으로 그린 읽기 전용 본문 */
export function Body({ markdown, isScript }: { markdown: string; isScript: boolean }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const doc = markdownToDoc(markdown);
    ref.current!.replaceChildren(DOMSerializer.fromSchema(editorSchema).serializeFragment(doc.content));
    // 쓰는 화면에서만 필요한 폭 없는 글자가 복사에 섞이지 않게
    ref.current!.querySelectorAll('.note').forEach((n) => (n.textContent = ''));
    if (!isScript) return;
    // 편집기와 같은 글로 가린다 (화면 글자에는 줄바꿈과 각주 자리가 없다)
    const ps = ref.current!.querySelectorAll('p');
    let i = 0;
    doc.descendants((n) => {
      if (n.type.name !== 'paragraph') return !n.isTextblock;
      const line = scriptLine(blockText(n));
      if (line) ps[i]?.classList.add(`script-${line.kind}`);
      i++;
      return false;
    });
  }, [markdown, isScript]);
  return <div ref={ref} className="tiptap" />;
}

function Cards({ data, nodes, readOnly, onOpen, onUpdate, onMove }: Props & { nodes: BinderNode[] }) {
  const drag = useRef<string | null>(null);
  const episodes = useMemo(() => episodeNumbers(data), [data]);
  const [over, setOver] = useState<{ id: string; pos: 'before' | 'after' } | null>(null);
  const posOf = (e: DragEvent) => {
    const r = e.currentTarget.getBoundingClientRect();
    return e.clientX < r.left + r.width / 2 ? 'before' : 'after';
  };
  const end = () => {
    drag.current = null;
    setOver(null);
  };
  return (
    <div className="board-cards">
      {nodes.map(({ id }) => {
        const meta = data.docs[id];
        const label = data.labels.find((l) => l.id === meta.label);
        const status = data.statuses.find((s) => s.id === meta.status);
        return (
          <article
            key={id}
            data-doc-id={id}
            className={`index-card board-card${over?.id === id ? ` drop-${over.pos}` : ''}`}
            style={label && { borderTop: `4px solid ${label.color}` }}
            aria-label={meta.title}
            onDragOver={(e) => {
              if (!drag.current || !dropTarget(data, drag.current, id, posOf(e))) return setOver(null);
              e.preventDefault();
              setOver({ id, pos: posOf(e) });
            }}
            onDrop={(e) => {
              e.preventDefault();
              const target = drag.current && dropTarget(data, drag.current, id, posOf(e));
              if (drag.current && target) onMove(drag.current, target);
              end();
            }}
          >
            <button type="button" className="card-title" draggable={!readOnly} onDragStart={() => (drag.current = id)} onDragEnd={end} onClick={() => onOpen(id)}>
              {docTitle(data, id, episodes)}
            </button>
            <Synopsis readOnly={readOnly} label={`${meta.title} 시놉시스`} value={meta.synopsis} onSave={(synopsis) => onUpdate(id, { synopsis })} />
            {status && (
              <Text type="supporting" color="secondary">
                {status.name}
              </Text>
            )}
          </article>
        );
      })}
    </div>
  );
}

function Synopsis({ label, value, readOnly, onSave }: { label: string; value: string; readOnly: boolean; onSave(v: string): Promise<boolean> }) {
  const [text, setText] = useState(value);
  // 마지막으로 저장하라고 보낸(또는 받은) 값. 저장된 값이 바뀌면 따라가되, 보낸 값의 응답이나 고치고 있던 글은 덮지 않는다
  const sent = useRef(value);
  useEffect(() => {
    if (value === sent.current) return;
    const before = sent.current;
    sent.current = value;
    setText((t) => (t === before ? value : t));
  }, [value]);
  const save = () => {
    if (text === sent.current) return;
    sent.current = text;
    void onSave(text);
  };
  return <textarea className="card-synopsis draft-field" aria-label={label} rows={5} readOnly={readOnly} value={text} placeholder="시놉시스" onChange={(e) => setText(e.target.value)} onBlur={save} />;
}

/** 머리글을 아래 값과 같은 쪽에 맞춘다 */
const HEAD_CLASS: Record<string, string> = { 상태: 'cell-pick', 라벨: 'cell-pick', 매수: 'cell-number', '글자 수': 'cell-number', 목표: 'cell-number' };

function Table({ session, data, rows, readOnly, version, flush, onOpen, onUpdate }: Props & { rows: { id: string; depth: number }[] }) {
  const [counts, setCounts] = useState<Record<string, Counts | null>>({});
  const changes = useFileChanges();
  useEffect(() => {
    let alive = true;
    void flush()
      .then(() => api.doc.counts(session))
      .then((r) => alive && r.ok && setCounts(r.value));
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [session, version, changes, rows.length]);
  const episodes = useMemo(() => episodeNumbers(data), [data]);
  const pick = (id: string, field: 'status' | 'label') => (
    <Selector
      label={field === 'status' ? '상태' : '라벨'}
      isLabelHidden
      isDisabled={readOnly}
      size="sm"
      variant="ghost"
      options={[{ value: '', label: '—' }, ...(field === 'status' ? data.statuses : data.labels).map((i) => ({ value: i.id, label: i.name }))]}
      value={data.docs[id][field] ?? ''}
      onChange={(v) => void onUpdate(id, { [field]: v || null })}
    />
  );
  return (
    <div className="board-table">
      <table>
        <thead>
          <tr>
            {['제목', '시놉시스', '상태', '라벨', '매수', '글자 수', '목표'].map((h) => (
              <th key={h} className={HEAD_CLASS[h]}>{h}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map(({ id, depth }) => {
            const meta = data.docs[id];
            const c = counts[id];
            return (
              <tr key={id} data-doc-id={id}>
                <td style={{ paddingInlineStart: 8 + depth * 18 }}>
                  <button type="button" className="card-title" onClick={() => onOpen(id)}>
                    {docTitle(data, id, episodes)}
                  </button>
                </td>
                <td className="cell-synopsis" title={meta.synopsis}>
                  {meta.synopsis}
                </td>
                <td>{pick(id, 'status')}</td>
                <td>{pick(id, 'label')}</td>
                <td className="cell-number">{c ? toPages(c.lines).toLocaleString('ko-KR', { minimumFractionDigits: 1 }) : ''}</td>
                <td className="cell-number">{c ? c.withSpaces.toLocaleString() : ''}</td>
                <td className="cell-number">{c && meta.target ? `${progress(c, meta.target)}%` : ''}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
