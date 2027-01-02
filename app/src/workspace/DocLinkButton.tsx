// 문서 링크 걸기: 고른 글(없으면 문서 이름)에 다른 문서를 이어 둔다
import { useMemo, type MouseEvent } from 'react';
import { Button } from '@astryxdesign/core/Button';
import { Icon } from '@astryxdesign/core/Icon';
import { Popover } from '@astryxdesign/core/Popover';
import { Selector } from '@astryxdesign/core/Selector';
import type { ProjectFile } from '../../core/schema';
import { DocLinkIcon } from '../icons';
import { MOD } from '../platform';
import { docOptions } from './tree';

/** 누른 곳이 문서 링크면 그 문서 ID. 글을 끌어서 고른 것은 누른 것이 아니다 */
export function linkAt(e: MouseEvent): string | null {
  if (!e.metaKey && !e.ctrlKey && window.getSelection()?.isCollapsed === false) return null;
  return (e.target as Element).closest('.doc-link')?.getAttribute('data-doc-link') ?? null;
}

interface Props {
  data: ProjectFile;
  /** 지금 문서 (자기 자신은 목록에서 뺀다) */
  docId: string | null;
  isInLink: boolean;
  isDisabled: boolean;
  /** 문서를 고르는 창. 우클릭 메뉴에서도 연다 */
  isOpen: boolean;
  onOpenChange(isOpen: boolean): void;
  onLink(id: string): void;
  onUnlink(): void;
}

export function DocLinkButton({ data, docId, isInLink, isDisabled, isOpen, onOpenChange, onLink, onUnlink }: Props) {
  const options = useMemo(() => (isOpen ? docOptions(data).filter((o) => o.value !== docId) : []), [isOpen, data, docId]);
  const icon = <Icon icon={DocLinkIcon} size="sm" />;
  if (isInLink) return <Button label="링크 빼기" isIconOnly tooltip="링크 빼기" icon={icon} variant="secondary" size="sm" isDisabled={isDisabled} onMouseDown={(e) => e.preventDefault()} onClick={onUnlink} />;
  return (
    <Popover
      label="문서 링크"
      placement="below"
      width={300}
      isOpen={isOpen}
      isEnabled={!isDisabled}
      onOpenChange={onOpenChange}
      content={
        isOpen && !options.length ? <p className="empty">이어 둘 다른 문서가 없습니다. 문서를 하나 더 만든 뒤 걸 수 있습니다.</p> :
        <Selector
          label="이어 둘 문서"
          description={`누르면 옆에 열리고, ${MOD} 키를 누른 채 누르면 그 문서로 갑니다.`}
          placeholder="문서 고르기"
          options={options}
          hasSearch
          onChange={(id) => {
            onOpenChange(false);
            onLink(id);
          }}
        />
      }
    >
      <Button label="문서 링크" isIconOnly tooltip="문서 링크" icon={icon} variant="ghost" size="sm" isDisabled={isDisabled} />
    </Popover>
  );
}
