// 교정 패널 (바인더 자리에 열린다): 원고 전체에서 고칠 만한 곳을 찾아 보여 준다. 고치는 것은 작가가 하나씩 누른다.
import { useEffect, useRef, useState } from 'react';
import { Button } from '@astryxdesign/core/Button';
import { Icon } from '@astryxdesign/core/Icon';
import { HStack, VStack } from '@astryxdesign/core/Layout';
import { Selector } from '@astryxdesign/core/Selector';
import { Text } from '@astryxdesign/core/Text';
import { TextInput } from '@astryxdesign/core/TextInput';
import { XMarkIcon } from '@heroicons/react/24/outline';
import { episodeNumbers } from '../../core/episodes';
import type { ProofResult } from '../../core/projectProof';
import { NOTE_CHAR } from '../../core/blockText';
import { LONG_SENTENCE, type Issue, type ProofKind } from '../../core/proof';
import type { ProjectFile, Term } from '../../core/schema';
import { docTitle } from './tree';

const api = window.inkbread;

const KINDS: { value: ProofKind; label: string }[] = [
  { value: 'spell', label: '맞춤법' },
  { value: 'term', label: '표기 통일' },
  { value: 'punct', label: '문장부호' },
  { value: 'repeat', label: '반복 표현' },
  { value: 'long', label: `긴 문장 (${LONG_SENTENCE}자 넘음)` },
];

interface Props {
  data: ProjectFile;
  onCheck(kind: ProofKind): Promise<ProofResult | null>;
  /** 문서를 열고 그 자리로 간다 */
  onOpen(id: string, issue: Issue): void;
  /** 그 자리의 글을 바꾼다. 못 바꿨으면 false */
  onFix(id: string, issue: Issue, text: string): Promise<boolean>;
  onSetProofing(patch: { terms?: Term[]; words?: string[] }): Promise<boolean>;
  onClose(): void;
}

// 찾은 글에는 각주 자리도 한 글자로 들어 있다 (위치를 맞추려고). 보여 줄 때만 뺀다
const shown = (s: string) => s.replaceAll(NOTE_CHAR, '');

export function ProofPanel({ data, onCheck, onOpen, onFix, onSetProofing, onClose }: Props) {
  const [kind, setKind] = useState<ProofKind>('spell');
  const [found, setFound] = useState<{ kind: ProofKind; result: ProofResult } | null>(null);
  const [active, setActive] = useState<{ id: string; issue: Issue } | null>(null);
  const [suggested, setSuggested] = useState<string[] | null>(null);
  const [busy, setBusy] = useState(false);
  const seq = useRef(0);
  const activeRef = useRef<Issue | null>(null);
  const [fixing, setFixing] = useState(false);
  // 저장 응답이 오기 전에 이어서 눌러도 앞의 변경이 남게 최신 사전을 든다
  const latest = useRef({ terms: data.terms, words: data.words });
  useEffect(() => void (latest.current = { terms: data.terms, words: data.words }), [data.terms, data.words]);
  const setTerms = (change: (terms: Term[]) => Term[]) => {
    latest.current = { ...latest.current, terms: change(latest.current.terms) };
    return onSetProofing({ terms: latest.current.terms });
  };
  const setWords = (change: (words: string[]) => string[]) => {
    latest.current = { ...latest.current, words: change(latest.current.words) };
    void onSetProofing({ words: latest.current.words });
  };

  const check = async () => {
    const mine = ++seq.current;
    setBusy(true);
    const result = await onCheck(kind);
    if (mine !== seq.current) return;
    setBusy(false);
    setActive(null);
    setFound(result && { kind, result });
  };
  // 사전을 고쳐도 다시 찾는다
  useEffect(() => {
    void check();
    return () => void seq.current++;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [kind, data.terms, data.words]);

  const open = (id: string, issue: Issue) => {
    setActive({ id, issue });
    activeRef.current = issue;
    setSuggested(null);
    onOpen(id, issue);
    if (kind === 'spell') void api.proof.suggest(issue.text).then((r) => activeRef.current === issue && setSuggested(r.ok ? r.value : []));
  };
  const fix = async (text: string) => {
    if (!active || fixing) return;
    setFixing(true);
    try {
      if (await onFix(active.id, active.issue, text)) await check();
    } finally {
      setFixing(false);
    }
  };

  const episodes = episodeNumbers(data);
  const docs = found?.kind === kind ? found.result.docs.filter((d) => data.docs[d.id]) : [];
  const total = docs.reduce((n, d) => n + d.count, 0);
  const shownCount = docs.reduce((n, d) => n + d.shown.length, 0);
  const choices = !active ? [] : active.issue.fix !== undefined ? [active.issue.fix] : kind === 'spell' ? (suggested ?? []) : [];

  return (
    <VStack gap={3} className="search-panel"
      role="region"
      aria-label="교정"
      onKeyDown={(e) => {
        // 한글 조합을 취소하거나 열린 목록을 닫는 Esc는 그대로 둔다
        if (e.key !== 'Escape' || e.nativeEvent.isComposing || e.defaultPrevented || (e.target as Element).closest('[aria-expanded=true][role=combobox], [popover]')) return;
        e.preventDefault();
        onClose();
      }}
    >
      <HStack gap={1} vAlign="center">
        <Text type="label" className="panel-title">
          교정
        </Text>
        <Button label="교정 닫기" isIconOnly tooltip="교정 닫기" icon={<Icon icon={XMarkIcon} size="sm" />} variant="ghost" size="sm" onClick={onClose} />
      </HStack>
      <Selector label="찾을 것" options={KINDS} value={kind} onChange={(v) => setKind(v as ProofKind)} />
      {kind === 'term' && <Terms terms={data.terms} onChange={setTerms} />}
      {kind === 'spell' && data.words.length > 0 && <Words words={data.words} onChange={setWords} />}
      <HStack gap={2} vAlign="center">
        <Button label="다시 찾기" variant="secondary" size="sm" isLoading={busy} onClick={() => void check()} />
        {found?.kind === kind && (
          <Text type="supporting" color="secondary" data-testid="proof-summary">
            {total === 0 ? '찾은 곳이 없습니다' : `${total.toLocaleString()}곳`}
            {shownCount < total && ` (앞의 ${shownCount.toLocaleString()}곳만 보임)`}
            {found.result.failed.length > 0 && ` · 못 읽은 문서 ${found.result.failed.length}개`}
          </Text>
        )}
      </HStack>
      <div className="search-results">
        {docs.map((d) => (
          <section key={d.id} aria-label={data.docs[d.id].title}>
            <Text type="label">
              {docTitle(data, d.id, episodes)} ({d.count.toLocaleString()})
            </Text>
            {d.shown.map((i) => {
              const isActive = active?.id === d.id && active.issue === i;
              return (
                <div key={`${i.from}:${i.to}:${i.note}`} className={isActive ? 'proof-hit is-active' : 'proof-hit'}>
                  <button type="button" className="search-hit" title={i.note} aria-expanded={isActive} onClick={() => open(d.id, i)}>
                    {shown(i.before).slice(-6)}
                    <mark>{shown(i.text)}</mark>
                    {shown(i.after)}
                  </button>
                  {isActive && (
                    <VStack gap={1} className="proof-actions">
                      <Text type="supporting" color="secondary">
                        {i.note}
                      </Text>
                      <HStack gap={1} wrap="wrap">
                        {choices.map((c) => (
                          <Button key={c} label={`→ ${c}`} variant="secondary" size="sm" isDisabled={fixing} onClick={() => void fix(c)} />
                        ))}
                        {kind === 'spell' && <AddWord word={i.text} onAdd={(w) => setWords((words) => [...words, w])} />}
                      </HStack>
                    </VStack>
                  )}
                </div>
              );
            })}
          </section>
        ))}
      </div>
    </VStack>
  );
}

/** 이름에 붙은 조사를 떼고 더할 수 있게 고칠 수 있는 칸을 준다 */
function AddWord({ word, onAdd }: { word: string; onAdd(word: string): void }) {
  const [text, setText] = useState(word);
  return (
    <VStack gap={1}>
      <TextInput label="맞는 말로 더하기" description="조사는 떼고 더하세요 (서연이가 → 서연)" size="sm" value={text} onChange={setText} />
      <Button label="더하기" variant="secondary" size="sm" isDisabled={!text.trim()} onClick={() => onAdd(text)} />
    </VStack>
  );
}

function Words({ words, onChange }: { words: string[]; onChange(change: (words: string[]) => string[]): void }) {
  return (
    <details>
      <summary>맞는 말로 더한 것 ({words.length.toLocaleString()})</summary>
      <HStack gap={1} wrap="wrap">
        {words.map((w) => (
          <Button key={w} label={`${w} ✕`} aria-label={`${w} 지우기`} variant="ghost" size="sm" onClick={() => onChange((all) => all.filter((x) => x !== w))} />
        ))}
      </HStack>
    </details>
  );
}

function Terms({ terms, onChange }: { terms: Term[]; onChange(change: (terms: Term[]) => Term[]): Promise<boolean> }) {
  const [wrong, setWrong] = useState('');
  const [right, setRight] = useState('');
  const add = async () => {
    if (!wrong.trim() || !right.trim()) return;
    if (await onChange((all) => [...all.filter((t) => t.wrong !== wrong.trim()), { wrong: wrong.trim(), right: right.trim() }])) {
      setWrong('');
      setRight('');
    }
  };
  return (
    <VStack gap={2}>
      {terms.map((t) => (
        <HStack key={t.wrong} gap={1} vAlign="center">
          <Text type="supporting" className="binder-title">
            {t.wrong} → {t.right}
          </Text>
          <Button label={`${t.wrong} 지우기`} isIconOnly tooltip="지우기" icon={<Icon icon={XMarkIcon} size="sm" />} variant="ghost" size="sm" onClick={() => void onChange((all) => all.filter((x) => x.wrong !== t.wrong))} />
        </HStack>
      ))}
      <TextInput label="틀린 표기" size="sm" value={wrong} onChange={setWrong} placeholder="예: 메세지" />
      <TextInput label="맞는 표기" size="sm" value={right} onChange={setRight} placeholder="예: 메시지" onEnter={() => void add()} />
      <Button label="더하기" variant="secondary" size="sm" isDisabled={!wrong.trim() || !right.trim()} onClick={() => void add()} />
    </VStack>
  );
}
