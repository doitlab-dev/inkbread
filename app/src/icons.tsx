// 책·원고에서 가져온 아이콘 (Astryx Icon에 넣어 쓴다. 색은 글자색을 따른다)
import type { ReactNode, SVGProps } from 'react';

const icon = (shape: ReactNode) =>
  function BookIcon(props: SVGProps<SVGSVGElement>) {
    return (
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.5} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" {...props}>
        {shape}
      </svg>
    );
  };

/** 원고: 펼친 책 */
export const ManuscriptIcon = icon(<path d="M12 6.5C10 5 7 4.5 3.5 4.7v13.6c3.5-.2 6.5.3 8.5 1.9 2-1.6 5-2.1 8.5-1.9V4.7C17 4.5 14 5 12 6.5zM12 6.5v13.7" />);
/** 폴더: 덮은 책 */
export const BookIcon = icon(<path d="M6.5 3.5H19v17H6.5A1.5 1.5 0 0 1 5 19V5a1.5 1.5 0 0 1 1.5-1.5zM8.5 3.5v17M12 8h4" />);
/** 문서: 원고 한 장 */
export const PageIcon = icon(<path d="M5.5 3.5h9l4 4v13h-13zM14.5 3.5v4h4M8.5 11.5h7M8.5 14.5h7M8.5 17.5h4" />);
/** 자료: 책장 */
export const ShelfIcon = icon(<path d="M3 20.5h18M5 20.5V5h3.5v15.5M8.5 20.5V8H12v12.5M13.2 8.6l3.3-.9 3.3 12.2M13.2 8.6l3.2 11.9" />);
/** 휴지통: 종이 휴지통 */
export const BasketIcon = icon(<path d="M5 8.5h14l-1.7 12H6.7zM8 8.5l1.5-4 3 1.5 3-2 1 4.5M10 12l.5 5M14 12l-.5 5" />);
/** 새 문서 */
export const NewPageIcon = icon(<path d="M18.5 11V7.5l-4-4h-9v17H12M14.5 3.5v4h4M8.5 11.5h5M17.5 14.5v6M14.5 17.5h6" />);
/** 새 폴더 */
export const NewBookIcon = icon(<path d="M19 11.5v-8H6.5A1.5 1.5 0 0 0 5 5v14a1.5 1.5 0 0 0 1.5 1.5H12M8.5 3.5v17M17.5 14.5v6M14.5 17.5h6" />);
/** 파일 가져오기: 원고 안으로 들어오는 화살표 */
export const ImportPageIcon = icon(<path d="M18.5 10V7.5l-4-4h-9v17H11M14.5 3.5v4h4M8.5 11.5h4M20.5 17H13M16 13.8L12.8 17l3.2 3.2" />);
/** 정보: 색인 카드 */
export const CardIcon = icon(<path d="M3.5 5.5h17v13h-17zM3.5 9.5h17M6.5 12.5h11M6.5 15.5h7" />);
/** 스냅샷: 겹친 원고 */
export const EditionIcon = icon(<path d="M8.5 3.5h11v13h-11zM8.5 7.5h-4v13h11v-4M11.5 7.5h5M11.5 10.5h5" />);
/** 저장 상태: 펜촉 */
export const NibIcon = icon(
  <>
    <path d="M12 3l5 9-3 6h-4l-3-6zM12 3v8.5M9.5 20.5h5" />
    <circle cx="12" cy="12.7" r="1.2" />
  </>,
);
/** 책갈피: 리본 */
export const RibbonIcon = icon(<path d="M7 3.5h10v17l-5-4-5 4z" />);
/** 문서 링크: 쪽지를 끼운 원고 */
export const DocLinkIcon = icon(<path d="M18.5 10V7.5l-4-4h-9v17H11M14.5 3.5v4h4M8.5 11.5h4M13 17h7.5M17.5 13.8l3.2 3.2-3.2 3.2" />);
/** 각주: 원고 아래 줄과 작은 번호 */
export const NoteIcon = icon(<path d="M5.5 3.5h13v17h-13zM8.5 7.5h4M15 6.2l1-.7v3.5M8.5 10.5h7M8.5 14.5h3M8.5 17.5h7" />);
/** 복사: 베껴 쓴 원고 */
export const CopyIcon = icon(<path d="M8.5 7.5h11v13h-11zM15.5 7.5v-4h-11v13h4M11.5 11.5h5M11.5 14.5h5" />);
