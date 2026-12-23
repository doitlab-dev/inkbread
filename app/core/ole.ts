// 옛 오피스 파일의 틀(OLE 복합 파일, CFB) 읽기: 파일 하나 안에 폴더와 스트림이 들어 있다. HWP 5.0이 쓴다.
// 깨진 파일이면 RangeError나 Error가 난다. 부르는 쪽이 감싼다.

const FREE = 0xfffffffa; // 이 위로는 칸 번호가 아니라 표시(끝, 빈 칸 등)
const END = 0xfffffffe;

/** 스트림의 경로('BodyText/Section0') → 읽는 함수 */
export function readOle(data: Uint8Array): Map<string, () => Uint8Array> {
  const view = new DataView(data.buffer, data.byteOffset, data.byteLength);
  const u32 = (at: number) => view.getUint32(at, true);
  if (u32(0) !== 0xe011cfd0) throw new Error('OLE 파일이 아닙니다');
  const shift = view.getUint16(30, true);
  if (shift !== 9 && shift !== 12) throw new Error('칸 크기가 잘못됐습니다');
  const size = 1 << shift;
  const miniCutoff = u32(56);
  const sector = (n: number) => {
    const at = (n + 1) * size;
    if (at >= data.length) throw new RangeError('파일이 중간에 끊겼습니다');
    return data.subarray(at, at + size); // 마지막 칸은 짧을 수 있다
  };
  const words = (bytes: Uint8Array) => {
    const v = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    return Array.from({ length: bytes.byteLength >> 2 }, (_, i) => v.getUint32(i * 4, true));
  };
  /** 표를 따라 이어지는 칸 번호들. count를 알면 거기까지만 */
  const chain = (table: number[], start: number, count = Infinity) => {
    const out: number[] = [];
    for (let n = start; n !== END && out.length < count; n = table[n]) {
      if (n >= table.length || out.length > table.length) throw new RangeError('칸이 잘못 이어져 있습니다');
      out.push(n);
    }
    return out;
  };
  const join = (parts: Uint8Array[], length = Infinity) => {
    const total = parts.reduce((n, p) => n + p.length, 0);
    if (length !== Infinity && total < length) throw new RangeError('파일이 중간에 끊겼습니다');
    const out = new Uint8Array(total);
    let at = 0;
    for (const p of parts) out.set(p, at), (at += p.length);
    return out.subarray(0, Math.min(length, total));
  };

  // 칸이 이어지는 차례표(FAT)가 있는 칸들: 앞 109개는 머리에, 나머지는 따로 이어진다
  const fatSectors = words(data.subarray(76, 512));
  const seen = new Set<number>();
  for (let n = u32(68); n < FREE; ) {
    if (seen.has(n)) throw new RangeError('칸이 잘못 이어져 있습니다');
    seen.add(n);
    const w = words(sector(n));
    n = w.pop()!;
    fatSectors.push(...w);
  }
  const used = fatSectors.filter((n) => n < FREE);
  // 같은 칸을 되풀이해 적은 파일은 작아도 메모리를 다 쓰게 된다
  if (new Set(used).size !== used.length) throw new RangeError('칸이 잘못 이어져 있습니다');
  const fat = used.flatMap((n) => words(sector(n)));
  const stream = (start: number, length = Infinity) => join(chain(fat, start, length / size).map(sector), length);

  const dir = stream(u32(48));
  const dirView = new DataView(dir.buffer, dir.byteOffset, dir.byteLength);
  const entry = (i: number) => {
    const at = i * 128;
    const nameBytes = Math.min(64, dirView.getUint16(at + 64, true));
    return {
      name: new TextDecoder('utf-16le').decode(dir.subarray(at, at + Math.max(0, nameBytes - 2))),
      type: dirView.getUint8(at + 66),
      left: dirView.getUint32(at + 68, true),
      right: dirView.getUint32(at + 72, true),
      child: dirView.getUint32(at + 76, true),
      start: dirView.getUint32(at + 116, true),
      size: dirView.getUint32(at + 120, true),
    };
  };
  // 작은 스트림은 64바이트 칸으로 나뉘어 맨 위 항목의 스트림에 모여 있다
  const root = entry(0);
  let mini: { data: Uint8Array; fat: number[] } | null = null;
  const small = (start: number, length: number) => {
    mini ??= { data: stream(root.start, root.size), fat: words(stream(u32(60))) };
    const { data: all, fat: table } = mini;
    return join(chain(table, start, length / 64).map((n) => all.subarray(n * 64, n * 64 + 64)), length);
  };

  const out = new Map<string, () => Uint8Array>();
  const visited = new Set<number>();
  const todo = [{ i: root.child, path: '' }];
  while (todo.length) {
    const { i, path } = todo.pop()!;
    if (i >= FREE || visited.has(i)) continue;
    visited.add(i);
    const e = entry(i);
    todo.push({ i: e.left, path }, { i: e.right, path });
    if (path.length > 300) throw new RangeError('폴더가 너무 깊습니다');
    if (e.type === 1) todo.push({ i: e.child, path: `${path}${e.name}/` });
    else if (e.type === 2) out.set(path + e.name, () => (e.size === 0 ? new Uint8Array() : e.size < miniCutoff ? small(e.start, e.size) : stream(e.start, e.size)));
  }
  return out;
}
