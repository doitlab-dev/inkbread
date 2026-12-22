// 내보내기 서식: 판형·본문·제목·장면 구분을 정한 것 하나를 DOCX·HWPX·PDF·EPUB가 같이 쓴다.
// 작가가 만든 서식은 책이 아니라 앱 설정에 둔다 (여러 책에 같은 서식을 쓴다). 파일을 다루지 않아 화면에서도 쓴다.
import { cleanFontFamily } from './viewSettings.js';

export const EXPORT_TYPES = ['docx', 'hwpx', 'pdf', 'epub'] as const;
export type ExportType = (typeof EXPORT_TYPES)[number];

/** 판형 (mm) */
export const PAGES = {
  a4: { name: 'A4', width: 210, height: 297 },
  b5: { name: '46배판 (B5)', width: 188, height: 257 },
  sinkuk: { name: '신국판', width: 152, height: 225 },
  a5: { name: '국판 (A5)', width: 148, height: 210 },
  b6: { name: '46판 (B6)', width: 128, height: 188 },
} as const;
export type PageId = keyof typeof PAGES;

/** 문서 제목 하나의 모양. before·after는 본문 줄 수 */
export interface HeadingStyle {
  show: boolean;
  size: number;
  bold: boolean;
  align: 'left' | 'center';
  newPage: boolean;
  before: number;
  after: number;
}

export interface ExportFormat {
  id: string;
  name: string;
  page: PageId;
  /** 여백 (mm) */
  margin: { top: number; bottom: number; left: number; right: number };
  /** '@serif'(명조)·'@sans'(고딕)이거나 글꼴 이름. 명조·고딕은 파일 형식마다 알맞은 글꼴로 바꾼다 */
  font: string;
  headingFont: string;
  /** 본문 글자 크기 (pt) */
  size: number;
  /** 줄간격 (글자 크기의 배수) */
  lineHeight: number;
  /** 첫 줄 들여쓰기 (글자 수) */
  indent: number;
  /** 문단 사이 (본문 줄 수) */
  gap: number;
  align: 'justify' | 'left';
  /** 바인더 첫째·둘째·셋째 단부터의 문서 제목 */
  headings: [HeadingStyle, HeadingStyle, HeadingStyle];
  /** 장면 구분에 넣을 글자. 비우면 빈 줄 */
  scene: string;
  titlePage: boolean;
  pageNumber: boolean;
}

export const LIMITS = {
  margin: { min: 5, max: 60 },
  size: { min: 6, max: 24 },
  headingSize: { min: 6, max: 48 },
  lineHeight: { min: 1, max: 3 },
  indent: { min: 0, max: 5 },
  gap: { min: 0, max: 3 },
  lines: { min: 0, max: 15 },
} as const;

const heading = (size: number, before: number, after: number, newPage: boolean, align: HeadingStyle['align'] = 'center'): HeadingStyle => ({ show: true, size, bold: true, align, newPage, before, after });

/** 기본 서식. 고칠 수 없고, 복사해서 고친다 */
export const PRESETS: ExportFormat[] = [
  {
    id: 'submission',
    name: '투고 원고',
    page: 'a4',
    margin: { top: 30, bottom: 30, left: 30, right: 30 },
    font: '@serif',
    headingFont: '@serif',
    size: 11,
    lineHeight: 1.8,
    indent: 1,
    gap: 0,
    align: 'justify',
    headings: [heading(18, 2, 2, true), heading(15, 2, 2, true), heading(12, 1, 1, false, 'left')],
    scene: '* * *',
    titlePage: true,
    pageNumber: true,
  },
  {
    id: 'book',
    name: '단행본',
    page: 'sinkuk',
    margin: { top: 22, bottom: 24, left: 21, right: 21 },
    font: '@serif',
    headingFont: '@serif',
    size: 10,
    lineHeight: 1.75,
    indent: 1,
    gap: 0,
    align: 'justify',
    headings: [heading(18, 6, 3, true), heading(15, 4, 3, true), heading(11, 2, 1, false, 'left')],
    scene: '',
    titlePage: true,
    pageNumber: true,
  },
  {
    id: 'web',
    name: '웹소설',
    page: 'b6',
    margin: { top: 16, bottom: 18, left: 14, right: 14 },
    font: '@sans',
    headingFont: '@sans',
    size: 10,
    lineHeight: 1.8,
    indent: 0,
    gap: 1,
    align: 'left',
    headings: [heading(16, 4, 2, true), heading(13, 1, 2, true, 'left'), heading(11, 1, 1, false, 'left')],
    scene: '* * *',
    titlePage: true,
    pageNumber: true,
  },
  {
    id: 'script',
    name: '대본',
    page: 'a4',
    margin: { top: 25, bottom: 25, left: 25, right: 25 },
    font: '@sans',
    headingFont: '@sans',
    size: 11,
    lineHeight: 1.6,
    indent: 0,
    gap: 0.5,
    align: 'left',
    headings: [heading(18, 1, 2, true), heading(12, 1.5, 0.5, false, 'left'), heading(12, 1.5, 0.5, false, 'left')],
    scene: '',
    titlePage: true,
    pageNumber: true,
  },
];

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const num = (v: unknown, { min, max }: { min: number; max: number }, fallback: number) =>
  typeof v === 'number' && Number.isFinite(v) ? Math.round(Math.min(max, Math.max(min, v)) * 100) / 100 : fallback;
const bool = (v: unknown, fallback: boolean) => (typeof v === 'boolean' ? v : fallback);
const font = (v: unknown, fallback: string) => (v === '@serif' || v === '@sans' ? v : (cleanFontFamily(v) ?? fallback));

/** 저장된 값이나 화면에서 온 값을 쓸 수 있는 서식으로 (모르는 값은 기본 서식 값, 범위 밖은 끝값) */
export function normalizeFormat(v: unknown): ExportFormat {
  const o = isObj(v) ? v : {};
  const base = PRESETS.find((p) => p.id === o.id) ?? PRESETS[0];
  const m = isObj(o.margin) ? o.margin : {};
  const hs = Array.isArray(o.headings) ? o.headings : [];
  const headingOf = (i: number): HeadingStyle => {
    const h = isObj(hs[i]) ? hs[i] : {};
    const b = base.headings[i];
    return {
      show: bool(h.show, b.show),
      size: num(h.size, LIMITS.headingSize, b.size),
      bold: bool(h.bold, b.bold),
      align: h.align === 'left' || h.align === 'center' ? h.align : b.align,
      newPage: bool(h.newPage, b.newPage),
      before: num(h.before, LIMITS.lines, b.before),
      after: num(h.after, LIMITS.lines, b.after),
    };
  };
  return {
    id: typeof o.id === 'string' && /^[a-z0-9]{1,20}$/.test(o.id) ? o.id : base.id,
    name: (typeof o.name === 'string' && o.name.trim().slice(0, 60)) || base.name,
    page: typeof o.page === 'string' && Object.hasOwn(PAGES, o.page) ? (o.page as PageId) : base.page,
    margin: {
      top: num(m.top, LIMITS.margin, base.margin.top),
      bottom: num(m.bottom, LIMITS.margin, base.margin.bottom),
      left: num(m.left, LIMITS.margin, base.margin.left),
      right: num(m.right, LIMITS.margin, base.margin.right),
    },
    font: font(o.font, base.font),
    headingFont: font(o.headingFont, base.headingFont),
    size: num(o.size, LIMITS.size, base.size),
    lineHeight: num(o.lineHeight, LIMITS.lineHeight, base.lineHeight),
    indent: num(o.indent, LIMITS.indent, base.indent),
    gap: num(o.gap, LIMITS.gap, base.gap),
    align: o.align === 'left' || o.align === 'justify' ? o.align : base.align,
    headings: [headingOf(0), headingOf(1), headingOf(2)],
    scene: typeof o.scene === 'string' ? o.scene.replace(/\s+/g, ' ').trim().slice(0, 30) : base.scene,
    titlePage: bool(o.titlePage, base.titlePage),
    pageNumber: bool(o.pageNumber, base.pageNumber),
  };
}

/** 앱 설정에 두는 것: 작가가 만든 서식과 마지막에 고른 것 */
export interface ExportSettings {
  formats: ExportFormat[];
  type: ExportType;
  formatId: string;
}

export const DEFAULT_EXPORTS: ExportSettings = { formats: [], type: 'docx', formatId: PRESETS[0].id };

/** 고른 것만 바꾼다. 서식 목록은 한 건씩 바꾼다 (settings.ts) */
export type ExportChoice = Partial<Pick<ExportSettings, 'type' | 'formatId'>>;

export function normalizeExports(v: unknown): ExportSettings {
  const o = isObj(v) ? v : {};
  const seen = new Set(PRESETS.map((p) => p.id));
  const formats: ExportFormat[] = [];
  for (const raw of Array.isArray(o.formats) ? o.formats : []) {
    const id = isObj(raw) ? raw.id : null;
    if (typeof id !== 'string' || !/^[a-z0-9]{1,20}$/.test(id) || seen.has(id)) continue;
    seen.add(id);
    formats.push(normalizeFormat(raw));
  }
  return {
    formats,
    type: EXPORT_TYPES.includes(o.type as ExportType) ? (o.type as ExportType) : DEFAULT_EXPORTS.type,
    formatId: typeof o.formatId === 'string' && seen.has(o.formatId) ? o.formatId : DEFAULT_EXPORTS.formatId,
  };
}

/** 원고 안 제목(1·2)은 따로 정하지 않고 본문 크기에서 셈한다 */
export const subHeading = (f: ExportFormat, n: 1 | 2): HeadingStyle => ({
  show: true,
  size: Math.round(f.size * (n === 1 ? 1.2 : 1.1) * 10) / 10,
  bold: true,
  align: 'left',
  newPage: false,
  before: 1,
  after: 0.5,
});

/** 참고문헌 항목의 둘째 줄부터 들여쓰기 (글자 수) */
export const HANGING = 2;
/** 대본에서 이름 칸의 너비 (글자 수) */
export const SPEAKER = 6;
/** 각주 글자 크기 (pt) */
export const noteSize = (f: ExportFormat) => Math.max(6, Math.round(f.size * 0.85 * 2) / 2);

/** 인용문 한 겹의 왼쪽 들여쓰기 (글자 수) */
export const QUOTE_INDENT = 2;
