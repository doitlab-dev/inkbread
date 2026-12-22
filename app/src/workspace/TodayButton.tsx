// 오늘 쓴 글자 수와 오늘 목표, 최근 14일 기록 (상태 줄)
import { Button } from '@astryxdesign/core/Button';
import { HStack, VStack } from '@astryxdesign/core/Layout';
import { NumberInput } from '@astryxdesign/core/NumberInput';
import { Popover } from '@astryxdesign/core/Popover';
import { Text } from '@astryxdesign/core/Text';

/** 이 컴퓨터의 날짜 (YYYY-MM-DD) */
export function dayKey(d = new Date()): string {
  const two = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())}`;
}

interface Props {
  history: Record<string, number>;
  target: number | null;
  onSetTarget(target: number | null): void;
}

export function TodayButton({ history: signed, target, onSetTarget }: Props) {
  const history = Object.fromEntries(Object.entries(signed).map(([day, n]) => [day, Math.max(0, n)]));
  const today = history[dayKey()] ?? 0;
  const days = Array.from({ length: 14 }, (_, i) => {
    const d = new Date();
    d.setDate(d.getDate() - 13 + i);
    return { key: dayKey(d), name: `${d.getMonth() + 1}/${d.getDate()}` };
  });
  const max = Math.max(1, target ?? 0, ...days.map((d) => history[d.key] ?? 0));
  return (
    <Popover
      label="작성 기록"
      placement="above"
      width={280}
      content={
        <VStack gap={3}>
          <div className="target-field">
            <NumberInput
              label="오늘 목표 (공백 포함 글자 수)"
              value={target}
              hasClear
              isIntegerOnly
              min={1}
              isWheelEnabled={false}
              placeholder="없음"
              formatValue={(v) => v.toLocaleString('ko-KR')}
              onChange={onSetTarget}
            />
          </div>
          <VStack gap={1}>
            {days.map((d) => (
              <HStack key={d.key} gap={2} vAlign="center">
                <Text type="supporting" color="secondary" className="day-name">
                  {d.name}
                </Text>
                <div className="day-track">
                  <div className="day-bar" style={{ width: `${((history[d.key] ?? 0) / max) * 100}%` }} />
                </div>
                <Text type="supporting">{(history[d.key] ?? 0).toLocaleString()}</Text>
              </HStack>
            ))}
          </VStack>
        </VStack>
      }
    >
      <Button label={`오늘 ${today.toLocaleString()}${target ? ` / ${target.toLocaleString()}` : ''}자`} className="status-button" variant="ghost" size="sm" />
    </Popover>
  );
}
