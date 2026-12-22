// 전체 원고(앞부분·원고·뒷부분) 분량. 처음 한 번 모두 읽어 두고, 열려 있는 문서는 화면의 글로 센다.
import { useEffect, useMemo, useRef, useState } from 'react';
import { addCounts, ZERO, type Counts } from '../../core/counts';
import type { BinderNode, ProjectFile } from '../../core/schema';

const api = window.inkbread;

/**
 * openId는 화면에 다 불러온 문서(불러오는 중이면 null), live는 그 문서의 지금 분량.
 * failedId는 열지 못한 문서. 아직 다 못 읽었으면 null. missing은 본문을 읽지 못해 빠진 문서 수
 */
export function useManuscriptTotal(session: string, data: ProjectFile, openId: string | null, live: Counts, failedId: string | null): { total: Counts; missing: number } | null {
  const known = useRef<Record<string, Counts | null>>({});
  // 문서별로 값이 새로 정해질 때마다 1씩: 늦게 온 세기 결과가 그 뒤의 값을 덮지 않게 한다
  const seq = useRef<Record<string, number>>({});
  const bump = (id: string) => (seq.current[id] = (seq.current[id] ?? 0) + 1);
  const recount = (id: string) => {
    const mine = bump(id);
    void api.doc.counts(session, id).then((r) => {
      if (!r.ok || seq.current[id] !== mine) return;
      Object.assign(known.current, r.value);
      refresh((n) => n + 1);
    });
  };
  const openRef = useRef(openId);
  openRef.current = openId;
  const [ready, setReady] = useState(false);
  const [, refresh] = useState(0);

  useEffect(() => {
    void api.doc.counts(session).then((r) => {
      if (!r.ok) return;
      // 읽는 동안 화면에서 센 값이 더 새것이다
      known.current = { ...r.value, ...known.current };
      setReady(true);
    });
    return api.events.onExternalChange((change) => {
      // 열려 있는 문서는 화면의 글로 센다
      if (change.kind === 'doc-file' && change.id !== openRef.current) recount(change.id);
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [session]);

  // 열지 못한 문서는 전에 센 값이 남지 않게 다시 확인한다
  useEffect(() => {
    if (failedId) recount(failedId);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [failedId]);

  if (openId) {
    known.current[openId] = live;
    bump(openId);
  }

  const ids = useMemo(() => {
    const walk = (nodes: BinderNode[]): string[] => nodes.flatMap((n) => [n.id, ...walk(n.children)]);
    return [data.binder.front, data.binder.body, data.binder.back].flatMap(walk);
  }, [data]);

  if (!ready) return null;
  let total = ZERO;
  let missing = 0;
  for (const id of ids) {
    const c = known.current[id]; // 연 뒤에 만든 빈 문서는 아직 값이 없다
    if (c === null) missing++;
    else if (c) total = addCounts(total, c);
  }
  return { total, missing };
}
