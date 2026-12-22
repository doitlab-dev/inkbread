// 문단의 글자. 글자가 아닌 것(줄바꿈·각주 표시)도 한 자리씩 차지해서, 글자 위치가 그대로 문서 위치가 된다.
import type { Node as PMNode } from '@tiptap/pm/model';

/** 각주·인용 표시가 있는 자리 */
export const NOTE_CHAR = '\ufffc';
const leaf = (n: PMNode) => (n.type.name === 'note' ? NOTE_CHAR : '\n');

/** node 안의 from~to 글자. 문단 사이는 \n */
export const textIn = (node: PMNode, from: number, to: number) => node.textBetween(from, to, '\n', leaf);
export const blockText = (block: PMNode) => textIn(block, 0, block.content.size);
