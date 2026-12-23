// 고른 워드·한글 파일을 어떻게 넣을지 정한다: 제목마다 나누기, 문서 하나로
import { useRef, useState } from 'react';
import { Button } from '@astryxdesign/core/Button';
import { Dialog, DialogHeader } from '@astryxdesign/core/Dialog';
import { HStack, Layout, LayoutContent, LayoutFooter, VStack } from '@astryxdesign/core/Layout';
import { SegmentedControl, SegmentedControlItem } from '@astryxdesign/core/SegmentedControl';
import { Text } from '@astryxdesign/core/Text';
import type { ImportPreview } from '../../electron/api';

interface Props {
  file: ImportPreview;
  isWebnovel: boolean;
  onRun(split: boolean): Promise<void>;
  onClose(): void;
}

export function ImportDialog({ file: { name, parts, lost }, isWebnovel, onRun, onClose }: Props) {
  const [split, setSplit] = useState(parts !== null);
  const [busy, setBusy] = useState(false);
  const running = useRef(false);
  const run = () => {
    if (running.current) return;
    running.current = true;
    setBusy(true);
    void onRun(split);
  };
  const close = () => running.current || onClose();
  const notes = [
    lost.images > 0 && `그림·도형·수식 ${lost.images.toLocaleString()}개는 가져오지 않습니다.`,
    lost.tables > 0 && `표 ${lost.tables.toLocaleString()}개는 칸 안의 글만 차례대로 가져옵니다.`,
    lost.numbering && '저절로 매겨진 번호와 글머리표는 빠집니다.',
    lost.tracked && '변경 내용 추적을 쓴 HWP 파일이라 지운 글이 섞여 들어올 수 있습니다. 확인해 보세요.',
    lost.embedded && '문서 안에 끼워 넣은 다른 문서는 가져오지 않습니다. 따로 가져오세요.',
    lost.toc && '차례는 빼고 가져옵니다.',
    '굵게·기울임·제목·인용·각주는 남고, 글꼴·크기·색은 빠집니다.',
    isWebnovel && '회차 번호는 바인더 순서대로 다시 매깁니다.',
  ].filter((n) => n !== false);

  return (
    <Dialog isOpen onOpenChange={(open) => !open && close()} purpose="form" width={520} maxHeight="85dvh">
      <Layout
        header={<DialogHeader title="파일 가져오기" subtitle={name} onOpenChange={close} />}
        content={
          <LayoutContent>
            <VStack gap={4}>
              {parts ? (
                <SegmentedControl label="넣는 방법" size="sm" value={split ? 'split' : 'whole'} onChange={(v) => setSplit(v === 'split')}>
                  <SegmentedControlItem value="split" label="제목마다 나누기" />
                  <SegmentedControlItem value="whole" label="문서 하나로" />
                </SegmentedControl>
              ) : (
                <Text>나눌 제목을 찾지 못해 문서 하나로 넣습니다.</Text>
              )}
              {split && parts && (
                <VStack gap={2}>
                  <Text type="supporting">문서 {parts.length.toLocaleString()}개로 나눕니다.</Text>
                  <ul className="import-parts" aria-label="나눌 문서" tabIndex={0}>
                    {parts.map((p, i) => (
                      <li key={i} style={{ paddingInlineStart: 10 + p.depth * 16 }}>
                        {p.title}
                      </li>
                    ))}
                  </ul>
                </VStack>
              )}
              <ul className="import-notes">
                {notes.map((n) => (
                  <li key={n}>{n}</li>
                ))}
              </ul>
            </VStack>
          </LayoutContent>
        }
        footer={
          <LayoutFooter hasDivider>
            <HStack gap={2} hAlign="end">
              <Button label="취소" variant="ghost" isDisabled={busy} onClick={close} />
              <Button label="원고 끝에 넣기" variant="primary" isLoading={busy} isDisabled={busy} onClick={run} />
            </HStack>
          </LayoutFooter>
        }
      />
    </Dialog>
  );
}
