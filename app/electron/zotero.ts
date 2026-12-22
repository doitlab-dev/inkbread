// Zotero 앱에서 출처 찾기. 이 컴퓨터의 Zotero가 여는 로컬 API만 쓰고, 읽기만 한다 (https://www.zotero.org/support/dev/web_api/v3/local_api)
import { fromZotero } from '../core/refImport.js';
import type { Ref } from '../core/schema.js';

const BASE = process.env.INKBREAD_ZOTERO ?? 'http://localhost:23119';

export async function searchZotero(query: string): Promise<Omit<Ref, 'id'>[]> {
  const params = new URLSearchParams({ format: 'json', limit: '50', sort: 'dateModified', direction: 'desc', ...(query.trim() ? { q: query.trim() } : {}) });
  let res: Response;
  try {
    res = await fetch(`${BASE}/api/users/0/items/top?${params}`, { headers: { 'Zotero-API-Version': '3' }, signal: AbortSignal.timeout(10_000) });
  } catch {
    throw new Error('Zotero에 연결하지 못했습니다. Zotero 7 이상이 켜져 있는지 확인하세요.');
  }
  if (res.status === 403) throw new Error('Zotero가 연결을 막고 있습니다. Zotero 설정의 고급에서 ‘이 컴퓨터의 다른 프로그램이 Zotero와 통신하도록 허용’을 켜세요.');
  if (!res.ok) throw new Error(`Zotero가 답하지 않았습니다 (${res.status}). Zotero 7 이상인지 확인하세요.`);
  // 같은 포트를 다른 프로그램이 쓰고 있을 수 있다
  const items: unknown = await res.json().catch(() => null);
  if (!Array.isArray(items)) throw new Error('Zotero가 아닌 답이 왔습니다. Zotero 7 이상이 켜져 있는지 확인하세요.');
  return fromZotero(items);
}
