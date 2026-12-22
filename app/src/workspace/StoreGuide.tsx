// 서점에 올리는 방법: 서점마다 조건·차례·공식 안내와, 지금 책이 준비됐는지
import { useEffect, useState } from 'react';
import { Button } from '@astryxdesign/core/Button';
import { HStack, VStack } from '@astryxdesign/core/Layout';
import { Heading, Text } from '@astryxdesign/core/Text';
import type { ProjectFile } from '../../core/schema';
import { ACCESS, CHECKED, checkStore, ISBN_GUIDE, NO_PUBLISHER, STORES, type CoverInfo } from '../../core/stores';

const api = window.inkbread;
const MARK = { ok: '✓', fix: '!', note: '·' } as const;
const SAY = { ok: '됨', fix: '고칠 것', note: '알아 둘 것' } as const;

export function StoreGuide({ session, data, onError }: { session: string; data: ProjectFile; onError(message: string): void }) {
  const [id, setId] = useState(STORES[0].id);
  // undefined는 아직 읽는 중
  const [cover, setCover] = useState<CoverInfo | 'broken' | null | undefined>(undefined);
  const file = data.book.cover;
  useEffect(() => {
    let alive = true;
    void api.export.coverInfo(session).then((r) => alive && setCover(r.ok ? r.value : 'broken'));
    return () => {
      alive = false;
    };
  }, [session, file]);
  const store = STORES.find((s) => s.id === id)!;
  const link = ({ label, url }: { label: string; url: string }) => (
    <Button key={url} label={label} tooltip={url} variant="secondary" size="sm" onClick={() => void api.export.openLink(url).then((r) => !r.ok && onError(r.error))} />
  );
  return (
    <div className="store-guide">
      <ul className="store-list" aria-label="서점">
        {STORES.map((s) => (
          <li key={s.id}>
            <button type="button" aria-pressed={s.id === id} onClick={() => setId(s.id)}>
              <span>{s.name}</span>
              <small>{ACCESS[s.access]}</small>
            </button>
          </li>
        ))}
      </ul>
      <VStack gap={4}>
        <VStack gap={1}>
          <Heading level={3}>{store.name}</Heading>
          <Text>{store.summary}</Text>
        </VStack>
        {cover !== undefined && (
          <VStack gap={1}>
            <Heading level={4}>이 책의 준비 상태</Heading>
            <ul className="store-checks" data-testid="store-checks">
              {checkStore(store, data.book, cover).map((c) => (
                <li key={c.text} data-level={c.level}>
                  <span role="img" aria-label={SAY[c.level]}>
                    {MARK[c.level]}
                  </span>
                  {c.text}
                </li>
              ))}
            </ul>
          </VStack>
        )}
        <VStack gap={1}>
          <Heading level={4}>올리는 차례</Heading>
          <ol className="store-steps">
            {store.steps.map((s) => (
              <li key={s}>{s}</li>
            ))}
          </ol>
          <HStack gap={2} wrap="wrap">
            {store.links.map(link)}
          </HStack>
        </VStack>
        {store.access === 'business' && (
          <VStack gap={2}>
            <Heading level={4}>출판사가 없다면</Heading>
            <Text type="supporting">{NO_PUBLISHER}</Text>
            <Text type="supporting">{ISBN_GUIDE.text}</Text>
            <HStack>{link(ISBN_GUIDE.link)}</HStack>
          </VStack>
        )}
        <Text type="supporting" color="secondary">
          {CHECKED}에 서점의 공식 안내에서 확인한 내용입니다. 올리기 전에 공식 안내를 한 번 더 보세요.
        </Text>
      </VStack>
    </div>
  );
}
