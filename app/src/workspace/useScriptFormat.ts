// 대본을 쓰는 화면: 씬 제목·대사 줄에 서식을 입히고(글자는 그대로), Tab으로 이름과 대사를 나눈다.
import { useEffect } from 'react';
import type { Editor } from '@tiptap/react';
import type { Node as PMNode } from '@tiptap/pm/model';
import { Plugin, PluginKey, TextSelection } from '@tiptap/pm/state';
import { Decoration, DecorationSet } from '@tiptap/pm/view';
import { blockText } from '../../core/blockText';
import { nextSpeakers, scenesBefore, scriptLine, speaker, type ScriptLine } from '../../core/script';

const key = new PluginKey<DecorationSet>('script');

// 문단은 바뀌면 새로 만들어지므로, 치고 있는 문단만 다시 본다
const seen = new WeakMap<PMNode, ScriptLine | null>();
function lineOf(p: PMNode): ScriptLine | null {
  let line = seen.get(p);
  if (line === undefined) seen.set(p, (line = scriptLine(blockText(p))));
  return line;
}

/** 문단에 클래스만 단다. 글자 노드는 건드리지 않아 한글 조합이 끊기지 않는다 */
function decorate(doc: PMNode): DecorationSet {
  const out: Decoration[] = [];
  doc.descendants((n, pos) => {
    if (n.type.name === 'paragraph') {
      const line = lineOf(n);
      if (line) out.push(Decoration.node(pos, pos + n.nodeSize, { class: `script-${line.kind}` }));
    }
    return !n.isTextblock;
  });
  return DecorationSet.create(doc, out);
}

const plugin = new Plugin<DecorationSet>({
  key,
  state: {
    init: (_c, state) => decorate(state.doc),
    apply: (tr, old) => (tr.docChanged ? decorate(tr.doc) : old),
  },
  props: {
    decorations: (state) => key.getState(state),
    handleKeyDown(view, e) {
      if (e.key !== 'Tab' || e.shiftKey || e.metaKey || e.ctrlKey || e.altKey || e.isComposing || !view.editable) return false;
      const { $from, empty } = view.state.selection;
      if ($from.parent.type.name !== 'paragraph') return false;
      if (!empty) return true; // 고른 글을 탭으로 지우지도, 원고 밖으로 나가지도 않는다
      const text = blockText($from.parent);
      const line = scriptLine(text);
      // 빈 줄: 다음에 말할 사람을 넣는다. 그대로 다시 누르면 그다음 사람
      if (!text || (line?.kind === 'speech' && line.at === text.length && $from.parentOffset === text.length)) {
        const names = nextSpeakers(view.state.doc, $from.before());
        const now = line?.kind === 'speech' ? names.indexOf(speaker(line.who)) : -1;
        const next = names[(now + 1) % names.length];
        // 새로 친 이름, 각주·괄호가 든 이름은 바꾸지 않는다
        const mine = !!text && (now < 0 || text !== `${names[now]}\t`);
        if (next && !mine && next !== names[now]) view.dispatch(view.state.tr.insertText(`${next}\t`, $from.start(), $from.end()).scrollIntoView());
        return true;
      }
      view.dispatch(view.state.tr.insertText('\t').scrollIntoView());
      return true;
    },
    handleTextInput(view, from, to, text) {
      // `S#` 뒤에 띄어쓰기를 하면 이 문서에서 몇 번째 씬인지 채운다
      const { $from } = view.state.selection;
      if (text !== ' ' || from !== to || view.composing || from !== $from.end() || $from.parent.type.name !== 'paragraph' || !/^s#$/i.test(blockText($from.parent))) return false;
      const tr = view.state.tr.insertText(`S#${scenesBefore(view.state.doc, $from.before()) + 1}. `, $from.start(), $from.end());
      view.dispatch(tr.setSelection(TextSelection.create(tr.doc, tr.mapping.map(from))));
      return true;
    },
  },
});

export function useScriptFormat(editor: Editor | null, isOn: boolean) {
  useEffect(() => {
    if (!editor || !isOn) return;
    // 다른 키 처리보다 먼저 본다
    editor.registerPlugin(plugin, (p, all) => [p, ...all]);
    return () => {
      if (!editor.isDestroyed) editor.unregisterPlugin(key);
    };
  }, [editor, isOn]);
}
