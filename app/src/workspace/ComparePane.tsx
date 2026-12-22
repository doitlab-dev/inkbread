// 수정 표시: 스냅샷과 지금 글의 차이를 옆에 색으로 보여 준다. 원고 화면은 건드리지 않고, 저장될 때마다 따라 바뀐다.
import { useEffect, useMemo, useState, type CSSProperties } from 'react';
import { Button } from '@astryxdesign/core/Button';
import { Icon } from '@astryxdesign/core/Icon';
import { Text } from '@astryxdesign/core/Text';
import { XMarkIcon } from '@heroicons/react/24/outline';
import { diffDocs } from '../../core/diffText';
import { markdownToDoc } from '../../core/markdown';
import type { Ref } from '../../core/schema';

const api = window.inkbread;

export interface Comparing {
  docId: string;
  snapId: string;
  name: string;
}

interface Props {
  session: string;
  comparing: Comparing;
  refs: Ref[];
  width: number;
  textStyle: CSSProperties;
  onClose(): void;
}

export function ComparePane({ session, comparing: { docId, snapId, name }, refs, width, textStyle, onClose }: Props) {
  const [texts, setTexts] = useState<{ before: string; after: string } | string | null>(null);
  useEffect(() => {
    let seq = 0;
    const load = async () => {
      const mine = ++seq;
      const [snap, now] = await Promise.all([api.snapshot.read(session, docId, snapId), api.doc.peek(session, [docId])]);
      if (mine !== seq) return;
      const after = now.ok ? now.value[docId] : null;
      setTexts(!snap.ok ? snap.error : after === null ? '본문을 읽지 못했습니다' : { before: snap.value, after });
    };
    void load();
    const stop = api.events.onExternalChange((c) => c.kind === 'doc-file' && c.id === docId && void load());
    return () => {
      seq = -1;
      stop();
    };
  }, [session, docId, snapId]);
  const blocks = useMemo(() => (texts && typeof texts === 'object' ? diffDocs(markdownToDoc(texts.before), markdownToDoc(texts.after), (id) => refs.find((r) => r.id === id)?.title ?? '없는 출처') : null), [texts, refs]);
  const changes = blocks?.filter((b) => b.some((p) => p.op !== 'same')).length;

  return (
    <aside className="side-pane" style={{ width }} aria-label="수정 표시">
      <div className="side-head">
        <Text type="label" maxLines={1}>
          {name} → 지금 글{changes !== undefined && ` · 고친 문단 ${changes.toLocaleString()}`}
        </Text>
        <Button label="수정 표시 닫기" isIconOnly tooltip="수정 표시 닫기" icon={<Icon icon={XMarkIcon} size="sm" />} variant="ghost" size="sm" onClick={onClose} />
      </div>
      <div className="side-body" style={textStyle}>
        <div className="tiptap diff">
          {typeof texts === 'string' && <Text color="secondary">{texts}</Text>}
          {blocks?.map((b, i) => (
            <p key={i}>
              {b.map((p, j) => (p.op === 'add' ? <ins key={j}>{p.text || '¶'}</ins> : p.op === 'del' ? <del key={j}>{p.text || '¶'}</del> : <span key={j}>{p.text}</span>))}
            </p>
          ))}
        </div>
      </div>
    </aside>
  );
}
