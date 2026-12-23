// 워드·한글 파일 속 XML 읽기. 메인 프로세스에는 DOMParser가 없어 필요한 만큼만 직접 읽는다.
// 이름공간 앞머리(w:, hp:)는 뗀다: 프로그램마다 다르게 붙일 수 있고, 우리가 보는 요소끼리는 이름이 겹치지 않는다.

export interface XmlNode {
  name: string;
  attrs: Map<string, string>;
  kids: (XmlNode | string)[];
}

const TOKEN = /<!--[\s\S]*?-->|<\?[\s\S]*?\?>|<!\[CDATA\[([\s\S]*?)\]\]>|<(\/?)([^\s/>!?]+)((?:\s+[^\s=/>]+\s*=\s*(?:"[^"]*"|'[^']*'))*)\s*(\/?)>|([^<]+)/y;
const ATTR = /([^\s=]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g;
const NAMED: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };
const decode = (s: string) =>
  s.includes('&')
    ? s.replace(/&(?:#x([0-9a-f]{1,6})|#(\d{1,7})|(amp|lt|gt|quot|apos));/gi, (all, hex?: string, dec?: string, name?: string) => {
        if (name) return NAMED[name.toLowerCase()];
        const code = hex ? parseInt(hex, 16) : Number(dec);
        return code <= 0x10ffff ? String.fromCodePoint(code) : all;
      })
    : s;
const local = (name: string) => name.slice(name.indexOf(':') + 1);

export function parseXml(bytes: Uint8Array): XmlNode {
  const utf16 = bytes[0] === 0xff && bytes[1] === 0xfe ? 'utf-16le' : bytes[0] === 0xfe && bytes[1] === 0xff ? 'utf-16be' : 'utf-8';
  const src = new TextDecoder(utf16).decode(bytes);
  const root: XmlNode = { name: '', attrs: new Map(), kids: [] };
  const open = [root];
  const none = new Map<string, string>(); // 속성 없는 요소가 대부분이라 같이 쓴다
  TOKEN.lastIndex = 0;
  for (let at = 0; at < src.length; at = TOKEN.lastIndex) {
    const m = TOKEN.exec(src);
    if (!m) throw new Error('XML을 읽을 수 없습니다');
    const [, cdata, close, name, attrs, empty, text] = m;
    const top = open[open.length - 1];
    if (cdata !== undefined) top.kids.push(cdata);
    else if (text !== undefined) top.kids.push(decode(text));
    else if (close) {
      if (open.length === 1 || top.name !== local(name)) throw new Error('XML의 짝이 맞지 않습니다');
      open.pop();
    } else if (name) {
      const node: XmlNode = { name: local(name), attrs: attrs ? new Map() : none, kids: [] };
      for (const a of attrs.matchAll(ATTR)) node.attrs.set(local(a[1]), decode(a[2] ?? a[3]));
      top.kids.push(node);
      if (!empty) open.push(node);
    }
  }
  if (open.length > 1) throw new Error('XML이 중간에 끊겼습니다');
  return root;
}

export const elements = (n: XmlNode | undefined): XmlNode[] => (n ? n.kids.filter((k): k is XmlNode => typeof k !== 'string') : []);
export const child = (n: XmlNode | undefined, name: string): XmlNode | undefined => elements(n).find((k) => k.name === name);

/** 어느 깊이에 있든 그 이름의 요소를 모두 (문서 차례대로) */
export function descendants(n: XmlNode | undefined, name: string): XmlNode[] {
  return elements(n).flatMap((k) => [...(k.name === name ? [k] : []), ...descendants(k, name)]);
}
