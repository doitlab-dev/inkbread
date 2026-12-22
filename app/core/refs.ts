// 출처(참고문헌)와 인용 양식. 각주·본문 인용·참고문헌 목록에 넣을 글을 만든다.
// 양식은 셋: 한국 각주식(인문·사회 학술지에서 흔한 꼴), APA 7판(저자-연도), 시카고(각주).
// 학술지마다 세부가 다르므로 '흔한 꼴'까지만 맞추고, 투고 규정에 맞춘 마무리는 작가가 워드·한글에서 한다.
import type { NoteAttrs } from './editorSchema.js';
import { REF_TEXT, type CiteStyle, type Ref } from './schema.js';
import { cleanXml } from './xml.js';

export interface Run {
  text: string;
  bold: boolean;
  italic: boolean;
}

export const REF_TYPES: Record<Ref['type'], string> = { book: '책', chapter: '책 속의 글', article: '학술지·잡지 글', thesis: '학위논문', web: '웹 문서' };
export const CITE_STYLES: Record<CiteStyle, { name: string; hint: string }> = {
  korean: { name: '한국 각주식', hint: '각주에 저자, 『책』, 출판사, 연도, 쪽. 다시 인용하면 위의 책·앞의 책' },
  apa: { name: 'APA (저자-연도)', hint: '본문에 (저자, 연도, 쪽). 글을 덧붙인 것만 각주로' },
  chicago: { name: '시카고 (각주)', hint: '각주에 저자, 제목 (출판사, 연도), 쪽. 다시 인용하면 줄여서' },
};

// 기울임은 이 두 글자로 감싸 두고 마지막에 조각으로 나눈다 (쉼표로 이어 붙이기 쉽게)
const I = '\u0001';
const it = (s: string) => (s ? `${I}${s}${I}` : '');
const toRuns = (s: string): Run[] =>
  s
    .split(I)
    .map((text, i) => ({ text, bold: false, italic: i % 2 === 1 }))
    .filter((r) => r.text);
/** 파일에 못 적는 글자(기울임 표시로 쓰는 글자 포함)를 뺀다 */
const cleanRef = (r: Ref): Ref => ({ ...r, ...(Object.fromEntries(REF_TEXT.map((k) => [k, cleanXml(r[k]).trim()])) as Pick<Ref, (typeof REF_TEXT)[number]>) });
const list = (...parts: (string | false | null | undefined)[]) => parts.filter(Boolean).join(', ');
/** 끝에 마침표. 이미 문장부호로 끝나면 더하지 않는다 */
const dot = (s: string) => (/[.!?…]["”’)]?\u0001?$/.test(s) ? s : s && `${s}.`);
const sentences = (...parts: string[]) => parts.filter(Boolean).map(dot).join(' ');

const HANGUL = /[가-힣]/;
export const isKorean = (r: Ref) => HANGUL.test(r.title) || HANGUL.test(r.authors);

/** 저자 칸(세미콜론으로 나눔)을 사람마다. 서양 이름은 '성, 이름' */
const people = (r: Ref) => r.authors.split(/[;；]/).map((a) => a.trim()).filter(Boolean);
const family = (p: string) => p.split(',')[0].trim();
const given = (p: string) => p.split(',').slice(1).join(',').trim();
/** 이름 성 차례로 */
const natural = (p: string) => (given(p) ? `${given(p)} ${family(p)}` : p);
const and = (names: string[], last: string) => (names.length > 1 ? `${names.slice(0, -1).join(', ')}${names.length > 2 && last !== ' & ' ? ',' : ''}${last}${names.at(-1)}` : (names[0] ?? ''));

const volume = (r: Ref) => (r.volume ? `${r.volume}${r.issue ? `(${r.issue})` : ''}` : r.issue ? `(${r.issue})` : '');
const range = (p: string) => p.replace(/\s*[-–—~]\s*/g, '–');
const NUMERIC = /^\d[\d\s,\-–—~]*$/;
/** 쪽 칸: 숫자면 양식에 맞춰, 아니면(3장 등) 적은 그대로 */
const pageText = (p: string, korean: boolean) => {
  const v = p.trim();
  if (!NUMERIC.test(v)) return v;
  return korean ? `${v.replace(/\s*[-–—~]\s*/g, '-')}쪽` : `${/[-–—~,]/.test(v) ? 'pp.' : 'p.'} ${range(v)}`;
};

// ---- 한국 각주식 ----

const krAuthors = (r: Ref) => {
  const p = people(r).map(natural);
  if (HANGUL.test(r.authors)) return p.length > 3 ? `${p[0]} 외` : p.join('·');
  return p.length > 3 ? `${p[0]} et al.` : and(p, ' and ');
};
const krTitle = (r: Ref) => {
  const whole = r.type === 'book';
  return isKorean(r) ? (whole ? `『${r.title}』` : `「${r.title}」`) : whole ? it(r.title) : `“${r.title}”`;
};
const krBody = (r: Ref, pages: string) => {
  const box = r.container && (isKorean(r) ? `『${r.container}』` : it(r.container));
  const by = r.translator && (HANGUL.test(r.translator) ? `${r.translator} 옮김` : `trans. ${r.translator}`);
  const head = list(krAuthors(r), krTitle(r));
  if (r.type === 'article') return list(head, [box, volume(r)].filter(Boolean).join(' '), r.year, pages);
  if (r.type === 'chapter') return list(head, box, by, r.publisher, r.year, pages);
  if (r.type === 'thesis') return list(head, [r.publisher, r.container].filter(Boolean).join(' '), r.year, pages);
  if (r.type === 'web') return list(head, r.container, r.year, r.url && `${r.url}${r.accessed ? ` (검색일: ${r.accessed})` : ''}`);
  return list(head, by, r.publisher, r.year, pages);
};
const krAgain = (r: Ref, pages: string, justBefore: boolean, sameAuthor: boolean) => {
  const kind = r.type === 'book' ? '책' : '글';
  if (justBefore) return list(isKorean(r) ? `위의 ${kind}` : 'Ibid.', pages);
  // 같은 저자의 다른 글도 인용했으면 '앞의 책'으로는 어느 것인지 알 수 없다
  if (sameAuthor || !r.authors.trim()) return list(krAuthors(r), krTitle(r), pages);
  return list(krAuthors(r), isKorean(r) ? `앞의 ${kind}` : 'op. cit.', pages);
};

// ---- APA 7판 ----

const apaName = (p: string) => {
  if (HANGUL.test(p) || !given(p)) return p;
  const initials = given(p).split(/[\s.]+/).filter((g) => /[^-]/.test(g)).map((g) => g.split('-').filter(Boolean).map((x) => `${x[0].toUpperCase()}.`).join('-'));
  return `${family(p)}, ${initials.join(' ')}`;
};
const apaAuthors = (r: Ref) => {
  const p = people(r).map(apaName);
  if (HANGUL.test(r.authors)) return p.join(', ');
  return p.length > 1 ? `${p.slice(0, -1).join(', ')}, & ${p.at(-1)}` : (p[0] ?? '');
};
const apaShort = (r: Ref) => {
  const p = people(r).map(family);
  if (!p.length) return r.type === 'book' ? it(r.title) : isKorean(r) ? `「${r.title}」` : `“${r.title}”`;
  if (HANGUL.test(r.authors)) return p.length > 2 ? `${p[0]} 외` : p.join(', ');
  return p.length > 2 ? `${p[0]} et al.` : p.join(' & ');
};
const apaEntry = (r: Ref, year: string) => {
  const authors = apaAuthors(r);
  const at = `(${year})`;
  const by = r.translator && (HANGUL.test(r.translator) ? ` (${r.translator} 역)` : ` (${r.translator}, Trans.)`);
  const title =
    r.type === 'article' || r.type === 'chapter' ? r.title : it(r.title) + (r.type === 'book' ? by : r.type === 'thesis' && (r.container || r.publisher) ? ` [${list(r.container, r.publisher)}]` : '');
  // 저자가 없으면 제목이 앞으로 온다
  const head = authors ? sentences(`${authors}${/\.$/.test(authors) ? ' ' : HANGUL.test(authors) ? ' ' : '. '}${at}`, title) : sentences(`${title} ${at}`);
  const vol = r.volume ? `${it(r.volume)}${r.issue ? `(${r.issue})` : ''}` : r.issue ? `(${r.issue})` : '';
  const pages = range(r.pages.trim());
  const rest =
    r.type === 'article'
      ? sentences(list(it(r.container), vol, pages))
      : r.type === 'chapter'
        ? sentences(`${isKorean(r) || !r.container ? '' : 'In '}${it(r.container)}${by}${pages ? ` (pp. ${pages})` : ''}`, r.publisher)
        : r.type === 'web'
          ? sentences(r.container)
          : r.type === 'thesis'
            ? ''
            : sentences(r.publisher);
  return [head, rest, r.type === 'web' || r.type === 'article' ? r.url : ''].filter(Boolean).join(' ');
};

// ---- 시카고 (각주와 참고문헌) ----

const chTitle = (r: Ref, end = '') => (r.type === 'book' ? it(r.title) + end : isKorean(r) ? `「${r.title}」${end}` : `“${r.title}${end}”`);
const chNames = (names: string[]) => (names.length > 3 ? `${names[0]} et al.` : and(names, ' and '));
const chNote = (r: Ref, pages: string) => {
  const head = list(chNames(people(r).map(natural)), r.type === 'book' || isKorean(r) ? chTitle(r) : '');
  const start = r.type === 'book' || isKorean(r) ? `${head}${r.type === 'book' ? '' : ','}` : `${[head && `${head},`, chTitle(r, ',')].filter(Boolean).join(' ')}`;
  const by = r.translator && `trans. ${natural(r.translator)}`;
  const paren = (...p: string[]) => (p.some(Boolean) ? ` (${list(...p)})` : '');
  if (r.type === 'article') {
    const vol = [r.volume, r.issue && `no. ${r.issue}`].filter(Boolean).join(', ');
    return `${start} ${[it(r.container), vol].filter(Boolean).join(' ')}${r.year ? ` (${r.year})` : ''}${pages ? `: ${range(pages)}` : ''}`;
  }
  if (r.type === 'chapter') return `${r.container || by ? `${start} in ${list(it(r.container), by)}` : start.replace(/,(”?)$/, '$1')}${paren(r.publisher, r.year)}${pages ? `, ${range(pages)}` : ''}`;
  if (r.type === 'thesis') return `${start.replace(/,(”?)$/, '$1')}${paren(r.container, r.publisher, r.year)}${pages ? `, ${range(pages)}` : ''}`;
  if (r.type === 'web') return `${start} ${list(r.container, r.year, r.accessed && `accessed ${r.accessed}`, r.url)}`;
  return `${list(start, by)}${paren(r.publisher, r.year)}${pages ? `, ${range(pages)}` : ''}`;
};
const chAgain = (r: Ref, pages: string) => {
  const short = { ...r, title: r.title.split(/\s*[:：]\s*/)[0] };
  const names = people(r).map(family);
  const who = names.length > 2 ? `${names[0]} et al.` : names.join(' and ');
  if (r.type === 'book' || isKorean(r)) return list(who, chTitle(short), range(pages));
  return [who && `${who},`, pages ? `${chTitle(short, ',')} ${range(pages)}` : chTitle(short)].filter(Boolean).join(' ');
};
const chEntry = (r: Ref) => {
  const p = people(r);
  const who = chNames(p.map((x, i) => (i === 0 ? x : natural(x)))).replace(/^([^,]+, [^,]+) and /, '$1, and ');
  const title = r.type === 'book' ? it(r.title) : isKorean(r) ? `「${r.title}」` : chTitle(r, '.');
  const by = r.translator && `Translated by ${natural(r.translator)}`;
  if (r.type === 'article') {
    const vol = [r.volume, r.issue && `no. ${r.issue}`].filter(Boolean).join(', ');
    return sentences(who, title, `${[it(r.container), vol].filter(Boolean).join(' ')}${r.year ? ` (${r.year})` : ''}${r.pages ? `: ${range(r.pages.trim())}` : ''}`);
  }
  if (r.type === 'chapter') return sentences(who, title, r.container && `In ${it(r.container)}`, by, list(r.publisher, r.year));
  if (r.type === 'thesis') return sentences(who, title, list(r.container, r.publisher, r.year));
  if (r.type === 'web') return sentences(who, title, list(r.container, r.year), r.accessed && `Accessed ${r.accessed}`, r.url);
  return sentences(who, title, by, list(r.publisher, r.year));
};

// ---- 함께 쓰는 것 ----

const collator = new Intl.Collator('ko', { numeric: true });
/** 참고문헌 차례: 국내 문헌 먼저, 그다음 저자·연도·제목 순 */
export const sortRefs = (refs: Ref[]): Ref[] =>
  [...refs].sort((a, b) => {
    const key = (r: Ref) => r.authors.trim() || r.title;
    const korean = (r: Ref) => (HANGUL.test(key(r)) ? 0 : 1);
    return korean(a) - korean(b) || collator.compare(key(a), key(b)) || collator.compare(a.year, b.year) || collator.compare(a.title, b.title);
  });

/** 저자와 연도가 같은 글을 2020a·2020b로 구별한다 */
function apaYears(refs: Ref[]): Map<string, string> {
  const groups = new Map<string, Ref[]>();
  for (const r of sortRefs(refs)) {
    const key = JSON.stringify([apaShort(r), r.year]);
    groups.set(key, [...(groups.get(key) ?? []), r]);
  }
  const out = new Map<string, string>();
  // a … z, aa, ab …
  const letter = (i: number): string => (i >= 26 ? letter(Math.floor(i / 26) - 1) : '') + String.fromCharCode(97 + (i % 26));
  for (const g of groups.values()) g.forEach((r, i) => out.set(r.id, (r.year || 'n.d.') + (g.length > 1 ? `${r.year ? '' : '-'}${letter(i)}` : '')));
  return out;
}

export interface Cited {
  /** 각주로 넣을 글, 또는 본문에 바로 넣을 글 */
  kind: 'note' | 'inline';
  runs: Run[];
}

/**
 * 각주·인용을 글 순서대로 하나씩 넘기면 넣을 글을 돌려준다 ('위의 책'은 바로 앞 각주에 달려 있다).
 * used는 이번 글에서 인용한 출처 전부. listed는 참고문헌 목록에 넣을 출처 (본문의 2020a가 목록의 2020a와 같게). 빈 각주는 null, 목록에 없는 출처면 오류
 */
export function createCiter(all: Ref[], style: CiteStyle, used: Set<string>, listed: Ref[] = []): (note: NoteAttrs) => Cited | null {
  const refs = all.map(cleanRef);
  const byId = new Map(refs.map((r) => [r.id, r]));
  const cited = refs.filter((r) => used.has(r.id));
  const years = apaYears([...new Set([...cited, ...listed.map((r) => byId.get(r.id)!)])]);
  const seen = new Set<string>();
  let before: string | null = null;
  return ({ text, ref, pages: rawPages }) => {
    const extra = cleanXml(text).trim();
    const pages = cleanXml(rawPages);
    if (!ref) {
      if (!extra) return null;
      before = null;
      return { kind: 'note', runs: toRuns(extra) };
    }
    const r = byId.get(ref);
    if (!r) throw new MissingRefError();
    if (style === 'apa') {
      const cite = `(${list(apaShort(r), years.get(r.id), pageText(pages, false))})`;
      return extra ? { kind: 'note', runs: toRuns(`${cite} ${extra}`) } : { kind: 'inline', runs: toRuns(cite) };
    }
    const again = seen.has(ref);
    const sameAuthor = cited.some((c) => c.id !== ref && c.authors.trim() === r.authors.trim());
    const p = style === 'korean' ? pageText(pages, isKorean(r)) : pages.trim();
    const cite = style === 'korean' ? (again ? krAgain(r, p, before === ref, sameAuthor) : krBody(r, p)) : again ? chAgain(r, p) : chNote(r, p).replace(/,(”?)\s*$/, '$1');
    seen.add(ref);
    before = ref;
    return { kind: 'note', runs: toRuns([dot(cite), extra].filter(Boolean).join(' ')) };
  };
}

export class MissingRefError extends Error {
  constructor() {
    super('참고문헌에 없는 출처입니다');
    this.name = 'MissingRefError';
  }
}

/** 참고문헌 목록에 넣을 글 (차례대로) */
export function bibliography(all: Ref[], style: CiteStyle): Run[][] {
  const refs = all.map(cleanRef);
  const years = apaYears(refs);
  return sortRefs(refs).map((r) => toRuns(style === 'apa' ? apaEntry(r, years.get(r.id)!) : style === 'chicago' ? chEntry(r) : dot(krBody(r, r.type === 'article' || r.type === 'chapter' ? pageText(r.pages, isKorean(r)) : ''))));
}
