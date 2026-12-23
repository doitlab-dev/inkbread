// 한글 문서(HWP 5.0) 읽기. 한컴이 공개한 '한글 문서 파일 형식 5.0'을 따른다.
// 본문은 길이가 적힌 레코드들이고, 레코드의 level이 부모·자식을 정한다: 문단 > 글자·글자 모양·컨트롤(표, 각주…) > 그 안의 문단
import { inflateRawSync } from 'node:zlib';
import { clean, headingNumber, lineWriter, noLost, noteText, QUOTE_STYLE, TOC_STYLE, type Lost, type Para } from './importPara.js';
import { readOle } from './ole.js';
import { ProjectError } from './project.js';

const TAG = { DOCUMENT: 16, CHAR_SHAPE: 21, PARA_SHAPE: 25, STYLE: 26, PARA: 66, TEXT: 67, TEXT_SHAPES: 68, CTRL: 71, PICTURE: 85 };
const MAX_BYTES = 100 * 1024 * 1024;
/** 200만 자 원고가 70만 개쯤이다 */
const MAX_RECORDS = 5_000_000;

interface Rec {
  tag: number;
  data: DataView;
  kids: Rec[];
}

function records(bytes: Uint8Array, count: { left: number }): Rec[] {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const root: Rec[] = [];
  const open: { level: number; kids: Rec[] }[] = [{ level: -1, kids: root }];
  for (let at = 0; at + 4 <= bytes.length; ) {
    if (--count.left < 0) throw new ProjectError('파일이 너무 큽니다');
    const head = view.getUint32(at, true);
    at += 4;
    const level = (head >>> 10) & 0x3ff;
    let size = head >>> 20;
    if (size === 0xfff) {
      size = view.getUint32(at, true);
      at += 4;
    }
    const rec: Rec = { tag: head & 0x3ff, data: new DataView(bytes.buffer, bytes.byteOffset + at, size), kids: [] };
    if (at + size > bytes.length) throw new RangeError('레코드가 중간에 끊겼습니다');
    at += size;
    while (open[open.length - 1].level >= level) open.pop();
    open[open.length - 1].kids.push(rec);
    open.push({ level, kids: rec.kids });
  }
  return root;
}

const utf16 = (v: DataView, at: number, length: number) => {
  if (at + length * 2 > v.byteLength) throw new RangeError('글자가 레코드를 넘습니다');
  return new TextDecoder('utf-16le').decode(new Uint8Array(v.buffer, v.byteOffset + at, length * 2));
};
/** 컨트롤 종류. 네 글자가 거꾸로 적혀 있다 */
const ctrlId = (v: DataView, at: number) => (v.byteLength < at + 4 ? '' : String.fromCharCode(v.getUint8(at + 3), v.getUint8(at + 2), v.getUint8(at + 1), v.getUint8(at)));

// 글자 자리에 들어 있는 제어 문자 가운데 한 자리만 차지하는 것. 나머지(1~23)는 여덟 자리를 차지한다
const SINGLE = new Set([0, 10, 13, 24, 25, 26, 27, 28, 29, 30, 31]);
/** 컨트롤 레코드가 따로 있는 제어 문자 (표·그림 11, 각주 17, 필드 3, 덧말·글자 겹침 23 등) */
const EXTENDED = new Set([1, 2, 3, 11, 12, 14, 15, 16, 17, 18, 21, 22, 23]);

export function readHwp(files: ReturnType<typeof readOle>): { paras: Para[]; lost: Lost } {
  const lost = noLost();
  const header = files.get('FileHeader')!();
  if (Buffer.from(header.subarray(0, 17)).toString('latin1') !== 'HWP Document File') throw new Error('HWP가 아닙니다');
  const flags = new DataView(header.buffer, header.byteOffset, header.byteLength).getUint32(36, true);
  if (flags & 0b10) throw new ProjectError('암호가 걸린 파일입니다. 한글에서 암호를 풀고 다시 저장한 뒤 가져오세요.');
  if (flags & 0b100) throw new ProjectError('배포용으로 저장한 한글 문서라 읽지 못합니다. 원본 파일을 가져오세요.');
  if (flags & ((1 << 4) | (1 << 8) | (1 << 10))) throw new ProjectError('보안(DRM)이 걸린 한글 문서라 읽지 못합니다.');
  if (flags & (1 << 14)) lost.tracked = true;
  let left = MAX_BYTES;
  const count = { left: MAX_RECORDS };
  const read = (name: string) => {
    const file = files.get(name);
    if (!file) throw new Error(`${name} 없음`);
    let bytes = file();
    if (flags & 1) {
      try {
        bytes = new Uint8Array(inflateRawSync(bytes, { maxOutputLength: left }));
      } catch (e) {
        throw (e as NodeJS.ErrnoException).code === 'ERR_BUFFER_TOO_LARGE' ? new ProjectError('파일이 너무 큽니다') : e;
      }
    }
    if ((left -= bytes.length) <= 0) throw new ProjectError('파일이 너무 큽니다');
    return records(bytes, count);
  };

  const chars: { bold: boolean; italic: boolean }[] = [];
  const shapes: { type: number; level: number }[] = [];
  const styles: string[][] = [];
  let sectionCount = 0;
  const info = (list: Rec[]) => {
    for (const r of list) {
      if (r.tag === TAG.DOCUMENT) sectionCount = r.data.getUint16(0, true);
      else if (r.tag === TAG.CHAR_SHAPE) {
        const attr = r.data.getUint32(46, true);
        chars.push({ italic: (attr & 1) !== 0, bold: (attr & 2) !== 0 });
      } else if (r.tag === TAG.PARA_SHAPE) {
        const attr = r.data.getUint32(0, true);
        shapes.push({ type: (attr >>> 23) & 3, level: (attr >>> 25) & 7 });
      } else if (r.tag === TAG.STYLE) {
        const n = r.data.getUint16(0, true);
        styles.push([utf16(r.data, 2, n), utf16(r.data, 4 + n * 2, r.data.getUint16(2 + n * 2, true))]);
      }
      info(r.kids);
    }
  };
  info(read('DocInfo'));

  let inNote = false;
  const blocks = (list: Rec[], out: Para[]): Para[] => {
    for (const r of list) {
      if (r.tag === TAG.PARA) paragraph(r, out);
      else {
        if (r.tag === TAG.PICTURE) lost.images++;
        blocks(r.kids, out); // 표의 칸, 글상자, 묶은 개체 안
      }
    }
    return out;
  };

  const paragraph = (p: Rec, out: Para[]) => {
    const names = styles[p.data.getUint8(10)] ?? [];
    const shape = shapes[p.data.getUint16(8, true)] ?? { type: 0, level: 0 };
    if (shape.type > 1) lost.numbering = true; // 1은 개요
    const from = out.length;
    const line = lineWriter(out, { level: shape.type === 1 ? (headingNumber(names[0]) ?? shape.level + 1) : null, quote: names.some((n) => QUOTE_STYLE.test(n)) });

    const text = p.kids.find((k) => k.tag === TAG.TEXT)?.data;
    const changes = p.kids.find((k) => k.tag === TAG.TEXT_SHAPES)?.data;
    // 글자 자리의 표시와 컨트롤 레코드는 종류별로 차례가 같다. 뒤에서부터 꺼내 쓰게 거꾸로 둔다
    const ctrls = new Map<string, Rec[]>();
    for (const k of p.kids.filter((k) => k.tag === TAG.CTRL).reverse()) {
      const id = ctrlId(k.data, 0);
      const same = ctrls.get(id);
      if (same) same.push(k);
      else ctrls.set(id, [k]);
    }
    const length = text ? text.byteLength >> 1 : 0;
    let fmt = { bold: false, italic: false };
    let nextChange = 0;
    let buf = '';
    const flush = () => {
      if (clean(buf)) line.add({ text: clean(buf), ...fmt });
      buf = '';
    };
    for (let i = 0; i < length; ) {
      // 글자 모양은 '몇 번째 자리부터 어떤 모양'의 목록이다
      while (changes && nextChange + 8 <= changes.byteLength && changes.getUint32(nextChange, true) <= i) {
        const to = chars[changes.getUint32(nextChange + 4, true)] ?? { bold: false, italic: false };
        if (to.bold !== fmt.bold || to.italic !== fmt.italic) flush();
        fmt = to;
        nextChange += 8;
      }
      const c = text!.getUint16(i * 2, true);
      if (c > 31) buf += String.fromCharCode(c);
      else if (c === 9) buf += '\t';
      else if (c === 24) buf += '-';
      else if (c === 30) buf += '\u00a0';
      else if (c === 31) buf += '\u3000';
      else if (c === 10) {
        flush();
        line.add('br');
      } else if (EXTENDED.has(c)) {
        const id = ctrlId(text!, i * 2 + 2);
        const r = ctrls.get(id)?.pop();
        if (r) {
          flush();
          control(id, r);
        }
      }
      i += c > 31 || SINGLE.has(c) ? 1 : 8;
    }
    flush();
    // 표시와 짝이 맞지 않는 컨트롤이 있어도 그 안의 글은 잃지 않는다
    for (const [id, rest] of ctrls) while (rest.length) control(id, rest.pop()!);

    function control(id: string, r: Rec) {
      if (id === 'fn  ' || id === 'en  ') {
        if (inNote) return;
        inNote = true;
        const t = noteText(blocks(r.kids, []));
        inNote = false;
        if (t) line.add({ note: t });
      } else if (id === 'tbl ' || id === 'gso ' || id === 'eqed') {
        const before = out.length + lost.images;
        line.object((r.data.getUint32(4, true) & 1) === 1, () => blocks(r.kids, out)); // 첫 비트가 '글자처럼 취급'
        if (id === 'tbl ') lost.tables++;
        else if (id === 'eqed' || out.length + lost.images === before) lost.images++; // 수식, 글도 그림도 없는 도형
      } else if (id === 'tdut') {
        // 덧말: 본말과 덧말
        const n = r.data.getUint16(4, true);
        const sub = utf16(r.data, 8 + n * 2, r.data.getUint16(6 + n * 2, true));
        line.add({ text: clean(utf16(r.data, 6, n) + (sub ? `(${sub})` : '')), ...fmt });
      } else if (id === 'tcps') line.add({ text: clean(utf16(r.data, 6, r.data.getUint16(4, true))), ...fmt }); // 글자 겹치기
    }
    if (names.some((n) => TOC_STYLE.test(n))) (lost.toc = true), (out.length = from);
  };

  const sections = [...files.keys()]
    .map((f) => /^BodyText\/Section(\d+)$/.exec(f))
    .filter((m) => m !== null)
    .sort((a, b) => Number(a[1]) - Number(b[1]));
  // 구역 맨 윗단의 다른 레코드는 검토 메모 등이라 본문이 아니다.
  // 구역이 빠진 파일을 온전한 원고로 알고 가져오지 않게
  if (sections.length < sectionCount) throw new Error('구역이 모자랍니다');
  return { paras: sections.flatMap(([name]) => blocks(read(name).filter((r) => r.tag === TAG.PARA), [])), lost };
}
