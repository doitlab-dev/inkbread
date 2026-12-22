// 저장된 본문들의 분량 (전체 원고 매수용)
import { countDoc, type Counts } from './counts.js';
import { editorSchema } from './editorSchema.js';
import { markdownToJson } from './markdown.js';
import { peekDoc, type Project } from './project.js';

/** id가 없으면 모든 문서. 본문을 읽지 못한 문서(동기화가 덜 됨 등)는 null */
export async function countDocs(project: Project, id?: string): Promise<Record<string, Counts | null>> {
  const out: Record<string, Counts | null> = {};
  for (const key of id === undefined ? Object.keys(project.data.docs) : [id]) {
    // 하나 읽을 때마다 순서를 넘기므로, 문서가 많아도 그사이 저장 요청이 처리된다
    out[key] = await peekDoc(project, key).then((md) => countDoc(editorSchema.nodeFromJSON(markdownToJson(md))), () => null);
  }
  return out;
}
