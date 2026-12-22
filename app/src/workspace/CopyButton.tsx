// 연재처용 복사: 지금 문서를 서식 없는 글로, 문단 간격을 맞춰 클립보드에 넣는다
import { useState } from 'react';
import type { Node as PMNode } from '@tiptap/pm/model';
import { Button } from '@astryxdesign/core/Button';
import { Icon } from '@astryxdesign/core/Icon';
import { VStack } from '@astryxdesign/core/Layout';
import { Popover } from '@astryxdesign/core/Popover';
import { SegmentedControl, SegmentedControlItem } from '@astryxdesign/core/SegmentedControl';
import { Text } from '@astryxdesign/core/Text';
import type { NoteAttrs } from '../../core/editorSchema';
import { createCiter, MissingRefError } from '../../core/refs';
import type { References } from '../../core/schema';
import { docToPlainText } from '../../core/plainText';
import { CopyIcon } from '../icons';

export function CopyButton({ getDoc, references, isDisabled }: { getDoc(): PMNode | null; references: References; isDisabled: boolean }) {
  const [gap, setGap] = useState<'0' | '1'>('1');
  const [result, setResult] = useState<string | null>(null);
  const copy = async () => {
    const doc = getDoc();
    if (!doc) return;
    try {
      const used = new Set<string>();
      doc.descendants((n) => void (n.attrs.ref && used.add(n.attrs.ref)));
      const cite = createCiter(references.items, references.style, used);
      await navigator.clipboard.writeText(docToPlainText(doc, gap === '1' ? 1 : 0, (n: NoteAttrs) => cite(n)));
      setResult('복사했습니다. 연재처 편집기에 붙여 넣으세요.');
    } catch (e) {
      setResult(e instanceof MissingRefError ? '참고문헌에서 지운 출처를 인용한 각주가 있어 복사하지 않았습니다.' : `복사하지 못했습니다: ${e instanceof Error ? e.message : String(e)}`);
    }
  };
  return (
    <Popover
      label="연재처용 복사"
      placement="below"
      alignment="end"
      width={300}
      isEnabled={!isDisabled}
      onOpenChange={() => setResult(null)}
      content={
        <VStack gap={3}>
          <Text type="supporting" color="secondary">
            이 문서를 서식 없이 복사합니다. 각주는 글 끝에 모읍니다. 더 띄워 둔 줄은 그대로 둡니다.
          </Text>
          <SegmentedControl
            label="문단 사이"
            value={gap}
            onChange={(v) => {
              setGap(v as '0' | '1');
              setResult(null);
            }}
          >
            <SegmentedControlItem value="1" label="한 줄 띄우기" />
            <SegmentedControlItem value="0" label="붙이기" />
          </SegmentedControl>
          <Button label="복사" variant="primary" size="sm" onClick={copy} />
          <div role="status">{result && <Text type="supporting">{result}</Text>}</div>
        </VStack>
      }
    >
      <Button label="연재처용 복사" isIconOnly tooltip="연재처용 복사" icon={<Icon icon={CopyIcon} size="sm" />} variant="ghost" size="sm" isDisabled={isDisabled} />
    </Popover>
  );
}
