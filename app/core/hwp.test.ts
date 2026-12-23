import assert from 'node:assert/strict';
import { test } from 'node:test';
import { deflateRawSync } from 'node:zlib';
import { readManuscript, splitDocs, wholeDoc } from './importFile.js';
import { readOle } from './ole.js';

// ---- 시험용 HWP 만들기 ----

const u16 = (...n: number[]) => Buffer.from(new Uint16Array(n).buffer);
const u32 = (...n: number[]) => Buffer.from(new Uint32Array(n).buffer);
const pad = (b: Buffer, unit: number) => Buffer.concat([b, Buffer.alloc((unit - (b.length % unit)) % unit)]);

/** 4096바이트보다 작은 스트림은 한데 모으고, 큰 것은 따로 둔다 (실제 파일과 같은 규칙) */
function ole(streams: Record<string, Buffer>): Uint8Array {
  const END = 0xfffffffe, NONE = 0xffffffff;
  const sectors: Buffer[] = [];
  const fat: number[] = [];
  const put = (b: Buffer) => {
    const start = sectors.length;
    const all = pad(b, 512);
    for (let i = 0; i < all.length; i += 512) sectors.push(all.subarray(i, i + 512)), fat.push(sectors.length);
    if (!all.length) return END;
    fat[fat.length - 1] = END;
    return start;
  };
  const mini: Buffer[] = [];
  const miniFat: number[] = [];
  const entries: Buffer[] = [];
  const entry = (name: string, type: number, right: number, child: number, start: number, size: number) => {
    const b = Buffer.alloc(128);
    b.write(name, 0, 'utf16le');
    b.writeUInt16LE(name.length * 2 + 2, 64);
    b.writeUInt8(type, 66);
    [NONE, right, child].forEach((n, i) => b.writeUInt32LE(n, 68 + i * 4));
    b.writeUInt32LE(start, 116);
    b.writeUInt32LE(size, 120);
    return b;
  };
  const tree: Record<string, Record<string, Buffer>> = {};
  for (const [path, data] of Object.entries(streams)) {
    const [dir, name] = path.includes('/') ? path.split('/') : ['', path];
    (tree[dir] ??= {})[name] = data;
  }
  const add = (items: Record<string, Buffer>, more: number): number => {
    let next = more;
    for (const [name, data] of Object.entries(items)) {
      let start: number;
      if (data.length >= 4096) start = put(data);
      else {
        start = miniFat.length;
        const all = pad(data, 64);
        for (let i = 0; i < all.length; i += 64) miniFat.push(miniFat.length + 1);
        miniFat[miniFat.length - 1] = END;
        mini.push(all);
      }
      next = entries.push(entry(name, 2, next, NONE, start, data.length));
    }
    return next;
  };
  let top = NONE;
  for (const [dir, items] of Object.entries(tree)) if (dir) top = entries.push(entry(dir, 1, top, add(items, NONE), 0, 0));
  top = add(tree[''], top);
  const all = Buffer.concat(mini);
  const dir = put(Buffer.concat([entry('Root Entry', 5, NONE, top, put(all), all.length), ...entries]));
  const miniAt = put(u32(...miniFat, ...Array(127).fill(NONE)).subarray(0, Math.ceil(miniFat.length / 128) * 512));
  const fatCount = Math.ceil((fat.length + 8) / 128);
  const fatAt = Array.from({ length: fatCount }, (_, i) => sectors.length + i);
  const table = [...fat, ...fatAt.map(() => 0xfffffffd)];
  const head = Buffer.alloc(512, 0xff);
  Buffer.from('d0cf11e0a1b11ae1', 'hex').copy(head);
  u16(9, 6).copy(head, 30);
  u32(dir, 0, 4096, miniAt, 1, END, 0).copy(head, 48);
  u32(...fatAt).copy(head, 76);
  return new Uint8Array(Buffer.concat([head, ...sectors, u32(...table, ...Array(fatCount * 128 - table.length).fill(NONE))]));
}

type R = [tag: number, data: Buffer, ...kids: R[]];
const flat = (list: R[], level = 0): Buffer =>
  Buffer.concat(list.map(([tag, data, ...kids]) => Buffer.concat([u32(((data.length < 0xfff ? data.length : 0xfff) << 20) | (level << 10) | tag), data.length < 0xfff ? Buffer.alloc(0) : u32(data.length), data, flat(kids, level + 1)])));

const id = (s: string) => Buffer.from([...s].reverse().join(''), 'latin1');
/** 컨트롤이 들어가는 여덟 자리 */
const at = (code: number, name: string) => Buffer.concat([u16(code), id(name), Buffer.alloc(8), u16(code)]).toString('utf16le');
const TAB = Buffer.concat([u16(9), Buffer.alloc(12), u16(9)]).toString('utf16le');
/** 문단. shapes는 [자리, 글자 모양 번호] */
const p = (text: string, { shape = 0, style = 0, shapes = [0, 0], ctrls = [] as R[] } = {}): R => [66, Buffer.concat([u32(0, 0), u16(shape), Buffer.from([style, 0]), Buffer.alloc(10)]), [67, Buffer.from(text + '\r', 'utf16le')], [68, u32(...shapes)], ...ctrls];
const ctrl = (name: string, attr: number, ...kids: R[]): R => [71, Buffer.concat([id(name), u32(attr), Buffer.alloc(36)]), ...kids];

const charShape = (attr: number): R => [21, Buffer.concat([Buffer.alloc(46), u32(attr), Buffer.alloc(20)])];
const paraShape = (type: number, level: number): R => [25, Buffer.concat([u32((type << 23) | (level << 25)), Buffer.alloc(40)])];
const style = (name: string): R => [26, Buffer.concat([u16(name.length), Buffer.from(name, 'utf16le'), u16(0), Buffer.alloc(10)])];
const INFO: R[] = [[17, Buffer.alloc(4), charShape(0), charShape(2), charShape(1), paraShape(0, 0), paraShape(1, 0), paraShape(2, 0), style('바탕글'), style('인용'), style('차례 1')]];

function hwp(sections: R[][], { flags = 1, count = sections.length } = {}): Uint8Array {
  const pack = (r: R[]) => (flags & 1 ? deflateRawSync(flat(r)) : flat(r));
  return ole({
    FileHeader: Buffer.concat([Buffer.from('HWP Document File'.padEnd(32, '\0'), 'latin1'), u32(0x05010000, flags), Buffer.alloc(216)]),
    DocInfo: pack([[16, u16(count, 1, 1, 1, 1, 1, 1)], ...INFO]),
    ...Object.fromEntries(sections.map((s, i) => [`BodyText/Section${i}`, pack(s)])),
  });
}
const read = (paras: R[], options?: Parameters<typeof hwp>[1]) => readManuscript('글.hwp', hwp([paras], options));
const md = (...paras: R[]) => wholeDoc(read(paras)).markdown();

// ---- 테스트 ----

test('OLE: 작은 스트림과 큰 스트림, 폴더', () => {
  const big = Buffer.from(Array.from({ length: 200_000 }, (_, i) => i % 251));
  const files = readOle(ole({ a: Buffer.from('가'), 'dir/b': Buffer.alloc(100, 7), 'dir/c': big }));
  assert.deepEqual([...files.keys()].sort(), ['a', 'dir/b', 'dir/c']);
  assert.equal(Buffer.from(files.get('a')!()).toString(), '가');
  assert.deepEqual(Buffer.from(files.get('dir/b')!()), Buffer.alloc(100, 7));
  assert.deepEqual(Buffer.from(files.get('dir/c')!()), big);
});

test('HWP: 글자 모양, 탭·줄바꿈·특수 공백, 압축하지 않은 파일', () => {
  const para = p(`보통굵게기움${TAB}끝\n줄\u001f띄움`, { shapes: [0, 0, 2, 1, 4, 2, 6, 0] });
  const want = '보통**굵게***기움*\t끝\\\n줄\u3000띄움\n';
  assert.equal(wholeDoc(read([para])).markdown().replace(/&#xE00F;/g, ''), want);
  assert.equal(wholeDoc(read([para], { flags: 0 })).markdown().replace(/&#xE00F;/g, ''), want);
});

test('HWP: 개요로 나누고, 인용은 남기고, 차례는 빼고, 자동 번호는 알린다', () => {
  const file = read([p('1장 3', { style: 2 }), p('1장', { shape: 1 }), p('글'), p('옮긴 말', { style: 1 }), p('2장', { shape: 1 }), p('목록', { shape: 2 })]);
  assert.deepEqual(splitDocs(file)!.map((d) => [d.title, d.markdown()]), [['1장', '글\n\n> 옮긴 말\n'], ['2장', '목록\n']]);
  assert.deepEqual([file.lost.toc, file.lost.numbering, file.lost.tracked], [true, true, false]);
});

test('HWP: 각주·표·글상자·덧말·글자 겹침이 제자리에 온다', () => {
  const list = (text: string): R[] => [[72, Buffer.alloc(8)], p(text)];
  const table = (inline: number) => ctrl('tbl ', inline, [77, Buffer.alloc(8)], ...list('칸1'), ...list('칸2'));
  const note = ctrl('fn  ', 0, ...list(`${at(18, 'atno')} 각주 글`));
  assert.equal(md(p(`앞${at(17, 'fn  ')}뒤`, { ctrls: [note] })), '앞^[각주 글]뒤\n');
  assert.equal(md(p(`앞${at(11, 'tbl ')}뒤`, { ctrls: [table(1)] })), '앞\n\n칸1\n\n칸2\n\n뒤\n');
  assert.equal(md(p(`앞${at(11, 'tbl ')}뒤`, { ctrls: [table(0)] })), '앞뒤\n\n칸1\n\n칸2\n');
  const box = ctrl('gso ', 0, [76, Buffer.alloc(8), ...list('상자')]);
  const picture = ctrl('gso ', 0, [76, Buffer.alloc(8), [85, Buffer.alloc(8)]]);
  const file = read([p(`글${at(11, 'gso ')}${at(11, 'gso ')}`, { ctrls: [box, picture] })]);
  assert.equal(wholeDoc(file).markdown(), '글\n\n상자\n');
  assert.equal(file.lost.images, 1);
  const word = (s: string) => Buffer.concat([u16(s.length), Buffer.from(s, 'utf16le')]);
  const ctrls: R[] = [[71, Buffer.concat([id('tdut'), word('漢'), word('한')])], [71, Buffer.concat([id('tcps'), word('12')])]];
  assert.equal(md(p(`${at(23, 'tdut')}자${at(23, 'tcps')}`, { ctrls })), '漢(한)자12\n');
  // 머리말은 본문이 아니다
  assert.equal(md(p(`${at(16, 'head')}본문`, { ctrls: [ctrl('head', 0, ...list('머리말'))] })), '본문\n');
});

test('HWP: 구역이 열 개를 넘어도 차례대로, 긴 문단도 그대로', () => {
  const long = '가나다라마바사 '.repeat(3000).trim();
  const file = readManuscript('a.hwp', hwp([...Array.from({ length: 11 }, (_, i) => [p(`구역${i}`)]), [p(long)]]));
  assert.equal(wholeDoc(file).markdown(), [...Array.from({ length: 11 }, (_, i) => `구역${i}`), long].join('\n\n') + '\n');
});

test('HWP: 읽지 못하는 파일은 까닭을 알리고, 깨진 파일에도 멈추지 않는다', () => {
  const file = (flags: number) => () => read([p('글')], { flags });
  assert.throws(file(0b11), /암호/);
  assert.throws(file(0b101), /배포용/);
  assert.throws(file(0b10001), /DRM/);
  assert.equal(file(1 | (1 << 14))().lost.tracked, true);
  assert.throws(() => readManuscript('a.hwp', Buffer.from('HWP Document File V3.00 \x1a')), /한글 97/);
  assert.throws(() => readManuscript('a.docx', ole({ EncryptedPackage: Buffer.from('x') })), /암호/);
  const good = hwp([[p('글'.repeat(3000))]], { flags: 0 });
  // 중간에 끊긴 파일: 오류를 내거나(끝의 빈 칸만 잘렸으면) 글이 온전하다. 일부만 읽고 넘어가지 않는다
  for (let cut = 1; cut < good.length; cut += 397) {
    let text: string;
    try {
      text = wholeDoc(readManuscript('a.hwp', good.subarray(0, cut))).markdown();
    } catch (e) {
      assert.equal((e as Error).name, 'ProjectError', `${cut}`);
      continue;
    }
    assert.equal(text, '글'.repeat(3000) + '\n', `${cut}`);
  }
  // 아무 바이트나 망가뜨려도 알아듣는 오류이거나 읽히거나 둘 중 하나다
  for (let i = 0; i < 3000; i++) {
    const bad = good.slice();
    bad[(i * 7919) % bad.length] ^= 1 + (i % 255);
    try {
      wholeDoc(readManuscript('a.hwp', bad)).markdown();
    } catch (e) {
      assert.equal((e as Error).name, 'ProjectError', `${i}: ${(e as Error).stack}`);
    }
  }
});

// ---- [리뷰] Codex가 찾은 것 ----

test('HWP: 구역이 빠진 파일은 일부만 가져오지 않고, 짝이 안 맞는 표의 글도 잃지 않는다', () => {
  assert.throws(() => readManuscript('a.hwp', hwp([[p('가')], [p('나')]], { count: 3 })), /손상/);
  const table = ctrl('tbl ', 0, [72, Buffer.alloc(8)], p('칸'));
  assert.equal(md(p(`앞${at(11, 'gso ')}뒤`, { ctrls: [table] })), '앞뒤\n\n칸\n');
});

test('OLE: 같은 칸을 되풀이해 적거나 돌고 도는 파일을 거절한다', () => {
  const good = hwp([[p('글')]]);
  const twice = good.slice();
  twice.copyWithin(80, 76, 80); // FAT 칸 목록의 둘째에 첫째를 또 적는다
  assert.throws(() => readManuscript('a.hwp', twice), /손상/);
});

// ---- [리뷰] Antigravity가 찾은 것 ----

test('HWP: 빈 덧말에 넘어지지 않고, 검토 메모는 본문에 섞이지 않고, 수식과 묶은 그림을 센다', () => {
  const empty: R = [71, Buffer.concat([id('tdut'), u16(0, 0)])];
  assert.equal(md(p(`${at(23, 'tdut')}글`, { ctrls: [empty] })), '글\n');
  assert.equal(md(p('본문'), [93, Buffer.alloc(4), [72, Buffer.alloc(8)], p('검토 메모')]), '본문\n');
  const group = ctrl('gso ', 0, [76, Buffer.alloc(8), [72, Buffer.alloc(8)], p('상자'), [85, Buffer.alloc(8)]]);
  const equation = ctrl('eqed', 0, [72, Buffer.alloc(8)], p('캡션'));
  assert.equal(read([p(`글${at(11, 'gso ')}${at(11, 'eqed')}`, { ctrls: [group, equation] })]).lost.images, 2);
});
