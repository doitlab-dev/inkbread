// 새 버전 알림. 시작 화면에는 띠로, 작업 창에는 바인더 아래 작은 단추로 보인다
import { useEffect, useState } from 'react';
import { Banner } from '@astryxdesign/core/Banner';
import { Button } from '@astryxdesign/core/Button';
import { HStack, VStack } from '@astryxdesign/core/Layout';
import { Popover } from '@astryxdesign/core/Popover';
import { Text } from '@astryxdesign/core/Text';
import type { UpdateState } from '../electron/api';

const api = window.inkbread;

export function UpdateNotice({ isCompact = false }: { isCompact?: boolean }) {
  const [state, setState] = useState<UpdateState | null>(null);
  useEffect(() => {
    const stop = api.events.onUpdate(setState);
    // 먼저 온 알림(event)이 더 새것이다
    void api.update.state().then((r) => r.ok && setState((s) => s ?? r.value));
    return stop;
  }, []);
  if (!state || state.phase === 'none') return null;

  const { phase, version, percent, error } = state;
  const title = { available: `새 버전 ${version}`, downloading: `새 버전 받는 중 ${percent}%`, ready: '업데이트 준비됨', error: '업데이트하지 못했습니다' }[phase];
  const detail = {
    available: `지금 버전은 ${state.current}입니다. 받는 동안에도 계속 쓸 수 있습니다.`,
    downloading: '다 받으면 알려 드립니다. 계속 써도 됩니다.',
    ready: '쓰던 글을 저장하고 다시 시작합니다. 지금 하지 않으면 앱을 끌 때 설치됩니다.',
    error: error ?? '',
  }[phase];
  const actions = (
    <HStack gap={2}>
      {phase === 'ready' ? (
        <Button label="다시 시작" variant="primary" size="sm" onClick={() => void api.update.install()} />
      ) : (
        phase !== 'downloading' && <Button label={phase === 'error' ? '다시 받기' : '업데이트'} variant="primary" size="sm" onClick={() => void api.update.download()} />
      )}
      <Button label="바뀐 점" variant="ghost" size="sm" onClick={() => void api.update.openNotes()} />
    </HStack>
  );
  if (!isCompact) return <Banner status={phase === 'error' ? 'error' : 'info'} title={title} description={detail} endContent={actions} />;
  return (
    <Popover
      label="업데이트"
      placement="above"
      width={280}
      content={
        <VStack gap={3} className="on-paper">
          <Text type="supporting">{detail}</Text>
          {actions}
        </VStack>
      }
    >
      <Button label={title} variant="ghost" size="sm" />
    </Popover>
  );
}
