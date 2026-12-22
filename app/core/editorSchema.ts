// 원고 에디터의 확장 목록. 화면의 에디터와 마크다운 변환이 같은 문서 구조를 쓰도록 여기 한 곳에 둔다.
// 원고 서식은 굵게·기울임·제목(1·2)·인용문·장면 구분·줄바꿈·문서 링크·각주뿐이다. 여기에 서식을 더하면 markdown.ts도 같이 고친다.
import { getSchema, Mark, Node } from '@tiptap/core';
import StarterKit from '@tiptap/starter-kit';
import { ID_PATTERN } from './schema.js';

/** 문서 링크: 글자에 다른 문서의 ID를 걸어 둔다. 문서 이름을 바꿔도 이어지고, 원고 글자는 바뀌지 않는다 */
const DocLink = Mark.create({
  name: 'docLink',
  // 굵게·기울임보다 늘 바깥에 온다 (markdown.ts가 이 순서를 전제로 기호를 맞춘다)
  priority: 1000,
  // 링크 바로 뒤에 이어 친 글(조사 등)은 링크가 아니다
  inclusive: false,
  addAttributes: () => ({
    id: {
      parseHTML: (el: { getAttribute(name: string): string | null }) => el.getAttribute('data-doc-link'),
      renderHTML: (attrs: Record<string, unknown>) => ({ 'data-doc-link': attrs.id }),
    },
  }),
  parseHTML: () => [{ tag: 'span[data-doc-link]', getAttrs: (el) => (ID_PATTERN.test(el.getAttribute('data-doc-link') ?? '') ? null : false) }],
  renderHTML: ({ HTMLAttributes }) => ['span', { ...HTMLAttributes, class: 'doc-link' }, 0],
});

export type NoteAttrs = {
  /** 각주 글. 인용이면 덧붙일 말 */
  text: string;
  /** 인용한 출처의 ID (project.json의 references). 없으면 빈 문자열 */
  ref: string;
  /** 인용한 쪽 */
  pages: string;
};

/** 다른 곳에서 붙여 넣은 표시에는 아무 값이나 있을 수 있다 */
export const refIdOf = (v: unknown) => (typeof v === 'string' && ID_PATTERN.test(v) ? v : '');

type El = { getAttribute(name: string): string | null };
const noteAttr = (name: string) => ({
  default: '',
  parseHTML: (el: El) => el.getAttribute(`data-${name}`) ?? '',
  renderHTML: (attrs: Record<string, unknown>) => (attrs[name] ? { [`data-${name}`]: attrs[name] } : {}),
});

/** 각주·인용 표시. 글 속의 한 자리이고, 번호는 저장하지 않고 화면(CSS)과 내보내기가 센다 */
const Note = Node.create({
  name: 'note',
  group: 'inline',
  inline: true,
  atom: true,
  // 화살표로 지나가다 골라진 채로 글을 치면 각주가 지워진다. 고르지 않고 지나가게 한다
  selectable: false,
  // 굵게·기울임·링크는 표시에 걸지 않는다 (markdown.ts가 적지 않으므로 저장하면 사라진다)
  marks: '',
  addAttributes: () => ({ text: noteAttr('text'), ref: { ...noteAttr('ref'), parseHTML: (el: El) => refIdOf(el.getAttribute('data-ref')) }, pages: noteAttr('pages') }),
  parseHTML: () => [{ tag: 'sup[data-note]' }],
  renderHTML: ({ node, HTMLAttributes }) => ['sup', { ...HTMLAttributes, 'data-note': '', class: node.attrs.ref && !node.attrs.text ? 'note is-cite' : 'note' }, '\u200b'], // 속이 비면 그 뒤에서 한글 조합이 끊긴다 (Chromium). 폭 없는 글자를 넣어 막는다
});

export const editorExtensions = [
  StarterKit.configure({
    heading: { levels: [1, 2] },
    code: false,
    codeBlock: false,
    bulletList: false,
    orderedList: false,
    listItem: false,
    listKeymap: false,
    strike: false,
    underline: false,
    link: false,
    // 끝이 제목·장면 구분이면 빈 문단을 자동으로 붙이는 기능: 저장하면 쓸데없는 빈 줄이 생겨서 끈다
    trailingNode: false,
  }),
  DocLink,
  Note,
];

export const editorSchema = getSchema(editorExtensions);
