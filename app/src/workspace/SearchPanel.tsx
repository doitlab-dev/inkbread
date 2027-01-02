// 프로젝트 전체 찾기·바꾸기 (바인더 자리에 열린다). 본문만 찾고 휴지통은 뺀다.
import { useEffect, useMemo, useRef, useState } from 'react';
import { Button } from '@astryxdesign/core/Button';
import { CheckboxInput } from '@astryxdesign/core/CheckboxInput';
import { Icon } from '@astryxdesign/core/Icon';
import { HStack, VStack } from '@astryxdesign/core/Layout';
import { Text } from '@astryxdesign/core/Text';
import { TextInput } from '@astryxdesign/core/TextInput';
import { XMarkIcon } from '@heroicons/react/24/outline';
import type { FindOptions } from '../../core/findText';
import type { ReplaceResult, SearchResult } from '../../core/projectSearch';
import type { ProjectFile } from '../../core/schema';
import { docOptions } from './tree';

interface Props {
  data: ProjectFile;
  /** 바뀔 때마다 찾을 말 칸으로 커서를 옮긴다 (Cmd+F를 다시 누름) */
  focusKey: number;
  onFind(options: FindOptions): Promise<SearchResult | null>;
  /** 못 했으면 null (이유는 Workspace가 알린다) */
  onReplace(ids: string[], options: FindOptions, replacement: string): Promise<ReplaceResult | null>;
  /** 문서를 열고 index번째로 찾은 곳으로 간다 */
  onOpen(id: string, options: FindOptions, index: number): void;
  /** 이름으로 찾은 문서를 연다 */
  onOpenDoc(id: string): void;
  onClose(): void;
}

export function SearchPanel({ data, focusKey, onFind, onReplace, onOpen, onOpenDoc, onClose }: Props) {
  const [query, setQuery] = useState('');
  const [matchCase, setMatchCase] = useState(false);
  const [replacement, setReplacement] = useState('');
  // 결과는 어떤 말로 찾았는지와 같이 둔다: 찾을 말을 고치는 중에 옛 결과로 바꾸지 않게
  const [found, setFound] = useState<{ options: FindOptions; result: SearchResult } | null>(null);
  const [skipped, setSkipped] = useState<ReadonlySet<string>>(new Set());
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState<ReplaceResult | null>(null);
  const input = useRef<HTMLInputElement>(null);
  const seq = useRef(0);

  useEffect(() => input.current?.select(), [focusKey]);

  const find = async () => {
    const mine = ++seq.current;
    if (!query) return setFound(null);
    const options = { query, matchCase };
    const result = await onFind(options);
    // 실패하면 옛 결과도 치운다: 이미 바뀐 글의 결과로 또 바꾸지 않게
    if (mine === seq.current) setFound(result && { options, result });
  };
  useEffect(() => {
    setSkipped(new Set());
    setDone(null);
    if (!query) setFound(null);
    const t = setTimeout(() => void find(), 250);
    return () => {
      clearTimeout(t);
      seq.current++;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [query, matchCase]);

  // 조건이 바뀌면 확인을 다시 받는다
  useEffect(() => {
    setConfirming(false);
  }, [query, matchCase, replacement, skipped]);
  useEffect(() => {
    if (!confirming) return;
    const t = setTimeout(() => setConfirming(false), 4000);
    return () => clearTimeout(t);
  }, [confirming]);

  const fresh = !!found && found.options.query === query && found.options.matchCase === matchCase;
  // 찾은 뒤 아주 지운 문서는 뺀다
  const docs = found?.result.docs.filter((d) => data.docs[d.id]) ?? [];
  const total = docs.reduce((n, d) => n + d.count, 0);
  const chosen = docs.filter((d) => !skipped.has(d.id));
  const chosenCount = chosen.reduce((n, d) => n + d.count, 0);
  const shownCount = docs.reduce((n, d) => n + d.shown.length, 0);

  // 이름은 화면에 보이는 대로(회차·씬 번호까지) 바로 찾는다
  const titles = useMemo(() => {
    const plain = (s: string) => (matchCase ? s : s.toLowerCase()).normalize('NFC');
    const q = plain(query.trim());
    return q ? docOptions(data).filter((o) => plain(o.title).includes(q)) : [];
  }, [data, query, matchCase]);

  const replace = async () => {
    if (!found || !fresh) return;
    if (!confirming) {
      // 찾은 뒤 글을 고쳤을 수 있으므로 다시 찾아 맞는 개수로 확인받는다
      await find();
      return setConfirming(true);
    }
    setConfirming(false);
    setBusy(true);
    setDone(null);
    try {
      const r = await onReplace(chosen.map((d) => d.id), found.options, replacement);
      if (!r) return;
      setDone(r);
      await find();
    } finally {
      setBusy(false);
    }
  };

  return (
    <VStack gap={3} className="search-panel"
      role="search"
      aria-label="프로젝트에서 찾기"
      onKeyDown={(e) => {
        // 한글 조합을 취소하거나 열린 목록을 닫는 Esc는 그대로 둔다
        if (e.key !== 'Escape' || e.nativeEvent.isComposing || e.defaultPrevented || (e.target as Element).closest('[aria-expanded=true][role=combobox], [popover]') || busy) return;
        e.preventDefault();
        onClose();
      }}
    >
      <HStack gap={1} vAlign="center">
        <Text type="label" className="panel-title">
          찾기·바꾸기
        </Text>
        <Button label="찾기 닫기" isIconOnly tooltip="찾기 닫기" icon={<Icon icon={XMarkIcon} size="sm" />} variant="ghost" size="sm" onClick={onClose} />
      </HStack>
      <TextInput ref={input} label="찾을 말" value={query} onChange={setQuery} onEnter={() => void find()} isDisabled={busy} />
      <TextInput label="바꿀 말" value={replacement} onChange={setReplacement} placeholder="비우면 찾은 말을 지웁니다" isDisabled={busy} />
      <CheckboxInput label="대소문자 구분" size="sm" value={matchCase} onChange={setMatchCase} isDisabled={busy} />
      <Button
        label={confirming ? `한 번 더 누르면 ${chosenCount.toLocaleString()}곳을 바꿉니다` : '모두 바꾸기'}
        variant={confirming ? 'destructive' : 'secondary'}
        size="sm"
        isLoading={busy}
        isDisabled={!fresh || chosenCount === 0}
        onClick={() => void replace()}
      />
      {done && (
        <Text type="supporting" data-testid="replace-result">
          문서 {done.changed.length.toLocaleString()}개에서 {done.changed.reduce((n, d) => n + d.count, 0).toLocaleString()}곳을 바꿨습니다.
          {done.changed.length > 0 && ' 바꾸기 전 글은 문서마다 스냅샷에 있습니다.'}
          {done.failed.length > 0 && ` 바꾸지 못한 문서: ${done.failed.map((f) => `${data.docs[f.id]?.title ?? f.id} (${f.error})`).join(', ')}`}
        </Text>
      )}
      {found && (
        <Text type="supporting" color="secondary" data-testid="search-summary">
          {total === 0 ? (titles.length ? '본문에는 없습니다' : '찾은 곳이 없습니다') : `문서 ${docs.length.toLocaleString()}개, ${total.toLocaleString()}곳`}
          {shownCount < total && ` (앞의 ${shownCount.toLocaleString()}곳만 보임)`}
          {found.result.failed.length > 0 && ` · 못 읽은 문서 ${found.result.failed.length}개`}
        </Text>
      )}
      <div className="search-results">
        {titles.length > 0 && (
          <section aria-label="이름으로 찾은 문서">
            <Text type="label">문서 이름 ({titles.length.toLocaleString()})</Text>
            {titles.slice(0, 50).map((t) => (
              <button key={t.value} type="button" className="search-hit" onClick={() => onOpenDoc(t.value)}>
                {t.label}
              </button>
            ))}
          </section>
        )}
        {docs.map((d) => (
          <section key={d.id} aria-label={data.docs[d.id].title}>
            <CheckboxInput
              label={`${data.docs[d.id].title} (${d.count.toLocaleString()})`}
              size="sm"
              value={!skipped.has(d.id)}
              isDisabled={busy}
              onChange={(on) => {
                const next = new Set(skipped);
                if (on) next.delete(d.id);
                else next.add(d.id);
                setSkipped(next);
              }}
            />
            {d.shown.map((m, i) => (
              <button key={i} type="button" className="search-hit" onClick={() => onOpen(d.id, found!.options, i)}>
                {m.before}
                <mark>{m.text}</mark>
                {m.after}
              </button>
            ))}
          </section>
        ))}
      </div>
    </VStack>
  );
}
