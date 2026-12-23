// 바인더: 원고·자료·휴지통 트리. 끌어다 놓아 순서·위치를 바꾸고, 두 번 눌러 이름을 바꾼다.
import { useMemo, useRef, useState, type DragEvent } from 'react';
import { Button } from '@astryxdesign/core/Button';
import { HStack, Stack } from '@astryxdesign/core/Layout';
import { Icon } from '@astryxdesign/core/Icon';
import { Popover } from '@astryxdesign/core/Popover';
import { Selector } from '@astryxdesign/core/Selector';
import { TEMPLATES } from '../../core/templates';
import { Text } from '@astryxdesign/core/Text';
import { TreeList, type TreeListItemData } from '@astryxdesign/core/TreeList';
import { ArrowUturnLeftIcon, ChevronDoubleLeftIcon, Cog6ToothIcon, MagnifyingGlassIcon } from '@heroicons/react/24/outline';
import { UpdateNotice } from '../UpdateNotice';
import { BasketIcon, BookIcon, CardIcon, ImportPageIcon, RibbonIcon, ManuscriptIcon, NewBookIcon, NewPageIcon, PageIcon, ShelfIcon } from '../icons';
import type { BinderNode, ProjectFile, Section } from '../../core/schema';
import type { MoveTarget } from '../../core/binder';
import { episodeNumbers } from '../../core/episodes';
import { docTitle, dropTarget, findLoc, SECTION_LABEL, type DropPos } from './tree';

interface Props {
  data: ProjectFile;
  selectedId: string | null;
  renamingId: string | null;
  onSelect(id: string): void;
  onStartRename(id: string | null): void;
  onRename(id: string, title: string): void;
  onCreate(kind: 'text' | 'folder'): void;
  onImport(): void;
  onMove(id: string, target: MoveTarget): void;
  onTrash(id: string): void;
  onRestore(id: string): void;
  onEmptyTrash(): void;
  onSetTemplate(id: string): void;
  onSearch(): void;
  onCollapse(): void;
  /** 프로젝트 닫기 */
  onClose(): void;
}

const SECTION_ICON: Record<Section, typeof BookIcon> = {
  front: ManuscriptIcon,
  body: ManuscriptIcon,
  back: ManuscriptIcon,
  research: ShelfIcon,
  trash: BasketIcon,
};

const DRAG_TYPE = 'application/x-inkbread-doc';

export function Binder(props: Props) {
  const { data, selectedId, renamingId } = props;
  const [drop, setDrop] = useState<{ id: string; pos: DropPos } | null>(null);
  const [confirmEmpty, setConfirmEmpty] = useState(false);
  const dragId = useRef<string | null>(null);

  const selectedSection = selectedId ? findLoc(data, selectedId)?.section : undefined;

  const onDragStart = (e: DragEvent, id: string) => {
    dragId.current = id;
    e.dataTransfer.setData(DRAG_TYPE, id);
    e.dataTransfer.effectAllowed = 'move';
  };
  const posOf = (e: DragEvent): DropPos => {
    const r = (e.currentTarget as HTMLElement).getBoundingClientRect();
    const y = (e.clientY - r.top) / r.height;
    return y < 0.28 ? 'before' : y > 0.72 ? 'after' : 'inside';
  };
  const onDragOver = (e: DragEvent, id: string) => {
    if (!dragId.current) return;
    const pos = posOf(e);
    if (!dropTarget(data, dragId.current, id, pos)) return setDrop(null);
    e.preventDefault();
    if (drop?.id !== id || drop.pos !== pos) setDrop({ id, pos });
  };
  const onDrop = (e: DragEvent, id: string) => {
    e.preventDefault();
    const target = dragId.current ? dropTarget(data, dragId.current, id, posOf(e)) : null;
    if (dragId.current && target) props.onMove(dragId.current, target);
    dragId.current = null;
    setDrop(null);
  };
  const onDropSection = (e: DragEvent, section: Section) => {
    e.preventDefault();
    if (dragId.current) props.onMove(dragId.current, { section });
    dragId.current = null;
    setDrop(null);
  };

  const items = useMemo(() => {
    const episodes = episodeNumbers(data);
    const row = (n: BinderNode): TreeListItemData => {
      const meta = data.docs[n.id];
      const label = data.labels.find((l) => l.id === meta.label);
      const cls = ['binder-row', drop?.id === n.id ? `drop-${drop.pos}` : ''].join(' ');
      return {
        id: n.id,
        isSelected: n.id === selectedId,
        isExpanded: true,
        startContent: <Icon icon={meta.kind === 'folder' ? BookIcon : PageIcon} size="sm" color="inherit" />,
        label:
          renamingId === n.id ? (
            <RenameInput initial={meta.title} onDone={(title) => (title === null ? props.onStartRename(null) : props.onRename(n.id, title))} />
          ) : (
            <span
              className={cls}
              draggable
              data-doc-id={n.id}
              onDragStart={(e) => onDragStart(e, n.id)}
              onDragOver={(e) => onDragOver(e, n.id)}
              onDragLeave={() => setDrop((d) => (d?.id === n.id ? null : d))}
              onDrop={(e) => onDrop(e, n.id)}
              onDragEnd={() => {
                dragId.current = null;
                setDrop(null);
              }}
              onDoubleClick={() => props.onStartRename(n.id)}
            >
              {label && <span className="label-dot" style={{ background: label.color }} title={label.name} />}
              <Text maxLines={1} color="inherit">{docTitle(data, n.id, episodes)}</Text>
            </span>
          ),
        onClick: () => props.onSelect(n.id),
        children: n.children.length ? n.children.map(row) : undefined,
      };
    };
    // 책갈피·컬렉션: 바인더 순서와 따로 문서를 묶어 보여 준다 (여기서는 끌거나 이름을 바꾸지 않는다)
    const group = (key: string, name: string, icon: typeof BookIcon, ids: string[]): TreeListItemData => ({
      id: key,
      isExpanded: key === 'bookmarks',
      startContent: <Icon icon={icon} size="sm" color="secondary" />,
      label: (
        <Text type="label" color="secondary" maxLines={1}>
          {name}
        </Text>
      ),
      children: ids.length
        ? ids.map((id) => ({ id: `${key}:${id}`, startContent: <Icon icon={data.docs[id].kind === 'folder' ? BookIcon : PageIcon} size="sm" color="inherit" />, label: <Text maxLines={1} color="inherit">{docTitle(data, id, episodes)}</Text>, onClick: () => props.onSelect(id) }))
        : undefined,
    });
    const known = (ids: string[]) => ids.filter((id) => data.docs[id]);
    const groups = [
      ...(known(data.bookmarks).length ? [group('bookmarks', '책갈피', RibbonIcon, known(data.bookmarks))] : []),
      ...data.collections.map((c) => group(`collection:${c.id}`, c.name, CardIcon, known(c.docIds))),
    ];
    const sections: Section[] = ['front', 'body', 'back', 'research', 'trash'];
    const tree = sections
      .filter((s) => s === 'body' || s === 'research' || s === 'trash' || data.binder[s].length > 0)
      .map(
        (s): TreeListItemData => ({
          id: `section:${s}`,
          isExpanded: s !== 'trash',
          startContent: <Icon icon={SECTION_ICON[s]} size="sm" color="secondary" />,
          label: (
            <span className="binder-section" data-section={s} onDragOver={(e) => dragId.current && e.preventDefault()} onDrop={(e) => onDropSection(e, s)}>
              <Text type="label" color="secondary" maxLines={1}>
                {SECTION_LABEL[s]}
                {s === 'trash' && data.binder.trash.length > 0 ? ` (${data.binder.trash.length})` : ''}
              </Text>
            </span>
          ),
          children: data.binder[s].length ? data.binder[s].map(row) : undefined,
        }),
      );
    return [...groups, ...tree];
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [data, selectedId, renamingId, drop]);

  return (
    <Stack direction="vertical" gap={2} className="binder" style={{ padding: 12, minWidth: 0, height: '100%', boxSizing: 'border-box' }}>
      <HStack gap={1} vAlign="center" style={{ paddingInline: 4 }}>
        <Text type="label" maxLines={1} className="binder-title">
          {data.title}
        </Text>
        <Popover
          label="프로젝트 설정"
          placement="below"
          width={280}
          content={
            <Stack direction="vertical" gap={3} className="on-paper">
              <Selector
                label="템플릿"
                description="문서는 그대로 두고 번호 매기기·대본 서식·분량 단위만 바꿉니다."
                value={data.template}
                options={[...TEMPLATES.map((t) => ({ value: t.id, label: t.name })), ...(TEMPLATES.some((t) => t.id === data.template) ? [] : [{ value: data.template, label: `${data.template} (모르는 템플릿)` }])]}
                onChange={props.onSetTemplate}
              />
              <Button label="프로젝트 닫기" variant="secondary" size="sm" onClick={props.onClose} />
            </Stack>
          }
        >
          <Button label="프로젝트 설정" isIconOnly tooltip="프로젝트 설정" icon={<Icon icon={Cog6ToothIcon} size="sm" />} variant="ghost" size="sm" />
        </Popover>
        <Button label="바인더 접기" isIconOnly tooltip="바인더 접기" icon={<Icon icon={ChevronDoubleLeftIcon} size="sm" />} variant="ghost" size="sm" onClick={props.onCollapse} />
      </HStack>
      <HStack gap={1}>
        <Button label="새 문서" isIconOnly tooltip="새 문서" icon={<Icon icon={NewPageIcon} size="sm" />} variant="ghost" size="sm" onClick={() => props.onCreate('text')} />
        <Button label="새 폴더" isIconOnly tooltip="새 폴더" icon={<Icon icon={NewBookIcon} size="sm" />} variant="ghost" size="sm" onClick={() => props.onCreate('folder')} />
        <Button label="파일 가져오기" isIconOnly tooltip="워드·한글 파일 가져오기" icon={<Icon icon={ImportPageIcon} size="sm" />} variant="ghost" size="sm" onClick={props.onImport} />
        <Button label="찾기·바꾸기" isIconOnly tooltip="찾기·바꾸기" icon={<Icon icon={MagnifyingGlassIcon} size="sm" />} variant="ghost" size="sm" onClick={props.onSearch} />
        {selectedId &&
          (selectedSection === 'trash' ? (
            <Button label="되돌리기" icon={<Icon icon={ArrowUturnLeftIcon} size="sm" />} variant="ghost" size="sm" onClick={() => props.onRestore(selectedId)} />
          ) : (
            <Button label="휴지통으로" isIconOnly tooltip="휴지통으로" icon={<Icon icon={BasketIcon} size="sm" />} variant="ghost" size="sm" onClick={() => props.onTrash(selectedId)} />
          ))}
      </HStack>
      <div className="binder-tree">
        <TreeList items={items} density="compact" variant="noGuides" />
      </div>
      <UpdateNotice isCompact />
      {data.binder.trash.length > 0 && (
        <Button
          label={confirmEmpty ? '한 번 더 누르면 아주 지웁니다' : '휴지통 비우기'}
          icon={<Icon icon={BasketIcon} size="sm" />}
          variant={confirmEmpty ? 'destructive' : 'ghost'}
          size="sm"
          onClick={() => {
            if (!confirmEmpty) {
              setConfirmEmpty(true);
              setTimeout(() => setConfirmEmpty(false), 4000);
            } else {
              setConfirmEmpty(false);
              props.onEmptyTrash();
            }
          }}
        />
      )}
    </Stack>
  );
}

function RenameInput({ initial, onDone }: { initial: string; onDone(title: string | null): void }) {
  const [value, setValue] = useState(initial);
  const done = useRef(false);
  const finish = (v: string | null) => {
    if (done.current) return;
    done.current = true;
    onDone(v);
  };
  return (
    <input
      className="binder-rename"
      aria-label="문서 이름"
      autoFocus
      value={value}
      onFocus={(e) => e.currentTarget.select()}
      onChange={(e) => setValue(e.target.value)}
      // 트리의 키보드 조작(방향키·스페이스·Enter)이 입력칸까지 오지 않게 막는다
      onKeyDown={(e) => {
        e.stopPropagation();
        // 한글 조합 중 Enter는 조합 확정이므로 이름 확정으로 보지 않는다
        if (e.key === 'Enter' && !e.nativeEvent.isComposing) finish(value);
        if (e.key === 'Escape' && !e.nativeEvent.isComposing) finish(null); // 조합 취소용 Esc는 이름 바꾸기를 취소하지 않는다
      }}
      onClick={(e) => e.stopPropagation()}
      onBlur={() => finish(value)}
    />
  );
}
