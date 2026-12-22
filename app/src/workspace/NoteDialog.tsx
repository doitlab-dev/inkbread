// 각주·인용 하나를 고치는 창. 고치는 대로 원고에 들어간다 (Cmd+Z로 되돌릴 수 있다).
import { useMemo, useState } from 'react';
import { Button } from '@astryxdesign/core/Button';
import { Dialog, DialogHeader } from '@astryxdesign/core/Dialog';
import { HStack, Layout, LayoutContent, LayoutFooter, VStack } from '@astryxdesign/core/Layout';
import { Selector } from '@astryxdesign/core/Selector';
import { Text } from '@astryxdesign/core/Text';
import { TextArea } from '@astryxdesign/core/TextArea';
import { TextInput } from '@astryxdesign/core/TextInput';
import type { NoteAttrs } from '../../core/editorSchema';
import { createCiter, MissingRefError, sortRefs, type Run } from '../../core/refs';
import type { Ref, References } from '../../core/schema';

/** 고르는 목록에 보일 이름 */
export const refLabel = (r: Ref) => [r.authors, r.year, r.title].filter(Boolean).join(' · ');

export const Runs = ({ runs }: { runs: Run[] }) => <>{runs.map((r, i) => (r.italic ? <em key={i}>{r.text}</em> : <span key={i}>{r.text}</span>))}</>;

interface Props {
  note: NoteAttrs;
  references: References;
  readOnly: boolean;
  onChange(patch: Partial<NoteAttrs>): void;
  onManageRefs(): void;
  /** 비어 있으면 표시도 지운다 */
  onClose(): void;
  onDelete(): void;
}

export function NoteDialog({ note, references, readOnly, onChange, onManageRefs, onClose, onDelete }: Props) {
  const { items, style } = references;
  // 한글을 조합하는 동안 원고 쪽 값이 되돌아와 끊기지 않게 칸의 글은 따로 든다
  const [text, setText] = useState(note.text);
  const [pages, setPages] = useState(note.pages);
  const missing = !!note.ref && !items.some((r) => r.id === note.ref);
  const options = useMemo(() => sortRefs(items).map((r) => ({ value: r.id, label: refLabel(r) })), [items]);
  const preview = useMemo(() => {
    if (!note.ref) return null;
    try {
      return createCiter(items, style, new Set([note.ref]))(note);
    } catch (e) {
      if (e instanceof MissingRefError) return null;
      throw e;
    }
  }, [note, items, style]);
  return (
    <Dialog isOpen onOpenChange={(open) => !open && onClose()} purpose="form" width={460}>
      <Layout
        header={<DialogHeader title="각주" onOpenChange={onClose} />}
        content={
          <LayoutContent>
            <VStack gap={4}>
              <TextArea
                label={note.ref ? '덧붙일 말' : '각주 글'}
                rows={3}
                hasAutoFocus
                isReadOnly={readOnly}
                value={text}
                onChange={(v) => {
                  setText(v);
                  onChange({ text: v });
                }}
              />
              <HStack gap={2} vAlign="end">
                <Selector
                  label="출처"
                  width="100%"
                  hasSearch
                  isDisabled={readOnly}
                  value={note.ref}
                  options={[{ value: '', label: '없음 (글만)' }, ...(missing ? [{ value: note.ref, label: '참고문헌에 없는 출처' }] : []), ...options]}
                  onChange={(ref) => {
                    if (!ref) setPages('');
                    onChange({ ref, ...(ref ? {} : { pages: '' }) });
                  }}
                />
                {note.ref && (
                  <TextInput
                    label="쪽"
                    width={120}
                    placeholder="예: 23-25"
                    isReadOnly={readOnly}
                    value={pages}
                    onChange={(v) => {
                      setPages(v);
                      onChange({ pages: v });
                    }}
                  />
                )}
                <Button label="출처 관리" variant="secondary" style={{ flexShrink: 0 }} onClick={onManageRefs} />
              </HStack>
              {missing && <Text type="supporting">참고문헌에서 지웠거나 다른 프로젝트에서 복사한 인용입니다. 출처를 다시 고르세요.</Text>}
              {preview && (
                <Text type="supporting" color="secondary" data-testid="note-preview">
                  {preview.kind === 'inline' ? '본문에: ' : '각주에: '}
                  <Runs runs={preview.runs} />
                </Text>
              )}
            </VStack>
          </LayoutContent>
        }
        footer={
          <LayoutFooter hasDivider>
            <HStack gap={2} hAlign="end">
              {!readOnly && <Button label="각주 지우기" variant="ghost" onClick={onDelete} />}
              <Button label="닫기" variant="primary" onClick={onClose} />
            </HStack>
          </LayoutFooter>
        }
      />
    </Dialog>
  );
}
