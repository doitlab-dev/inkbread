// 출처 가져오기: RIS 파일(RISS·DBpia·구글 학술검색·Zotero·EndNote가 내보낸다)과 Zotero 앱
import { emptyRef, type Ref } from './schema.js';

type Fields = Omit<Ref, 'id'>;

const RIS_TYPE: Record<string, Ref['type']> = { BOOK: 'book', EBOOK: 'book', EDBOOK: 'book', CHAP: 'chapter', ECHAP: 'chapter', THES: 'thesis', ELEC: 'web', BLOG: 'web', WEB: 'web' };

/** 'toString' 같은 상속 이름이 걸리지 않게 */
const typeIn = (map: Record<string, Ref['type']>, key: string) => (Object.hasOwn(map, key) ? map[key] : undefined);

/** 한글 이름은 붙이고('홍, 길동' → '홍길동'), 서양 이름은 '성, 이름' */
const nameOf = (last: string, first: string) => (/[가-힣]/.test(last + first) ? `${last}${first}` : [last, first].filter(Boolean).join(', '));
const person = (v: string) => {
  const [last, ...first] = v.split(',').map((s) => s.trim());
  return nameOf(last, first.filter(Boolean).join(' '));
};
const yearOf = (v: string) => /\b(1[0-9]{3}|20[0-9]{2})\b/.exec(v)?.[0] ?? '';

export function parseRis(text: string): Fields[] {
  const out: Fields[] = [];
  let cur: Map<string, string[]> | null = null;
  const finish = () => {
    if (!cur) return;
    const all = (...tags: string[]) => tags.flatMap((t) => cur!.get(t) ?? []);
    const one = (...tags: string[]) => all(...tags)[0] ?? '';
    const type = typeIn(RIS_TYPE, one('TY').toUpperCase()) ?? 'article';
    const title = one('TI', 'T1', 'CT', 'BT');
    if (title) {
      const start = one('SP');
      const end = one('EP');
      out.push({
        ...emptyRef(type),
        title,
        authors: (all('AU').length ? all('AU') : all('A1')).map(person).join('; '),
        translator: type === 'book' || type === 'chapter' ? all('A4').map(person).join(', ') : '',
        container: type === 'thesis' ? one('M3', 'U1') : type === 'book' ? '' : one('T2', 'JO', 'JF', 'JA', 'BT'),
        publisher: one('PB'),
        year: yearOf(one('PY', 'Y1', 'DA')),
        volume: type === 'article' ? one('VL') : '',
        issue: type === 'article' ? one('IS') : '',
        pages: type === 'article' || type === 'chapter' ? (start && end && end !== start && !/[-–]/.test(start) ? `${start}-${end}` : start || end) : '',
        url: one('UR'),
        accessed: one('Y2').replace(/\/+$/, '').replaceAll('/', '-'),
      });
    }
    cur = null;
  };
  let last: string[] | null = null;
  for (const line of text.replace(/^\ufeff/, '').split(/\r\n?|\n/)) {
    const m = /^([A-Z][A-Z0-9])\s{1,2}-\s?(.*)$/.exec(line);
    if (!m) {
      // 다음 줄로 이어진 값
      if (last && line.trim()) last[last.length - 1] += ` ${line.trim()}`;
      continue;
    }
    const [, tag, value] = m;
    if (tag === 'TY') {
      finish();
      cur = new Map();
    }
    if (tag === 'ER') {
      finish();
      last = null;
      continue;
    }
    if (!cur) continue;
    last = null;
    if (!value.trim()) continue;
    last = cur.get(tag) ?? [];
    last.push(value.trim());
    cur.set(tag, last);
  }
  finish();
  return out;
}

const ZOTERO_TYPE: Record<string, Ref['type']> = {
  book: 'book',
  bookSection: 'chapter',
  encyclopediaArticle: 'chapter',
  dictionaryEntry: 'chapter',
  thesis: 'thesis',
  webpage: 'web',
  blogPost: 'web',
  forumPost: 'web',
  journalArticle: 'article',
  magazineArticle: 'article',
  newspaperArticle: 'article',
  conferencePaper: 'article',
  preprint: 'article',
  report: 'book',
  manuscript: 'book',
  document: 'book',
};

/** Zotero 로컬 API의 항목 목록(format=json)을 출처로. 첨부 파일·메모처럼 출처가 아닌 것은 뺀다 */
export function fromZotero(items: unknown): Fields[] {
  if (!Array.isArray(items)) return [];
  return items.flatMap((item: { key?: unknown; data?: Record<string, unknown> } | null) => {
    const d = item?.data ?? {};
    const s = (...keys: string[]) => keys.map((k) => d[k]).find((v): v is string => typeof v === 'string' && v.trim() !== '')?.trim() ?? '';
    const type = typeIn(ZOTERO_TYPE, s('itemType'));
    const key = typeof item?.key === 'string' ? item.key : s('key');
    if (!type || !s('title') || !key) return [];
    const creators = (Array.isArray(d.creators) ? d.creators : []).filter((c): c is Record<string, unknown> => typeof c === 'object' && c !== null);
    const part = (v: unknown) => (typeof v === 'string' ? v.trim() : '');
    const names = (...roles: string[]) =>
      creators.filter((c) => roles.includes(part(c.creatorType))).map((c) => part(c.name) || nameOf(part(c.lastName), part(c.firstName))).filter(Boolean);
    const authors = names('author');
    return [
      {
        ...emptyRef(type),
        title: s('title'),
        authors: (authors.length ? authors : names('editor')).join('; '),
        translator: names('translator').join(', '),
        container: type === 'thesis' ? s('thesisType') : type === 'book' ? '' : s('publicationTitle', 'bookTitle', 'proceedingsTitle', 'encyclopediaTitle', 'dictionaryTitle', 'websiteTitle', 'blogTitle', 'forumTitle', 'repository'),
        publisher: s('publisher', 'university', 'institution'),
        year: yearOf(s('date')),
        volume: type === 'article' ? s('volume') : '',
        issue: type === 'article' ? s('issue') : '',
        pages: type === 'article' || type === 'chapter' ? s('pages') : '',
        url: s('url'),
        accessed: s('accessDate').slice(0, 10),
        source: `zotero:${key}`,
      },
    ];
  });
}

/** 이미 있는 출처인가: 같은 Zotero 항목이거나, 종류·저자·제목·연도가 같다 */
export const sameRef = (a: Fields, b: Fields) => refKeys(a).some((k) => refKeys(b).includes(k));
export const refKeys = (r: Fields) => [...(r.source === null ? [] : [r.source]), JSON.stringify([r.type, r.title, r.authors, r.year])];
