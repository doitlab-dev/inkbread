// 내보낼 원고 모으기: 바인더 순서대로 문서를 읽어 제목·문단·장면 구분의 목록으로 편다.
// 파일 형식마다 다른 것은 이 목록을 적는 방법뿐이다 (docx.ts, hwpx.ts, exportHtml.ts).
import type { Node as PMNode } from '@tiptap/pm/model';
import { isRun, textOf, type Block, type Book, type Inline } from './blocks.js';
import type { NoteAttrs } from './editorSchema.js';
import { docTitle, episodeNumbers } from './episodes.js';
import type { ExportFormat } from './exportFormat.js';
import { markdownToDoc } from './markdown.js';
import { isScript, scriptLine } from './script.js';
import { NOTE_CHAR } from './blockText.js';
import { peekDoc, ProjectError, type Project } from './project.js';
import { bibliography, createCiter, MissingRefError } from './refs.js';
import type { BinderNode } from './schema.js';
import { cleanXml } from './xml.js';

/** 내보낼 범위. 문서 ID를 주면 그 문서와 아래 문서 */
export type ExportScope = 'all' | 'body' | { docId: string };

const UNTITLED = '제목 없음';

function inlinesOf(block: PMNode): Inline[] {
  const out: Inline[] = [];
  block.forEach((n) => {
    if (n.type.name === 'hardBreak') return void out.push('br');
    // 각주 글은 원고를 다 모은 뒤에 채운다 ('위의 책'은 앞 각주를 알아야 한다)
    if (n.type.name === 'note') return void out.push({ note: [], attrs: n.attrs as NoteAttrs });
    // 파일에 못 적는 글자는 여기서 빼야, 그것만 있는 제목이 빈 제목으로 남지 않는다
    const text = n.isText ? cleanXml(n.text!) : '';
    if (!text) return;
    const has = (name: string) => n.marks.some((m) => m.type.name === name);
    const bold = has('bold');
    const italic = has('italic');
    const last = out.at(-1);
    // 문서 링크는 내보낼 때 글자만 남으므로 링크에서 갈린 조각을 다시 잇는다
    if (last && isRun(last) && last.bold === bold && last.italic === italic) last.text += text;
    else out.push({ text, bold, italic });
  });
  return out.some((i) => !isRun(i) || i.text.trim()) ? out : [];
}

const isBlank = (b: Block) => b.kind === 'para' && b.inlines.length === 0;

/** 대본 문단: 씬 제목은 굵게, 대사는 이름을 굵게 하고 이름과 말을 탭으로 나눈다 */
function scriptBlock(inlines: Inline[], base: { pageBreak: boolean; quote: number }): Block {
  // 글자가 아닌 것도 한 자리로 세어 자리를 맞춘다
  const line = scriptLine(inlines.map((i) => (isRun(i) ? i.text : i === 'br' ? '\n' : NOTE_CHAR)).join(''));
  if (!line) return { ...base, kind: 'para', inlines };
  if (line.kind === 'scene') return { ...base, kind: 'para', script: 'scene', inlines: inlines.map((i) => (isRun(i) ? { ...i, bold: true } : i)) };
  // 이름 / 사이의 탭·쌍점·공백 / 말로 나눈다. 이름에 단 각주와 기울임은 이름 쪽에 남는다
  const cut = (from: number, to: number) => {
    let pos = 0;
    return inlines.flatMap((i): Inline[] => {
      const start = pos;
      pos += isRun(i) ? i.text.length : 1;
      if (pos <= from || start >= to) return [];
      return [isRun(i) ? { ...i, text: i.text.slice(Math.max(0, from - start), to - start) } : i];
    });
  };
  const name = cut(0, line.end).map((i) => (isRun(i) ? { ...i, bold: true } : i));
  const [first, last] = [name[0], name.at(-1)!];
  if (isRun(first)) first.text = first.text.trimStart();
  if (isRun(last)) last.text = last.text.trimEnd();
  return { ...base, kind: 'para', script: 'speech', inlines: [...name.filter((i) => !isRun(i) || i.text), { text: '\t', bold: false, italic: false }, ...cut(line.at, Infinity)] };
}

/** 문서 하나의 본문. 앞뒤 빈 줄은 뺀다 (제목과의 사이는 서식이 정한다) */
function bodyBlocks(doc: PMNode, docLevel: number, script: boolean): Block[] {
  const out: Block[] = [];
  const walk = (parent: PMNode, quote: number) =>
    parent.forEach((n) => {
      const base = { pageBreak: false, quote };
      if (n.type.name === 'blockquote') walk(n, quote + 1);
      else if (n.type.name === 'horizontalRule') out.push({ ...base, kind: 'scene' });
      else if (n.type.name === 'heading') {
        const inlines = inlinesOf(n);
        const size = n.attrs.level as 1 | 2;
        // 글자 없이 각주만 있는 제목은 차례에 넣을 말이 없다. 각주를 잃지 않게 문단으로
        if (!textOf(inlines).trim()) out.push(...(inlines.some((i) => typeof i === 'object' && 'note' in i) ? [{ ...base, kind: 'para' as const, inlines }] : []));
        else out.push({ ...base, kind: 'heading', inlines, style: `sub${size}`, level: Math.min(6, docLevel + size) });
      } else out.push(script ? scriptBlock(inlinesOf(n), base) : { ...base, kind: 'para', inlines: inlinesOf(n) });
    });
  walk(doc, 0);
  while (out.length && isBlank(out[0])) out.shift();
  while (out.length && isBlank(out.at(-1)!)) out.pop();
  return out;
}

const contains = (nodes: BinderNode[], id: string): boolean => nodes.some((n) => n.id === id || contains(n.children, id));

export async function collectBook(project: Project, scope: ExportScope, format: ExportFormat): Promise<Book> {
  // 읽는 동안 바인더가 바뀌어도 한 시점의 차례로 내보낸다
  const data = structuredClone(project.data);
  const picked: [BinderNode, number][] = [];
  if (typeof scope === 'object') {
    const find = (nodes: BinderNode[], depth: number): [BinderNode, number] | null => {
      for (const n of nodes) {
        const hit = n.id === scope.docId ? ([n, depth] as [BinderNode, number]) : find(n.children, depth + 1);
        if (hit) return hit;
      }
      return null;
    };
    const { front, body, back, research } = data.binder;
    const hit = [front, body, back, research].map((s) => find(s, 0)).find(Boolean);
    if (!hit) throw new ProjectError('내보낼 문서를 찾을 수 없습니다');
    picked.push(hit);
  } else {
    const sections = scope === 'body' ? [data.binder.body] : [data.binder.front, data.binder.body, data.binder.back];
    for (const n of sections.flat()) picked.push([n, 0]);
  }

  const inResearch = typeof scope === 'object' && contains(data.binder.research, scope.docId);
  const episodes = episodeNumbers(data);
  // 화면과 같이 원고 구역에만 (앞부분의 '감독: 홍길동'은 대사가 아니다)
  const script = (id: string) => isScript(data) && contains(data.binder.body, id);
  const blocks: Block[] = [];
  const failed: string[] = [];
  // 제목 없는 문서는 앞 글과 붙어 버린다. 제목을 감춘 서식이면 사이에 장면 구분을 넣고, 이름을 안 지은 문서면 서식대로 새 쪽에서 시작한다
  let separate: 'scene' | 'page' | null = null;
  // above: 실제로 넣은 윗단 제목 수. 차례 깊이는 바인더 깊이가 아니라 이것으로 센다 (감춘 폴더의 글이 앞 폴더 밑으로 가지 않게)
  // 참고문헌 목록을 넣을 자리: '참고문헌'이라는 문서가 있으면 그 글 뒤, 없으면 맨 끝
  let listAt: number | null = null;
  const noteDocs = new Map<Inline, string>();
  const walk = async (node: BinderNode, depth: number, above: number): Promise<void> => {
    const meta = data.docs[node.id];
    const style = Math.min(depth, 2) as 0 | 1 | 2;
    const h = format.headings[style];
    const title = cleanXml(meta.title !== UNTITLED || episodes.has(node.id) ? docTitle(data, node.id, episodes) : '').trim();
    const shown = h.show && title !== '';
    const level = Math.min(shown ? above + 1 : above, 6);
    if (shown) {
      blocks.push({ kind: 'heading', inlines: [{ text: title, bold: false, italic: false }], style, level, quote: 0, pageBreak: h.newPage && blocks.length > 0 });
      separate = null;
    } else separate = h.show && h.newPage ? 'page' : 'scene';
    const doc = await peekDoc(project, node.id).then(markdownToDoc, () => null);
    if (!doc) failed.push(meta.title);
    else {
      const body = bodyBlocks(doc, level, script(node.id));
      if (body.length) {
        const last = blocks.at(-1);
        const afterBody = last?.kind === 'para' || (last?.kind === 'heading' && typeof last.style === 'string');
        if (separate === 'page' && afterBody) body[0].pageBreak = true;
        else if (separate && afterBody && body[0].kind === 'para') blocks.push({ kind: 'scene', quote: 0, pageBreak: false });
        separate = null;
        blocks.push(...body);
        for (const b of body) if ('inlines' in b) for (const i of b.inlines) if (typeof i === 'object' && 'attrs' in i) noteDocs.set(i, meta.title);
      }
    }
    for (const c of node.children) await walk(c, depth + 1, shown ? above + 1 : above);
    if (listAt === null && meta.title.replace(/\s/g, '') === '참고문헌' && !inResearch) listAt = blocks.length;
  };
  for (const [n, depth] of picked) await walk(n, depth, 0);
  // 일부만 빠진 원고를 모르고 보내는 일이 없게, 하나라도 못 읽으면 내보내지 않는다
  if (failed.length) throw new ProjectError(`본문을 읽지 못한 문서가 있어 내보내지 않았습니다: ${failed.join(', ')}`);
  if (!blocks.length) throw new ProjectError('내보낼 글이 없습니다');

  // ---- 각주·인용·참고문헌 ----
  const { items, style: cite, list } = data.references;
  const used = new Set([...noteDocs.keys()].map((i) => (i as { attrs: NoteAttrs }).attrs.ref).filter(Boolean));
  const listed = list === 'none' ? [] : items.filter((r) => used.has(r.id) || (list === 'all' && typeof scope === 'string'));
  const citer = createCiter(items, cite, used, listed);
  const missing = new Set<string>();
  for (const b of blocks) {
    if (!('inlines' in b)) continue;
    b.inlines = b.inlines.flatMap((i, k): Inline[] => {
      if (i === 'br' || !('attrs' in i)) return [i];
      try {
        const c = citer(i.attrs!);
        if (!c) return [];
        const runs = c.runs.map((r) => ({ ...r, text: cleanXml(r.text) }));
        if (c.kind === 'note') return [{ note: runs }];
        // 영문·숫자 뒤의 괄호는 띄운다. 한글은 붙인다
        const before = b.inlines[k - 1];
        if (before && before !== 'br' && 'text' in before && /[A-Za-z0-9.,”"]$/.test(before.text)) runs.unshift({ text: ' ', bold: false, italic: false });
        return runs;
      } catch (e) {
        if (!(e instanceof MissingRefError)) throw e;
        missing.add(noteDocs.get(i)!);
        return [];
      }
    });
  }
  if (missing.size) throw new ProjectError(`참고문헌에서 지운 출처를 인용한 곳이 있어 내보내지 않았습니다. 각주의 출처를 다시 골라 주세요: ${[...missing].join(', ')}`);
  if (listed.length) {
    const entries: Block[] = bibliography(listed, cite).map((runs) => ({ kind: 'para', inlines: runs.map((r) => ({ ...r, text: cleanXml(r.text) })), hanging: true, quote: 0, pageBreak: false }));
    if (listAt === null) {
      listAt = blocks.length;
      entries.unshift({ kind: 'heading', inlines: [{ text: '참고문헌', bold: false, italic: false }], style: 0, level: 1, quote: 0, pageBreak: format.headings[0].newPage });
    }
    blocks.splice(listAt, 0, ...entries);
  }

  const title = cleanXml(data.title).trim() || UNTITLED;
  if (format.titlePage) {
    blocks[0].pageBreak = true;
    const author = data.book.author;
    const page: Block[] = [{ kind: 'bookTitle', text: title, quote: 0, pageBreak: false }];
    if (author) page.push({ kind: 'bookAuthor', text: author, quote: 0, pageBreak: false });
    blocks.unshift(...page);
  }
  return { id: data.id, title, info: data.book, blocks };
}
