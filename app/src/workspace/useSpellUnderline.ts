// 맞춤법 밑줄. CSS Custom Highlight로 그려 원고의 DOM을 바꾸지 않는다: 한글 조합 중에 글자 노드가 갈리면 조합이 깨진다.
import { useEffect } from 'react';
import type { Editor } from '@tiptap/react';
import { isKnown, wordsOf } from '../../core/proof';

const api = window.inkbread;
const NAME = 'misspelled';
/** 낱말별 결과. 사전은 바뀌지 않으므로 앱이 떠 있는 동안 기억한다 */
const wrong = new Map<string, boolean>();

export function rangeOf(editor: Editor, from: number, to: number): Range {
  const a = editor.view.domAtPos(from);
  const b = editor.view.domAtPos(to);
  const range = document.createRange();
  range.setStart(a.node, a.offset);
  range.setEnd(b.node, b.offset);
  return range;
}

export function useSpellUnderline(editor: Editor | null, isOn: boolean, known: string[]) {
  useEffect(() => {
    if (!editor || !isOn) return;
    let timer: ReturnType<typeof setTimeout>;
    let alive = true;
    const draw = async () => {
      if (editor.view.composing) return later(); // 조합이 끝난 뒤에
      const ask = [...new Set(wordsOf(editor.state.doc).map((w) => w.text))].filter((w) => !wrong.has(w));
      if (ask.length) {
        const r = await api.proof.misspelled(ask);
        if (!r.ok) return; // 사전을 못 쓰면 밑줄 없이 쓴다. 이유는 교정 패널에서 보인다
        const bad = new Set(r.value);
        for (const w of ask) wrong.set(w, bad.has(w));
      }
      if (!alive || editor.isDestroyed) return;
      if (editor.view.composing) return later();
      // 기다리는 동안 글이 바뀌었을 수 있으므로 지금 글로 그린다 (모르는 낱말은 다음 번에)
      const { empty, from } = editor.state.selection;
      const ranges = wordsOf(editor.state.doc)
        // 아직 치고 있는 낱말에는 긋지 않는다
        .filter((w) => wrong.get(w.text) && !(empty && editor.isFocused && w.from <= from && from <= w.to) && !isKnown(w.text, known))
        .map((w) => rangeOf(editor, w.from, w.to));
      CSS.highlights.set(NAME, new Highlight(...ranges));
    };
    const later = () => {
      clearTimeout(timer);
      timer = setTimeout(() => void draw(), 400);
    };
    later();
    // 글뿐 아니라 커서가 낱말을 벗어날 때도 다시 그린다
    editor.on('transaction', later);
    editor.on('blur', later);
    return () => {
      alive = false;
      clearTimeout(timer);
      editor.off('transaction', later);
      editor.off('blur', later);
      CSS.highlights.delete(NAME);
    };
  }, [editor, isOn, known]);
}
