// 목표 분량 입력: 숫자 + 단위(매·자). 비우면 목표를 없앤다.
import { useState } from 'react';
import { HStack } from '@astryxdesign/core/Layout';
import { NumberInput } from '@astryxdesign/core/NumberInput';
import { SegmentedControl, SegmentedControlItem } from '@astryxdesign/core/SegmentedControl';
import type { Target } from '../../core/schema';

export const sameTarget = (a: Target | null, b: Target | null) => a?.value === b?.value && a?.unit === b?.unit;

/** 칸을 벗어나야 확정되는 입력(목표 숫자, 카드 시놉시스)을 확정한다 */
export function commitTargetDraft() {
  const el = document.activeElement;
  if (el instanceof HTMLElement && el.closest('.target-field, .draft-field')) el.blur();
}

/** target은 화면에 있는 값이다. 저장이 끝나기 전에도 바로 바뀌어야 숫자를 치고 단위를 눌렀을 때 숫자가 남는다 */
interface Props {
  label: string;
  target: Target | null;
  readOnly?: boolean;
  /** 처음 보일 단위 */
  unit: Target['unit'];
  onChange(target: Target | null): void;
}

export function TargetField({ label, target, unit: firstUnit, readOnly = false, onChange }: Props) {
  // 숫자를 넣기 전에 고른 단위는 화면에만 둔다
  const [picked, setPicked] = useState<Target['unit']>(firstUnit);
  const unit = target?.unit ?? picked;
  return (
    <HStack gap={2} vAlign="end" className="target-field">
      <NumberInput
        label={label}
        value={target?.value ?? null}
        hasClear
        isIntegerOnly
        min={1}
        isWheelEnabled={false}
        isReadOnly={readOnly}
        placeholder="없음"
        width="100%"
        formatValue={(v) => v.toLocaleString('ko-KR')}
        onChange={(value) => onChange(value === null ? null : { value, unit })}
      />
      <SegmentedControl
        label={`${label} 단위`}
        value={unit}
        isDisabled={readOnly}
        style={{ flexShrink: 0 }}
        onChange={(v) => {
          const next = v as Target['unit'];
          setPicked(next);
          if (target) onChange({ value: target.value, unit: next });
        }}
      >
        <SegmentedControlItem value="pages" label="매" />
        <SegmentedControlItem value="chars" label="자" />
      </SegmentedControl>
    </HStack>
  );
}
