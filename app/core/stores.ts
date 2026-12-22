// 서점별 전자책 올리기 안내. 서점의 공식 안내에서 확인한 것만 적고, 공개된 규격이 없으면 없다고 적는다.
// 규격은 바뀐다: 고칠 때는 link의 공식 안내를 다시 보고 CHECKED도 같이 바꾼다. 근거 주소는 docs/STORES.md.
import { cleanIsbn } from './isbn.js';
import type { BookInfo } from './schema.js';

/** 공식 안내를 마지막으로 확인한 때 */
export const CHECKED = '2026년 12월';

export interface CoverInfo {
  type: 'jpg' | 'png';
  width: number;
  height: number;
  bytes: number;
}

export interface Store {
  id: string;
  name: string;
  /** direct: 가입해서 직접, business: 사업자 등록 뒤에, no: 한국어 책은 지금 어려움 */
  access: 'direct' | 'business' | 'no';
  /** 한 줄 결론 */
  summary: string;
  steps: string[];
  links: { label: string; url: string }[];
  /** 공개된 표지 규격 (픽셀). 없으면 null */
  cover: { minShort: number; minLong: number; max: number | null; jpgOnly: boolean; maxBytes: number | null; note?: string } | null;
  isbn: 'optional' | 'publisher';
}

export const ACCESS: Record<Store['access'], string> = { direct: '가입해서 직접 올림', business: '사업자 등록 필요', no: '한국어 책은 어려움' };

const MB = 1024 * 1024;

export const STORES: Store[] = [
  {
    id: 'google',
    name: '구글 플레이 북스',
    access: 'direct',
    summary: '파트너 센터에 가입해서 직접 올립니다. ISBN이 없어도 되고, 한국에서 가입하고 정산받을 수 있습니다.',
    steps: [
      '파트너 센터에 가입하고 정산받을 계좌를 넣습니다.',
      'Book Catalog에서 Add Book을 누릅니다. ISBN이 없으면 구글 책 번호(GGKEY)를 받습니다.',
      'Content에 EPUB과 표지 그림을 올리고, 가격과 파는 나라를 정한 뒤 공개합니다.',
    ],
    links: [
      { label: '파트너 센터', url: 'https://play.google.com/books/publish/' },
      { label: '파일 규격 안내', url: 'https://support.google.com/books/partner/answer/3424254' },
    ],
    cover: { minShort: 640, minLong: 640, max: 7200, jpgOnly: false, maxBytes: 2048 * MB },
    isbn: 'optional',
  },
  {
    id: 'kyobo',
    name: '교보문고',
    access: 'business',
    summary: '전자책은 사업자만 등록할 수 있습니다. 개인 저자로 가입하면 종이책 주문 제작(바로출판 POD)만 됩니다.',
    steps: [
      '사업자 등록을 마치고, 사업자 이름으로 된 제1금융권 통장을 준비합니다. ISBN을 받으려면 출판사 신고도 해야 합니다.',
      '디지털콘텐츠 파트너시스템에 사업자로 가입해 신규 거래를 신청합니다. 1인 대표 개인사업자는 약관 동의와 본인 인증으로, 법인·공동대표는 전자계약으로 진행합니다.',
      '승인되면 파트너시스템에서 책을 등록합니다.',
    ],
    links: [
      { label: '신규 거래 안내', url: 'https://www.kyobobook.co.kr/partners/ebook-new-guide' },
      { label: '파트너시스템 가입', url: 'https://partner.kyobobook.co.kr/dpart/pcc/members' },
    ],
    cover: null,
    isbn: 'publisher',
  },
  {
    id: 'yes24',
    name: '예스24',
    access: 'business',
    summary: '출판사가 신규 거래를 신청하고 계약한 뒤 올립니다. 개인이 직접 올리는 길은 공개된 안내에서 찾지 못했습니다.',
    steps: ['사업자등록증을 준비합니다.', '도서/eBook 신규거래 신청서를 쓰거나 contract24@yes24.com으로 문의합니다.', '담당자가 검토하고 연락하면 계약한 뒤 책을 등록합니다.'],
    links: [{ label: '신규거래 신청', url: 'https://www.yes24.com/company/supplierForm.aspx' }],
    cover: null,
    isbn: 'publisher',
  },
  {
    id: 'ridi',
    name: '리디',
    access: 'business',
    summary: '사업자 등록을 한 법인이나 개인과 계약합니다. 웹소설은 계약과 별도로 장르별 투고를 받습니다.',
    steps: ['사업자 등록을 마칩니다.', '콘텐츠 제공 안내에 있는 신청서를 냅니다. 답은 2주 안에 옵니다.', '계약하면서 파일과 표지 규격을 안내받습니다. 웹소설 투고는 장르마다 정한 형식을 맞춰야 검토합니다.'],
    links: [
      { label: '콘텐츠 제공 방법', url: 'https://ridihelp.ridibooks.com/support/solutions/articles/154000210043' },
      { label: '웹소설 투고 방법', url: 'https://ridihelp.ridibooks.com/support/solutions/articles/154000210045' },
    ],
    cover: null,
    isbn: 'publisher',
  },
  {
    id: 'apple',
    name: '애플 북스',
    access: 'no',
    summary: '책을 팔 수 있는 나라 목록에 한국이 없습니다. 한국 독자는 살 수 없으므로 해외 독자를 위한 책에만 맞습니다.',
    steps: ['iTunes Connect에서 책 계정을 만들고, 팔려면 유료 책 계약과 미국 세금 서류를 냅니다.', 'EPUB과 표지를 올리고 파는 나라를 고릅니다. EPUB은 최신 EPUBCheck를 통과해야 합니다.'],
    links: [
      { label: '책 준비 안내', url: 'https://itunespartner.apple.com/books/support/9-prepare-book' },
      { label: '파는 나라 목록', url: 'https://itunespartner.apple.com/books/support/37-book-availability' },
    ],
    cover: { minShort: 1400, minLong: 1400, max: null, jpgOnly: false, maxBytes: null },
    isbn: 'optional',
  },
  {
    id: 'kdp',
    name: '아마존 KDP',
    access: 'no',
    summary: '지원하는 언어에 한국어가 없습니다. 지원하지 않는 언어로 쓴 책은 판매에서 내려갑니다. 영어 등으로 옮긴 책에만 맞습니다.',
    steps: ['KDP 계정을 만들고 세금 정보를 넣습니다.', '책의 언어를 본문과 같게 고르고, EPUB과 JPG 표지를 올립니다.', 'Kindle Previewer로 모양을 확인한 뒤 공개합니다. 전자책은 ISBN이 없어도 됩니다.'],
    links: [
      { label: '지원 언어', url: 'https://kdp.amazon.com/en_US/help/topic/G200673300' },
      { label: '표지 규격', url: 'https://kdp.amazon.com/en_US/help/topic/G200645690' },
    ],
    cover: { minShort: 625, minLong: 1000, max: 10_000, jpgOnly: true, maxBytes: 50 * MB, note: '권장 1600×2560' },
    isbn: 'optional',
  },
];

/** 출판사를 차리지 않고 국내 서점에 내는 길과, ISBN 받는 길 */
export const NO_PUBLISHER = '출판사가 없으면 유통 대행사(e퍼플, 유페이퍼 등)를 거쳐 국내 서점에 낼 수 있습니다. 수수료와 ISBN 처리, 계약 조건은 대행사마다 다르니 먼저 확인하세요.';
export const ISBN_GUIDE = {
  text: 'ISBN은 시·군·구청에 출판사 신고를 한 뒤 국립중앙도서관 서지정보유통지원시스템에서 받습니다. 개인도 출판사 신고를 할 수 있습니다. 발행자번호는 5일, ISBN은 3일 안에 처리됩니다(업무일 기준).',
  link: { label: 'ISBN 신청 안내', url: 'https://www.nl.go.kr/seoji/contents/S30201000000.do' },
};

/** 앱에서 열 수 있는 바깥 주소는 여기 있는 것뿐이다 */
export const STORE_URLS: ReadonlySet<string> = new Set([...STORES.flatMap((s) => s.links), ISBN_GUIDE.link].map((l) => l.url));

export interface Check {
  /** ok: 됨, fix: 고쳐야 함, note: 알아 둘 것 */
  level: 'ok' | 'fix' | 'note';
  text: string;
}

/** 지금 프로젝트가 그 서점에 올릴 준비가 됐는지. cover가 'broken'이면 표지 파일을 못 읽었다 */
export function checkStore(store: Store, book: BookInfo, cover: CoverInfo | 'broken' | null): Check[] {
  const out: Check[] = [];
  const rule = store.cover;
  if (cover === 'broken') out.push({ level: 'fix', text: '표지 그림을 읽지 못했습니다. 다시 고르세요.' });
  else if (!cover) out.push({ level: 'fix', text: '표지 그림이 없습니다.' });
  else {
    const size = `${cover.width.toLocaleString()}×${cover.height.toLocaleString()}`;
    const [short, long] = [Math.min(cover.width, cover.height), Math.max(cover.width, cover.height)];
    const bad: string[] = [];
    if (rule) {
      const [w, h] = [rule.minShort.toLocaleString(), rule.minLong.toLocaleString()];
      if (short < rule.minShort || long < rule.minLong) bad.push(rule.minShort === rule.minLong ? `짧은 변이 ${w}픽셀 이상이어야 합니다` : `${w}×${h}픽셀 이상이어야 합니다`);
      if (rule.max && long > rule.max) bad.push(`긴 변이 ${rule.max.toLocaleString()}픽셀을 넘으면 안 됩니다`);
      if (rule.jpgOnly && cover.type !== 'jpg') bad.push('JPG여야 합니다');
      if (rule.maxBytes && cover.bytes >= rule.maxBytes) bad.push(`${Math.round(rule.maxBytes / MB).toLocaleString()}MB보다 작아야 합니다`);
    }
    if (bad.length) out.push({ level: 'fix', text: `표지(${size} ${cover.type.toUpperCase()}): ${bad.join(', ')}.` });
    else if (rule) out.push({ level: 'ok', text: `표지 ${size}${rule.note ? ` (${rule.note})` : ''}` });
    else out.push({ level: 'note', text: `표지 ${size}. 공개된 표지 규격이 없습니다. 계약할 때 확인하세요.` });
  }
  if (book.isbn.trim() && !cleanIsbn(book.isbn)) out.push({ level: 'fix', text: 'ISBN 숫자가 맞지 않습니다.' });
  else if (book.isbn.trim()) out.push({ level: 'ok', text: `ISBN ${book.isbn.trim()}` });
  else if (store.isbn === 'publisher') out.push({ level: 'note', text: 'ISBN이 비어 있습니다. 출판사로 등록한 뒤 받아서 넣으세요.' });
  else out.push({ level: 'ok', text: 'ISBN 없이 올릴 수 있습니다' });
  out.push(book.author.trim() ? { level: 'ok', text: `지은이 ${book.author.trim()}` } : { level: 'fix', text: '지은이가 비어 있습니다.' });
  if (!book.description.trim()) out.push({ level: 'note', text: '책 소개가 비어 있습니다. 서점 화면에 보일 글을 준비하세요.' });
  return out;
}
