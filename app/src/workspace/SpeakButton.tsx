// 소리 내어 읽기: 고른 글, 없으면 커서가 있는 문장부터 끝까지 (커서가 글 끝이면 처음부터). 읽는 문장을 화면에 칠한다. 글을 고치거나 문서를 바꾸면 멈춘다.
import { useEffect, useRef, useState } from 'react';
import type { Editor } from '@tiptap/react';
import { Button } from '@astryxdesign/core/Button';
import { Icon } from '@astryxdesign/core/Icon';
import { SpeakerWaveIcon, StopIcon } from '@heroicons/react/24/outline';
import { NOTE_CHAR, textIn } from '../../core/blockText';
import { sentencesOf } from '../../core/proof';
import { rangeOf } from './useSpellUnderline';

const NAME = 'speaking';

export function SpeakButton({ editor, docId, isDisabled }: { editor: Editor | null; docId: string | null; isDisabled: boolean }) {
  const [isOn, setIsOn] = useState(false);
  const run = useRef(0);
  const reading = useRef<{ doc: unknown; now?: SpeechSynthesisUtterance }>({ doc: null }); // 읽는 말도 들고 있어야 도중에 치워지지 않는다
  const stop = () => {
    run.current++;
    reading.current = { doc: null };
    speechSynthesis.cancel();
    CSS.highlights.delete(NAME);
    setIsOn(false);
  };
  useEffect(() => {
    if (!editor) return;
    // 되돌리기·다시 불러오기는 바뀐 표시 없이 글을 통째로 갈아 끼우므로 글 자체를 견준다
    const changed = () => reading.current.doc && reading.current.doc !== editor.state.doc && stop();
    editor.on('transaction', changed);
    return () => {
      editor.off('transaction', changed);
      stop();
    };
  }, [editor, docId]);

  const start = () => {
    if (!editor) return;
    const { from, to, empty } = editor.state.selection;
    const all = sentencesOf(editor.state.doc);
    const picked = all
      .filter((s) => s.to > from && (empty || s.from < to))
      // 고른 글만 읽는다
      .map((s) => (empty ? s : { from: Math.max(s.from, from), to: Math.min(s.to, to), text: textIn(editor.state.doc, Math.max(s.from, from), Math.min(s.to, to)) }));
    // 각주 표시만 있는 줄은 읽을 것이 없다
    const list = (empty && !picked.length ? all : picked).filter((s) => s.text.replaceAll(NOTE_CHAR, '').trim());
    if (!list.length) return;
    const mine = ++run.current;
    setIsOn(true);
    reading.current = { doc: editor.state.doc };
    // 한꺼번에 넘기면 긴 글에서 엔진이 도중에 멈추므로 문장마다 넘긴다
    const next = (i: number) => {
      if (mine !== run.current) return;
      // 다 읽었거나, 카드·표로 바꿔 원고가 안 보이면 멈춘다
      if (i >= list.length || !editor.view.dom.offsetParent) return stop();
      const { from, to, text } = list[i];
      const range = rangeOf(editor, from, to);
      CSS.highlights.set(NAME, new Highlight(range));
      range.startContainer.parentElement?.scrollIntoView({ block: 'nearest' });
      const u = new SpeechSynthesisUtterance(text.replaceAll(NOTE_CHAR, ''));
      u.lang = 'ko-KR';
      u.onend = () => next(i + 1);
      u.onerror = () => mine === run.current && stop();
      reading.current.now = u;
      speechSynthesis.speak(u);
    };
    next(0);
  };

  const label = isOn ? '읽기 멈추기' : '소리 내어 읽기';
  return <Button label={label} isIconOnly tooltip={label} icon={<Icon icon={isOn ? StopIcon : SpeakerWaveIcon} size="sm" />} variant={isOn ? 'secondary' : 'ghost'} size="sm" isDisabled={isDisabled} onMouseDown={(e) => e.preventDefault()} onClick={isOn ? stop : start} />;
}
