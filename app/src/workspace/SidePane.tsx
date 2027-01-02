// 나란히 보기의 옆 문서. 저장된 글을 보여 주기만 한다:
// 저장·충돌 판정이 문서 하나 기준이라, 고치려면 '자리 바꾸기'로 고치는 쪽에 옮긴다.
import { useEffect, useMemo, useState, type CSSProperties } from 'react';
import { Button } from '@astryxdesign/core/Button';
import { Icon } from '@astryxdesign/core/Icon';
import { Selector } from '@astryxdesign/core/Selector';
import { ArrowsRightLeftIcon, XMarkIcon } from '@heroicons/react/24/outline';
import type { ProjectFile } from '../../core/schema';
import { Body } from './BoardView';
import { linkAt } from './DocLinkButton';
import { isScript } from '../../core/script';
import { docOptions, findLoc } from './tree';

const api = window.inkbread;

interface Props {
  session: string;
  data: ProjectFile;
  docId: string | null;
  width: number;
  textStyle: CSSProperties;
  canSwap: boolean;
  onPick(id: string): void;
  onSwap(): void;
  onOpenLink(id: string, jump: boolean): void;
  onClose(): void;
}

export function SidePane({ session, data, docId, width, textStyle, canSwap, onPick, onSwap, onOpenLink, onClose }: Props) {
  // 어느 문서의 글인지 같이 둔다: 문서를 바꾼 직후 앞 문서의 글을 보이지 않게
  const [shown, setShown] = useState<{ id: string; body: string | null } | null>(null);
  useEffect(() => {
    if (!docId) return;
    let seq = 0;
    const load = () => {
      const mine = ++seq;
      void api.doc.peek(session, [docId]).then((r) => mine === seq && setShown({ id: docId, body: r.ok ? r.value[docId] : null }));
    };
    load();
    // 고치는 쪽에서 저장했거나 앱 밖에서 바뀌면 다시 읽는다
    const stop = api.events.onExternalChange((c) => c.kind === 'doc-file' && c.id === docId && load());
    return () => {
      seq = -1;
      stop();
    };
  }, [session, docId]);
  const options = useMemo(() => {
    const list = docOptions(data);
    // 휴지통에 있는 문서도 링크로 열 수 있다
    return docId && !list.some((o) => o.value === docId) ? [...list, { value: docId, title: data.docs[docId].title, label: `${data.docs[docId].title} · 휴지통` }] : list;
  }, [data, docId]);
  const body = shown && shown.id === docId ? shown.body : undefined;

  return (
    <aside className="side-pane" style={{ width }} aria-label="옆 문서">
      <div className="side-head">
        <Selector label="옆에 볼 문서" isLabelHidden size="sm" variant="ghost" placeholder="문서 고르기" options={options} value={docId ?? undefined} hasSearch onChange={onPick} />
        <Button label="자리 바꾸기" isIconOnly tooltip="자리 바꾸기 (이 문서를 고치기)" icon={<Icon icon={ArrowsRightLeftIcon} size="sm" />} variant="ghost" size="sm" isDisabled={!docId || !canSwap} onClick={onSwap} />
        <Button label="옆 문서 닫기" isIconOnly tooltip="옆 문서 닫기" icon={<Icon icon={XMarkIcon} size="sm" />} variant="ghost" size="sm" onClick={onClose} />
      </div>
      <div
        key={docId}
        className="side-body"
        style={textStyle}
        onClick={(e) => {
          const id = linkAt(e);
          if (id) onOpenLink(id, e.metaKey || e.ctrlKey);
        }}
      >
        {body ? (
          <Body markdown={body} isScript={isScript(data) && !!docId && findLoc(data, docId)?.section === 'body'} />
        ) : (
          (!docId || body !== undefined) && (
            <p className="empty side-note">{!docId ? '옆에 볼 문서를 고르세요.' : body === null ? '본문을 읽지 못했습니다.' : '아직 쓴 글이 없습니다.'}</p>
          )
        )}
      </div>
    </aside>
  );
}
