// 가져온 글의 공통 모양. 워드·한글 파일을 읽는 코드가 문단을 이 모양으로 펴면 importFile.ts가 원고로 바꾼다.

export type Inline = { text: string; bold: boolean; italic: boolean } | 'br' | { note: string };
export interface Para {
  inlines: Inline[];
  /** 제목 단계 1~. 제목이 아니면 null */
  level: number | null;
  quote: boolean;
  /** 표·글상자 안의 글. 여기서는 문서를 나누지 않는다 */
  nested?: boolean;
}

/** 가져오지 못하거나 모양이 바뀌는 것 */
export interface Lost {
  images: number;
  tables: number;
  /** 자동으로 매긴 번호·글머리표 */
  numbering: boolean;
  /** 차례 */
  toc: boolean;
  /** 워드 문서에 통째로 끼워 넣은 다른 문서 */
  embedded: boolean;
  /** 변경 내용 추적을 쓴 HWP. 지운 글을 가려내지 못한다 (DOCX·HWPX는 가려낸다) */
  tracked: boolean;
}

export const QUOTE_STYLE = /quote|인용/i;
/** '제목 1'·'heading 1'·'개요 1' 스타일의 번호 */
export const headingNumber = (style = '') => {
  const n = /^(?:heading|제목|개요)\s*([1-9])$/i.exec(style)?.[1];
  return n ? Number(n) : undefined;
};
export const TOC_STYLE = /^(toc|차례|목차)\s*(\d|heading|제목)/i;

export const nest = (out: Para[], from: number) => out.slice(from).forEach((p) => (p.nested = true));
export const noLost = (): Lost => ({ images: 0, tables: 0, numbering: false, toc: false, embedded: false, tracked: false });
/** 글자 사이의 줄바꿈은 뜻이 없는 공백이다. U+FFFC는 원고에서 각주 자리를 세는 글자라 뺀다 */
export const clean = (s: string) => s.replace(/[\r\n]+/g, ' ').replace(/\ufffc/g, '');
/** 글자도 각주도 없는 문단 */
export const blank = (p: Para) => !p.inlines.some((i) => i !== 'br' && (!('text' in i) || i.text.trim()));
export const lineText = (inlines: Inline[]) => inlines.map((i) => (i === 'br' ? ' ' : 'text' in i ? i.text : '')).join('');
/** 각주 글: 문단은 줄바꿈으로 잇고 서식은 뺀다 */
export const noteText = (paras: Para[]) => paras.map((p) => p.inlines.map((i) => (i === 'br' ? '\n' : 'text' in i ? i.text : '')).join('')).join('\n').trim();

/** 문단 하나를 적어 나간다. 표나 글상자가 끼면 글의 차례를 지키며 문단을 가른다 */
export function lineWriter(out: Para[], kind: Pick<Para, 'level' | 'quote'>) {
  const start = () => {
    const p: Para = { inlines: [], ...kind };
    out.push(p);
    return p;
  };
  let para: Para | null = start();
  const split = () => {
    if (para?.inlines.length) para = null; // 뒤에 글이 더 있을 때만 새 문단이 된다
  };
  return {
    add(i: Inline) {
      if (i !== 'br' && 'text' in i && !i.text) return; // 빈 글자는 원고에 넣을 수 없다
      (para ??= start()).inlines.push(i);
    },
    split,
    /** 글자처럼 놓인 것이면 그 자리에서 문단을 가르고, 떠 있는 것이면 문장이 끊기지 않게 문단 뒤에 둔다 */
    object(isInline: boolean, write: () => void) {
      const from = out.length;
      write();
      nest(out, from);
      if (isInline && out.length > from) para = null;
    },
  };
}
