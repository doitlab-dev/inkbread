// 프로젝트 전체 교정: 저장된 본문을 바인더 순서로 훑는다 (자료·휴지통 제외)
import type { Node as PMNode } from '@tiptap/pm/model';
import { markdownToDoc } from './markdown.js';
import { peekDoc, type Project } from './project.js';
import { checkLong, checkPunct, checkRepeats, checkSpell, checkTerms, countEllipsis, isKnown, wordsOf, type Issue, type ProofKind } from './proof.js';
import type { BinderNode } from './schema.js';

/** 목록에 보여 줄 수 한도. 개수는 끝까지 센다 */
const MAX_SHOWN = 500;

export interface ProofResult {
  docs: { id: string; count: number; shown: Issue[] }[];
  failed: string[];
}

export async function proofProject(project: Project, kind: ProofKind, misspelled: (words: string[]) => Promise<string[]>): Promise<ProofResult> {
  const walk = (nodes: BinderNode[]): string[] => nodes.flatMap((n) => [n.id, ...walk(n.children)]);
  const { front, body, back } = project.data.binder;
  const result: ProofResult = { docs: [], failed: [] };
  const docs: [string, PMNode][] = [];
  for (const id of [front, body, back].flatMap(walk)) {
    const doc = await peekDoc(project, id).then(markdownToDoc, () => null);
    if (doc) docs.push([id, doc]);
    else result.failed.push(id);
  }
  let check: (doc: PMNode) => Issue[];
  if (kind === 'spell') {
    const words = [...new Set(docs.flatMap(([, d]) => wordsOf(d).map((w) => w.text)))].filter((w) => !isKnown(w, project.data.words));
    const wrong = new Set(await misspelled(words));
    check = (d) => checkSpell(d, wrong);
  } else if (kind === 'punct') {
    let char = 0;
    let dots = 0;
    for (const [, d] of docs) {
      const n = countEllipsis(d);
      char += n.char;
      dots += n.dots;
    }
    check = (d) => checkPunct(d, dots > char ? 'dots' : 'char');
  } else if (kind === 'term') check = (d) => checkTerms(d, project.data.terms);
  else check = kind === 'repeat' ? checkRepeats : checkLong;

  let room = MAX_SHOWN;
  for (const [id, doc] of docs) {
    const issues = check(doc);
    if (!issues.length) continue;
    const shown = issues.slice(0, room);
    room -= shown.length;
    result.docs.push({ id, count: issues.length, shown });
  }
  return result;
}
