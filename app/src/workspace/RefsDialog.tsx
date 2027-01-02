// 참고문헌: 출처 목록, 인용 양식, 가져오기(RIS 파일·Zotero)
import { useMemo, useRef, useState } from 'react';
import { Banner } from '@astryxdesign/core/Banner';
import { Button } from '@astryxdesign/core/Button';
import { Dialog, DialogHeader } from '@astryxdesign/core/Dialog';
import { HStack, Layout, LayoutContent, LayoutFooter, VStack } from '@astryxdesign/core/Layout';
import { Selector } from '@astryxdesign/core/Selector';
import { Text } from '@astryxdesign/core/Text';
import { TextInput } from '@astryxdesign/core/TextInput';
import { sameRef } from '../../core/refImport';
import { bibliography, CITE_STYLES, REF_TYPES, sortRefs } from '../../core/refs';
import { emptyRef, REF_TEXT, type ProjectFile, type Ref, type References } from '../../core/schema';
import type { Result } from '../../electron/api';
import { refLabel, Runs } from './NoteDialog';

const api = window.inkbread;
type Draft = Omit<Ref, 'id'> & { id?: string };
type Field = Exclude<keyof Ref, 'id' | 'type' | 'source'>;

/** 종류마다 쓰는 칸 (한 줄에 두 칸까지) */
const FIELDS: Record<Ref['type'], [Field, string][][]> = {
  book: [[['translator', '옮긴이']], [['publisher', '출판사'], ['year', '연도']]],
  chapter: [[['container', '실린 책'], ['translator', '옮긴이']], [['publisher', '출판사'], ['year', '연도']], [['pages', '실린 쪽']]],
  article: [[['container', '학술지·잡지'], ['year', '연도']], [['volume', '권'], ['issue', '호']], [['pages', '실린 쪽'], ['url', '주소 (DOI)']]],
  thesis: [[['publisher', '대학'], ['year', '연도']], [['container', '학위 (박사학위논문)']]],
  web: [[['container', '사이트'], ['year', '연도']], [['url', '주소'], ['accessed', '본 날']]],
};

interface Props {
  session: string;
  references: References;
  onData(data: ProjectFile): void;
  flush(): Promise<boolean>;
  onConflict(): void;
  onClose(): void;
}

export function RefsDialog({ session, references, onData, flush, onConflict, onClose }: Props) {
  const { items, style, list } = references;
  const [mode, setMode] = useState<'list' | 'edit' | 'zotero'>('list');
  const [draft, setDraft] = useState<Draft>(emptyRef('book'));
  const [query, setQuery] = useState('');
  const [found, setFound] = useState<Omit<Ref, 'id'>[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [info, setInfo] = useState<string | null>(null);

  // 한 번에 하나씩. 결과가 없으면(오류) null
  const working = useRef(false);
  // 하는 중에 닫으면 끝난 뒤에 닫는다. 실패하면 닫지 않고 알린다
  const closeAfter = useRef(false);
  const run = async <T,>(call: () => Promise<Result<T>>): Promise<T | null> => {
    if (working.current) return null;
    working.current = true;
    setBusy(true);
    setError(null);
    setInfo(null);
    try {
      const r = await call();
      if (r.ok) {
        if (closeAfter.current) onClose();
        return r.value;
      }
      if (r.code === 'conflict') onConflict();
      setError(r.error);
      return null;
    } finally {
      working.current = false;
      closeAfter.current = false;
      setBusy(false);
    }
  };

  // 목록에서 찾기, 바로 지우기 (두 번 눌러 확인)
  const [filter, setFilter] = useState('');
  const [confirm, setConfirm] = useState<string | null>(null);
  const sorted = useMemo(() => sortRefs(items), [items]);
  const entries = useMemo(() => bibliography(items, style), [items, style]);
  const plain = (s: string) => s.normalize('NFC').toLowerCase();
  const shown = sorted.map((r, i) => ({ r, entry: entries[i] })).filter(({ r, entry }) => plain(`${refLabel(r)} ${entry.map((e) => e.text).join('')}`).includes(plain(filter.trim())));
  const askRemove = (id: string) => {
    if (confirm === id) {
      setConfirm(null);
      return void remove(id);
    }
    setConfirm(id);
    setTimeout(() => setConfirm((c) => (c === id ? null : c)), 4000);
  };
  const citing = async (patch: Partial<Pick<References, 'style' | 'list'>>) => {
    const d = await run(() => api.refs.setCiting(session, patch));
    if (d) onData(d);
  };
  const save = async () => {
    // 종류를 바꿨으면 화면에 없는 칸(학술지 권·호 등)이 남아 있지 않게 비운다
    const old = items.find((r) => r.id === draft.id);
    const used = new Set<string>(['authors', 'title', ...FIELDS[draft.type].flat().map(([key]) => key)]);
    const ref = old?.type === draft.type ? draft : { ...draft, ...Object.fromEntries(REF_TEXT.filter((k) => !used.has(k)).map((k) => [k, ''])) };
    const v = await run(() => api.refs.save(session, ref));
    if (!v) return;
    onData(v.data);
    setMode('list');
  };
  const remove = async (id: string) => {
    const d = await run(async () => {
      // 인용했는지는 저장된 글에서 보므로 방금 넣은 각주부터 저장한다
      if (!(await flush())) return { ok: false, error: '저장하지 못한 글이 있어 지우지 않았습니다.' };
      return api.refs.remove(session, id);
    });
    if (!d) return;
    onData(d);
    setMode('list');
  };
  const importRis = async () => {
    const v = await run(() => api.refs.importRis(session));
    if (!v) return;
    onData(v.data);
    setInfo(`출처 ${v.found}개 가운데 ${v.added}개를 더했습니다.${v.added < v.found ? ' 나머지는 이미 있습니다.' : ''}`);
  };
  const search = async () => {
    const v = await run(() => api.refs.searchZotero(query));
    if (v) setFound(v);
  };
  const back = () => {
    if (working.current) return void (closeAfter.current = mode === 'list');
    if (mode === 'list') return onClose();
    setMode('list');
    setError(null);
  };
  const input = (key: Field, label: string, placeholder?: string) => (
    <TextInput key={key} label={label} width="100%" value={draft[key]} placeholder={placeholder} onChange={(v) => setDraft((d) => ({ ...d, [key]: v }))} />
  );

  return (
    <Dialog isOpen onOpenChange={(open) => !open && back()} purpose="form" width={680} maxHeight="85dvh">
      <Layout
        header={<DialogHeader title={mode === 'list' ? '참고문헌' : mode === 'zotero' ? 'Zotero에서 가져오기' : draft.id ? '출처 고치기' : '출처 더하기'} onOpenChange={back} />}
        content={
          <LayoutContent>
            <fieldset className="export-fields" disabled={busy}>
              {mode === 'list' && (
                <VStack gap={4}>
                  <HStack gap={2} vAlign="end">
                    <Selector
                      label="인용 양식"
                      width="100%"
                      description={CITE_STYLES[style].hint}
                      value={style}
                      options={Object.entries(CITE_STYLES).map(([value, s]) => ({ value, label: s.name }))}
                      onChange={(v) => void citing({ style: v as References['style'] })}
                    />
                    <Selector
                      label="내보낼 때 목록"
                      width="100%"
                      description="‘참고문헌’ 문서가 있으면 그 안에, 없으면 맨 끝에 넣습니다."
                      value={list}
                      options={[
                        { value: 'cited', label: '인용한 것만' },
                        { value: 'all', label: '모두' },
                        { value: 'none', label: '넣지 않음' },
                      ]}
                      onChange={(v) => void citing({ list: v as References['list'] })}
                    />
                  </HStack>
                  <HStack gap={2} wrap="wrap">
                    <Button
                      label="출처 더하기"
                      variant="secondary"
                      size="sm"
                      onClick={() => {
                        setDraft(emptyRef('book'));
                        setInfo(null);
                        setMode('edit');
                      }}
                    />
                    <Button label="RIS 파일 가져오기" tooltip="RISS·DBpia·구글 학술검색에서 받은 파일" variant="secondary" size="sm" onClick={() => void importRis()} />
                    <Button
                      label="Zotero에서 가져오기"
                      variant="secondary"
                      size="sm"
                      onClick={() => {
                        setInfo(null);
                        setMode('zotero');
                        void search();
                      }}
                    />
                  </HStack>
                  {sorted.length > 0 && <TextInput label="목록에서 찾기" value={filter} onChange={setFilter} placeholder="저자·제목·연도" />}
                  {sorted.length > 0 && !shown.length && <p className="empty">찾은 출처가 없습니다.</p>}
                  {sorted.length ? (
                    <ul className="refs-list">
                      {shown.map(({ r, entry }) => (
                        <li key={r.id}>
                          <button
                            type="button"
                            className="ref-open"
                            onClick={() => {
                              setDraft(r);
                              setInfo(null);
                              setMode('edit');
                            }}
                          >
                            <Runs runs={entry} />
                          </button>
                          <Button label={confirm === r.id ? '정말 지우기' : '지우기'} aria-label={`${confirm === r.id ? '정말 지우기' : '지우기'}: ${r.title}`} variant="ghost" size="sm" style={{ flexShrink: 0 }} onClick={() => askRemove(r.id)} />
                        </li>
                      ))}
                    </ul>
                  ) : (
                    <p className="empty">아직 출처가 없습니다. 직접 더하거나 가져오세요. 더한 출처는 각주에서 고를 수 있습니다.</p>
                  )}
                </VStack>
              )}
              {mode === 'edit' && (
                <VStack gap={3}>
                  <Selector label="종류" value={draft.type} options={Object.entries(REF_TYPES).map(([value, label]) => ({ value, label }))} onChange={(v) => setDraft((d) => ({ ...d, type: v as Ref['type'] }))} />
                  {input('authors', '저자', '여럿이면 세미콜론(;)으로. 서양 이름은 Smith, John')}
                  {input('title', '제목')}
                  {FIELDS[draft.type].map((row) => (
                    <HStack key={row[0][0]} gap={2}>
                      {row.map(([key, label]) => input(key, label))}
                    </HStack>
                  ))}
                </VStack>
              )}
              {mode === 'zotero' && (
                <VStack gap={3}>
                  <HStack gap={2} vAlign="end">
                    <TextInput label="제목·저자·연도" width="100%" value={query} onChange={setQuery} onEnter={() => void search()} placeholder="비우면 최근에 고친 것부터" />
                    <Button label="찾기" variant="secondary" onClick={() => void search()} />
                  </HStack>
                  {found && !found.length && !busy && !error && <p className="empty">찾은 출처가 없습니다.</p>}
                  <ul className="refs-list">
                    {(found ?? []).map((r) => {
                      const has = items.some((x) => sameRef(x, r));
                      return (
                        <li key={r.source}>
                          <span>{refLabel(r as Ref)}</span>
                          <Button label={has ? '있음' : '더하기'} aria-label={`${has ? '있음' : '더하기'}: ${r.title}`} size="sm" variant="secondary" isDisabled={has} onClick={() => void run(() => api.refs.save(session, r)).then((v) => v && onData(v.data))} />
                        </li>
                      );
                    })}
                  </ul>
                </VStack>
              )}
            </fieldset>
          </LayoutContent>
        }
        footer={
          <LayoutFooter hasDivider>
            <VStack gap={2}>
              {error && <Banner status="error" title="하지 못했습니다" description={error} isDismissable onDismiss={() => setError(null)} />}
              <HStack gap={2} hAlign="end" vAlign="center">
                <div role="status" className="export-done">
                  {info && <Text type="supporting">{info}</Text>}
                </div>
                {mode === 'edit' && draft.id && <Button label="출처 지우기" variant="ghost" isDisabled={busy} onClick={() => void remove(draft.id!)} />}
                {mode === 'edit' ? (
                  <>
                    <Button label="취소" variant="ghost" isDisabled={busy} onClick={back} />
                    <Button label="저장" variant="primary" isLoading={busy} isDisabled={busy || !draft.title.trim()} onClick={() => void save()} />
                  </>
                ) : (
                  <Button label={mode === 'list' ? '닫기' : '목록으로'} variant="primary" onClick={back} />
                )}
              </HStack>
            </VStack>
          </LayoutFooter>
        }
      />
    </Dialog>
  );
}
