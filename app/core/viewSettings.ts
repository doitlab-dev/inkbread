// 원고 화면 보기 설정의 형식·범위·기본값. 파일을 다루지 않아서 화면(렌더러)에서도 쓴다.
/** 글줄 너비: 한 줄에 들어가는 한글 글자 수쯤. null이면 창에 맞춘다 */
export const LINE_WIDTHS = { narrow: 36, normal: 50, wide: 64, full: null } as const;
export type LineWidth = keyof typeof LINE_WIDTHS;

export interface ViewSettings {
  /** 원고 글꼴 이름. null이면 기본 명조 */
  fontFamily: string | null;
  /** 글자 크기(px) */
  fontSize: number;
  /** 줄간격(글자 크기의 배수) */
  lineHeight: number;
  /** 글줄 너비 */
  lineWidth: LineWidth;
  /** 문단 첫 줄 들여쓰기 */
  firstLineIndent: boolean;
  /** 맞춤법 밑줄 */
  spellcheck: boolean;
}

export const VIEW_LIMITS = {
  fontSize: { min: 12, max: 32, step: 1 },
  lineHeight: { min: 1.2, max: 3, step: 0.05 },
} as const;

export const DEFAULT_VIEW: ViewSettings = { fontFamily: null, fontSize: 17, lineHeight: 1.95, lineWidth: 'normal', firstLineIndent: false, spellcheck: true };

const clamp = (v: unknown, lo: number, hi: number, fallback: number) => (typeof v === 'number' && Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : fallback);

/**
 * 글꼴 이름은 CSS 문자열("...")로 들어가므로, 문자열을 끝내거나 깨뜨리는 글자(큰따옴표·역슬래시·제어 문자·줄바꿈)와
 * 선언을 넘나드는 글자(;{}<>)는 받지 않는다. 괄호·작은따옴표는 실제 글꼴 이름에 있어서 받는다
 */
export function cleanFontFamily(v: unknown): string | null {
  if (typeof v !== 'string') return null;
  const name = v.trim();
  // eslint-disable-next-line no-control-regex
  if (!name || name.length > 100 || /["\\;{}<>\u0000-\u001f\u007f-\u009f\u2028\u2029]/.test(name)) return null;
  return name;
}

/** 저장된 값이나 화면에서 온 값을 고쳐서 쓸 수 있는 설정으로 (모르는 값·범위 밖 값은 기본값·끝값으로) */
export function normalizeView(v: unknown, base: ViewSettings = DEFAULT_VIEW): ViewSettings {
  const o = (typeof v === 'object' && v !== null ? v : {}) as Record<string, unknown>;
  const { fontSize, lineHeight } = VIEW_LIMITS;
  return {
    // null은 '기본 글꼴로'. 쓸 수 없는 이름·빈 값은 무시하고 지금 글꼴을 그대로 둔다
    fontFamily: o.fontFamily === null ? null : (cleanFontFamily(o.fontFamily) ?? base.fontFamily),
    fontSize: Math.round(clamp(o.fontSize, fontSize.min, fontSize.max, base.fontSize)),
    lineHeight: Math.round(clamp(o.lineHeight, lineHeight.min, lineHeight.max, base.lineHeight) * 100) / 100,
    lineWidth: typeof o.lineWidth === 'string' && Object.hasOwn(LINE_WIDTHS, o.lineWidth) ? (o.lineWidth as LineWidth) : base.lineWidth,
    firstLineIndent: typeof o.firstLineIndent === 'boolean' ? o.firstLineIndent : base.firstLineIndent,
    spellcheck: typeof o.spellcheck === 'boolean' ? o.spellcheck : base.spellcheck,
  };
}
