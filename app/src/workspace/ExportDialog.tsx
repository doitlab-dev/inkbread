// 내보내기: 파일 형식·범위·서식을 고르고 책 정보를 채워 파일로 만든다. 서식은 복사해서 직접 고칠 수 있다.
import { useEffect, useRef, useState } from 'react';
import { Banner } from '@astryxdesign/core/Banner';
import { Button } from '@astryxdesign/core/Button';
import { Dialog, DialogHeader } from '@astryxdesign/core/Dialog';
import { HStack, Layout, LayoutContent, LayoutFooter, VStack } from '@astryxdesign/core/Layout';
import { SegmentedControl, SegmentedControlItem } from '@astryxdesign/core/SegmentedControl';
import { Selector } from '@astryxdesign/core/Selector';
import { Text } from '@astryxdesign/core/Text';
import { TextArea } from '@astryxdesign/core/TextArea';
import { TextInput } from '@astryxdesign/core/TextInput';
import type { ExportScope } from '../../core/book';
import { docTitle, episodeNumbers } from '../../core/episodes';
import { DEFAULT_EXPORTS, PRESETS, type ExportChoice, type ExportFormat, type ExportSettings, type ExportType } from '../../core/exportFormat';
import { isScript } from '../../core/script';
import { cleanIsbn } from '../../core/isbn';
import { newId, type BookInfo, type ProjectFile } from '../../core/schema';
import { StoreGuide } from './StoreGuide';
import { FormatEditor, FormatPreview } from './FormatEditor';

const api = window.inkbread;

const TYPES: Record<ExportType, { label: string; hint: string }> = {
  docx: { label: '워드', hint: 'DOCX. 투고와 공모전, 편집자와 주고받을 때' },
  hwpx: { label: '한글', hint: 'HWPX. 한글에서 바로 열립니다. HWP가 필요하면 한글에서 다른 이름으로 저장하세요.' },
  pdf: { label: 'PDF', hint: '판형 그대로 굳힌 파일. 인쇄해 보거나 돌려 읽을 때' },
  epub: { label: '전자책', hint: 'EPUB. 글자 크기와 판형은 읽는 사람의 기기가 정합니다.' },
};

type BookText = Omit<BookInfo, 'cover'>;

interface Props {
  session: string;
  data: ProjectFile;
  /** 지금 열려 있는 문서. 휴지통에 있으면 null */
  selectedId: string | null;
  onData(data: ProjectFile): void;
  /** 화면에 남은 글을 저장한다. 다 저장했으면 true */
  flush(): Promise<boolean>;
  /** 앱을 닫거나 다른 저장을 할 때 같이 저장할 함수를 알린다 */
  registerFlush(fn: (() => Promise<boolean>) | null): void;
  /** project.json이 다른 곳에서 바뀌었다 */
  onConflict(): void;
  onClose(): void;
}

export function ExportDialog({ session, data, selectedId, onData, flush, registerFlush, onConflict, onClose }: Props) {
  const [settings, setSettings] = useState<ExportSettings | null>(null);
  const [scope, setScope] = useState<'all' | 'body' | 'doc'>('all');
  const [book, setBook] = useState<BookText>(() => ({ author: data.book.author, publisher: data.book.publisher, isbn: data.book.isbn, description: data.book.description }));
  const [editing, setEditing] = useState<ExportFormat | null>(null);
  const [guide, setGuide] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);
  useEffect(() => {
    void api.settings.get().then((r) => {
      const s = r.ok ? r.value.exports : DEFAULT_EXPORTS;
      // 대본이면 기본 서식 대신 대본 서식으로 연다. 작가가 만든 서식을 골라 뒀으면 그대로
      setSettings(isScript(data) && PRESETS.some((p) => p.id === s.formatId) ? { ...s, formatId: 'script' } : s);
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  /** 고른 것은 바로 반영한다. 못 저장해도 이번에 내보내는 데는 지장이 없다 */
  const choose = async (patch: ExportChoice) => {
    setDone(null);
    setSettings((s) => s && { ...s, ...patch });
    const r = await api.settings.updateExports(patch);
    if (!r.ok) setError(`고른 것을 기억하지 못했습니다: ${r.error}`);
  };

  // 하는 일은 한 번에 하나씩. 그동안 창 안의 입력을 막는다
  const working = useRef(false);
  const work = async (fn: () => Promise<void>) => {
    if (working.current) return;
    working.current = true;
    setBusy(true);
    setError(null);
    setDone(null);
    try {
      await fn();
    } finally {
      working.current = false;
      setBusy(false);
    }
  };

  // ---- 책 정보: 칸을 벗어날 때, 내보낼 때, 창·앱을 닫을 때 저장한다 ----
  const draft = useRef(book);
  const saved = useRef(book);
  const queue = useRef<Promise<boolean>>(Promise.resolve(true));
  const saveBookNow = async (): Promise<boolean> => {
    const now = draft.current;
    if (JSON.stringify(now) === JSON.stringify(saved.current)) return true;
    const r = await api.export.setBook(session, now);
    if (!r.ok) {
      if (r.code === 'conflict') onConflict();
      setError(`책 정보를 저장하지 못했습니다: ${r.error}`);
      return false;
    }
    saved.current = now;
    onData(r.value);
    return true;
  };
  const saveBook = () => (queue.current = queue.current.then(saveBookNow));
  useEffect(() => {
    registerFlush(saveBook);
    return () => registerFlush(null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const cover = (call: () => ReturnType<typeof api.export.pickCover>) =>
    work(async () => {
      const r = await call();
      if (r.ok) return void (r.value && onData(r.value));
      if (r.code === 'conflict') onConflict();
      setError(r.error);
    });
  // 저장할 수 없는 상태(충돌 등)에서 창에 갇히지 않게, 한 번 알린 뒤에는 버리고 닫을 수 있다
  const [discard, setDiscard] = useState(false);
  const close = async () => {
    if (working.current) return;
    if (!(await saveBook()) && !discard) return setDiscard(true);
    onClose();
  };

  if (!settings) return null;
  const formats = [...PRESETS, ...settings.formats];
  const format = formats.find((f) => f.id === settings.formatId) ?? PRESETS[0];
  const isPreset = PRESETS.some((p) => p.id === format.id);

  const run = () =>
    work(async () => {
      // 저장된 글로 만들므로 남은 글부터 저장한다
      if (!(await saveBook())) return;
      if (!(await flush())) return setError('저장하지 못한 글이 있어 내보내지 않았습니다. 이 창을 닫고 안내를 먼저 처리하세요.');
      const target: ExportScope = scope === 'doc' && selectedId ? { docId: selectedId } : scope === 'body' ? 'body' : 'all';
      const r = await api.export.run(session, { type: settings.type, scope: target, format });
      if (!r.ok) setError(r.error);
      else if (r.value) setDone(r.value);
    });

  /** 서식을 저장하거나 지운다. 실패하면 고치던 화면에 그대로 둔다 */
  const changeFormats = (call: () => ReturnType<typeof api.settings.saveFormat>) =>
    work(async () => {
      const r = await call();
      if (!r.ok) return setError(`서식을 저장하지 못했습니다: ${r.error}`);
      const { formats, formatId } = r.value.exports;
      setSettings((s) => s && { ...s, formats, formatId });
      setEditing(null);
    });
  const back = () => (guide ? setGuide(false) : editing ? !working.current && setEditing(null) : void close());
  const field = (key: keyof BookText, value: string) => {
    setDone(null);
    setDiscard(false);
    draft.current = { ...draft.current, [key]: value };
    setBook(draft.current);
  };
  const isEpub = settings.type === 'epub';
  const isbnWrong = isEpub && !!book.isbn.trim() && !cleanIsbn(book.isbn);

  return (
    <Dialog isOpen onOpenChange={(open) => !open && back()} purpose="form" width={860} maxHeight="88dvh">
      <Layout
        header={<DialogHeader title={guide ? '서점에 올리기' : editing ? '서식 고치기' : '내보내기'} onOpenChange={back} />}
        content={
          <LayoutContent>
            <fieldset className="export-fields" disabled={busy}>
            {guide ? (
              <StoreGuide session={session} data={data} onError={setError} />
            ) : editing ? (
              <FormatEditor
                format={editing}
                canDelete={settings.formats.some((f) => f.id === editing.id)}
                onChange={setEditing}
                onDelete={() => void changeFormats(() => api.settings.removeFormat(editing.id))}
              />
            ) : (
              <div className="export-columns">
                <VStack gap={4}>
                  <VStack gap={2}>
                    <SegmentedControl label="파일 형식" value={settings.type} onChange={(v) => void choose({ type: v as ExportType })}>
                      {Object.entries(TYPES).map(([id, t]) => (
                        <SegmentedControlItem key={id} value={id} label={t.label} />
                      ))}
                    </SegmentedControl>
                    <Text type="supporting" color="secondary">
                      {TYPES[settings.type].hint}
                    </Text>
                    {settings.type === 'epub' && (
                      <HStack>
                        <Button label="서점에 올리는 방법" variant="secondary" size="sm" onClick={() => void work(async () => ((await saveBook()) ? setGuide(true) : undefined))} />
                      </HStack>
                    )}
                  </VStack>
                  <Selector
                    label="범위"
                    value={scope}
                    onChange={(v) => {
                      setScope(v as typeof scope);
                      setDone(null);
                    }}
                    options={[
                      { value: 'all', label: '전체 (앞부분·원고·뒷부분)' },
                      { value: 'body', label: '원고만' },
                      ...(selectedId ? [{ value: 'doc', label: `지금 문서: ${docTitle(data, selectedId, episodeNumbers(data))}` }] : []),
                    ]}
                  />
                  <HStack gap={2} vAlign="end">
                    <Selector label="서식" width="100%" value={format.id} onChange={(id) => void choose({ formatId: id })} options={formats.map((f) => ({ value: f.id, label: f.name }))} />
                    {!isPreset && <Button label="고치기" variant="secondary" onClick={() => setEditing(format)} />}
                    <Button label="복사해서 고치기" variant="secondary" style={{ flexShrink: 0 }} onClick={() => setEditing({ ...structuredClone(format), id: newId(), name: `${format.name} 사본` })} />
                  </HStack>
                  <VStack gap={3} className="draft-field">
                    <TextInput label="지은이" value={book.author} onChange={(v) => field('author', v)} onBlur={() => void saveBook()} placeholder="속표지와 파일 정보에 들어갑니다" />
                    {isEpub && (
                      <>
                        <HStack gap={2}>
                          <TextInput label="출판사" width="100%" value={book.publisher} onChange={(v) => field('publisher', v)} onBlur={() => void saveBook()} />
                          <TextInput
                            label="ISBN"
                            width="100%"
                            value={book.isbn}
                            onChange={(v) => field('isbn', v)}
                            onBlur={() => void saveBook()}
                            placeholder="없으면 비워 두세요"
                            status={isbnWrong ? { type: 'error', message: '숫자가 맞지 않습니다' } : undefined}
                          />
                        </HStack>
                        <TextArea label="책 소개" rows={3} value={book.description} onChange={(v) => field('description', v)} onBlur={() => void saveBook()} />
                        <HStack gap={2} vAlign="center">
                          <Text type="supporting">{data.book.cover ? '표지 그림이 있습니다.' : '표지 그림이 없습니다. JPG나 PNG를 고르세요.'}</Text>
                          <Button label={data.book.cover ? '표지 바꾸기' : '표지 고르기'} size="sm" variant="secondary" onClick={() => void cover(() => api.export.pickCover(session))} />
                          {data.book.cover && <Button label="표지 빼기" size="sm" variant="ghost" onClick={() => void cover(() => api.export.removeCover(session))} />}
                        </HStack>
                      </>
                    )}
                  </VStack>
                </VStack>
                <FormatPreview format={format} />
              </div>
            )}
            </fieldset>
          </LayoutContent>
        }
        footer={
          <LayoutFooter hasDivider>
            <VStack gap={2}>
              {error && <Banner status="error" title="하지 못했습니다" description={discard ? `${error} 한 번 더 닫으면 저장하지 않고 닫습니다.` : error} isDismissable onDismiss={() => setError(null)} />}
              <HStack gap={2} hAlign="end" vAlign="center">
                {guide ? (
                  <Button label="돌아가기" variant="primary" onClick={back} />
                ) : editing ? (
                  <>
                    <Button label="취소" variant="ghost" isDisabled={busy} onClick={() => setEditing(null)} />
                    <Button label="서식 저장" variant="primary" isLoading={busy} isDisabled={busy || !editing.name.trim()} onClick={() => void changeFormats(() => api.settings.saveFormat(editing))} />
                  </>
                ) : (
                  <>
                    <div role="status" className="export-done">
                      {done && <Text type="supporting">‘{done}’ 파일을 만들었습니다.</Text>}
                    </div>
                    {done && <Button label="파일 열기" variant="ghost" onClick={() => void api.export.open().then((r) => !r.ok && setError(r.error))} />}
                    {done && <Button label="폴더에서 보기" variant="ghost" onClick={() => void api.export.reveal()} />}
                    <Button label={busy ? '만드는 중' : `${TYPES[settings.type].label} 파일로 내보내기`} variant="primary" isLoading={busy} isDisabled={busy || isbnWrong} onClick={() => void run()} />
                  </>
                )}
              </HStack>
            </VStack>
          </LayoutFooter>
        }
      />
    </Dialog>
  );
}
