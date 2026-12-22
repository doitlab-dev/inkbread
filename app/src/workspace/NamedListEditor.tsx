// 상태·라벨 목록 고치기: 이름 바꾸기·더하기·지우기 (라벨은 색도)
import { useRef, useState } from 'react';
import { Button } from '@astryxdesign/core/Button';
import { Icon } from '@astryxdesign/core/Icon';
import { HStack, VStack } from '@astryxdesign/core/Layout';
import { Popover } from '@astryxdesign/core/Popover';
import { TextInput } from '@astryxdesign/core/TextInput';
import { PencilIcon, XMarkIcon } from '@heroicons/react/24/outline';
import { newId, type Label, type NamedItem } from '../../core/schema';

const COLORS = ['#b4533c', '#c08a2e', '#5f7a4a', '#3f6f86', '#75578a', '#8a8175'];

interface Props<T extends NamedItem> {
  /** '상태' | '라벨' */
  what: string;
  items: T[];
  hasColor?: boolean;
  onChange(items: T[]): void;
}

export function NamedListEditor<T extends NamedItem | Label>(props: Props<T>) {
  const title = `${props.what} 고치기`;
  return (
    <Popover label={title} placement="below" alignment="end" width={260} content={<Rows {...props} />}>
      <Button label={title} isIconOnly tooltip={title} icon={<Icon icon={PencilIcon} size="sm" />} variant="ghost" />
    </Popover>
  );
}

function Rows<T extends NamedItem | Label>({ what, items: saved, hasColor, onChange }: Props<T>) {
  const [items, setItems] = useState(saved);
  // 이름 칸을 벗어나며 저장한 직후 지우기를 눌러도 앞의 변경이 남게 최신 목록을 ref로 든다
  const latest = useRef(items);
  const edit = (next: T[]) => {
    latest.current = next;
    setItems(next);
  };
  const patch = (id: string, p: Partial<Label>) => edit(latest.current.map((i) => (i.id === id ? { ...i, ...p } : i)));
  // 이름을 비운 항목은 저장된 이름으로 두고(새 항목이면 빼고) 나머지 변경은 저장한다
  const commit = () => onChange(latest.current.flatMap((i) => (i.name.trim() ? [i] : saved.filter((s) => s.id === i.id).map((s) => ({ ...i, name: s.name })))));
  return (
    <VStack gap={2}>
      {items.map((item) => (
        <HStack key={item.id} gap={1} vAlign="center">
          {hasColor && (
            <input
              type="color"
              className="label-color"
              aria-label={`${item.name} 색`}
              value={(item as Label).color}
              onChange={(e) => patch(item.id, { color: e.target.value })}
              onBlur={commit}
            />
          )}
          <TextInput label={`${what} 이름`} isLabelHidden size="sm" width="100%" value={item.name} onChange={(name) => patch(item.id, { name })} onBlur={commit} onEnter={commit} />
          <Button
            label={`${item.name} 지우기`}
            isIconOnly
            tooltip="지우기"
            icon={<Icon icon={XMarkIcon} size="sm" />}
            variant="ghost"
            size="sm"
            onClick={() => {
              edit(latest.current.filter((i) => i.id !== item.id));
              commit();
            }}
          />
        </HStack>
      ))}
      <Button
        label={`${what} 더하기`}
        variant="secondary"
        size="sm"
        onClick={() => {
          const base = { id: newId(), name: `새 ${what}` };
          edit([...latest.current, (hasColor ? { ...base, color: COLORS[latest.current.length % COLORS.length] } : base) as T]);
          commit();
        }}
      />
    </VStack>
  );
}
