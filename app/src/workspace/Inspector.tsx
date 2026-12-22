// 인스펙터: 정보(제목·시놉시스·메모) | 스냅샷(찍기·되돌리기·지우기)
import { useEffect, useRef, useState } from 'react';
import { Button } from '@astryxdesign/core/Button';
import { Icon } from '@astryxdesign/core/Icon';
import { CheckboxInput } from '@astryxdesign/core/CheckboxInput';
import { HStack, Stack, VStack } from '@astryxdesign/core/Layout';
import { List, ListItem } from '@astryxdesign/core/List';
import { MetadataList, MetadataListItem } from '@astryxdesign/core/MetadataList';
import { Selector } from '@astryxdesign/core/Selector';
import { Tab, TabList } from '@astryxdesign/core/TabList';
import { Text } from '@astryxdesign/core/Text';
import { TextArea } from '@astryxdesign/core/TextArea';
import { TextInput } from '@astryxdesign/core/TextInput';
import type { Collection, Label, NamedItem, ProjectFile, Target } from '../../core/schema';
import type { DocMetaPatch } from '../../core/binder';
import type { SnapshotInfo } from '../../core/snapshots';
import { CardIcon, EditionIcon } from '../icons';
import { NamedListEditor } from './NamedListEditor';
import { defaultUnit } from '../../core/episodes';
import { sameTarget, TargetField } from './TargetField';
import { pathOf } from './tree';

const api = window.inkbread;

interface Props {
  session: string;
  data: ProjectFile;
  docId: string | null;
  readOnly: boolean;
  snapVersion: number;
  /** 저장했으면 true */
  onUpdate(docId: string, patch: DocMetaPatch): Promise<boolean>;
  onSetList(kind: 'statuses' | 'labels', items: (NamedItem | Label)[]): void;
  onSetCollections(items: Collection[]): void;
  /** 스냅샷을 찍기 전에 화면의 글을 저장한다 */
  flush(): Promise<boolean>;
  /** 되돌린 글로 에디터를 바꾼다 (그 문서가 열려 있을 때만) */
  onRestored(docId: string, markdown: string): void;
  /** 되돌리는 동안 에디터 입력을 막는다 */
  whileBusy<T>(fn: () => Promise<T>): Promise<T>;
  /** 확정하지 않은 입력을 저장하는 함수를 Workspace에 알린다 (창 닫기·문서 전환 때 부른다) */
  registerFlush(fn: (() => Promise<boolean>) | null): void;
  /** 스냅샷과 지금 글의 차이를 옆에 띄운다 */
  onCompare(snapshot: SnapshotInfo): void;
  onSnapshotRemoved(snapId: string): void;
  onError(message: string): void;
}

export function Inspector(props: Props) {
  const [tab, setTab] = useState('info');
  const { data, docId } = props;
  if (!docId || !data.docs[docId]) {
    return <p className="empty">문서를 고르면 정보가 보입니다.</p>;
  }
  return (
    <Stack direction="vertical" gap={3} style={{ height: '100%', minHeight: 0 }}>
      <TabList role="tablist" aria-label="인스펙터 탭" value={tab} onChange={setTab} size="sm" hasDivider>
        <Tab label="정보" value="info" panelId="inspector-panel" icon={<Icon icon={CardIcon} size="sm" color="inherit" />} />
        <Tab label="스냅샷" value="snapshots" panelId="inspector-panel" icon={<Icon icon={EditionIcon} size="sm" color="inherit" />} />
      </TabList>
      <div className="inspector-panel" role="tabpanel" id="inspector-panel" aria-label={tab === 'info' ? '정보' : '스냅샷'}>
        {tab === 'info' ? <Info key={docId} {...props} docId={docId} /> : <Snapshots key={docId} {...props} docId={docId} />}
      </div>
    </Stack>
  );
}

const splitKeywords = (s: string) => [...new Set(s.split(',').map((k) => k.trim()).filter(Boolean))];

function Info({ data, docId, readOnly, onUpdate, onSetList, onSetCollections, registerFlush }: Props & { docId: string }) {
  const meta = data.docs[docId];
  const [title, setTitle] = useState(meta.title);
  const [synopsis, setSynopsis] = useState(meta.synopsis);
  const [notes, setNotes] = useState(meta.notes);
  const [keywords, setKeywords] = useState(meta.keywords.join(', '));
  const [target, setTarget] = useState(meta.target);
  // 바인더에서 이름을 바꾸면 따라간다
  useEffect(() => setTitle(meta.title), [meta.title]);
  // 카드 화면에서 고친 시놉시스도
  useEffect(() => setSynopsis(meta.synopsis), [meta.synopsis]);

  // 입력칸 값과 저장된 값을 ref로 들고 있어, 문서를 바꾸거나 창을 닫을 때 확정 안 된 입력도 저장한다
  const fields = useRef({ title, synopsis, notes, keywords, target });
  fields.current = { title, synopsis, notes, keywords, target };
  // 저장 응답이 오기 전에 이어서 눌러도 앞의 변경이 남게 최신 컬렉션을 든다
  const collections = useRef(data.collections);
  useEffect(() => void (collections.current = data.collections), [data.collections]);
  const setCollections = (items: Collection[]) => {
    collections.current = items;
    onSetCollections(items);
  };
  const metaRef = useRef(meta);
  metaRef.current = meta;
  const commit = async (keys: (keyof typeof fields.current)[] = ['title', 'synopsis', 'notes', 'keywords', 'target']) => {
    const patch: DocMetaPatch = {};
    for (const k of keys) {
      if (k === 'target') {
        if (!sameTarget(fields.current.target, metaRef.current.target)) patch.target = fields.current.target;
      } else if (k === 'keywords') {
        const next = splitKeywords(fields.current.keywords);
        if (next.join('\n') !== metaRef.current.keywords.join('\n')) patch.keywords = next;
      } else if (fields.current[k] !== metaRef.current[k]) patch[k] = fields.current[k];
    }
    return Object.keys(patch).length ? onUpdate(docId, patch) : true;
  };
  const changeTarget = (t: Target | null) => {
    fields.current = { ...fields.current, target: t };
    setTarget(t);
    void commit(['target']);
  };
  useEffect(() => {
    if (readOnly) return;
    registerFlush(() => commit());
    return () => {
      registerFlush(null);
      void commit(); // 다른 문서·탭으로 바뀌어 사라질 때
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [docId, readOnly]);

  return (
    <VStack gap={3} className="inspector-body">
      <VStack gap={1}>
        <Text color="secondary" type="supporting" maxLines={1}>
          {pathOf(data, docId)}
        </Text>
      </VStack>
      <TextInput label="제목" value={title} onChange={setTitle} isReadOnly={readOnly} onBlur={() => void commit(['title'])} onEnter={() => void commit(['title'])} />
      <TextArea label="시놉시스" value={synopsis} onChange={setSynopsis} rows={4} isReadOnly={readOnly} placeholder="이 문서에서 일어나는 일" onBlur={() => void commit(['synopsis'])} />
      <TextArea label="메모" value={notes} onChange={setNotes} rows={4} isReadOnly={readOnly} onBlur={() => void commit(['notes'])} />
      {(['status', 'label'] as const).map((field) => {
        const what = field === 'status' ? '상태' : '라벨';
        const list: NamedItem[] = field === 'status' ? data.statuses : data.labels;
        return (
          <HStack key={field} gap={1} vAlign="end" className={field === 'status' ? 'group-start' : undefined}>
            <Selector
              label={what}
              width="100%"
              options={[{ value: '', label: '없음' }, ...list.map((i) => ({ value: i.id, label: i.name }))]}
              value={meta[field] ?? ''}
              isDisabled={readOnly}
              onChange={(v) => void onUpdate(docId, { [field]: v || null })}
            />
            <NamedListEditor what={what} items={list} hasColor={field === 'label'} onChange={(items) => onSetList(field === 'status' ? 'statuses' : 'labels', items)} />
          </HStack>
        );
      })}
      <TextInput label="키워드" value={keywords} onChange={setKeywords} isReadOnly={readOnly} placeholder="쉼표로 나눠 적기" onBlur={() => void commit(['keywords'])} onEnter={() => void commit(['keywords'])} />
      <VStack gap={1} className="group-start">
        <HStack gap={1} vAlign="center">
          <Text type="supporting" color="secondary" className="binder-title">컬렉션</Text>
          <NamedListEditor what="컬렉션" items={data.collections} onChange={setCollections} />
        </HStack>
        {data.collections.map((c) => (
          <CheckboxInput
            key={c.id}
            label={c.name}
            size="sm"
            value={c.docIds.includes(docId)}
            isDisabled={readOnly}
            onChange={(on) => setCollections(collections.current.map((x) => (x.id === c.id ? { ...x, docIds: on ? [...x.docIds, docId] : x.docIds.filter((d) => d !== docId) } : x)))}
          />
        ))}
      </VStack>
      <TargetField key={`unit:${data.template}`} unit={defaultUnit(data.template)} label="목표 분량" target={target} readOnly={readOnly} onChange={changeTarget} />
      <MetadataList style={{ gap: 'var(--spacing-1) var(--spacing-3)' }}>
        <MetadataListItem label="종류">{meta.kind === 'folder' ? '폴더' : '문서'}</MetadataListItem>
        <MetadataListItem label="만든 날">{new Date(meta.created).toLocaleDateString('ko-KR')}</MetadataListItem>
      </MetadataList>
    </VStack>
  );
}

function Snapshots({ session, docId, readOnly, snapVersion, flush, onRestored, whileBusy, onCompare, onSnapshotRemoved, onError }: Props & { docId: string }) {
  const [list, setList] = useState<SnapshotInfo[] | null>(null); // null: 아직 못 읽음
  const [name, setName] = useState('');
  const [confirm, setConfirm] = useState<string | null>(null); // '되돌리기:<id>' | '지우기:<id>'
  const [busy, setBusy] = useState(false);

  const refresh = async () => {
    const r = await api.snapshot.list(session, docId);
    if (!r.ok) return onError(r.error);
    setList(r.value);
  };
  useEffect(() => {
    void refresh();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [docId, snapVersion]);

  const take = async () => {
    setBusy(true);
    try {
      if (!(await flush())) return onError('저장하지 못한 글이 있어 스냅샷을 찍지 않았습니다.');
      const r = await api.snapshot.create(session, docId, name);
      if (!r.ok) return onError(r.error);
      setName('');
      await refresh();
    } finally {
      setBusy(false);
    }
  };

  const ask = (key: string, run: () => Promise<void>) => {
    if (confirm !== key) {
      setConfirm(key);
      setTimeout(() => setConfirm((c) => (c === key ? null : c)), 4000);
      return;
    }
    setConfirm(null);
    void run();
  };

  const restore = (s: SnapshotInfo) =>
    ask(`되돌리기:${s.id}`, async () => {
      if (!(await flush())) return onError('저장하지 못한 글이 있어 되돌리지 않았습니다.');
      // 되돌리는 동안 입력을 막는다: 그사이 쓴 글이 되돌린 글에 덮이지 않게
      await whileBusy(async () => {
        const r = await api.snapshot.restore(session, docId, s.id);
        if (!r.ok) return onError(r.error);
        onRestored(docId, r.value);
      });
      await refresh();
    });

  const remove = (s: SnapshotInfo) =>
    ask(`지우기:${s.id}`, async () => {
      const r = await api.snapshot.remove(session, docId, s.id);
      if (!r.ok) return onError(r.error);
      onSnapshotRemoved(s.id);
      await refresh();
    });

  return (
    <VStack gap={3} className="inspector-body">
      {!readOnly && (
        <VStack gap={2}>
          <TextInput label="스냅샷 이름" isLabelHidden value={name} onChange={setName} placeholder="이름 (비우면 지금 시각)" onEnter={take} />
          <Button label="지금 글을 스냅샷으로" size="sm" variant="secondary" isLoading={busy} onClick={take} />
        </VStack>
      )}
      {list && (list.length === 0 ? (
        <p className="empty">아직 스냅샷이 없습니다. 크게 고치기 전에 찍어 두면 언제든 되돌릴 수 있습니다.</p>
      ) : (
        <List>
          {list.map((s) => (
            <ListItem
              key={s.id}
              label={s.name}
              description={
                <VStack gap={1}>
                  <span>{`${new Date(s.created).toLocaleString('ko-KR')} · ${s.chars.toLocaleString()}자`}</span>
                  {!readOnly && (
                    <HStack gap={1}>
                      <Button label="수정 표시" size="sm" variant="ghost" onClick={() => onCompare(s)} />
                      <Button label={confirm === `되돌리기:${s.id}` ? '정말 되돌리기' : '되돌리기'} size="sm" variant="ghost" onClick={() => restore(s)} />
                      <Button label={confirm === `지우기:${s.id}` ? '정말 지우기' : '지우기'} size="sm" variant="ghost" onClick={() => remove(s)} />
                    </HStack>
                  )}
                </VStack>
              }
            />
          ))}
        </List>
      ))}
    </VStack>
  );
}
